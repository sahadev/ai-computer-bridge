# AI Computer Bridge 统一架构设计

> 状态：架构规划稿（对应新仓库 `sahadev/ai-computer-bridge`）。  
> 目标：把 `ai-macos-bridge` 与 `ai-windows-bridge` 的能力合并为一套跨平台、可扩展、多人多机使用的本机 AI 操作层。

## 1. 背景与现状

两个现有仓库的关系与差异：

| 项 | ai-macos-bridge | ai-windows-bridge |
|---|---|---|
| 版本 | 0.2.0 | 0.3.2 |
| 来源 | fork 自 ai-windows-bridge `b01e849` | 原始仓库 |
| 控制面 | Node.js ESM，单文件 `server.mjs` | Node.js ESM，单文件 `server.mjs` |
| 默认端口 | 47833 | 47832 |
| Agent | bash + curl 轮询，独立 `agent/macbridge-agent.sh` | PowerShell 轮询，脚本内嵌在 `server.mjs` |
| 原生执行 | zsh -l、AppleScript、`screencapture` | PowerShell、Windows 截图 |
| 安装/常驻 | LaunchAgent 安装脚本 | 临时 PowerShell 窗口；可初始化 OpenSSH / 构建环境 |
| 构建辅助 | preflight（Xcode、GUI 会话） | install-env、install-artifact、OpenSSH bootstrap |
| 跨网络 | SSH 反向隧道 `lib/tunnel.mjs` | 仅局域网 + 可选 SSH 引导 |
| 独有交互 | fetch、job --wait、cancel | message、pair、test-ssh、Windows 控制台页面 |

分叉后 macOS 仓库删除了 Windows Agent、PowerShell 接口、`install-env`、`install-artifact`、`/api/message`、`/api/test-ssh` 等能力；同时重写了 `server.mjs`，两边已经无法直接 git merge。统一仓库需要按能力重新组合，而不是简单合并文件。

## 2. 设计目标与非目标

### 2.1 目标

1. **一套控制面，多种执行节点**：macOS、Windows 先完整支持，Linux 预留扩展；未来可加更多平台适配器。
2. **多台 Agent 同时在线上线**：同一控制面可管理本机、局域网另一台 Mac、Windows 构建机、跨网络 MacinCloud 等多台机器；按平台、名称、标签、ID 选择目标。
3. **本机 AI 友好**：统一 CLI（`aibridge`）、HTTP API、Web 控制台，并提供 MCP 工具层。
4. **局域网优先、跨网络可选**：局域网直接轮询；跨网络沿用 SSH 反向隧道，不依赖免费公网隧道。
5. **Agent 零依赖**：远端不需要 Node.js / AI 运行时；macOS 只需系统自带 bash/curl/zsh，Windows 只需 PowerShell。
6. **能力可发现**：Agent 注册时上报平台、版本、架构、能力和标签，控制面按能力路由任务。
7. **安全默认开启**：6 位配对码 + 内部 token + 限流；跨公网默认只监听回环地址并走 SSH 隧道。
8. **向后兼容**：保留旧 CLI 名称、旧环境变量、旧 header、旧 API 路由和数据目录迁移路径。
9. **零第三方运行时依赖**：控制面使用 Node.js 标准库；保持 npm 安装即用。

### 2.2 非目标

- 不是分布式共享内存、远程进程迁移或分布式文件系统；CPU/内存分摊通过任务调度与文件传输实现。
- 不在远端 Agent 上运行 AI 模型或 Node.js。
- 不作为无加固的公网暴露控制面产品；公网场景使用 SSH 反向隧道或经 TLS 反向代理。
- 不尝试绕过 macOS TCC、Windows UAC 等系统权限；需要的 GUI/自动化授权仍由用户在远端桌面完成。

## 3. 总体架构

