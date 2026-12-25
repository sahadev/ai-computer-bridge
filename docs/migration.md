# 旧仓库迁移与兼容方案

> 涉及仓库：`ai-macos-bridge`（0.2.0，`ad8cc5e`）与 `ai-windows-bridge`（0.3.2，`b01e849`）。  
> 新仓库：`ai-computer-bridge`（包名 `ai-computer-bridge`，CLI `aibridge`）。

## 1. 迁移原则

1. **行为不回退**：旧仓库已有的 macOS / Windows 能力逐项迁入，不能因统一重构丢失。
2. **兼容层薄**：旧路由、旧 CLI、旧环境变量、旧 header 保留为薄别名；新代码只维护一套核心实现。
3. **数据不自动破坏**：不自动改写旧 `~/.local/state/macbridge` / `~/.local/state/winbridge`；提供显式迁移命令。
4. **同名 Agent 不双开**：文档与安装脚本明确要求卸载旧 Agent 后再安装新 Agent，避免两个轮询者抢同一队列。
5. **分阶段发布**：先内部对齐能力，再 npm 发布新包；旧仓库 README 指向新仓库并标记维护模式。

## 2. 环境变量兼容

| 新标准 | 兼容读取（旧） | 说明 |
|---|---|---|
| `AIBRIDGE_PORT` | `MACBRIDGE_PORT`、`WINBRIDGE_PORT` | 新默认 47833；旧 Windows 用户显式设置 47832 继续生效 |
| `AIBRIDGE_HOST` | `MACBRIDGE_HOST`、`WINBRIDGE_HOST` | 隧道模式下默认 `127.0.0.1` |
| `AIBRIDGE_PUBLIC_URL` | `MACBRIDGE_PUBLIC_URL` | 反向代理/隧道公网地址 |
| `AIBRIDGE_DATA_DIR` | `MACBRIDGE_DATA_DIR`、`WINBRIDGE_DATA_DIR` | 默认 `~/.local/state/aibridge` |
| `AIBRIDGE_STATE_DIR` | `MACBRIDGE_STATE_DIR`、`WINBRIDGE_STATE_DIR` | 状态/截图/配对 token |
| `AIBRIDGE_ARTIFACTS_DIR` | `MACBRIDGE_ARTIFACTS_DIR`、`WINBRIDGE_ARTIFACTS_DIR` | 产物目录 |
| `AIBRIDGE_PAIRING_CODE` | `MACBRIDGE_PAIRING_CODE`、`WINBRIDGE_PAIRING_CODE` | 6 位固定码 |
| `AIBRIDGE_PAIRING_TOKEN` | `MACBRIDGE_PAIRING_TOKEN`、`WINBRIDGE_PAIRING_TOKEN` | 固定内部 token |
| `AIBRIDGE_AUTH_REQUIRED` / `AIBRIDGE_AUTH` / `AIBRIDGE_AUTH_DISABLED` | 旧同名变量及对应前缀 | 认证行为一致 |
| `AIBRIDGE_AGENT` | — | 新增：默认 Agent selector |

优先级：`AIBRIDGE_*` > `MACBRIDGE_*` > `WINBRIDGE_*` > 默认值；启动时可打印最终生效配置（隐藏 token）。

## 3. HTTP 认证兼容

- 新标准 header：`X-AIBridge-Token`。
- 兼容：`X-MacBridge-Token`、`X-WinBridge-Token`、`Authorization: Bearer <token>`、`?token=<token>`、HttpOnly cookie。
- 配对码入口：`GET /?code=...`（macOS 旧流程）与 `POST /api/pair`（Windows 旧流程）都保留，统一设置会话 cookie/返回配对结果。
- 旧 cookie 名兼容读取（如 `macbridge_session` / `winbridge_session`），新 cookie 使用 `aibridge_session`（实现时二选一兼容）。

## 4. API 路由映射

