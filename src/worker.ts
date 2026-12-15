// 通过显式保存在 Orca secrets 里的 CodeBuddy Token 调用用量接口，把剩余积分写到 Orca 状态栏。
import { execFileSync } from 'node:child_process'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'
const DEFAULT_API_BASE = 'https://www.workbuddy.cn'
const ALLOWED_API_BASES = new Map<string, string>([
  ['https://www.workbuddy.cn', 'https://www.workbuddy.cn'],
  ['https://www.workbuddy.ai', 'https://www.workbuddy.ai'],
])
const PRODUCTS = ['Code', 'Code - Insiders', 'CodeBuddy', 'CodeBuddy CN', 'Trae', 'Trae CN', 'Cursor', 'Kiro', 'Qoder']
// 只查询 CodeBuddy 扩展自己的精确键，不再用 '%new.accessToken%' 匹配其他扩展的密钥
const CODEBUDDY_SECRET_KEYS = [
  'secret://{"extensionId":"tencent-cloud.coding-copilot","key":"Tencent-Cloud.coding-copilot.new.accessToken"}',
  'secret://{"extensionId":"tencent-cloud.coding-copilot","key":"planning-genie.new.accessToken"}',
  'secret://{"extensionId":"tencent-cloud.coding-copilot","key":"Tencent-Cloud.coding-copilot.new.accessTokencn"}',
]
const SECRET_SQL = `select value from ItemTable where key in (${CODEBUDDY_SECRET_KEYS.map((key) => `'${key.replace(/'/g, "''")}'`).join(', ')}) order by rowid`
const PACKAGE_CODES = [
  'TCACA_code_008_cfWoLwvjU4',
  'TCACA_code_009_0XmEQc2xOf',
  'TCACA_code_038_OhvqZtiPKr',
  'TCACA_code_007_nzdH5h4Nl0',
  'TCACA_code_028_NtpWi0jzXs',
  'TCACA_code_029_6wCGEWquYy',
  'TCACA_code_030_BjSt89qTvr',
]
const TOKEN_KEY = 'codebuddy.token'
const POLL_MS = 30 * 60 * 1000

// 轮询定时器，deactivate 时清掉
let timerRef: ReturnType<typeof setInterval> | undefined

type Host = { product: string; dbPath: string }
type ImportedToken = { product: string; token: string }
type Account = {
  PackageName?: string
  CycleEndTime?: string
  CycleCapacityRemainPrecise?: string | number
  CycleCapacitySizePrecise?: string | number
  CapacityRemainPrecise?: string | number
  CapacitySizePrecise?: string | number
}

/** 把设置里的 API 站点归一化为允许列表中的 HTTPS 源；未设置时用默认值，非法值返回 null。 */
function normalizeApiBase(raw: unknown): string | null {
  const value = String(raw ?? '').trim()
  if (!value) return DEFAULT_API_BASE
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  // 只允许纯 HTTPS 源，拒绝内嵌凭据、非默认端口和子路径，避免把 Token 发到意外地址
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    return null
  }
  const origin = `${url.protocol}//${url.hostname}`.toLowerCase()
  return ALLOWED_API_BASES.get(origin) ?? null
}

/** macOS 下各 IDE 的 state.vscdb，按最近写入排序；仅在用户显式运行导入命令时调用。 */
function hosts(): Host[] {
  if (process.platform !== 'darwin') return []
  const base = join(homedir(), 'Library/Application Support')
  return PRODUCTS.map((product) => ({ product, dbPath: join(base, product, 'User/globalStorage/state.vscdb') }))
    .filter((h) => existsSync(h.dbPath))
    .sort((a, b) => statSync(b.dbPath).mtimeMs - statSync(a.dbPath).mtimeMs)
}

/** 取出该 IDE 里 CodeBuddy 扩展精确键对应的密文行。 */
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

/** 读取该 IDE 的 Safe Storage 密钥并尝试解出 CodeBuddy Token；仅在显式导入时调用。 */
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
  for (const row of [...rows].reverse()) {
    const plain = decrypt(row, password)
    const token = plain?.match(/"(?:accessToken|access_token)":"([^"]+)"/)?.[1]
    if (token) return token
  }
  return undefined
}

/** 判断字符串是否像三段式 JWT。 */
function looksLikeJwt(token: string): boolean {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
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

/** 从命令参数或系统剪贴板取出用户显式提供的 Token；仅在保存命令里调用。 */
function readProvidedToken(args: unknown): string | null {
  if (typeof args === 'string') return args
  if (args && typeof args === 'object' && 'token' in args) {
    const value = (args as { token?: unknown }).token
    if (typeof value === 'string') return value
  }
  try {
    if (process.platform === 'darwin') {
      return execFileSync('pbpaste', [], { encoding: 'utf8', timeout: 10_000 })
    }
    if (process.platform === 'win32') {
      return execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], {
        encoding: 'utf8',
        timeout: 10_000,
      })
    }
    for (const [cmd, commandArgs] of [
      ['wl-paste', ['--no-newline']],
      ['xclip', ['-o', '-selection', 'clipboard']],
      ['xsel', ['--clipboard', '--output']],
    ] as const) {
      try {
        return execFileSync(cmd, [...commandArgs], { encoding: 'utf8', timeout: 10_000 })
      } catch {
        // 当前桌面环境没有这个剪贴板工具，继续尝试下一个
      }
    }
  } catch {
    // 剪贴板读取失败时按未提供 Token 处理
  }
  return null
}