```text
┌────────────────────────────────────────────────────────────┐
│ AI 工具层                                                   │
│  OpenCode / Codex / Claude / Cursor                       │
│  ├─ CLI: aibridge                                           │
│  ├─ HTTP API                                                │
│  ├─ MCP server (stdio): aibridge mcp                        │
│  └─ Web Console                                             │
└──────────────────────────┬─────────────────────────────────┘
                           │ HTTP（token / cookie / 配对码）
┌──────────────────────────▼─────────────────────────────────┐
│ 控制面 control plane（Node.js 18+，本机 Mac/Linux/Windows） │
│  ├─ http/router          路由、静态控制台、API               │
│  ├─ auth                配对码、token、cookie、限流          │
│  ├─ agents              注册表、能力、标签、目标选择         │
│  ├─ jobs                队列、进度、取消、超时、结果         │
│  ├─ platforms           macOS / Windows / Linux 适配器       │
│  ├─ files               artifacts / screenshots / hash       │
│  ├─ tunnel              SSH 反向隧道守护与重连               │
│  ├─ state               JSON 状态、schema 迁移、原子写       │
│  └─ console             平台感知的 Web 控制台                │
└──────────────────────────┬─────────────────────────────────┘
                           ▲
                           │ ① 局域网直连：Agent 出站轮询控制面
                           │ ② 跨网络：SSH -R 把远端回环端口转发到控制面
        ┌──────────────────┴───────────────────┐
        │                                      │
┌───────▼────────┐                    ┌────────▼─────────┐
│ macOS Agent    │                    │ Windows Agent    │
│ bash + curl    │                    │ PowerShell       │
│ zsh -l         │                    │ powershell.exe   │
│ osascript      │                    │ System.Drawing   │
│ screencapture  │                    │ OpenSSH bootstrap│
│ LaunchAgent    │                    │ install-env/art  │
└────────────────┘                    └──────────────────┘
```

分层原则：

- **控制面不关心脚本细节**：平台适配器把 `job kind + params` 编译成目标平台可直接执行的脚本。
- **Agent 只做三件事**：轮询拿任务、在本地执行脚本、回传进度/结果/截屏/产物；不需要理解平台以外的东西。
- **传输层可替换**：Agent 侧只需要能访问 `BASE_URL`；局域网、SSH 隧道或未来的中继都只是改变 `BASE_URL` 的到达方式。
- **能力通过协议声明**，而不是通过仓库分支判断。

## 4. 核心领域模型

### 4.1 Agent

```json
{
  "id": "ray-macbook-air-ray-2a36d17",
  "platform": "darwin",
  "platformLabel": "macOS",
  "username": "ray",
  "computerName": "Alice's MacBook Air",
  "osVersion": "26.1",
  "arch": "arm64",
  "capabilities": ["shell", "applescript", "screenshot", "preflight", "test", "fetch-artifact", "put-artifact", "gui"],
  "labels": ["lan", "xcode", "worker"],
  "baseUrl": "http://192.168.1.23:47833",
  "transport": "lan",
  "status": "idle",
  "lastSeenAt": "2026-12-25T08:00:00.000Z",
  "queue": []
}
```

- `platform` 取值：`darwin` / `win32` / `linux`。
- `capabilities` 由平台适配器声明并由 Agent 注册上报；服务端据此校验任务类型。
- `labels` 供多机环境做语义选择（如 `worker`、`xcode`、`windows-build`）。
- `queue` 为按 Agent 隔离的任务队列；旧状态中的 `devices` 字段做迁移保留。

### 4.2 Job

```json
{
  "id": "job_...",
  "agentId": "...",
  "kind": "shell",
  "title": "构建 iOS Archive",
  "script": "/bin/zsh -l ...",
  "timeoutMs": 1800000,
  "status": "queued",
  "exitCode": null,
  "log": "",
  "createdAt": "...",
  "startedAt": null,
  "finishedAt": null,
  "artifacts": []
}
```

- `kind`：`shell`、`powershell`、`applescript`、`screenshot`、`preflight`、`test`、`install-env`、`install-artifact`、`fetch-artifact`、`put-artifact`。
- `status`：`queued` / `running` / `succeeded` / `failed` / `cancelled` / `timeout`。
- `script` 已由平台适配器编译为最终脚本；Agent 执行时不需要再分支判断平台。
- 兼容旧 Windows 字段 `commandId` 与旧 macOS shell 文本格式。

### 4.3 Artifact / Screenshot / Log / Message

- Artifact：`name`、`size`、`sha256`、`sourceAgentId`、`remotePath`、`createdAt`、`url`。
- Screenshot：独立目录，按平台命名；JPEG/PNG；记录 agent 与任务。
- Log：任务日志（流式快照 + 最终日志），统一限制大小（默认 200KB 每任务快照，保留最近 N 个日志）。
- Message：双向消息（控制面 ↔ 远端页面/用户），兼容 `/api/message`。

### 4.4 Pairing / Token

