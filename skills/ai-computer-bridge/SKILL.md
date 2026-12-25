---
name: ai-computer-bridge
description: 通过本机 AI Computer Bridge（aibridge）控制局域网/远程 macOS、Windows 电脑执行命令、长任务、截图、文件传输与预检。用于把编译/测试/脚本卸载到另一台 Mac 或 Windows、像操作本机一样操作远端电脑、跨机取回/分发文件、远程截图、AppleScript/PowerShell 执行。
---

# AI Computer Bridge（aibridge）使用手册

CLI：`aibridge`（若未全局安装，可在仓库运行 `node bin/aibridge.mjs` 或执行 `npm link`）。

默认控制面：`http://127.0.0.1:47833`（局域网监听 `0.0.0.0:47833`）；状态目录 `~/.local/state/aibridge/`；日志 `~/.local/state/aibridge/server.log`。

## 何时使用

- 需要把重任务（Xcode 编译/测试、脚本、数据处理）放到另一台 Mac/Windows 上执行
- 需要操作同一局域网或 SSH 隧道另一端的电脑
- 需要远程查看环境、截屏、取回构建产物或向远端下发文件
- 需要向 Windows 执行 PowerShell、安装构建环境/安装包

**不要**把控制面直接暴露公网；跨网络用 SSH 反向隧道。

## 快速检查

```bash
aibridge status
aibridge agents --json
```

- `status` 会列出 Agent、平台、在线状态、任务/截图/产物数量。
- 若连接失败：检查控制面是否在运行：

```bash
cat ~/.local/state/aibridge/server.log
# 必要时重启（已安装的 Agent 会自动重连同一地址）
nohup aibridge start --code 123456 >> ~/.local/state/aibridge/server.log 2>&1 &
```

## 添加新 Agent

在本机查看控制面局域网 IP 与配对码（启动日志）：

```bash
cat ~/.local/state/aibridge/server.log | tail -20
ipconfig getifaddr en0
```

在远端电脑浏览器打开 `http://<控制面IP>:47833/?code=<6位配对码>`：

- **macOS**：复制页面上的「macOS 安装为 LaunchAgent」命令在远端终端执行（常驻 GUI 会话，推荐）；或复制临时运行命令。
- **Windows**：复制 PowerShell Agent 命令在 Windows PowerShell 执行；可选执行页面上的构建环境安装命令。
- macOS 首次截图/AppleScript 需在远端桌面给 `AI Computer Bridge Agent` 授权「屏幕录制」「辅助功能/自动化」，并保持屏幕解锁、GUI 控制台用户与 Agent 运行用户一致。
- 若远端装过旧 MacBridge Agent，先卸载旧 Agent 避免旧进程干扰：
  `/bin/launchctl bootout gui/$(id -u)/com.macbridge.agent 2>/dev/null; rm -rf "$HOME/Library/LaunchAgents/com.macbridge.agent.plist" "$HOME/Library/Application Support/MacBridge" "$HOME/Applications/MacBridge Agent.app"`

## 选择目标 Agent

默认只有 1 个在线 Agent 时自动选中；多个在线时必须用 `--agent` 指定：

```bash
aibridge run --agent platform:darwin --wait 'hostname'
aibridge run --agent platform:win32 --wait 'hostname'
aibridge run --agent label:worker --wait 'hostname'
aibridge run --agent <agentId或名称子串> --wait 'hostname'
```

也可用环境变量 `AIBRIDGE_AGENT=platform:darwin`。任务能力校验：向 macOS 发 `powershell`、向 Windows 发 `applescript` 会报不支持。

## 常用命令

所有任务类命令推荐加 `--wait --timeout <秒>`：会等待任务结束并输出 JSON（`status`、`exitCode`、`log`）；失败/超时/取消时 CLI 返回非零退出码。

### 执行脚本

