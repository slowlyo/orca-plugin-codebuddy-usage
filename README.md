# CodeBuddy Usage (Unofficial)

> **非官方 / Unofficial：** 本插件由社区维护，与 CodeBuddy、腾讯云及其关联方没有任何关联，也未获得其认可或授权。“CodeBuddy”仅用于说明插件兼容的产品。

在 Orca 状态栏显示 CodeBuddy 剩余积分的非官方插件。

插件通过用户显式保存的 CodeBuddy Token，调用 CodeBuddy 官方站点的用量接口，把剩余积分合计写到 Orca 状态栏，并每隔 30 分钟自动刷新。插件不会在启动时自动读取其他 IDE 的钥匙串或数据库。

## 功能

- 在 Orca 状态栏显示 CodeBuddy 剩余积分，默认每 30 分钟刷新一次，插件启动时立即刷新一次。
- 点击状态栏项，或在命令面板运行 **刷新 CodeBuddy 剩余积分**，可立即刷新。
- Token 保存在 Orca 插件自己的加密 secrets 中，不再保存在明文设置里；通过命令保存或清除 Token。
- 可选的显式导入命令：在 macOS 上由用户主动触发，才读取本机 CodeBuddy 扩展登录态；默认不执行。
- API 站点只允许官方 HTTPS 源：国内站 `https://www.workbuddy.cn`（默认）与国际站 `https://www.workbuddy.ai`。
- 剩余积分为 0 时状态栏以危险色提示。

### 状态栏状态

| 显示 | 含义 |
| --- | --- |
| 仪表盘图标 + `CB --` | 插件初始文本，尚未完成首次刷新 |
| 数字（如 `1614.09`） | 剩余积分合计，保留两位小数；大于 0 用主题色，等于 0 用危险色 |
| `CB 未登录` | `orca.secrets` 中没有保存 Token |
| `CB 登录已过期` | 保存的 Token 请求返回 HTTP 401，需要重新获取并保存 Token |
| `CB 站点无效` | `apiBase` 不在允许的 HTTPS 站点列表内，插件拒绝发送 Token |
| `CB 拉取失败` | 请求失败、非 2xx 响应或发生异常，详情见插件日志 |

## 隐私与凭据处理

- **Token 存储**：Token 只保存在 Orca 为该插件管理的加密 secrets 文件中（能力 `secrets:own`），键名为 `codebuddy.token`。`orca-plugin.json` 不再声明明文 Token 设置。
- **Token 发送范围**：只有请求被允许的 API 站点时才会发送 `Authorization: Bearer <token>`。目标地址固定为：
  - 国内站（默认）：`https://www.workbuddy.cn/billing/meter/get-user-resource`
  - 国际站：`https://www.workbuddy.ai/billing/meter/get-user-resource`
- **站点校验**：`apiBase` 在清单中是枚举设置，仅允许上面两个 HTTPS 源；插件在发请求前还会校验协议、主机、端口和路径，不接受明文 HTTP、其他主机、内嵌凭据、非默认端口或子路径。
- **不会自动读取本机 IDE 数据**：插件启动和定时刷新只读取 Orca secrets 与当前设置，不会读取 macOS Keychain 或任何 `state.vscdb`。
- **可选的本机导入**：只有用户显式运行 **从本机 CodeBuddy IDE 导入 Token（可选，macOS）** 命令时，插件才会：
  1. 扫描受支持 IDE 的 `~/Library/Application Support/<IDE>/User/globalStorage/state.vscdb`（受支持列表：`Code`、`Code - Insiders`、`CodeBuddy`、`CodeBuddy CN`、`Trae`、`Trae CN`、`Cursor`、`Kiro`、`Qoder`）。
  2. 用 `sqlite3` 只查询 `secret://{"extensionId":"tencent-cloud.coding-copilot","key":...}` 这一 CodeBuddy 扩展精确键前缀下的已知完整键名，不使用 `%new.accessToken%` 通配符。
  3. 只有在查到 CodeBuddy 精确键记录时，才通过 `security find-generic-password` 读取对应 IDE 的 Safe Storage 密钥来解密该条密文，并可能触发 macOS 钥匙串授权框。
  4. 把解出的有效 Token 写入 Orca secrets 的 `codebuddy.token`，之后不再访问本机 IDE 数据。