- 控制面启动生成 6 位 `pairingCode`（可用环境变量固定）和强随机 `pairingToken`。
- 浏览器输入配对码换取 HttpOnly 会话 cookie；CLI/API/Agent 使用内部 token。
- 认证字段统一为 `X-AIBridge-Token`，兼容旧 `X-MacBridge-Token`、`X-WinBridge-Token`、`Authorization: Bearer`、`?token=`。

## 5. 控制面模块设计

### 5.1 `lib/config.mjs`

- 统一环境变量前缀：`AIBRIDGE_*`；兼容读取旧 `MACBRIDGE_*` 与 `WINBRIDGE_*`（优先级：新变量 > 平台旧变量 > 默认值）。
- 端口默认：统一建议 `47833`（macOS 现有约定）；兼容旧 Windows `WINBRIDGE_PORT=47832` 仅作为环境变量兼容。端口冲突时启动报错并提示 `--port`。
- 数据目录默认：`~/.local/state/aibridge/`；启动时若发现旧目录 `~/.local/state/macbridge` 或 `~/.local/state/winbridge`，可选迁移/提示（不自动覆盖）。
- 解析启动参数：`--port`、`--host`、`--public-url`、`--tunnel`、`--ssh-port`、`--ssh-identity`、`--ssh-proxy`、`--ssh-option`、`--tunnel-retry`、`--data-dir`、`--state-dir`、`--artifacts-dir`、`--code`、`--token`、`--auth <token|none>`。
- 保留旧 CLI 环境变量兼容：`MACBRIDGE_*` / `WINBRIDGE_*`。

### 5.2 `lib/auth.mjs`

沿用并扩展现有实现：

- `shouldRequireTokenAuth`：支持 `AIBRIDGE_AUTH_DISABLED`、`AIBRIDGE_AUTH_REQUIRED`、`AIBRIDGE_AUTH=token|none` 及旧变量等价写法。
- `isSixDigitPairingCode`、`secureMatches`（timingSafeEqual）、失败次数限流与会话 cookie。
- 新增 `X-AIBridge-Token` 并兼容旧 header。
- 浏览器配对：`GET /?code=123456` 与 `POST /api/pair {code}` 都可用（Mac 现有流程 + Windows `/api/pair` 流程统一）。

### 5.3 `lib/state.mjs`

- JSON 状态文件：`<data-dir>/state/state.json`，带 `schemaVersion`。
- 原子写：临时文件 + rename；写入串行化，避免并发丢状态。
- Schema 迁移：`normalizeState` 处理缺失字段、旧 `devices`、旧 job 形状、数组长度裁剪（jobs ≤ 200、logs ≤ 80、messages ≤ 80）。
- 现有旧状态字段兼容：`agents`、`jobs`、`logs`、`messages`、`devices`。

### 5.4 `lib/agents.mjs`

- 注册、心跳（`lastSeenAt`）、默认 Agent 选择、按 selector 选择、能力校验、离线判定（例如 > 3 个轮询周期未联系视为 stale/offline，仅展示用，不直接删除）。
- Selector 规则：
  - 显式 `agentId` 前缀匹配；
  - `platform:darwin` / `platform:win32`；
  - `label:worker`；
  - `name:<computerName 或 username 模糊匹配>`；
  - 不传时：如果只有 1 个在线 Agent 用它；多个在线且无明确匹配时返回错误并要求指定（避免误把任务发到错误平台）。
  - 兼容旧行为：只有一个默认 Agent 时自动选中最新在线者；可通过配置 `AIBRIDGE_DEFAULT_AGENT` 指定默认。

### 5.5 `lib/jobs.mjs`

- 统一任务入队：`queueJob({ agent, kind, title, script, timeoutMs, params })`。
- 平台适配器先编译 `script` 再入队；队列按 Agent 隔离。
- 生命周期：
  1. `POST /api/agent/register` 上线；
  2. `GET /api/agent/next?agentId=` 取任务并置 `running`；
  3. `POST /api/agent/progress` 更新日志并返回 `{cancel: boolean}`；
  4. Agent 完成/超时/取消 → `POST /api/agent/result` 落结果；
  5. 控制面清理/保留日志与产物，更新状态。
- 取消：`POST /api/jobs/:id/cancel` 与旧 `/api/agent/cancel`；任务标记 `cancelRequested`，Agent 下次 progress 收到 `cancel: true` 后终止进程组/进程树。
- 超时默认：普通命令 30 分钟；`install-env` / `install-artifact` / `fetch/put` 可配更长；上限 24 小时（可配置）。
- 日志截断：统一保留最后 200KB，UTF-8 安全截断；兼容旧 `log` 文本与 `logBase64`。

