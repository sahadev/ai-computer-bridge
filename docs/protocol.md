# AI Computer Bridge Agent 协议草案

> 版本：v1 草案（配合统一架构规划）  
> 兼容：`ai-macos-bridge` 协议文本格式 + `ai-windows-bridge` JSON 协议，旧 header/旧环境变量保留。

## 1. 角色与连接

- **控制面**：运行在 Mac/Linux/Windows 上的 Node.js 服务，监听 HTTP。
- **Agent**：运行在受控机器上的平台脚本（macOS bash + curl / Windows PowerShell）。
- **连接方向**：Agent 出站轮询控制面（局域网直连或通过 SSH 反向隧道到达 `BASE_URL`），Agent 不需要监听入站端口。

## 2. 认证

三种凭证均可接受（按优先级）：

| 方式 | 示例 | 说明 |
|---|---|---|
| Header | `X-AIBridge-Token: <token>` | 新标准 |
| Header 兼容 | `X-MacBridge-Token` / `X-WinBridge-Token` | 旧版迁移期接受 |
| Bearer | `Authorization: Bearer <token>` | API 客户端 |
| Query | `?token=<token>` | 仅用于脚本下载/上传回调等无法自定义 header 的 Agent 调用 |
| Cookie | HttpOnly session cookie | 浏览器配对后 |

- 6 位配对码只用于浏览器配对，不直接授权 API 或 Agent 回调。
- 配对失败限流沿用现有实现（按来源 IP 记录失败次数与时间窗口）。

## 3. 配对流程

1. 控制面启动，打印：
   - 6 位配对码
   - 控制台 URL（`http://127.0.0.1:<port>/console`）
   - 局域网配对 URL（`http://<lan-ip>:<port>/?code=...`）或隧道本地 URL（`http://127.0.0.1:<port>/?code=...`）
2. 浏览器打开配对 URL，或打开 `/` 后手动输入配对码。
3. 控制面校验后设置 HttpOnly cookie，跳转到控制台。
4. 控制台展示平台对应的 Agent 命令（按访客平台/页面手动选择 macOS / Windows）：
   - macOS 临时运行：`curl -fsSL 'http://<base>/run_agent.sh?token=...' -o /tmp/aibridge-agent.sh && /bin/bash /tmp/aibridge-agent.sh`
   - macOS LaunchAgent 安装：`curl -fsSL 'http://<base>/run_install_agent.sh?token=...' -o /tmp/aibridge-install.sh && /bin/bash /tmp/aibridge-install.sh`
   - Windows 临时运行：`powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest 'http://<base>/run_agent.ps1?token=...' -UseBasicParsing -OutFile $env:TEMP\aibridge-agent.ps1; & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $env:TEMP\aibridge-agent.ps1"`
   - Windows 可选：`/run_bootstrap.ps1`（OpenSSH Server）、`/run_install_env.ps1`（构建环境）

兼容旧路由：
- `/run_agent.sh`、`/run_install_agent.sh`
- `/run_agent.ps1`、`/run_bootstrap.ps1`、`/run_install_env.ps1`
- `/scripts/bootstrap_windows_ssh.ps1`、`/scripts/install_windows_build_env.ps1`

## 4. Agent 注册

### `POST /api/agent/register`

新标准 JSON：

```json
{
  "agentId": "ray-macbook-air-ray-2a36d17",
  "platform": "darwin",
  "platformLabel": "macOS",
  "username": "ray",
  "computerName": "Alice's MacBook Air",
  "osVersion": "26.1",
  "arch": "arm64",
  "capabilities": ["shell", "applescript", "screenshot", "preflight", "fetch", "put", "gui"],
  "labels": ["lan", "xcode", "worker"],
  "baseUrl": "http://192.168.1.23:47833",
  "startedAt": "2026-12-25T08:00:00.000Z"
}
```

兼容：

- 旧 macOS Agent 发送 `usernameBase64` / `computerNameBase64` / `osVersionBase64` / `archBase64`，缺省 `platform=darwin`、`capabilities` 按 macOS 默认集合补齐。
- 旧 Windows Agent 发送 `username` / `computerName`，缺省 `platform=win32`、`capabilities` 按 Windows 默认集合补齐。
- `labels` 可由 Agent 配置文件/环境变量提供（如 `AIBRIDGE_LABELS=worker,xcode`）。