| 旧路由（来源） | 新路由/实现 | 备注 |
|---|---|---|
| `GET /run_agent.sh`（macOS） | 保留 | macOS Agent 脚本 |
| `GET /run_install_agent.sh`（macOS） | 保留 | macOS LaunchAgent 安装脚本 |
| `GET /run_agent.ps1`（Windows） | 保留 | Windows Agent 脚本 |
| `GET /run_bootstrap.ps1`（Windows） | 保留 | OpenSSH bootstrap 下载入口 |
| `GET /run_install_env.ps1`（Windows） | 保留 | 构建环境安装下载入口 |
| `GET /scripts/bootstrap_windows_ssh.ps1`、`/scripts/install_windows_build_env.ps1` | 保留 | 兼容旧页面 |
| `GET /api/status`（两者） | 保留 + 扩展字段 | 增加 agents platform/capabilities、jobs、messages |
| `POST /api/pair`（Windows） | 保留 | 与浏览器配对统一 |
| `POST /api/message`（Windows） | 保留 | macOS 旧版曾缺失，统一补回 |
| `POST /api/log`（两者） | 保留 | 日志接收 |
| `POST /api/agent/register` / `next` / `progress` / `result`（两者） | 保留 + 统一字段 | 兼容 base64 与 JSON 两种 payload |
| `POST /api/agent/cancel`（两者） | 保留 | 新通用 `/api/jobs/:id/cancel` 并存 |
| `POST /api/agent/test` / `preflight` / `capture-screenshot`（两者） | 保留 | 由平台适配器生成对应脚本 |
| `POST /api/agent/run-command`（macOS） | 保留 = kind `shell` | 多平台下按目标平台编译 |
| `POST /api/agent/run-powershell`（Windows） | 保留 = kind `powershell` | 需 win32 Agent |
| `POST /api/agent/run-applescript`（macOS） | 保留 = kind `applescript` | 需 darwin Agent |
| `POST /api/agent/install-env`（Windows） | 保留 = kind `install-env` | 迁移 Windows 脚本 |
| `POST /api/agent/install-artifact`（Windows） | 保留 = kind `install-artifact` | 迁移 Windows 脚本 |
| `POST /api/agent/fetch-artifact`（macOS） | 保留 = kind `fetch-artifact` | 两平台统一 |
| 新增 `POST /api/agent/put-artifact` / `POST /api/jobs` | 新增 | 本机文件下发 + 通用任务 |
| `POST /api/test-ssh`（Windows） | 保留 | 通用化诊断 |
| `POST /api/agent/screenshot-upload` / `artifact-upload`（两者） | 保留 | 上传回控制面 |
| `GET /artifacts/*`、`/screenshots/*`（两者） | 保留 | 鉴权下载 |

## 5. CLI 兼容

新 CLI：

```bash
aibridge start|status|run|applescript|screenshot|preflight|fetch|put|job|cancel|tunnel|...
```

兼容 shim：

- `macbridge`：映射到 `aibridge`；
  - `macbridge run` → `aibridge run --agent platform:darwin`（若只有一个 darwin Agent 自动选中）
  - `macbridge applescript` → `aibridge applescript`
  - `macbridge fetch` → `aibridge fetch`
  - `macbridge job --wait` / `macbridge cancel` 保留行为
  - `macbridge start --tunnel ...` 保留参数
- `winbridge`：映射到 `aibridge`；
  - `winbridge run` → `aibridge powershell`（或 `run` 按平台自动）
  - `winbridge install-env` / `install-artifact` / `cancel` 保留
  - `winbridge screenshot` / `status` 保留
- 当运行旧命令时打印一行轻量弃用提示（不阻断脚本）。

端口/URL：旧 `WINBRIDGE_URL` 环境变量可兼容映射为 `AIBRIDGE_URL`（若实现）；新 CLI 默认仍连接 `http://127.0.0.1:<port>`。

## 6. 数据与状态迁移

- 新默认数据目录：`~/.local/state/aibridge/`
- 新状态 schema：`schemaVersion: 2`（规划值）
- 提供显式命令（M3/M4）：
  ```bash
  aibridge migrate --from native:~/.local/state/macbridge
  aibridge migrate --from native:~/.local/state/winbridge
  ```
  - 迁移 agents/jobs/messages/logs（保留 ids、capabilities 按平台默认补齐）
  - 迁移 agent 安装路径说明：旧 Agent 不会被自动重装，需按新文档执行卸载/重装
- 旧 Agent 兼容：
  - 旧 macOS Agent 可继续连接新服务端（协议兼容）；
  - 旧 Windows Agent 可继续连接新服务端（JSON 协议兼容）；
  - 但推荐重装新 Agent 以获得 capabilities/labels 与新安装方式。

## 7. 旧仓库处置

- `ai-macos-bridge` / `ai-windows-bridge` 保留现有 npm 版本与 Git 历史；
- README 顶部增加迁移提示：新功能与修复统一进入 `ai-computer-bridge`；
- 发布 `ai-computer-bridge@1.0.0` 前完成能力清单验收（见 roadmap）；
- 视需要发布最后一个小版本（仅 README 迁移说明），之后进入维护模式，不再双线开发。

## 8. 迁移验收清单

- [ ] macOS 旧命令 `macbridge start/status/run/applescript/screenshot/preflight/fetch/job/cancel/tunnel` 全部可用
- [ ] Windows 旧命令 `winbridge start/status/run/screenshot/preflight/install-env/install-artifact/cancel` 全部可用
- [ ] 旧环境变量按优先级正确解析
- [ ] 旧 header 与 cookie 认证可用
- [ ] 旧路由返回结构与旧版一致（至少字段兼容）
- [ ] 旧 macOS Agent 可连接新服务端并完成一次任务
- [ ] 旧 Windows Agent 可连接新服务端并完成一次任务
- [ ] Windows/macOS 新 Agent 安装脚本在干净环境验证通过
- [ ] `npm test` + `npm run check` 在 CI 三平台矩阵通过