### 5.6 `lib/platforms/`

统一接口（模块化伪代码）：

```js
export const macosAdapter = {
  platform: 'darwin',
  label: 'macOS',
  capabilities: ['shell', 'applescript', 'screenshot', 'preflight', 'test', 'fetch-artifact', 'put-artifact', 'gui'],
  detectLegacyRegister(payload) { ... },
  normalizeRegister(payload) { ... },
  buildAgentScript({ baseUrl, token }) { ... },      // GET /run_agent.sh
  buildInstallScript({ baseUrl, token }) { ... },    // GET /run_install_agent.sh
  buildJob(kind, params) { ... },                    // 返回 { title, script, timeoutMs }
  buildScreenshotScript({ jobId, baseUrl, token }) { ... },
  buildPreflightScript() { ... },
  buildTestScript() { ... },
}
```

Windows 适配器提供相同接口，新增 `buildWindowsScript`、`installEnv`、`installArtifact`、`bootstrapOpenSsh`；Linux 适配器预留空实现并标记 experimental。

### 5.7 `lib/files.mjs`

- 控制面目录：`artifacts/`、`screenshots/`；文件名校验只允许 basename，禁止路径穿越。
- 上传：Agent 用流式 POST 到 `/api/agent/artifact-upload` / `/screenshot-upload`，支持 query 中的 `filename`、`sha256`（可选但推荐）；服务端写临时文件后 rename。
- 下载：`GET /artifacts/:name`、`GET /screenshots/:name`，支持 token/cookie 鉴权。
- `get`：远端文件路径 → 适配器生成上传脚本（macOS curl / Windows Invoke-WebRequest/curl.exe）→ 上传到控制面 artifacts，返回 URL 和本地落盘路径。
- `put`：本机文件先复制到 artifacts（或流式提供临时下载 URL）→ 生成远端下载脚本（内含 token、目标路径、sha256 校验）→ 远端写入临时文件后原子 rename，并回传校验结果。
- 大文件/超时限制可配置；默认单文件上限 512MB。

### 5.8 `lib/tunnel.mjs`

- 沿用 macOS 现有 SSH 反向隧道：`ssh -N -T -R 127.0.0.1:<port>:127.0.0.1:<port> user@host`，自动重连，支持 `--ssh-port`、`--ssh-identity`、`--ssh-proxy`、`--ssh-option`、`--tunnel-retry`。
- 隧道只改变网络可达性，不改变 Agent 协议；macOS 与 Windows 目标机（启用 OpenSSH Server 后）都可使用。
- `--tunnel` 启动时控制面默认只绑定 `127.0.0.1`，避免公网暴露；状态 `/api/status` 返回隧道配置与进程状态。

### 5.9 `lib/http/` 与 `web`

- 路由层只做参数解析与鉴权；业务调用 agents/jobs/platforms/files。
- 控制台页面从内嵌字符串拆出为独立模板/静态资源（保留零构建，直接 HTML/CSS/JS）。
- 控制台需要显示：Agent 列表（平台图标、状态、能力、标签）、选中 Agent 的快捷命令（zsh/PowerShell）、任务队列与日志、截图、产物、消息、配对/安装指引、隧道状态。

## 6. 平台适配器细节

### 6.1 macOS 适配器

从 `ai-macos-bridge` 全量迁入并保持行为：

- Agent 脚本：`agent/macos/agent.sh`（bash + curl + base64，脱离 jq/Node）；注册、轮询 `format=shell`、流式进度、取消、超时、进程组终止。
- 安装脚本：`agent/macos/install-launchagent.sh`（生成 `~/Applications/MacBridge Agent.app` 或统一 `AI Computer Bridge Agent.app`、`~/Library/LaunchAgents/com.aibridge.agent.plist`、`launchctl bootstrap/kickstart`；保留旧标识的清理/迁移建议）。
- 任务类型：
  - `shell`：`/bin/zsh -l <script>`；
  - `applescript`：`/usr/bin/osascript - <<'EOF'`；
  - `screenshot`：`/usr/sbin/screencapture` 后 POST 上传；
  - `preflight`：`sw_vers`、`uname -m`、`xcode-select` / Xcode、GUI 会话、磁盘/内存/CPU、权限提示；
  - `test`：轻量连通性与身份检查；
  - `fetch-artifact` / `put-artifact`：curl 上传/下载 + sha256（`shasum -a 256`）。
