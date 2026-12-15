# CodeBuddy Usage (Unofficial)

非官方插件，与 CodeBuddy、腾讯云及其关联方无任何关联或授权。它使用你显式保存的 Token 调用 CodeBuddy 官方站点的用量接口，在 Orca 状态栏显示剩余积分（每 30 分钟自动刷新），点击状态栏项或运行 **刷新 CodeBuddy 剩余积分** 可立即刷新。

## 安装

需要 Orca `>=1.4.248`。插件运行代码并申请 `settings:own`、`secrets:own`，安装时需按提示用指纹批准：

```sh
# 安装最新版本标签（当前为 v0.2.0）
orca plugin install slowlyo/orca-plugin-codebuddy-usage

# 首次会提示 approval_required，带上输出里的指纹重跑
orca plugin install slowlyo/orca-plugin-codebuddy-usage --approve ap1-xxxxxxxx
```

也可在 **Settings → Plugins → Add plugin → From a Git URL…** 填入 `https://github.com/slowlyo/orca-plugin-codebuddy-usage` 后批准安装。

## 配置 Token

Token（JWT）只保存在 Orca 插件自己的加密 secrets 中，键名为 `codebuddy.token`，不保存在设置里。复制 Token 到剪贴板后，在命令面板运行：

| 命令 | 作用 |
| --- | --- |
| **保存 CodeBuddy Token（从剪贴板）** (`codebuddy.saveToken`) | 校验剪贴板中的 JWT 并写入 `orca.secrets`，然后刷新。 |
| **清除 CodeBuddy Token** (`codebuddy.clearToken`) | 删除 `orca.secrets` 中的 Token。 |
| **从本机 CodeBuddy IDE 导入 Token（可选，macOS）** (`codebuddy.importLocal`) | 可选显式导入，见下方说明。 |

`apiBase` 设置只允许两个 HTTPS 源：国内站 `https://www.workbuddy.cn`（默认）与国际站 `https://www.workbuddy.ai`。状态栏显示 `CB 未登录`、`CB 登录已过期`、`CB 站点无效` 或 `CB 拉取失败` 时，检查 Token、站点设置与网络，并用 `orca plugin logs slowlyo.codebuddy-usage` 查看详情。

## 端点与凭据处理

- **唯一网络请求**：向所选站点 POST `https://www.workbuddy.cn/billing/meter/get-user-resource` 或 `https://www.workbuddy.ai/billing/meter/get-user-resource`，在请求头携带 `Authorization: Bearer <token>`。发送前会校验 HTTPS 协议、主机、端口和路径，不接受其他地址；插件无遥测或其他网络请求。
- **启动行为**：插件启动和刷新只读取 Orca secrets 与设置，不自动读取 macOS Keychain 或 `state.vscdb`，日志不输出 Token 明文。
- **可选本机导入**：只有显式运行 `codebuddy.importLocal` 时才在 macOS 上扫描受支持 IDE 的 `state.vscdb`（`Code`、`Code - Insiders`、`CodeBuddy`、`CodeBuddy CN`、`Trae`、`Trae CN`、`Cursor`、`Kiro`、`Qoder`），用 `sqlite3` 只查询 `secret://{"extensionId":"tencent-cloud.coding-copilot","key":...}` 下 CodeBuddy 扩展的精确键名（不使用 `%new.accessToken%` 通配符）；仅在查到记录时才通过 `security` 读取对应 IDE 的 Safe Storage 密钥解密，可能弹出钥匙串授权框，解出的有效 Token 写入 `orca.secrets`。

> 本插件调用的是 CodeBuddy 网页端用量接口而非公开 API，接口或 Token 格式可能随官方更新变化。

## 许可证

[MIT](./LICENSE)
