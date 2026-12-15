# CodeBuddy Usage

在 Orca 状态栏显示 CodeBuddy 剩余积分的插件。

插件会读取本机 VS Code 系 IDE 中 CodeBuddy 扩展的登录态，调用 CodeBuddy 官网的用量接口，把剩余积分合计写到 Orca 状态栏，并每隔 30 分钟自动刷新。

## 功能

- 在 Orca 状态栏显示 CodeBuddy 剩余积分，默认每 30 分钟刷新一次，插件启动时立即刷新一次。
- 点击状态栏项，或在命令面板运行 **刷新 CodeBuddy 剩余积分**，可立即刷新。
- 自动从本机 IDE 的 `state.vscdb` 读取并解密 CodeBuddy 登录 token；读取失败时可在设置里手动粘贴 JWT。
- 支持国内站（默认）与国际站 API。
- 剩余积分为 0 时状态栏以危险色提示。

### 状态栏状态

| 显示 | 含义 |
| --- | --- |
| 仪表盘图标 + `CB --` | 插件初始文本，尚未完成首次刷新 |
| 数字（如 `1614.09`） | 剩余积分合计，保留两位小数；大于 0 用主题色，等于 0 用危险色 |
| `CB 未登录` | 没有手动 token，缓存不可用，且未在本机 IDE 中找到有效登录态 |
| `CB 登录已过期` | cached/本地 token 请求返回 401，且重新读取后仍不可用 |
| `CB 拉取失败` | 请求失败、非 2xx 响应或发生异常，详情见插件日志 |

## 环境要求

- Orca `>= 1.4.248`（见 `orca-plugin.json` 的 `engines.orca`）。
- 自动读取登录态仅支持 macOS：插件通过 `sqlite3` 读取 `~/Library/Application Support/<IDE>/User/globalStorage/state.vscdb`，通过 `security` 从系统钥匙串取出 Safe Storage 密钥解密 token。
- 本机至少有一个已登录 CodeBuddy 扩展的受支持 IDE：`Code`、`Code - Insiders`、`CodeBuddy`、`CodeBuddy CN`、`Trae`、`Trae CN`、`Cursor`、`Kiro`、`Qoder`。
- 非 macOS 或不想自动读取时，可在插件设置中手动填写 `Access Token`（代码层面手动 token 不依赖 macOS，但自动读取仅在 macOS 生效）。
- 需要能访问对应 API 站点：国内站 `https://www.workbuddy.cn`，国际站 `https://www.workbuddy.ai`。

## 安装

插件执行级别为 `trusted-worker`，会以当前用户权限在独立的 Node.js 进程中运行代码，并申请 `settings:own`、`secrets:own` 能力。Orca 会要求显式批准；批准内容包括运行代码、读写插件自己的设置、读写插件自己的加密 secrets。批准指纹与插件、版本、文件和权限绑定，文件或权限变化后需要重新批准。

首次通过 CLI 安装时，Orca 会返回 `approval_required`（退出码 3）并打印指纹及完整批准命令。`--approve` 需要带上该指纹（形如 `ap1-...`），不是裸参数。

### 从 GitHub 仓库安装

命令行（`orca plugin install slowlyo/orca-plugin-codebuddy-usage`）：

```sh
# 安装最新版本标签（没有版本标签时回退到默认分支），首次会输出需要批准的指纹
orca plugin install slowlyo/orca-plugin-codebuddy-usage

# 指定版本
orca plugin install slowlyo/orca-plugin-codebuddy-usage@v0.1.4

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
3. 填入仓库地址 `https://github.com/slowlyo/orca-plugin-codebuddy-usage`，或带标签的地址 `https://github.com/slowlyo/orca-plugin-codebuddy-usage#v0.1.4`。只填仓库地址时，Orca 会选择最新版本标签（当前为 `v0.1.4`），没有版本标签时回退到默认分支。
4. 选择 **Continue**，确认解析出的版本和 commit，再选择 **Install** 并批准访问提示。
5. 在 **Installed** 中确认 **CodeBuddy Usage** 的开关已打开。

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

界面中则在 **Settings → Plugins** 的目录卡片里搜索并打开 **CodeBuddy Usage**，核对发布者和权限后选择 **Install**。要添加自定义目录，打开 **Settings → Plugins**，点击 **Add plugin** 旁边的 **⋯ → Catalog sources…**，填入目录仓库的 Git URL 和 ref（通常为 `main`），添加到 **Sources** 后刷新目录即可筛选和安装。命令行对应 `orca plugin catalog add <owner/repo|git-url> --ref main`（同样需要 `--approve <fingerprint>`）。

### 启用、更新与卸载