- **不记录敏感内容**：插件日志只记录刷新结果、Token 来源（如 `orca.secrets`、`CodeBuddy`）和错误状态，不输出 Token 明文。
- 插件不发送遥测、分析数据或上述以外的网络请求。

> 安全提示：本插件调用的是 CodeBuddy 网页端使用的用量接口，不是公开 API；该接口或 Token 格式可能随 CodeBuddy 更新而变化。请只在你信任的环境中使用，并自行评估账号风险。

## 环境要求

- Orca `>=1.4.248`（见 `orca-plugin.json` 的 `engines.orca`）。
- 需要能访问所选 API 站点：国内站 `https://www.workbuddy.cn`，国际站 `https://www.workbuddy.ai`。
- 需要一个 CodeBuddy Token（JWT）用于显式保存到 Orca secrets。保存 Token 本身不依赖 macOS；可选的本机 IDE 导入仅支持 macOS。
- 从剪贴板读取 Token 需要系统剪贴板工具：macOS 使用 `pbpaste`，Windows 使用 PowerShell `Get-Clipboard`，Linux 使用 `wl-paste`、`xclip` 或 `xsel` 之一。

## 安装

插件执行级别为 `trusted-worker`，会以当前用户权限在独立的 Node.js 进程中运行代码，并申请 `settings:own`、`secrets:own` 能力。Orca 会要求显式批准；批准内容包括运行代码、读写插件自己的设置、读写插件自己的加密 secrets。批准指纹与插件、版本、文件和权限绑定，文件或权限变化后需要重新批准。

首次通过 CLI 安装时，Orca 会返回 `approval_required`（退出码 3）并打印指纹及完整批准命令。`--approve` 需要带上该指纹（形如 `ap1-...`），不是裸参数。

### 从 GitHub 仓库安装

命令行（`orca plugin install slowlyo/orca-plugin-codebuddy-usage`）：

```sh
# 安装最新版本标签（没有版本标签时回退到默认分支），首次会输出需要批准的指纹
orca plugin install slowlyo/orca-plugin-codebuddy-usage

# 指定版本
orca plugin install slowlyo/orca-plugin-codebuddy-usage@v0.2.0

# 带上首次输出里的指纹重跑，完成安装并启用
orca plugin install slowlyo/orca-plugin-codebuddy-usage --approve ap1-xxxxxxxx
```

也可以在完整 Git URL 上安装：

```sh
orca plugin install https://github.com/slowlyo/orca-plugin-codebuddy-usage.git --approve ap1-xxxxxxxx
```

在 Orca 界面中安装：

1. 打开 **Settings → Plugins**；如果插件系统关闭，先选择 **Turn on plugins**。
2. 选择 **Add plugin → From a Git URL…**。
3. 填入仓库地址 `https://github.com/slowlyo/orca-plugin-codebuddy-usage`，或带标签的地址 `https://github.com/slowlyo/orca-plugin-codebuddy-usage#v0.2.0`。只填仓库地址时，Orca 会选择最新版本标签（当前为 `v0.2.0`），没有版本标签时回退到默认分支。
4. 选择 **Continue**，确认解析出的版本和 commit，再选择 **Install** 并批准访问提示。
5. 在 **Installed** 中确认 **CodeBuddy Usage (Unofficial)** 的开关已打开。

Git 安装由 Orca 主机的 Git 凭据负责拉取（如 credential helper、`gh auth setup-git`、osxkeychain 或 SSH agent），命令不会交互式询问密码。

### 从本地文件夹安装

命令行（下面是本机路径示例）：

```sh
# 首次会输出 approval_required 和指纹
orca plugin install /path/to/orca-plugin-codebuddy-usage

# 带上指纹安装
orca plugin install /path/to/orca-plugin-codebuddy-usage --approve ap1-xxxxxxxx
```

在 Orca 界面中安装：

1. 打开 **Settings → Plugins**，选择 **Add plugin → From a folder…**。
2. 填入包含 `orca-plugin.json` 的插件目录路径。
3. 选择 **Install** 并批准访问提示。

本地文件夹安装会复制目录内容，插件 key 为 `slowlyo.codebuddy-usage`（当前 manifest 声明了 `publisher: slowlyo`）。更新本地代码后可用 `orca plugin update slowlyo.codebuddy-usage` 重新复制，或改用下面的开发目录方式调试。

### 从插件目录 / 市场安装

