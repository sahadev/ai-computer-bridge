# 实施路线图

目标：把 `ai-macos-bridge` 与 `ai-windows-bridge` 合并为统一的 `ai-computer-bridge`，先完成功能对齐，再增强多 Agent、文件双向传输与 MCP。

## M0 — 规划与仓库（当前）

交付：

- 新建仓库 `sahadev/ai-computer-bridge`
- 架构、协议、平台矩阵、迁移方案、路线图文档
- 关键决策记录（见 `docs/architecture.md` 第 19 节）

验收：

- 文档覆盖现有两个仓库的全部能力
- 明确兼容策略与后续里程碑

## M1 — 统一内核 + macOS 基线

目标：先在新架构中跑通现有 macOS 全部能力，同时搭好共享内核和兼容层。

任务：

1. 建立目录结构与 `package.json`（Node ≥18、ESM、零依赖、bin: `aibridge`）
2. 实现 `lib/config.mjs`：新/旧环境变量解析与优先级、启动参数
3. 实现 `lib/auth.mjs`：新 header + 旧 header 兼容、配对码、cookie、限流
4. 实现 `lib/state.mjs`：`schemaVersion`、原子写、旧状态 normalize、迁移命令雏形
5. 实现 `lib/agents.mjs`、`lib/jobs.mjs`：队列、进度、取消、超时、日志截断
6. 实现 `lib/platforms/macos.mjs`：迁移 Agent 脚本、LaunchAgent 安装脚本、`shell`/`applescript`/`screenshot`/`preflight`/`test`/`fetch`/`put` job builder
7. 实现 `lib/tunnel.mjs`：迁移并测试 SSH 反向隧道（保留 `test/tunnel.test.mjs` 并扩充）
8. 实现 `lib/files.mjs` + artifacts/screenshots 上传下载
9. 实现 `lib/http/*` 与 `server.mjs` 路由（旧 macOS 路由全部兼容）
10. 统一 CLI `bin/aibridge.mjs` + `bin/macbridge.mjs` shim
11. 迁移/重写控制台页面为平台感知模板（先支持 macOS）
12. 测试：auth/config/state/tunnel/platform 脚本生成 + 模拟 Agent 端到端任务（成功/取消/超时/fetch/put）

验收：

- 现有 macOS 使用场景全部通过（含 `macbridge` 兼容命令）
- `node --test` 全绿

## M2 — Windows 能力完整并入

目标：把 `ai-windows-bridge` 的全部能力迁入统一架构，旧 Windows 用户可平滑切换。

任务：

1. 提取 `agent/windows/agent.ps1`（从 `server.mjs` 内嵌模板迁移，统一注册字段/capabilities/labels）
2. 实现 `lib/platforms/windows.mjs`：
   - `powershell` 任务（隐藏窗口、UTF-8、进度、超时、取消、进程树终止）
   - `screenshot`（System.Drawing 截屏并上传）
   - `test` / `preflight`（系统、PowerShell、winget、git/node、VS Build Tools）
   - `install-env`（迁移 `install_windows_build_env.ps1`）
   - `install-artifact`（迁移最新 artifact 安装策略：msiexec / EXE 静默参数等）
   - `fetch-artifact` / `put-artifact`
3. 迁移 `bootstrap_windows_ssh.ps1`、`install_windows_build_env.ps1` 到 `agent/windows/`，保留旧下载路由
4. 迁入兼容路由：`/api/agent/run-powershell`、`install-env`、`install-artifact`、`/api/message`、`/api/pair`、`/api/test-ssh`、`/run_agent.ps1`、`/run_bootstrap.ps1`、`/run_install_env.ps1`、`/scripts/*`
5. 统一 `install-artifact` 的 artifact 选择/上传逻辑与 `fetch/put`
6. 控制台支持 Windows 配对指引与 PowerShell 输入
7. CLI `bin/winbridge.mjs` shim 与对应命令映射
8. 测试：Windows 平台脚本生成快照、转义测试、模拟 JSON Agent 端到端；Windows CI 上真实 PowerShell 脚本基础测试

验收：

- Windows 旧命令与旧页面流程全部可用
- macOS 能力不回归

## M3 — 多 Agent、能力路由与平台化体验

目标：满足“多台机器协作”的日常使用。

任务：

1. Agent 注册字段 `platform` / `capabilities` / `labels` 全链路生效
2. Agent selector（id/platform/label/name）与 `--agent` / `AIBRIDGE_AGENT`
3. 默认选择策略与多 Agent 冲突错误提示（409）
4. `GET /api/agents`、`GET /api/jobs`、`GET /api/jobs/:id`、`POST /api/jobs`（通用任务创建）
5. 能力校验：不支持的 kind 明确返回 400
6. 平台化 CLI 帮助与错误信息；`aibridge doctor`
7. 控制台 Agent 卡片、目标切换、按平台切换命令输入（zsh/PowerShell/AppleScript）
8. 迁移命令 `aibridge migrate --from ...`；旧数据目录显式迁移
9. 多 Agent 端到端测试（模拟 darwin + win32 同时在线）

验收：

- 同一控制面同时管理 macOS 与 Windows Agent，任务按 selector 正确路由
- 旧单 Agent 用法保持默认可用

## M4 — 文件双向传输、MCP 与正式发布

目标：达到可日常使用与发布的 1.0 质量。

任务：

1. 完成 `aibridge get/put`（sha256 校验、本地落盘/上传、超时/大文件限制、错误处理）
2. 实现 `aibridge mcp` stdio MCP server（工具：list_agents、run_command、run_powershell、run_applescript、capture_screenshot、preflight、fetch_artifact、put_artifact、get_job、cancel_job、list_artifacts、read_logs）
3. 安全检查：token 文件权限、日志脱敏、Origin/CSRF 校验、限流清理、依赖审计
4. CI：GitHub Actions 三平台矩阵；Windows/macOS agent 脚本基础冒烟
5. npm 包准备：`npm pack --dry-run`、README/中文 README、迁移说明、版本 1.0.0
6. 旧仓库 README 添加迁移公告；视情况发布旧仓库最终维护版本
7. 真实环境验收：局域网第二台 Mac（LaunchAgent + 远程构建/截图/get/put）、Windows Agent、SSH 反向隧道

验收：

- 三平台 CI 全绿
- 真实局域网 Mac 协作机 + Windows 机器完成端到端任务
- `npm publish`（`ai-computer-bridge@1.0.0`）与 GitHub Release

## 后续（1.1+ 可选）

- Linux Agent 完整实现（systemd + 截图依赖检测）
- 每 Agent 独立 token、命令审批门禁、allowlist
- 大文件分片/Range 传输、断点续传
- 远程工作区/环境配置（默认 cwd/env）与 `sync` 命令
- 平台级 app 启动/UI 自动化预设模板
- 更多传输适配器（HTTPS 内置/反向代理引导、云中继）

## 里程碑依赖

```text
M0 ──▶ M1 ──▶ M2 ──▶ M3 ──▶ M4
       │      │      │
       │      │      └─ 多 Agent/选择器依赖 M1 任务模型 + M2 平台能力
       │      └─ Windows 并入依赖 M1 共享内核/协议兼容层
       └─ macOS 基线依赖新仓库文档与模块拆分
```
