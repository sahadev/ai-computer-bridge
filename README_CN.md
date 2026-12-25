# AI Computer Bridge

> 面向本机 AI 工具的跨平台电脑操作层：一套控制面，统一驱动 macOS、Windows 及后续 Linux 执行节点。

## 状态

当前处于 **统一架构规划阶段**。本仓库将合并并重写以下两个已有仓库的能力：

- [ai-macos-bridge](https://github.com/sahadev/ai-macos-bridge)（v0.2.0，macOS Agent、LaunchAgent、AppleScript、SSH 反向隧道）
- [ai-windows-bridge](https://github.com/sahadev/ai-windows-bridge)（v0.3.2，Windows PowerShell Agent、构建环境安装、产物安装、OpenSSH 初始化）

`ai-macos-bridge` 原本 fork 自 `ai-windows-bridge`，分叉后两边各自演化，`server.mjs` 已经严重分叉。统一架构将采用共享内核 + 平台适配器的结构，把两边的能力完整收拢到同一产品里。

## 目标

让本机 AI（OpenCode / Codex / Claude / Cursor 等）通过一个统一控制面，像操作本机一样操作多台电脑：

- 同一局域网内直接控制另一台 Mac / Windows，无公网依赖
- 跨网络场景通过 SSH 反向隧道接入
- 多台 Agent 同时在线，可按平台、名称、标签选择目标
- 统一执行 shell / PowerShell / AppleScript，截图、预检、长任务、超时、取消
- 双向文件传输：`get` 取回远端文件，`put` 推送本机文件
- 统一 CLI、HTTP API、Web 控制台，并为 MCP 工具层预留接口
- 远端 Agent 零 AI 运行时依赖：macOS 只需 bash + curl，Windows 只需 PowerShell

## 架构概览

```text
AI 工具（CLI / MCP / HTTP API）
              │
              ▼
     控制面（本机 Mac / Linux / Windows，Node.js 18+）
     ├─ 配对与认证
     ├─ Agent 注册表与目标选择
     ├─ 任务编排（队列 / 流式日志 / 取消 / 超时）
     ├─ 平台适配器（macOS / Windows / Linux）
     ├─ 产物与截图存储
     ├─ Web 控制台
     └─ 传输层（局域网直连 / SSH 反向隧道）
              ▲
              │ Agent 出站轮询
     ┌────────┴────────┐
     ▼                 ▼
 macOS Agent       Windows Agent
 bash + curl       PowerShell
 zsh / osascript   powershell.exe
 screencapture     System.Drawing
 launchd           OpenSSH bootstrap
```

详细设计见 [docs/architecture.md](docs/architecture.md)，协议草案见 [docs/protocol.md](docs/protocol.md)，能力矩阵见 [docs/platform-matrix.md](docs/platform-matrix.md)，迁移计划见 [docs/migration.md](docs/migration.md)，实施路线见 [docs/roadmap.md](docs/roadmap.md)。

## 规划中的仓库结构

```text
bin/aibridge.mjs          # 统一 CLI
server.mjs                # 控制面启动入口
lib/
  auth.mjs                # 配对、token、cookie、限流
  config.mjs              # 端口、路径、环境变量、旧变量兼容
  state.mjs               # 状态持久化与 schema 迁移
  agents.mjs              # Agent 注册表与目标选择
  jobs.mjs                # 任务队列与生命周期
  files.mjs               # artifacts / screenshots 存储与传输
  tunnel.mjs              # SSH 反向隧道守护
  platforms/
    macos.mjs             # macOS 平台适配器
    windows.mjs           # Windows 平台适配器
    linux.mjs             # Linux 预留
  http/                   # 路由、API、控制台页面
agent/
  macos/                  # macOS Agent 与 LaunchAgent 安装脚本
  windows/                # Windows Agent 与 bootstrap / install-env 脚本
docs/
test/
```

## 文档

- [统一架构](docs/architecture.md)
- [Agent 协议草案](docs/protocol.md)
- [平台能力矩阵](docs/platform-matrix.md)
- [旧仓库迁移与兼容](docs/migration.md)
- [实施路线图](docs/roadmap.md)

## 非目标

- 不是分布式共享内存/进程迁移系统；资源分摊通过把任务调度到远端执行实现
- 不要求在远端安装 Node.js 或 AI 运行时
- 不作为未经加固的公网远程控制产品；公网场景优先使用 SSH 反向隧道
- 不包含任何绕过系统权限或隐私授权的能力