响应：`{ "ok": true, "agentId": "..." }`。

## 5. 任务轮询

### `GET /api/agent/next?agentId=<id>&format=json|shell`

- `format=json`（默认，Windows Agent 使用）：返回一个统一任务对象；队列为空返回 `{}`。

```json
{
  "id": "job_179...",
  "kind": "powershell",
  "title": "运行 PowerShell",
  "script": "..." ,
  "timeoutMs": 600000
}
```

- `format=shell`（macOS bash Agent 使用）：返回纯文本，队列为空返回空 body：

```text
JOB_ID=job_...
JOB_TITLE_B64=<base64 utf8>
JOB_KIND=shell
JOB_TIMEOUT_MS=600000
JOB_SCRIPT_B64=<base64 utf8>
```

- 任务被 Agent 取走时，控制面把 job 状态置为 `running`，更新 `startedAt` 与 Agent `lastSeenAt`。
- 兼容：旧 macOS 行为完全一致（只是增加 `JOB_KIND`，旧 Agent 会忽略未知行）。

## 6. 进度、取消与结果

### `POST /api/agent/progress`

新标准：

```json
{
  "agentId": "...",
  "commandId": "job_...",
  "log": "latest snapshot",
  "logBase64": "optional base64 for arbitrary text"
}
```

- 服务端更新 job 日志快照（截断保留最后 200KB），返回：

```json
{ "ok": true, "cancel": false }
```

- 若控制面收到取消请求（`job.cancelRequested=true`），下一次 progress 返回 `cancel: true`；Agent 终止进程组/进程树并以退出码 `130` 结束。
- 兼容旧字段：`commandId` 与 `id` 均可；`logBase64` 优先于 `log`。

### `POST /api/agent/result`

```json
{
  "agentId": "...",
  "commandId": "job_...",
  "exitCode": 0,
  "log": "...",
  "logBase64": "optional"
}
```

- 控制面落 job 最终状态：
  - `exitCode === 0` → `succeeded`
  - `exitCode === 124` → `timeout`
  - `exitCode === 130` → `cancelled`
  - 其他 → `failed`
- 响应：`{ "ok": true }`。

## 7. 控制 API（统一 + 兼容）

### 7.1 通用任务创建

`POST /api/jobs`

```json
{
  "agentId": "optional-id-or-selector",
  "kind": "shell",
  "title": "optional",
  "script": "optional raw script (kind=shell/powershell/applescript)",
  "params": { "path": "/remote/file" },
  "timeoutMs": 600000
}
```

- 返回 job 对象（与 `/api/agent/next` JSON 结构一致 + 状态字段）。
- 服务端根据 `agentId` 对应 Agent 的 `platform` 校验 `kind` 是否在 `capabilities` 中。
- 兼容旧路由映射：

| 旧路由 | 等价 kind | 参数 |
|---|---|---|
| `POST /api/agent/run-command` | `shell` | `{script,title,timeoutMs}`（macOS） |
| `POST /api/agent/run-powershell` | `powershell` | `{script,title,timeoutMs}`（Windows） |
| `POST /api/agent/run-applescript` | `applescript` | `{script,title,timeoutMs}`（macOS） |
| `POST /api/agent/capture-screenshot` | `screenshot` | `{}` |
| `POST /api/agent/preflight` | `preflight` | `{}` |
| `POST /api/agent/test` | `test` | `{}` |
| `POST /api/agent/install-env` | `install-env` | `{}`（Windows） |
| `POST /api/agent/install-artifact` | `install-artifact` | `{}`（Windows） |
| `POST /api/agent/fetch-artifact` | `fetch-artifact` | `{path}` |
| `POST /api/agent/put-artifact`（新增） | `put-artifact` | `{artifactId, remotePath, sha256?}` |

### 7.2 查询与取消

- `GET /api/status`：
  ```json
  {
    "agents": [],
    "jobs": [],
    "logs": [],
    "messages": [],
    "artifacts": [],
    "screenshots": [],
    "tunnel": { "configured": false, "target": null }
  }
  ```