Orca 的插件市场基于 Git 目录（catalog）：官方目录为 `stablyai/orca-plugins`，社区目录为 `stablyai/orca-community-plugins`。**本插件当前未列入官方或社区目录**，因此现在无法直接在目录卡片中一键安装；需要在以下任一条件满足后使用：

- 仓库被社区目录收录（公开仓库打上 `orca-plugin` GitHub topic，并用与 manifest `version` 一致的 `vX.Y.Z` 标签发布当前版本）；
- 或由维护者在自己的团队目录 `orca-catalog.json` 中列出。

收录后可这样安装：

```sh
# 从官方或社区目录安装（首次同样需要 --approve <fingerprint>）
orca plugin install slowlyo.codebuddy-usage --catalog official

# 从已添加的自定义目录安装
orca plugin install slowlyo.codebuddy-usage --catalog https://github.com/<owner>/<catalog-repo>.git
```

界面中则在 **Settings → Plugins** 的目录卡片里搜索并打开 **CodeBuddy Usage (Unofficial)**，核对发布者和权限后选择 **Install**。要添加自定义目录，打开 **Settings → Plugins**，点击 **Add plugin** 旁边的 **⋯ → Catalog sources…**，填入目录仓库的 Git URL 和 ref（通常为 `main`），添加到 **Sources** 后刷新目录即可筛选和安装。命令行对应 `orca plugin catalog add <owner/repo|git-url> --ref main`（同样需要 `--approve <fingerprint>`）。

### 启用、更新与卸载

- 启用/停用：**Settings → Plugins → Installed** 中打开或关闭 **CodeBuddy Usage (Unofficial)** 的开关。命令行可用 `orca plugin enable slowlyo.codebuddy-usage`；停用的代码类插件重新启用时同样需要 `--approve <fingerprint>`。
- 更新：**Settings → Plugins → Updates**，或执行 `orca plugin update slowlyo.codebuddy-usage`。Git 安装若使用版本标签，会更新到最新标签；若请求了更多权限，会先要求重新批准。界面里的 **Update plugins automatically** 默认开启，可关闭以逐个审查更新。
- 卸载：**Installed → 插件卡片的 ⋯ → Remove…**，或执行 `orca plugin uninstall slowlyo.codebuddy-usage`（无需批准）。

## 配置与命令

### 设置项

在 **Settings → Plugins** 中打开 **CodeBuddy Usage (Unofficial)**，插件只有一个设置项（由 `contributes.settings` 声明，保存在插件自己的设置中）：

| 设置项 | 键名 | 类型 | 说明 |
| --- | --- | --- | --- |
| API 站点 | `apiBase` | string（枚举） | 可选。默认 `https://www.workbuddy.cn`；国际站选 `https://www.workbuddy.ai`。仅允许这两个 HTTPS 源，设置为其他值会被拒绝且不会发送 Token。 |

> 旧版本的明文 `accessToken` 设置已移除。升级后请在 CodeBuddy 中获取 JWT，复制到剪贴板后运行 **保存 CodeBuddy Token（从剪贴板）** 命令。

### 命令

| 命令 | 标题 | 说明 |
| --- | --- | --- |
| `codebuddy.refresh` | 刷新 CodeBuddy 剩余积分 | 立即读取已保存 Token 并刷新状态栏。 |
| `codebuddy.saveToken` | 保存 CodeBuddy Token（从剪贴板） | 读取系统剪贴板中的 JWT（会去掉首尾空白、包裹引号和可选 `Bearer ` 前缀），校验格式后写入 Orca secrets 的 `codebuddy.token` 并刷新。命令也可接受字符串参数或 `{ "token": "..." }` 作为显式输入。 |
| `codebuddy.clearToken` | 清除 CodeBuddy Token | 删除 Orca secrets 中的 `codebuddy.token`，状态栏回到 `CB 未登录`。 |
| `codebuddy.importLocal` | 从本机 CodeBuddy IDE 导入 Token（可选，macOS） | 仅用户显式运行时，按上文“可选的本机导入”说明扫描并导入，然后写入 Orca secrets。非 macOS 上不执行任何扫描。 |

### Token 获取与刷新流程

1. 插件只从 Orca secrets 的 `codebuddy.token` 读取 Token。
2. 没有 Token 时状态栏显示 `CB 未登录`，不发起网络请求。
3. 有 Token 时 POST 到所选站点 `/billing/meter/get-user-resource`，请求头携带 `Authorization: Bearer <token>`。
4. 返回 HTTP 401 时显示 `CB 登录已过期`，不会删除用户保存的 Token；重新获取 Token 后运行保存命令或刷新即可。
5. 其他失败显示 `CB 拉取失败`，详情见 `orca plugin logs slowlyo.codebuddy-usage`。

