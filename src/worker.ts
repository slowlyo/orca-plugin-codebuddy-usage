// 读取本机 VS Code 系 IDE 里 CodeBuddy 扩展的登录态，调用官网用量接口，把剩余积分写到 Orca 状态栏。
import { execFileSync } from 'node:child_process'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'
const DEFAULT_API_BASE = 'https://www.workbuddy.cn'
const PRODUCTS = ['Code', 'Code - Insiders', 'CodeBuddy', 'CodeBuddy CN', 'Trae', 'Trae CN', 'Cursor', 'Kiro', 'Qoder']
// 扩展自己存在 state.vscdb 里的键；用 like 匹配尾巴，避开不同版本的命名差异
const SECRET_SQL = "select value from ItemTable where key like '%new.accessToken%' order by rowid"
const PACKAGE_CODES = [
  'TCACA_code_008_cfWoLwvjU4',
  'TCACA_code_009_0XmEQc2xOf',
  'TCACA_code_038_OhvqZtiPKr',
  'TCACA_code_007_nzdH5h4Nl0',
  'TCACA_code_028_NtpWi0jzXs',
  'TCACA_code_029_6wCGEWquYy',
  'TCACA_code_030_BjSt89qTvr',
]
const TOKEN_CACHE = 'codebuddy.token'
const TOKEN_MARGIN_MS = 24 * 60 * 60 * 1000
const POLL_MS = 30 * 60 * 1000

// 轮询定时器，deactivate 时清掉
let timerRef: ReturnType<typeof setInterval> | undefined

type Host = { product: string; dbPath: string }
type Account = {
  PackageName?: string
  CycleEndTime?: string
  CycleCapacityRemainPrecise?: string | number
  CycleCapacitySizePrecise?: string | number
  CapacityRemainPrecise?: string | number
  CapacitySizePrecise?: string | number
}

/** macOS 下各 IDE 的 state.vscdb，按最近写入排序，先读最活跃的那个。 */
function hosts(): Host[] {
  if (process.platform !== 'darwin') return []
  const base = join(homedir(), 'Library/Application Support')
  return PRODUCTS.map((product) => ({ product, dbPath: join(base, product, 'User/globalStorage/state.vscdb') }))
    .filter((h) => existsSync(h.dbPath))
    .sort((a, b) => statSync(b.dbPath).mtimeMs - statSync(a.dbPath).mtimeMs)
}

/** 取出该 IDE 里所有 CodeBuddy 登录态的密文行。 */
function encryptedRows(dbPath: string): Buffer[] {
  const out = execFileSync('sqlite3', [dbPath, SECRET_SQL], { encoding: 'utf8', timeout: 10_000 })
  const rows: Buffer[] = []
  for (const line of out.split('\n')) {
    if (!line.trim()) continue
    try {
      const parsed = JSON.parse(line)
      if (Array.isArray(parsed?.data)) rows.push(Buffer.from(parsed.data))
    } catch {
      // 非 Buffer 结构，跳过
    }
  }
  return rows
}

/** 用钥匙串里的 Safe Storage 密钥解 v10 密文（macOS 为 AES-128-CBC，IV 在密文前 16 字节）。 */
function decrypt(enc: Buffer, keychainPassword: string): string | undefined {
  if (enc.subarray(0, 3).toString() !== 'v10' || enc.length <= 19) return undefined
  try {
    const key = pbkdf2Sync(keychainPassword, 'saltysalt', 1003, 16, 'sha1')
    const decipher = createDecipheriv('aes-128-cbc', key, enc.subarray(3, 19))
    return Buffer.concat([decipher.update(enc.subarray(19)), decipher.final()]).toString('utf8')
  } catch {
    return undefined
  }
}

/** 系统钥匙串里第一个能解开的 token；首次会弹一次授权框。 */
function readLocalToken(product: string, rows: Buffer[]): string | undefined {
  let password: string
  try {
    password = execFileSync(
      'security',
      ['find-generic-password', '-s', `${product} Safe Storage`, '-a', `${product} Key`, '-w'],
      { encoding: 'utf8', timeout: 180_000 }
    ).trim()
  } catch {
    return undefined
  }
  if (!password) return undefined
  for (const row of rows.reverse()) {
    const plain = decrypt(row, password)
    const token = plain?.match(/"(?:accessToken|access_token)":"([^"]+)"/)?.[1]
    if (token) return token
  }
  return undefined
}

/** JWT 的过期时间（毫秒）；解析不出来时交给服务端 401 兜底。 */
function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