- 启用/停用：**Settings → Plugins → Installed** 中打开或关闭 **CodeBuddy Usage** 的开关。命令行可用 `orca plugin enable slowlyo.codebuddy-usage`；停用的代码类插件重新启用时同样需要 `--approve <fingerprint>`。
- 更新：**Settings → Plugins → Updates**，或执行 `orca plugin update slowlyo.codebuddy-usage`。Git 安装若使用版本标签，会更新到最新标签；若请求了更多权限，会先要求重新批准。界面里的 **Update plugins automatically** 默认开启，可关闭以逐个审查更新。
- 卸载：**Installed → 插件卡片的 ⋯ → Remove…**，或执行 `orca plugin uninstall slowlyo.codebuddy-usage`（无需批准）。

## 配置

在 **Settings → Plugins** 中打开 **CodeBuddy Usage**，插件有两个设置项（由 `contributes.settings` 声明，保存在插件自己的设置中）：

| 设置项 | 键名 | 类型 | 说明 |
| --- | --- | --- | --- |
| Access Token | `accessToken` | string | 可选。自动读取失败时手动粘贴的 JWT。只要填写非空值就优先于缓存和自动读取。 |
| API 站点 | `apiBase` | string | 可选。默认 `https://www.workbuddy.cn`；国际站填 `https://www.workbuddy.ai`。末尾的 `/` 会被去掉。 |

### 凭据读取与缓存

token 按以下顺序获取：

1. 设置项 `accessToken` 非空时直接使用。
2. 插件自己的加密 secrets 中的缓存 `codebuddy.token`，若 JWT 过期时间距今超过 24 小时（或无法解析过期时间）则使用缓存。
3. 扫描上面列出的 IDE 目录，按 `state.vscdb` 最近修改时间排序，通过 `sqlite3` 执行查询读取键名包含 `new.accessToken` 的行，再用系统钥匙串中 `<IDE> Safe Storage` / `<IDE> Key` 的 Safe Storage 密钥解密 `v10` 密文，解出 `accessToken` / `access_token` JWT。找到有效 token 后写入加密 secrets 缓存 `codebuddy.token`。

首次自动读取时 macOS 可能弹出钥匙串授权框，需要允许插件使用的 `security` 命令访问对应 IDE 的 Safe Storage 条目。请求返回 401 时插件会删除 `codebuddy.token` 缓存并重新读取一次；若仍相同或读不到新 token，状态栏显示 `CB 登录已过期`。

插件只会把 token 作为 `Authorization: Bearer <token>` 发送到所配置的 API 站点（`<apiBase>/billing/meter/get-user-resource`），不向其他地址发送凭据。

## 验证是否生效

1. 启用插件后观察 Orca 状态栏：应出现仪表盘图标和 `CB --`，随后变为剩余积分数值或上述状态文案。
2. 点击状态栏项可立即刷新；也可以在命令面板运行 **刷新 CodeBuddy 剩余积分**。
3. 用 CLI 检查插件状态：

   ```sh
   orca plugin list
   # 应包含：slowlyo.codebuddy-usage 0.1.4  running  trusted-worker
   ```

4. 查看插件日志（会输出 token 来源、刷新结果或错误）：

   ```sh
   orca plugin logs slowlyo.codebuddy-usage
   # 例如：info 已更新：剩余 1614.09
   #       info CodeBuddy token 来自 CodeBuddy
   ```

常见问题：

- **显示 `CB 未登录`**：确认本机受支持的 IDE 里已登录 CodeBuddy 扩展，或手动填写 `Access Token`；确认已允许钥匙串访问；确认运行 Orca 的系统用户与 IDE 是同一个用户。非 macOS 无法自动读取，请手动填写 token。
- **显示 `CB 登录已过期`**：在 CodeBuddy 扩展中重新登录，或在设置中粘贴新的 JWT，然后点击状态栏刷新。
- **显示 `CB 拉取失败`**：检查网络和 `API 站点` 是否选对（国内站 `https://www.workbuddy.cn`，国际站 `https://www.workbuddy.ai`），并查看 `orca plugin logs slowlyo.codebuddy-usage` 里的具体错误。
- **一直是 `CB --`**：确认插件已批准并启用、Orca 版本不低于 `1.4.248`，以及插件系统已开启；可尝试 `orca plugin restart slowlyo.codebuddy-usage` 后查看日志。

## 开发

仓库没有 `package.json`、第三方依赖、构建步骤或测试套件。Orca 会直接转译并加载 TypeScript worker（`src/worker.ts`），修改源码后不需要手动构建。

目录结构：

```text
orca-plugin.json    插件清单（v2 格式），声明入口、状态栏项、命令、设置和权限
src/worker.ts       worker 源码：读取 token、请求用量接口、更新状态栏
tsconfig.json       继承 .orca/types/tsconfig.json，仅用于类型检查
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

界面中等价的开发方式是在 **Settings → Plugins → ⋯ → Development folders…** 中添加本目录；开发目录会覆盖同 key 的已安装插件，并在文件变化时自动重载。发布新版本时同步更新 `orca-plugin.json` 的 `version`，提交后打对应的 `vX.Y.Z` 标签（当前最新为 `v0.1.4`），这样 `orca plugin install slowlyo/orca-plugin-codebuddy-usage` 会默认安装最新标签。

## 许可证

[MIT](./LICENSE)