## 验证是否生效

1. 启用插件后观察 Orca 状态栏：应出现仪表盘图标和 `CB --`，随后变为剩余积分数值或上述状态文案。
2. 点击状态栏项可立即刷新；也可以在命令面板运行 **刷新 CodeBuddy 剩余积分**。
3. 用 CLI 检查插件状态：

   ```sh
   orca plugin list
   # 应包含：slowlyo.codebuddy-usage 0.2.0  running  trusted-worker
   ```

4. 查看插件日志（会输出 Token 来源、刷新结果或错误）：

   ```sh
   orca plugin logs slowlyo.codebuddy-usage
   # 例如：info 已更新：剩余 1614.09
   #       info 已保存 CodeBuddy Token 到 orca.secrets
   ```

常见问题：

- **显示 `CB 未登录`**：先运行 **保存 CodeBuddy Token（从剪贴板）**，确保剪贴板里是有效的 CodeBuddy JWT；macOS 也可以显式运行 **从本机 CodeBuddy IDE 导入 Token（可选，macOS）** 并允许钥匙串授权。
- **显示 `CB 登录已过期`**：在 CodeBuddy 中重新登录获取新的 JWT，再运行保存 Token 命令或可选导入命令，然后刷新。
- **显示 `CB 站点无效`**：在设置中选择 `https://www.workbuddy.cn` 或 `https://www.workbuddy.ai`，不要填写其他地址、带路径的 URL 或 HTTP 地址。
- **显示 `CB 拉取失败`**：检查网络和 `API 站点` 是否选对（国内站 `https://www.workbuddy.cn`，国际站 `https://www.workbuddy.ai`），并查看 `orca plugin logs slowlyo.codebuddy-usage` 里的具体错误。
- **一直是 `CB --`**：确认插件已批准并启用、Orca 版本不低于 `1.4.248`，以及插件系统已开启；可尝试 `orca plugin restart slowlyo.codebuddy-usage` 后查看日志。

## 开发

仓库没有 `package.json`、第三方依赖、构建步骤或测试套件。Orca 会直接转译并加载 TypeScript worker（`src/worker.ts`），修改源码后不需要手动构建。

目录结构：

```text
orca-plugin.json    插件清单（v2 格式），声明入口、状态栏项、命令、设置和权限
src/worker.ts       worker 源码：管理 secrets 中的 Token、请求用量接口、更新状态栏
tsconfig.json       继承 .orca/types/tsconfig.json，仅用于类型检查
README.md           功能、隐私、安装与开发说明
LICENSE             MIT
```

`.orca/types/` 由 Orca 生成且被 `.orca/` 忽略，不出现在仓库中。需要编辑器类型提示或类型检查时先生成：

```sh
orca plugin types .
```

常用开发命令：

```sh
# 离线校验清单和文件，不会运行插件代码
orca plugin validate .

# 查看插件贡献点、申请的权限和内容哈希
orca plugin inspect .

# 校验并检查组件面板/自定义编辑器（本插件只有 worker，会提示没有可检查项）
orca plugin check .

# 加载开发目录（首次输出指纹，批准后重跑；会刷新 .orca/types）
orca plugin dev load .
orca plugin dev load . --approve ap1-xxxxxxxx

# 监听日志、自动重载，直到 Ctrl-C
orca plugin dev watch .

# 跟随插件日志
orca plugin logs slowlyo.codebuddy-usage

# 重启 worker
orca plugin restart slowlyo.codebuddy-usage

# 从开发目录列表移除
orca plugin dev unload .
```

界面中等价的开发方式是在 **Settings → Plugins → ⋯ → Development folders…** 中添加本目录；开发目录会覆盖同 key 的已安装插件，并在文件变化时自动重载。发布新版本时同步更新 `orca-plugin.json` 的 `version`，提交后打对应的 `vX.Y.Z` 标签（当前最新为 `v0.1.4`，本版本发布需打 `v0.2.0` 标签），这样 `orca plugin install slowlyo/orca-plugin-codebuddy-usage` 会默认安装最新标签。

## 许可证

[MIT](./LICENSE)
