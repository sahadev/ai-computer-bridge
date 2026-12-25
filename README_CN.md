# AI Computer Bridge

<p align="center">
  <img src="website/logo.svg" alt="AI Computer Bridge" width="88" />
</p>

> 面向本机 AI 工具的跨平台电脑操作层：让 AI 跨越操作无数设备，就像操作同一台电脑。

官网（GitHub Pages）：https://sahadev.github.io/ai-computer-bridge/  
官网源码：`website/` · 宣传物料：`docs/marketing/`

## 状态

**可用的统一实现（v0.1.0）**：共享控制面、macOS Agent（临时/LaunchAgent 常驻）、Windows Agent 与 PowerShell 任务、多 Agent 选择、CLI、Web 控制台、局域网配对、SSH 反向隧道、双向文件传输（`get`/`put`）、截图、预检已实现。原有仓库的兼容入口（`macbridge`、`winbridge`）与旧环境变量 / 旧 API 路由保留。

合并来源：

- [ai-macos-bridge](https://github.com/sahadev/ai-macos-bridge)（v0.2.0，macOS Agent、LaunchAgent、AppleScript、SSH 反向隧道）
- [ai-windows-bridge](https://github.com/sahadev/ai-windows-bridge)（v0.3.2，Windows PowerShell Agent、构建环境安装、产物安装、OpenSSH 初始化）

## 快速使用

```bash
cd ~/Code/other/ai-computer-bridge
node bin/aibridge.mjs start --code 123456
```

终端会打印 Web 控制台地址与局域网配对地址（例如 `http://192.168.x.x:47833/?code=123456`）。

在远端 Mac 上打开配对地址，复制页面上的 **macOS 安装命令** 到终端执行；或在远端 Windows PowerShell 中执行 Windows Agent 命令。Agent 连上后：

```bash
node bin/aibridge.mjs status
node bin/aibridge.mjs run --agent platform:darwin --wait 'sw_vers; whoami'
node bin/aibridge.mjs preflight --agent platform:darwin --wait
node bin/aibridge.mjs screenshot --agent platform:darwin --wait --out /tmp/shot.png
node bin/aibridge.mjs get /remote/file --agent platform:darwin --wait --out ./file
node bin/aibridge.mjs put ./local.txt /remote/path --agent platform:darwin --wait
```

安装为命令后可用 `aibridge` 替代 `node bin/aibridge.mjs`（`npm link` 或 `npm install -g .`）。

## 典型使用场景

- **第二台 Mac，成为算力**：把 Xcode 构建、测试和脚本交给局域网里的另一台 Mac，本机继续思考和对话。
- **Mac 调度 Windows**：下发安装包 → PowerShell 执行 → 静默安装 → 截图确认。
- **长任务，不占本机**：构建、测试、数据处理交给远端，流式日志、超时、取消。
- **跨网络，像在同一个房间**：MacinCloud、云主机或异地办公室，SSH 反向隧道，无需公网 IP。
- **AI 给每台设备分派任务**：按 `xcode`、`windows-build`、`worker` 标签路由任务。
- **远程排障**：一条命令拿回环境预检、工具链、截图和日志。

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
- [本地 AI Skill](skills/ai-computer-bridge/SKILL.md)
- [平台能力矩阵](docs/platform-matrix.md)
- [旧仓库迁移与兼容](docs/migration.md)
- [实施路线图](docs/roadmap.md)

## 非目标

- 不是分布式共享内存/进程迁移系统；资源分摊通过把任务调度到远端执行实现
- 不要求在远端安装 Node.js 或 AI 运行时
- 不作为未经加固的公网远程控制产品；公网场景优先使用 SSH 反向隧道
- 不包含任何绕过系统权限或隐私授权的能力
