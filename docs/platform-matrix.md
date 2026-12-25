# 平台能力矩阵

> 目标：用同一控制面与协议管理 macOS、Windows，Linux 预留扩展。  
> 旧实现来源：`ai-macos-bridge` 0.2.0、`ai-windows-bridge` 0.3.2。

## 1. 能力对照

| 能力 | macOS | Windows | Linux（预留） | 说明 |
|---|---|---|---|---|
| Agent 运行时 | bash + curl + base64 | PowerShell 5.1+ | bash + curl | 远端零 Node/AI 依赖 |
| 控制面注册 | 支持（含旧 base64 字段） | 支持（JSON 字段） | 支持（规划） | 统一 `platform`/`capabilities` |
| 任务轮询 | `format=shell` 文本 | JSON | `format=shell` | 协议保持双格式兼容 |
| 默认 Shell | `zsh -l` | `powershell.exe` | `bash -lc` | 平台适配器编译脚本 |
| 通用 shell 任务 | `shell` | `powershell` | `shell` | 统一 `POST /api/jobs` 或兼容路由 |
| AppleScript | `applescript`（`osascript`） | — | — | 仅 macOS |
| 截图 | `screencapture` | System.Drawing 截屏 | 依赖 `grim`/`scrot`（规划） | 回传控制面 screenshots |
| 环境预检 preflight | `sw_vers`、Xcode、GUI 会话、TCC 提示、CPU/内存/磁盘 | Windows/PowerShell/winget/git/node/VS Build Tools | 规划 | 平台适配器各自实现 |
| 连通性 test | 支持 | 支持 | 支持 | 轻量身份/目录/工具检查 |
| 安装常驻 Agent | LaunchAgent 安装脚本（`/run_install_agent.sh`） | 一期：前台 PowerShell 窗口 + 可选启动项（待确认） | systemd user unit（规划） | macOS 可开机自启；Windows 提供明确安装选项 |
| 构建环境安装 | 以检测提示为主 | `install-env`（winget/VS Build Tools，`install_windows_build_env.ps1`） | 规划 | Windows 能力从旧仓库迁入 |
| 最新产物安装 | 仅 fetch 取回；installer 待定 | `install-artifact`（msiexec/EXE 静默安装策略） | 规划 | 保留 Windows 旧逻辑 |
| 远端文件取回 | `fetch-artifact`（curl 上传） | `fetch-artifact`（Invoke-WebRequest/curl 上传） | 支持 | 统一 `aibridge get` |
| 本机文件下发 | `put-artifact`（curl 下载 + sha256） | `put-artifact`（Invoke-WebRequest + Get-FileHash） | 支持 | 新增统一 `aibridge put` |
| 控制面 → 远端消息 | 支持（从旧 Windows `/api/message` 迁入） | 支持 | 支持 | 控制台/CLI `message` |
| 双向日志 | 支持 `/api/log` + job log | 支持 | 支持 | 保留旧字段 |
| SSH 反向隧道 | 支持 `lib/tunnel.mjs` + `--tunnel` | 支持（需启用 OpenSSH Server） | 支持 | Windows 提供 bootstrap 脚本 |
| OpenSSH bootstrap | 系统自带 sshd（远程登录） | `bootstrap_windows_ssh.ps1`（管理员） | 视发行版 | 可选，不默认开启 |
| SSH 连通性诊断 | 通用化 | 旧 `/api/test-ssh` 迁入 | 通用化 | 依赖控制端 ssh 客户端 |
| GUI 自动化前置 | 需用户完成屏幕录制/辅助功能授权 | PowerShell 可执行窗口/桌面自动化脚本（需要交互桌面） | 视桌面环境 | 不绕过系统权限 |
| 启动方式 | LaunchAgent（Aqua 会话） | 前台 PowerShell 窗口 / 可选计划任务 | systemd user | 日志位置统一说明 |
| 代理/隧道参数 | ssh `-i`/`-p`/`-o`/`-R` | 同左 | 同左 | 共用 lib/tunnel.mjs |