- 权限提示：屏幕录制、辅助功能/自动化由用户在远端桌面授权，控制面只做检测与提示。

### 6.2 Windows 适配器

从 `ai-windows-bridge` 全量迁入，同时统一 Agent 协议：

- Agent 脚本：`agent/windows/agent.ps1`（PowerShell，`Invoke-RestMethod`，轮询 JSON；注册携带 platform=win32、capabilities；隐藏窗口执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass`；统一 UTF-8 输出；3-5 秒进度快照；超时/取消时终止进程树）。
- 安装/常驻：一期至少保留「复制命令运行」页面流程；可选提供 Token 化的开机启动安装（计划任务或启动项），并明确提示会弹出 PowerShell 窗口/权限。
- 任务类型：
  - `powershell`：执行自定义 PowerShell 脚本；
  - `screenshot`：System.Drawing 截取主屏/桌面（沿用 `windowsAgentScript` 中截图逻辑并统一成可复用模板）；
  - `test` / `preflight`：系统版本、PowerShell 版本、winget/git/node/VS Build Tools 检查；
  - `install-env`：`winget` 安装构建工具链（从 `scripts/install_windows_build_env.ps1` 迁入）；
  - `install-artifact`：安装 artifacts 目录最新安装包（msiexec / EXE 静默参数 / 通用策略，沿用现有逻辑）；
  - `put-artifact`：下载控制面 artifact 到 Windows 本地并校验 sha256（`Get-FileHash`）。
- 可选辅助脚本：
  - `scripts/bootstrap_windows_ssh.ps1`（初始化 OpenSSH Server，配合 SSH 反向隧道）；
  - `scripts/install_windows_build_env.ps1`；
  - 提供 `/run_bootstrap.ps1`、`/run_install_env.ps1`、`/run_agent.ps1` 与脚本下载路由（兼容旧 Windows 页面流程）。
- `/api/test-ssh` 通用化：对选定设备执行 SSH 连通性诊断（保留旧 Windows 逻辑并可按平台复用）。

### 6.3 Linux 适配器（预留）

- bash + curl 轮询 Agent、`bash -lc`、systemd user unit 安装脚本。
- 截图能力依赖 `grim`/`scrot`/`gnome-screenshot` 检测；无 GUI 时可标记无 `gui` 能力。
- 先只定义接口与能力探测，具体实现放到后续里程碑。

## 7. 协议设计（详见 docs/protocol.md）

核心原则：

- 统一路径与字段；旧路径保留为薄别名；
- Agent 注册上报 `platform`、`capabilities`、`labels`；
- 平台适配器在服务端编译好最终脚本，Agent 只执行；
- 既有 macOS `format=shell` 文本协议与 Windows JSON 协议继续兼容；
- 所有秘密信息不出现在日志/状态输出中。

## 8. 多 Agent 路由

- `GET /api/status` 返回所有 Agent（含 platform/capabilities/lastSeen/status）。
- CLI 全局 `--agent <selector>`（也支持 `AIBRIDGE_AGENT` 环境变量）：
  - `--agent ray-mac`（ID/名称子串）
  - `--agent platform:darwin`
  - `--agent label:xcode`
- 命令能力校验：向 macOS 发送 `applescript` 合法；向 Windows 发送 `applescript` 返回明确 400；向无 `install-artifact` 能力的 Agent 发对应任务返回 400。
- 默认选择策略：
  1. 显式 `--agent`；
  2. 环境变量 `AIBRIDGE_AGENT`；
  3. 控制面 `defaultAgentId`（状态中持久化）；
  4. 仅在线 Agent 唯一时自动选择；
  5. 多个在线且未指定则返回 409/CLI 错误，要求指定目标。
- 同一控制面支持同时排队多个 Agent 的任务；队列、取消、日志按 agentId 隔离。

## 9. 文件与产物传输

- `aibridge get <remote-path> [--out <local-path>] [--agent ...] [--wait]`
  - 生成 `fetch-artifact` 任务 → Agent 上传到 artifacts → 控制面保存 → CLI 下载到本地（或仅返回 artifact URL）。
- `aibridge put <local-path> <remote-path> [--agent ...] [--wait]`
  - 控制面登记 artifact + sha256 → 生成 `put-artifact` 任务 → Agent 下载并原子写入 → 返回结果。
- `aibridge screenshot [--wait] [--out <path>]`
- `aibridge artifacts list|show`（CLI 辅助）。
- 上传/下载都带 `Content-Length` 限制与可选 sha256 校验；错误返回结构化 JSON。

## 10. 传输与配对

### 10.1 局域网直连（默认）

- 控制面监听 `0.0.0.0:<port>`（或 `--host`）；
- Agent 打开配对 URL / 复制安装命令 → 向控制面 `BASE_URL` 轮询；
- 适用于同一局域网内的第二台 Mac、Windows 机器。

### 10.2 SSH 反向隧道（跨网络）

- 控制面 `aibridge start --tunnel user@host`，默认只监听 `127.0.0.1`；
- 控制面守护 `ssh -N -R 127.0.0.1:<port>:127.0.0.1:<port>`；
- 远端打开 `http://127.0.0.1:<port>/?code=...` 获取本地 URL 的 Agent 安装命令；
- 适用于 MacinCloud、云主机、远程办公网络等；
- Windows 目标可用 OpenSSH bootstrap 脚本启用 sshd 后接入。