/** 清理粘贴内容，去掉首尾空白、包裹引号和可选的 Bearer 前缀。 */
function cleanToken(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim()
}

/** 仅在用户显式运行导入命令时，从本机 IDE 的 CodeBuddy 扩展密钥中读取有效 Token。 */
function importLocalToken(): ImportedToken | null {
  for (const host of hosts()) {
    const rows = encryptedRows(host.dbPath)
    // 没有 CodeBuddy 精确键记录就不去访问该 IDE 的钥匙串
    if (rows.length === 0) continue
    const token = readLocalToken(host.product, rows)
    if (!token || !looksLikeJwt(token)) continue
    const exp = jwtExpiry(token)
    if (exp !== null && exp <= Date.now()) continue
    return { product: host.product, token }
  }
  return null
}

/** 只从 Orca 加密 secrets 读取显式保存的 Token；启动和刷新都不触碰本机 IDE 数据。 */
async function tokenFor(orca: OrcaWorkerApi): Promise<string | null> {
  const stored = (await orca.secrets.get(TOKEN_KEY))?.trim()
  return stored || null
}

type BalanceResult =
  | { ok: true; remain: number; total: number }
  | { ok: false; status: number }

/** 调用计费接口，返回剩余积分合计与各套餐明细；发送 Authorization 前再次校验 API 站点。 */
async function fetchBalance(token: string, apiBase: string): Promise<BalanceResult> {
  const base = normalizeApiBase(apiBase)
  if (!base) throw new Error('API 站点不在允许列表内')
  const res = await fetch(`${base}/billing/meter/get-user-resource`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/plain, */*',
      origin: base,
      referer: `${base}/profile/plans-usage`,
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
  for (const acc of accounts) {
    const accRemain = Number(acc.CycleCapacityRemainPrecise ?? acc.CapacityRemainPrecise ?? 0) || 0
    const accSize = Number(acc.CycleCapacitySizePrecise ?? acc.CapacitySizePrecise ?? 0) || 0
    remain += accRemain
    // 已用尽的套餐不占总量，否则分母虚高
    if (accRemain > 0) total += accSize
  }
  return { ok: true, remain, total }
}

function fmt(n: number): string {
  return Math.round(n * 100) / 100 + ''
}

export default function activate(orca: OrcaWorkerApi): void {
  // 不设 tooltip；正常值用 neutral 跟随主题，只有异常态才上色
  const show = (text: string, tone: 'neutral' | 'warning' | 'danger') =>
    orca.host
      .call('statusBar.update', { id: 'balance', text, tone })
      .catch((e: Error) => orca.log(`状态栏更新失败: ${e.message}`))

  /** 读取已保存 Token 并刷新状态栏；配置或 Token 缺失时不发送任何网络请求。 */
  async function refresh(): Promise<void> {
    try {
      const apiBase = normalizeApiBase(await orca.settings.get('apiBase'))
      if (!apiBase) {
        orca.log('API 站点不在允许列表内，已拒绝发送 Token')
        await show('CB 站点无效', 'warning')
        return
      }
      const token = await tokenFor(orca)
      if (!token) {
        await show('CB 未登录', 'neutral')
        return
      }
      const result = await fetchBalance(token, apiBase)
      if (!result.ok && result.status === 401) {
        orca.log('Token 已过期或无效（HTTP 401），请重新保存 CodeBuddy Token')
        await show('CB 登录已过期', 'danger')
        return
      }
      if (!result.ok) {
        await show('CB 拉取失败', 'warning')
        return
      }
      await show(fmt(result.remain), result.remain > 0 ? 'neutral' : 'danger')
      orca.log(`已更新：剩余 ${fmt(result.remain)}`)
    } catch (e) {
      orca.log(`刷新失败: ${(e as Error).message}`)
      await show('CB 拉取失败', 'warning')
    }
  }

  timerRef = setInterval(() => void refresh(), POLL_MS)
  orca.commands.register('codebuddy.refresh', () => refresh())
  orca.commands.register('codebuddy.saveToken', async (args) => {
    const raw = readProvidedToken(args)
    if (!raw) return '未读到 Token：请先把 CodeBuddy JWT 复制到剪贴板，再运行此命令。'
    const token = cleanToken(raw)
    if (!looksLikeJwt(token)) return '内容不是有效的 CodeBuddy JWT，未保存。'
    await orca.secrets.set(TOKEN_KEY, token)
    orca.log('已保存 CodeBuddy Token 到 orca.secrets')
    await refresh()
    return '已保存 CodeBuddy Token。'
  })
  orca.commands.register('codebuddy.clearToken', async () => {
    await orca.secrets.delete(TOKEN_KEY)
    orca.log('已清除 orca.secrets 中的 CodeBuddy Token')
    await show('CB 未登录', 'neutral')
    return '已清除 CodeBuddy Token。'
  })
  orca.commands.register('codebuddy.importLocal', async () => {
    const imported = importLocalToken()
    if (!imported) return '未在本机 IDE 中找到有效的 CodeBuddy 登录态。'
    await orca.secrets.set(TOKEN_KEY, imported.token)
    orca.log(`已从 ${imported.product} 导入 CodeBuddy Token 到 orca.secrets`)
    await refresh()
    return `已从 ${imported.product} 导入 CodeBuddy Token。`
  })
  void refresh()
}

/** 插件停用时停掉轮询，别让定时器拖着已废弃的 worker。 */
export function deactivate(): void {
  clearInterval(timerRef)
}