```bash
# macOS / Linux 默认 shell（zsh -l / bash -lc）
aibridge run --agent platform:darwin --wait --timeout 1800 'cd ~/project && xcodebuild -version'

# 显式 shell
aibridge shell --agent platform:darwin --wait 'sw_vers; whoami'

# macOS AppleScript
aibridge applescript --agent platform:darwin --wait 'tell application "Finder" to get name of startup disk'

# Windows PowerShell
aibridge powershell --agent platform:win32 --wait --timeout 1800 'Get-ComputerInfo | Select-Object WindowsProductName'
```

注意：`run` 等命令把参数拼成脚本；包含复杂引号/多行脚本时，建议用 `aibridge run --wait "$(cat script.sh)"` 或写到临时文件后传入，避免本机 shell 提前解析。

### 环境预检

```bash
aibridge preflight --agent platform:darwin --wait
aibridge preflight --agent platform:win32 --wait
```

macOS 预检包含系统版本、CPU/内存/磁盘、Xcode/签名工具、GUI 会话；Windows 包含系统版本、PowerShell、winget/git/node 等命令。

### 截图

```bash
aibridge screenshot --agent platform:darwin --wait --out /tmp/worker-shot.png
```

成功后可查看 `/tmp/worker-shot.png`；失败常见原因：未授权屏幕录制、屏幕锁定、GUI 控制台用户与 Agent 用户不一致。

### 文件传输

```bash
# 本机 -> 远端（自动上传到控制面 artifacts，再让远端下载并校验 sha256）
aibridge put ./local.txt /tmp/remote.txt --agent platform:darwin --wait

# 远端 -> 本机
aibridge get /tmp/remote.txt --agent platform:darwin --wait --out ./got.txt
```

`get` 不传 `--out` 时只返回 JSON 里的 artifact 信息；传 `--out` 会下载到本地路径。远端临时文件路径建议用 `/tmp/...` 或用户有写权限的目录。

### Windows 辅助能力

```bash
# 把安装包放到 ~/.local/state/aibridge/artifacts/ 后：
aibridge install-artifact --agent platform:win32 --wait
aibridge install-env --agent platform:win32 --wait
```

### 任务管理

```bash
aibridge run --agent platform:darwin --timeout 1800 'long-running-command'   # 不加 --wait 异步返回 job JSON
aibridge job job_xxxxxxxx --wait
aibridge cancel job_xxxxxxxx
```

### 跨网络（SSH 反向隧道）

```bash
aibridge start --tunnel user@remote-host --code 123456
# 或控制面已启动时：
aibridge tunnel user@remote-host
```

隧道模式默认只监听 `127.0.0.1`；远端浏览器打开 `http://127.0.0.1:47833/?code=<配对码>` 获取 Agent 命令。Windows 目标需先启用 OpenSSH Server（页面提供 bootstrap 脚本）。

## 兼容旧命令

- `macbridge ...`：兼容 shim，等价于 `aibridge` 并默认选 `platform:darwin`
- `winbridge ...`：兼容 shim，`winbridge run` 等价于 `aibridge powershell` 并默认选 `platform:win32`

## 排障

| 现象 | 处理 |
|---|---|
| `aibridge status` 连接失败 | 看 `~/.local/state/aibridge/server.log`；必要时重新 `aibridge start`（同一端口，已装 Agent 自动重连） |
| `没有已连接的 Agent` | 远端打开配对页安装/运行 Agent；看远端 `~/Library/Logs/aibridge-agent.log` |
| 多个在线 Agent 报错 | 用 `aibridge agents --json` 查看，再用 `--agent platform:darwin` / `label:<标签>` / ID 指定 |
| 截图失败 `could not create image from display` | 远端解锁屏幕并切到 Agent 所在用户的 GUI 会话，授权「屏幕录制」 |
| `get`/`put` 超时 | 增大 `--timeout`；检查远端文件路径和磁盘权限 |
| Windows 任务失败 | 先 `aibridge preflight --agent platform:win32 --wait` 检查 PowerShell/权限；`install-env` 可能需要管理员权限 |

安全：不要公开配对码、配对 URL 或 `~/.local/state/aibridge/state/pairing-token`；不要将控制面暴露到公网。