### 10.3 未来扩展

- 预留 `transport` 适配器接口（局域网 / SSH 隧道 / 反向代理 TLS / 中继），协议层只依赖可访问的 `BASE_URL`。

## 11. 安全模型

- 默认启用认证：6 位配对码仅用于浏览器配对换 cookie；API/Agent 使用强随机 token。
- 限流：配对码错误计数与短期封禁（保留现有逻辑）。
- 最小暴露：跨网络默认只监听 `127.0.0.1` 并走 SSH；`--auth none` 只允许受信隔离网络且显式提示。
- Agent 权限等同当前登录用户；控制面状态目录权限 700、token 文件 600（若实现）。
- 日志脱敏：不打印 token、配对 URL 中的 token；`status` 中不返回 token。
- 兼容 header 只用于迁移期，新代码统一 `X-AIBridge-Token`。
- 审计：任务记录创建者（IP/来源）、命令摘要、时间；支持日志保留上限与清理。
- 后续可选增强：每 Agent 独立 token、命令审批门禁、允许命令白名单、Web 控制台 CSRF/Origin 校验。

## 12. 对外接口

### 12.1 CLI（计划）

```bash
aibridge start [options]
aibridge tunnel <user@host> [options]
aibridge status [--json]
aibridge agents [--json]
aibridge pair                       # 打印/管理配对信息（可选）
aibridge run [--agent ...] [--wait] [--timeout ...] <script>   # shell / PowerShell（按目标平台）
aibridge shell [...]                # 别名
aibridge powershell [--agent ...] [--wait] <script>              # Windows 显式
aibridge applescript [--agent ...] [--wait] <script>             # macOS
aibridge screenshot [--agent ...] [--wait] [--out ...]
aibridge preflight [--agent ...] [--wait]
aibridge fetch <remote-path> [--agent ...] [--wait] [--out ...]
aibridge put <local-path> <remote-path> [--agent ...] [--wait]
aibridge install-env [--agent ...] [--wait]
aibridge install-artifact [--agent ...] [--wait]
aibridge test-ssh ...                # 诊断
aibridge message <text>              # 与远端页面/用户双向消息
aibridge job <job-id> [--wait] [--json]
aibridge cancel <job-id>
aibridge logs [--agent ...] [--json]
aibridge doctor                      # 环境/隧道/连通性诊断
```

- 旧 CLI 兼容：保留 `macbridge` / `winbridge` 两个 bin（内部调用统一 CLI，打印弃用提示，行为映射到旧命令）；旧命令 `macbridge run`、`winbridge run` 都能工作。
- `--wait` 失败/取消/超时返回非零退出码（沿用 macOS CLI 约定）。

### 12.2 HTTP API（统一 + 兼容）

完整清单见 `docs/protocol.md`。新增：

- `POST /api/jobs`：通用任务创建（`agentId`/`selector`、`kind`、`params`、`timeoutMs`）。
- `GET /api/jobs/:id`、`POST /api/jobs/:id/cancel`。
- `GET /api/agents`（或直接由 `/api/status` 返回）。
- `POST /api/agent/put-artifact`（或由通用 jobs 创建）。
- 旧路由全部保留为别名，返回结构兼容旧 CLI/Web 页面。

### 12.3 MCP 工具层（后续）

