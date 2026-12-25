# AI Computer Bridge 宣传文案

## 定位

**AI Computer Bridge**  
让本机 AI 跨越操作无数设备，就像操作同一台电脑。

**English**  
Let your AI work across countless devices as if they were one computer.

## 标语

- 无数台电脑，像一台一样。
- 无数设备，一个工作流。
- 跨越设备，像在同一台。
- Many computers. One computer.
- One bridge. Every device.

**备选短句**
- 不止本机。
- 下一步，在另一台电脑上。
- 把算力借给 AI。
- 远端，零依赖。
- 任务有始有终。

## 简介

### 30 字
让本机 AI 跨越操作无数设备，就像操作同一台电脑。

### 80 字
AI Computer Bridge 让本机 AI 跨越 Mac、Windows 与更多设备，像操作同一台电脑一样执行命令、跑长任务、传文件、截屏与预检。远端零依赖，局域网直连，跨网络走 SSH 隧道。

### 英文 One-liner
AI Computer Bridge lets your local AI work across countless devices as if they were one computer.

## 六个特点（官网卡片）

1. **无数设备，一个工作流。** 按平台、标签或名称选择设备。
2. **远端，零依赖。** macOS 只需 bash 与 curl。Windows 只需 PowerShell。
3. **任务，有始有终。** 流式日志、超时、取消、退出码。
4. **文件，来回自如。** get 取回，put 下发。sha256 校验。
5. **跨网络，一样简单。** SSH 反向隧道。无需公网 IP。
6. **兼容旧命令。** macbridge 与 winbridge 继续可用。

## 典型使用场景

1. **第二台 Mac，成为算力。** 把 Xcode 构建、测试和脚本交给局域网里的另一台 Mac。本机继续思考和对话。
2. **Mac 调度 Windows。** 下发安装包，执行 PowerShell，静默安装，再截屏确认。一条工作流走完。
3. **长任务，不占本机。** 构建、测试、数据处理交给远端。流式日志、超时、取消，进度随时可见。
4. **跨网络，像在同一个房间。** MacinCloud、云主机或异地办公室。SSH 反向隧道，无需公网 IP。
5. **AI 给每台设备分派任务。** 给设备打上 xcode、windows-build、worker 标签，AI 按标签派活。
6. **远程排障，有图有真相。** 一条命令拿回环境预检、工具链、屏幕截图和日志。

## 三步开始

1. **启动控制面。** 在装 AI 的电脑上运行 `aibridge start`。
2. **接入另一台电脑。** 在远端打开配对页，运行一行命令。
3. **开始调度。** 用 `aibridge` 执行任务，像在本机一样。

## 安全

安全，默认开启。  
控制面在本机。配对码换取会话，令牌保护接口。跨网络只监听回环地址，通过 SSH 隧道连接。

## AI Skill

一份 skill，让 OpenCode、Codex、Claude 自动知道如何调用 aibridge。

- 仓库路径：`skills/ai-computer-bridge/SKILL.md`
- 安装：`cp -r skills/ai-computer-bridge ~/.config/opencode/skills/`

## 社交文案

### 即刻 / 朋友圈
让本机 AI 跨越操作无数设备，就像操作同一台电脑。AI Computer Bridge（aibridge）把另一台 Mac 或 Windows 变成本机 AI 的执行面：命令、长任务、文件、截屏，全在同一个工作流里。

GitHub：https://github.com/sahadev/ai-computer-bridge

### X / Twitter
Introducing AI Computer Bridge (aibridge): work across countless devices as if they were one computer.

Let your local AI run shell, PowerShell, AppleScript, files, screenshots and long jobs on any Mac or Windows machine.

https://github.com/sahadev/ai-computer-bridge

### LinkedIn
Introducing AI Computer Bridge: let your AI work across countless devices as if they were one computer.

Commands, long jobs, files, screenshots and preflight — over LAN or SSH. Open source. Zero-dependency agents. https://github.com/sahadev/ai-computer-bridge

### Show HN
Show HN: AI Computer Bridge – work across countless devices like one computer

Local-first control plane + zero-dep remote agents (bash+curl / PowerShell). Multi-agent routing, streaming jobs, files with sha256, screenshots, preflight and SSH tunnels. Feedback welcome.

### 小红书 / 少数派
**标题：让 AI 把无数台电脑当成一台用**
另一台 Mac 或 Windows，现在可以像本机一样帮 AI 跑命令、跑长任务、传文件、截屏。开源、本地优先、远端零依赖。

## 元数据

**GitHub About**
> Let your AI work across countless devices as if they were one computer.

**GitHub Topics**
`ai-agents`, `macos`, `windows`, `remote-execution`, `local-first`, `developer-tools`, `cli`

**npm description**
> Let your AI work across countless devices as if they were one computer.

**Website meta**
> 让本机 AI 跨越操作无数设备，就像操作同一台电脑。

## 素材

- Logo：`website/logo.svg`
- 官网：`website/index.html`
- 分享图：`website/og-image.png`（1200×630）
- 官网截图：`docs/marketing/website-desktop.png`、`website-full.png`、`website-mobile.png`
- 官网源文件：`website/index.html` / `styles.css` / `site.js` / `og.html`