/** 先用手动粘贴的 token，再读缓存，最后才去碰钥匙串（避免反复弹窗）。 */
async function tokenFor(orca: OrcaWorkerApi): Promise<string | null> {
  const manual = (await orca.settings.get('accessToken')) as string | undefined
  if (manual?.trim()) return manual.trim()

  const cached = await orca.secrets.get(TOKEN_CACHE)
  if (cached) {
    const exp = jwtExpiry(cached)
    if (exp === null || exp > Date.now() + TOKEN_MARGIN_MS) return cached
  }

  for (const host of hosts()) {
    const token = readLocalToken(host.product, encryptedRows(host.dbPath))
    if (!token) continue
    const exp = jwtExpiry(token)
    if (exp !== null && exp <= Date.now()) continue
    await orca.secrets.set(TOKEN_CACHE, token)
    orca.log(`CodeBuddy token 来自 ${host.product}`)
    return token
  }
  return null
}

type BalanceResult =
  | { ok: true; remain: number; total: number; lines: string[] }
  | { ok: false; status: number }

/** 调用计费接口，返回剩余积分合计与各套餐明细。 */
async function fetchBalance(token: string, apiBase: string): Promise<BalanceResult> {
  const res = await fetch(`${apiBase}/billing/meter/get-user-resource`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/plain, */*',
      origin: apiBase,
      referer: `${apiBase}/profile/plans-usage`,
      'x-client-platform': 'web',
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({
      PageNumber: 1,
      PageSize: 200,
      ProductCode: 'p_tcaca',
      Status: [0, 3],
      OnlyValidPeriod: true,
      PackageCodes: PACKAGE_CODES,
      NeedInUsage: true,
    }),
  })
  if (!res.ok) return { ok: false, status: res.status }
  const json = (await res.json()) as { data?: { Response?: { Data?: { Accounts?: Account[] } } } }
  const accounts = json.data?.Response?.Data?.Accounts ?? []
  let remain = 0
  let total = 0
  const lines: string[] = []
  for (const acc of accounts) {
    const accRemain = Number(acc.CycleCapacityRemainPrecise ?? acc.CapacityRemainPrecise ?? 0) || 0
    const accSize = Number(acc.CycleCapacitySizePrecise ?? acc.CapacitySizePrecise ?? 0) || 0
    remain += accRemain
    // 已用尽的套餐不占总量，否则分母虚高
    if (accRemain > 0) total += accSize
    if (accRemain > 0 && lines.length < 4) {
      const end = acc.CycleEndTime ? ` · 至 ${acc.CycleEndTime}` : ''
      lines.push(`${acc.PackageName ?? '套餐'} ${fmt(accRemain)}${end}`)
    }
  }
  return { ok: true, remain, total, lines }
}

function fmt(n: number): string {
  return Math.round(n * 100) / 100 + ''
}

export default function activate(orca: OrcaWorkerApi): void {
  const show = (text: string, tooltip: string, tone: 'success' | 'danger' | 'warning' | 'neutral') =>
    orca.host
      // Orca 限制 tooltip 最多 256 字
      .call('statusBar.update', { id: 'balance', text, tooltip: tooltip.slice(0, 256), tone })
      .catch((e: Error) => orca.log(`状态栏更新失败: ${e.message}`))

  async function refresh(): Promise<void> {
    try {
      const apiBase = String((await orca.settings.get('apiBase')) || DEFAULT_API_BASE).replace(/\/$/, '')
      const token = await tokenFor(orca)
      if (!token) {
        await show('CB 未登录', '未找到 CodeBuddy 登录态：在 VS Code 的 CodeBuddy 扩展里登录，或在插件设置里粘贴 accessToken', 'neutral')
        return
      }
      let result = await fetchBalance(token, apiBase)
      if (!result.ok && result.status === 401) {
        await orca.secrets.delete(TOKEN_CACHE)
        const fresh = await tokenFor(orca)
        if (!fresh || fresh === token) {
          await show('CB 登录已过期', 'CodeBuddy 登录态失效：在 VS Code 里重新登录后点这里刷新', 'danger')
          return
        }
        result = await fetchBalance(fresh, apiBase)
      }
      if (!result.ok) {
        await show('CB 拉取失败', `计费接口返回 ${result.status}，点这里重试`, 'warning')
        return
      }
      const used = result.total > 0 ? Math.round((1 - result.remain / result.total) * 1000) / 10 : 0
      const head = `剩余 ${fmt(result.remain)}` + (result.total > 0 ? `（已用 ${used}%）` : '')
      await show(`⚡ ${fmt(result.remain)}`, [head, ...result.lines].join('\n'), result.remain > 0 ? 'success' : 'danger')
      orca.log(`已更新：剩余 ${fmt(result.remain)}`)
    } catch (e) {
      orca.log(`刷新失败: ${(e as Error).message}`)
      await show('CB 拉取失败', (e as Error).message, 'neutral')
    }
  }

  timerRef = setInterval(() => void refresh(), POLL_MS)
  orca.commands.register('codebuddy.refresh', () => refresh())
  void refresh()
}

/** 插件停用时停掉轮询，别让定时器拖着已废弃的 worker。 */
export function deactivate(): void {
  clearInterval(timerRef)
}