- `aibridge mcp` 启动 stdio MCP server，暴露：`list_agents`、`run_command`、`run_powershell`、`run_applescript`、`capture_screenshot`、`preflight`、`fetch_artifact`、`put_artifact`、`get_job`、`cancel_job`、`list_artifacts`、`read_logs`。
- 每个工具自动带 `agent` selector，支持 `wait` 模式，输出面向 AI 的结构化文本 + JSON。

## 13. Web 控制台

- 首页展示 Agent 卡片：平台、hostname、状态、能力、最近心跳、选择目标；
- 配对页按平台展示安装命令：
  - macOS：临时运行命令 / LaunchAgent 安装命令；
  - Windows：PowerShell Agent 命令 / 可选 OpenSSH bootstrap / 构建环境安装命令；
- 控制台根据选中 Agent 的平台切换输入提示与标签（zsh / PowerShell / AppleScript）；
- 任务列表显示进度、日志尾部、取消按钮、退出码；
- 截图预览、产物列表下载、消息面板、隧道状态；
- 保留旧页面路径 `/` 与 `/console`，页面文案统一为 AI Computer Bridge。

## 14. 存储与状态

- 根目录：`~/.local/state/aibridge/`（可用 `--data-dir` / `AIBRIDGE_DATA_DIR` 覆盖）
  - `state/state.json`
  - `state/pairing-token`
  - `state/screenshots/`
  - `artifacts/`（旧名 `state/artifacts` 兼容读取）
- 状态 schema 带 `schemaVersion`（建议从 2 开始），提供 `migrateState`.
- 原子保存 + 进程内写队列；启动时加载并规范化；备份损坏状态文件为 `.bad` 后重新初始化（不静默丢数据）。
- 迁移：首次启动如指定或检测到旧 `macbridge` / `winbridge` 状态目录，提供 `aibridge migrate --from ...` 显式迁移命令；默认不主动改写旧目录。

## 15. 兼容与迁移（摘要，详见 docs/migration.md）