- `GET /api/jobs/:id`：返回单个 job。
- `POST /api/jobs/:id/cancel`（兼容 `POST /api/agent/cancel {jobId}`）。
- `POST /api/agent/cancel` 保留旧形状。

### 7.3 文件与截图

- Agent 上传 artifact：`POST /api/agent/artifact-upload?filename=<name>[&sha256=<hex>]`，body 为二进制，`Content-Type: application/octet-stream` 或 `application/zip`/`image/png` 等。
- Agent 上传截图：`POST /api/agent/screenshot-upload?filename=<name>`，body 为 PNG/JPEG。
- 下载：`GET /artifacts/:filename`、`GET /screenshots/:filename`（需鉴权）。
- 服务端限制大小（默认 artifact 512MB、截图 20MB），校验 basename，拒绝路径穿越。
- `put-artifact` 的脚本由控制面生成：Agent 下载 `GET /artifacts/:name?token=...` 到临时文件 → 校验 sha256 → 原子 rename 到目标路径。

### 7.4 日志与消息

- `POST /api/log`：`{agentId?, source, message, exitCode?}` 或旧结构；写入 logs 列表。
- `POST /api/message`：`{direction, text, ...}`（保留 Windows 旧结构）；`GET /api/status` 返回最近消息。

### 7.5 New: agents 与 jobs 列表

- `GET /api/agents`：返回 agents 数组（兼容读取 `/api/status` 的客户端）。
- `GET /api/jobs`：可选 `?agentId=&status=&limit=`。

## 8. 环境变量（新标准 + 旧兼容）

| 新标准 | 旧变量兼容 | 默认 |
|---|---|---|
| `AIBRIDGE_PORT` | `MACBRIDGE_PORT` / `WINBRIDGE_PORT` | `47833` |
| `AIBRIDGE_HOST` | `MACBRIDGE_HOST` / `WINBRIDGE_HOST` | `0.0.0.0`（隧道模式默认 `127.0.0.1`） |
| `AIBRIDGE_PUBLIC_URL` | `MACBRIDGE_PUBLIC_URL` | — |
| `AIBRIDGE_DATA_DIR` | `MACBRIDGE_DATA_DIR` / `WINBRIDGE_DATA_DIR` | `~/.local/state/aibridge` |
| `AIBRIDGE_STATE_DIR` | `MACBRIDGE_STATE_DIR` / `WINBRIDGE_STATE_DIR` | `<data>/state` |
| `AIBRIDGE_ARTIFACTS_DIR` | `MACBRIDGE_ARTIFACTS_DIR` / `WINBRIDGE_ARTIFACTS_DIR` | `<data>/artifacts` |
| `AIBRIDGE_PAIRING_CODE` | `MACBRIDGE_PAIRING_CODE` / `WINBRIDGE_PAIRING_CODE` | 随机 6 位 |
| `AIBRIDGE_PAIRING_TOKEN` | `MACBRIDGE_PAIRING_TOKEN` / `WINBRIDGE_PAIRING_TOKEN` | 随机 |
| `AIBRIDGE_AUTH_REQUIRED` | 旧同名变量 | 默认开启 |
| `AIBRIDGE_AUTH` | `MACBRIDGE_AUTH` | `token` |
| `AIBRIDGE_AUTH_DISABLED` | 旧同名变量 | — |
| `AIBRIDGE_AGENT` | — | 默认选择 |

优先级：`AIBRIDGE_*` > `MACBRIDGE_*` > `WINBRIDGE_*` > 默认值。

## 9. 兼容性说明

- 旧 macOS Agent 只依赖 `/api/agent/next?format=shell`、`progress`、`result`、`register`；新服务端继续按旧字段返回/接收，因此旧 Agent 可继续工作。
- 旧 Windows Agent 依赖 JSON `/api/agent/next` 与 PowerShell 任务 shape；新服务端保留同样 JSON 协议。
- 旧控制台的 API 调用在 `/api/agent/*` 全部保留；新的统一 API 只是增加通用入口与多平台路由。
- 新 Agent 安装脚本建议使用新名称/新路径；同一台机器不要同时运行旧 MacBridge Agent 与新 Agent（会双份轮询抢任务）。