## 2. 能力（capabilities）清单

Agent 注册时上报的 `capabilities` 建议取值：

- `shell`：可执行默认 shell 脚本（macOS zsh / Linux bash）
- `powershell`：可执行 PowerShell 脚本（Windows）
- `applescript`：可执行 AppleScript（仅 macOS）
- `screenshot`：可截屏并上传
- `preflight`：可运行环境预检
- `test`：可运行连通性/身份测试
- `install-env`：可安装构建环境（Windows 首期）
- `install-artifact`：可安装控制面最新 artifact（Windows 首期）
- `fetch-artifact` / `put-artifact`：可取回/下发文件
- `gui`：存在可用图形会话（截图/AppleScript 才可靠）
- `tunnel`：已配置/可使用 SSH 反向隧道（控制面侧属性，可选）

## 3. 平台适配器接口约定

所有平台适配器实现以下接口（Node ESM）：

```text
platform: 'darwin' | 'win32' | 'linux'
label: string
capabilities: string[]
normalizeRegister(payload): AgentRegistration
buildAgentScript({ baseUrl, token, labels? }): string
buildInstallScript({ baseUrl, token, labels? }): string | null
buildJob(kind, params, ctx): { title, script, timeoutMs }
buildScreenshotScript(ctx): { title, script, timeoutMs }
buildPreflightScript(ctx): { title, script, timeoutMs }
buildTestScript(ctx): { title, script, timeoutMs }
buildFetchScript(...), buildPutScript(...)  // 按能力实现
```

约定：

- `ctx` 含 `jobId`、`baseUrl`、`token`、`agent`、`workDir` 等，由服务端注入，但最终脚本自包含（Agent 执行时不依赖控制面可用）。
- 平台适配器不得把 token 写入控制面日志；脚本中的 token 只在传输中/远端临时文件存在。
- 脚本模板统一用占位符 + 安全转义（shell 单引号 / PowerShell 单引号 / base64），并有单元测试断言转义。

## 4. 现状来源映射

| 旧仓库能力 | 迁移目标 |
|---|---|
| `ai-macos-bridge/agent/macbridge-agent.sh` | `agent/macos/agent.sh`（统一注册字段 + capabilities + labels） |
| `ai-macos-bridge/installAgentScript` | `agent/macos/install-launchagent.sh`（新名称/新 LaunchAgent label，文档提示卸载旧 Agent） |
| `ai-macos-bridge/lib/tunnel.mjs` | `lib/tunnel.mjs`（保留并通用化） |
| `ai-macos-bridge/server.mjs` macOS 任务/路由 | `lib/platforms/macos.mjs` + `lib/http/*` |
| `ai-windows-bridge/server.mjs` Windows Agent 生成器 | `agent/windows/agent.ps1` + `lib/platforms/windows.mjs` |
| `ai-windows-bridge/scripts/bootstrap_windows_ssh.ps1` | `agent/windows/bootstrap-openssh.ps1`（路由 `/run_bootstrap.ps1` 保留） |
| `ai-windows-bridge/scripts/install_windows_build_env.ps1` | `agent/windows/install-build-env.ps1`（路由 `/run_install_env.ps1` 保留） |
| `ai-windows-bridge/server.mjs` 截图/PowerShell/install-* 脚本构造 | `lib/platforms/windows.mjs` 对应 job builder |
| `ai-windows-bridge/server.mjs` `/api/message`、`/api/test-ssh`、`/api/pair` | `lib/http/api.mjs`，保持路由兼容 |
| 两个旧仓库的 Web 控制台 | `web/` 平台感知控制台，路径 `/`、`/console` 保留 |
| 两个旧仓库 CLI | `bin/aibridge.mjs` + `bin/macbridge.mjs` / `bin/winbridge.mjs` 兼容 shim |