- 环境变量：`AIBRIDGE_*` 为主；读取 `MACBRIDGE_*` / `WINBRIDGE_*` 兼容。
- 认证 header：`X-AIBridge-Token` 为主；接受 `X-MacBridge-Token`、`X-WinBridge-Token`、Bearer、query token。
- API：旧 macOS 路由（run-command、run-applescript、fetch-artifact、run_agent.sh、run_install_agent.sh）与旧 Windows 路由（run-powershell、install-env、install-artifact、test-ssh、message、pair、run_agent.ps1、run_bootstrap.ps1、run_install_env.ps1、scripts/*）全部保留。
- CLI：`aibridge` 新入口；`macbridge`、`winbridge` 以兼容 bin 形式保留一个或多个版本周期。
- 端口：默认 47833；旧 `WINBRIDGE_PORT` 环境变量仍生效；提示旧用户迁移。
- Agent 安装路径：新安装使用 `AI Computer Bridge` 命名；安装脚本检测并清理/迁移旧 `MacBridge` LaunchAgent（需用户确认命令）或并行旧 Agent（避免同时领取任务，文档提示先卸载旧 Agent）。

## 16. 测试与质量

- Node 内置测试：`node --test`（0 外部依赖）。
- 单元测试：
  - auth：配对码、限流、token/header/cookie/旧 header 兼容；
  - config：新/旧环境变量优先级、启动参数校验；
  - state：schema 迁移、原子写、数组裁剪；
  - tunnel：参数构造、代理、重试（保留现有 `test/tunnel.test.mjs`）；
  - platforms：脚本生成快照/关键片段断言（macOS shell 模板、Windows PowerShell 模板、转义与 base64）。
- 集成测试：
  - 启动控制面 + 模拟 macOS Agent（用 bash 或 Node 模拟轮询）跑完整任务、进度、取消、超时、fetch/put；
  - 模拟 Windows Agent JSON 轮询协议跑 PowerShell 任务类型（Linux/macOS CI 用 Node 模拟 Agent，Windows CI 跑真实 PowerShell 脚本语法/基础执行）。
- E2E 手工清单：真实 macOS LaunchAgent、真实 Windows PowerShell Agent、SSH 隧道、截图、安装产物。
- CI：GitHub Actions matrix（ubuntu/macOS/windows）跑 `npm test`、`npm run check`、关键脚本语法检查；发布前 `npm pack --dry-run`。

## 17. 仓库结构（目标）

```text
ai-computer-bridge/
├─ bin/aibridge.mjs
├─ bin/macbridge.mjs          # 兼容 shim
├─ bin/winbridge.mjs          # 兼容 shim
├─ server.mjs
├─ lib/
│  ├─ config.mjs
│  ├─ auth.mjs
│  ├─ state.mjs
│  ├─ agents.mjs
│  ├─ jobs.mjs
│  ├─ files.mjs
│  ├─ tunnel.mjs
│  ├─ platforms/{index,macos,windows,linux}.mjs
│  └─ http/{router,pages,api}.mjs
├─ agent/
│  ├─ macos/{agent.sh,install-launchagent.sh}
│  └─ windows/{agent.ps1,install-build-env.ps1,bootstrap-openssh.ps1}
├─ web/                       # 控制台静态资源/模板
├─ docs/
├─ test/
├─ package.json
├─ README.md
└─ README_CN.md
```

## 18. 路线图摘要（详见 docs/roadmap.md）

- **M0 规划**：新仓库 + 架构/协议/迁移/路线文档（当前）
- **M1 统一内核 + macOS 基线**：拆分模块、迁移 macOS Agent/tunnel/CLI、旧数据/接口兼容、测试
- **M2 Windows 能力并入**：PowerShell Agent、PowerShell 任务、截图、install-env/install-artifact、OpenSSH bootstrap、message/test-ssh
- **M3 多 Agent 与平台化控制台**：selector、能力校验、平台感知 CLI/Web UI、统一命名与迁移提示
- **M4 文件双向传输 + MCP + 发布**：put/get、sha256、MCP 工具、CI 矩阵、npm 发布 v1.0.0、旧仓库归档/README 跳转

## 19. 关键决策

| # | 决策 | 理由 |
|---|---|---|
| D1 | 新仓库/包名 `ai-computer-bridge`，CLI `aibridge`，保留 `macbridge`/`winbridge` 兼容 bin | 名称不冲突、语义覆盖多平台；npm/GitHub 可用；旧脚本不中断 |
| D2 | 控制面使用 Node.js ESM + 零第三方运行时依赖（Node ≥18） | 延续现有实现与分发方式；npm 安装即用 |
| D3 | 控制面集中编排 + Agent 出站轮询 + 服务端编译脚本 | 远端零 AI/Node 依赖；适配 LAN、NAT、SSH 隧道 |
| D4 | 共享内核 + 平台适配器（`lib/platforms/*`） | 解决两仓库分叉；新增平台不改核心协议 |
| D5 | 统一 `AIBRIDGE_*` 环境变量与 `X-AIBridge-Token`，同时兼容旧变量/旧 header | 平滑迁移旧用户与技能脚本 |
| D6 | 统一 `POST /api/jobs` + 保留旧端点别名 | 新架构干净，旧控制台/CLI 继续可用 |
| D7 | 双传输：局域网直连 + SSH 反向隧道 | 满足局域网协作机与跨网络 MacinCloud/Windows 场景，不依赖免费公网隧道 |
| D8 | 双向文件传输 `get`/`put` 带 sha256 | “像本机一样”需要稳定取回与下发构建产物/脚本 |
| D9 | 认证默认开启；跨网络默认只监听 127.0.0.1 | 避免默认公网暴露；符合现有安全基线 |
| D10 | 状态 JSON + schemaVersion + 原子写 | 零依赖、易调试、旧状态可迁移 |

## 20. 风险与开放问题

- **Agent 标识迁移**：旧 MacBridge Agent 与新 Agent 命名/LaunchAgent 不同，安装新 Agent 前需明确卸载旧 Agent 避免双开轮询抢任务。
- **Windows Agent 常驻**：当前 Windows 依赖前台 PowerShell 窗口；统一版是否提供计划任务/启动项常驻安装器需要确认（涉及权限与 UAC 提示）。
- **Windows 构建工具安装体量大**：`install-env` 耗时、依赖网络与管理员权限，需明确超时与日志呈现。
- **大文件传输**：当前 HTTP 轮询架构下大 artifact 上传/下载需要流式与超时控制；是否引入分片/Range 留待 M4 评估。
- **MCP 工具层**：需要确定是内置 stdio MCP 还是独立包；默认先内置 `aibridge mcp`。
- **TLS**：局域网明文 HTTP + token 属于现有安全模型；对外网仅允许 SSH 隧道/HTTPS 反代，内置 TLS 可作为后续增强。
- **控制面运行平台**：控制面本身设计为跨平台 Node，但首期优先在 macOS 上验证（用户当前工作流）。
