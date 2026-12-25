import { readFileSync } from 'node:fs'
import path from 'node:path'
import { repoRoot } from '../config.mjs'
import { shellQuote, singleQuotedBody, withTokenQuery } from '../escape.mjs'

export const platform = 'darwin'
export const label = 'macOS'
export const capabilities = [
  'shell',
  'applescript',
  'screenshot',
  'preflight',
  'test',
  'fetch-artifact',
  'put-artifact',
  'gui',
]
export const defaultLabels = ['lan', 'macos']

const agentTemplatePath = path.join(repoRoot, 'agent', 'macos', 'agent.sh')

export function buildAgentScript({ baseUrl, token, labels = defaultLabels }) {
  const template = readFileSync(agentTemplatePath, 'utf8')
  const labelsJson = JSON.stringify(Array.isArray(labels) && labels.length ? labels : defaultLabels)
  return template
    .replaceAll('__BASE_URL__', singleQuotedBody(baseUrl))
    .replaceAll('__TOKEN__', singleQuotedBody(token || ''))
    .replaceAll('__LABELS_JSON__', singleQuotedBody(labelsJson))
}

export function buildAgentCommand({ baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/run_agent.sh`, token)
  return `curl -fsSL ${shellQuote(url)} -o /tmp/aibridge-agent.sh && /bin/bash /tmp/aibridge-agent.sh`
}

export function buildInstallCommand({ baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/run_install_agent.sh`, token)
  return `curl -fsSL ${shellQuote(url)} -o /tmp/aibridge-install.sh && /bin/bash /tmp/aibridge-install.sh`
}

export function buildInstallScript({ baseUrl, token }) {
  const agentUrl = withTokenQuery(`${baseUrl}/run_agent.sh`, token)
  return `#!/bin/bash
set -euo pipefail
AGENT_URL=${shellQuote(agentUrl)}
AGENT_DIR="$HOME/Library/Application Support/AI Computer Bridge"
AGENT_SCRIPT="$AGENT_DIR/agent.sh"
APP="$HOME/Applications/AI Computer Bridge Agent.app"
APP_BIN="$APP/Contents/MacOS/AIBridgeAgent"
LAUNCHER_SRC="$AGENT_DIR/launcher.swift"
PLIST="$HOME/Library/LaunchAgents/com.aibridge.agent.plist"
LOG_PATH="$HOME/Library/Logs/aibridge-agent.log"
LABEL="com.aibridge.agent"
UID_NUM="$(id -u)"
mkdir -p "$AGENT_DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" "$HOME/Applications"
/usr/bin/curl --fail --silent --show-error "$AGENT_URL" -o "$AGENT_SCRIPT"
/bin/chmod 700 "$AGENT_SCRIPT"
USE_APP=0
SWIFTC="$(/usr/bin/xcrun --find swiftc 2>/dev/null || true)"
if [ -n "$SWIFTC" ] && [ -x "$SWIFTC" ]; then
  mkdir -p "$APP/Contents/MacOS"
  cat > "$APP/Contents/Info.plist" <<'INFO_EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>AI Computer Bridge Agent</string>
  <key>CFBundleDisplayName</key>
  <string>AI Computer Bridge Agent</string>
  <key>CFBundleIdentifier</key>
  <string>com.aibridge.agent</string>
  <key>CFBundleExecutable</key>
  <string>AIBridgeAgent</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSAppleEventsUsageDescription</key>
  <string>AI Computer Bridge Agent 使用 AppleScript 自动化远端 macOS 应用。</string>
</dict>
</plist>
INFO_EOF
  cat > "$LAUNCHER_SRC" <<'SWIFT_EOF'
import Foundation
import CoreGraphics
import ApplicationServices

if CommandLine.arguments.contains("--request-permissions") {
    _ = CGRequestScreenCaptureAccess()
    let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(options)
    exit(0)
}

let home = FileManager.default.homeDirectoryForCurrentUser
let scriptPath = home.appendingPathComponent("Library/Application Support/AI Computer Bridge/agent.sh").path
let process = Process()
process.executableURL = URL(fileURLWithPath: "/bin/bash")
process.arguments = [scriptPath]

func terminateAgent() {
    if process.isRunning { process.terminate() }
}
let signalQueue = DispatchQueue(label: "com.aibridge.agent.signals")
var signalSources: [DispatchSourceSignal] = []
for sig in [SIGTERM, SIGINT] {
    signal(sig, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: sig, queue: signalQueue)
    source.setEventHandler { terminateAgent() }
    source.resume()
    signalSources.append(source)
}

do {
    try process.run()
    process.waitUntilExit()
    exit(process.terminationStatus)
} catch {
    FileHandle.standardError.write(Data(("AI Computer Bridge Agent launcher error: " + String(describing: error) + "\\n").utf8))
    exit(1)
}
SWIFT_EOF
  SDK_PATH="$(/usr/bin/xcrun --show-sdk-path 2>/dev/null || true)"
  if "$SWIFTC" -O -swift-version 5 -sdk "$SDK_PATH" -o "$APP_BIN" "$LAUNCHER_SRC" 2>"$AGENT_DIR/swiftc.log"; then
    /usr/bin/codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
    USE_APP=1
  else
    echo "提示：编译 AI Computer Bridge Agent.app 失败，退回脚本模式；详情：$AGENT_DIR/swiftc.log" >&2
  fi
fi
if [ "$USE_APP" = "1" ]; then
  PROGRAM_ARGS="<string>$APP_BIN</string>"
  PERMISSION_TARGET="$APP"
else
  PROGRAM_ARGS="<string>/bin/bash</string><string>$AGENT_SCRIPT</string>"
  PERMISSION_TARGET="/bin/bash"
fi
cat > "$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    $PROGRAM_ARGS
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_PATH</string>
  <key>StandardErrorPath</key>
  <string>$LOG_PATH</string>
</dict>
</plist>
PLIST_EOF
/bin/launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
/bin/launchctl bootstrap "gui/$UID_NUM" "$PLIST"
/bin/launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
/bin/launchctl kickstart -k "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
echo "AI Computer Bridge Agent 已安装为 LaunchAgent 并启动。"
echo "权限授权对象：$PERMISSION_TARGET"
echo "日志：$LOG_PATH"
echo "卸载：/bin/launchctl bootout gui/$UID_NUM/$LABEL 2>/dev/null; rm -rf \\"$APP\\" \\"$AGENT_DIR\\" \\"$PLIST\\""
`
}

function testScript() {
  return [
    'echo "hostname: $(hostname)"',
    'echo "user: $(whoami)"',
    'echo "pwd: $PWD"',
    'sw_vers',
    'echo "arch: $(uname -m)"',
    'echo "PATH: $PATH"',
  ].join('\n')
}

function preflightScript() {
  return [
    'echo "== 系统 =="',
    'sw_vers',
    'echo "架构：$(uname -m)"',
    'echo "用户：$(whoami)@$(hostname)"',
    'echo "控制台用户：$(stat -f%Su /dev/console)"',
    'echo "工作目录：$PWD"',
    'echo',
    'echo "== 资源 =="',
    'echo "CPU 核数：$(sysctl -n hw.ncpu 2>/dev/null || echo 未知)"',
    'echo "内存：$(sysctl -n hw.memsize 2>/dev/null || echo 未知)"',
    'df -h "$HOME" | tail -1',
    'echo',
    'echo "== 命令 =="',
    'for name in git curl ssh tmux osascript screencapture xcode-select xcodebuild xcrun security plutil python3 node npm brew swiftc; do',
    '  cmd_path=$(command -v "$name" 2>/dev/null || true)',
    '  if [ -n "$cmd_path" ]; then echo "$name => $cmd_path"; else echo "$name => 缺失"; fi',
    'done',
    'echo',
    'echo "== Xcode / 签名工具 =="',
    'echo "xcode-select: $(xcode-select -p 2>&1)"',
    'xcodebuild -version 2>&1 | head -3',
    'for tool in altool iTMSTransporter notarytool; do',
    '  found=$(xcrun --find "$tool" 2>/dev/null || true)',
    '  echo "xcrun $tool => ${found:-不可用}"',
    'done',
    'for app in "/Applications/Xcode.app" "/Applications/Xcode-beta.app" "/Applications/Transporter.app"; do',
    '  if [ -d "$app" ]; then echo "已安装：$app"; fi',
    'done',
    'echo',
    'echo "== 界面会话 =="',
    "console_user=$(who | awk '$2 == \"console\" { print $1; exit }')",
    'if [ -z "$console_user" ]; then console_user="$(stat -f%Su /dev/console)"; fi',
    'echo "GUI 控制台用户：${console_user:-未知}"',
    'if launchctl print "gui/$(id -u)" >/dev/null 2>&1; then echo "当前用户的 GUI 域 gui/$(id -u) 可用。"; else echo "警告：当前用户没有可用的 GUI 域，GUI 操作可能不可用。"; fi',
  ].join('\n')
}

function appleScriptJob(script) {
  let delimiter = 'AIBRIDGE_APPLESCRIPT_EOF'
  while (script.includes(delimiter)) delimiter += '_X'
  return [`/usr/bin/osascript - <<'${delimiter}'`, script, delimiter].join('\n')
}

function screenshotScript({ jobId, baseUrl, token }) {
  const uploadPrefix = withTokenQuery(
    `${baseUrl}/api/agent/screenshot-upload?jobId=${encodeURIComponent(jobId)}&filename=`,
    '',
  )
  const tokenSuffix = token ? `&token=${encodeURIComponent(token)}` : ''
  return [
    'set -e',
    'dir="${TMPDIR:-/tmp}/aibridge-screenshots"',
    'mkdir -p "$dir"',
    'ts=$(date +%Y%m%d-%H%M%S)',
    'file="$dir/aibridge-screenshot-$ts.png"',
    '/usr/sbin/screencapture -x "$file" || { echo "screencapture 执行失败，请检查屏幕录制权限。" >&2; exit 1; }',
    'if [ ! -s "$file" ]; then echo "截图失败：未生成截图，请在远程 Mac 系统设置中为运行 Agent 的程序授予屏幕录制权限。" >&2; exit 1; fi',
    'size=$(stat -f%z "$file")',
    'echo "截图已生成：${file}（${size} 字节）"',
    'name=$(basename "$file")',
    `curl --fail --silent --show-error --request POST --connect-timeout 30 --max-time 300 --header 'Content-Type: image/png' --data-binary "@$file" ${shellQuote(uploadPrefix)}"$name"${shellQuote(tokenSuffix)}`,
    'echo',
    'echo "截图已上传。"',
  ].join('\n')
}

function fetchArtifactScript({ remotePath, baseUrl, token }) {
  const uploadPrefix = `${baseUrl}/api/agent/artifact-upload?filename=`
  const tokenSuffix = token ? `&token=${encodeURIComponent(token)}` : ''
  return [
    'set -e',
    `src=${shellQuote(remotePath)}`,
    'if [ ! -f "$src" ]; then echo "找不到文件：$src" >&2; exit 1; fi',
    'name=$(basename "$src" | sed "s/[^A-Za-z0-9._-]/_/g")',
    '[ -n "$name" ] || name=artifact.bin',
    'size=$(stat -f%z "$src")',
    'echo "正在上传产物：${src}（${size} 字节）"',
    `curl --fail --silent --show-error --request POST --connect-timeout 30 --max-time 3600 --header 'Content-Type: application/octet-stream' --data-binary "@$src" ${shellQuote(uploadPrefix)}"$name"${shellQuote(tokenSuffix)}`,
    'echo',
    'echo "产物已上传到控制面。"',
  ].join('\n')
}

function putArtifactScript({ artifactName, remotePath, sha256, baseUrl, token }) {
  const url = withTokenQuery(`${baseUrl}/artifacts/${encodeURIComponent(artifactName)}`, token)
  const checksum = String(sha256 || '').trim().toLowerCase()
  const lines = [
    'set -e',
    `src=${shellQuote(url)}`,
    `dest=${shellQuote(remotePath)}`,
    'tmp="${dest}.aibridge-tmp.$$"',
    'mkdir -p "$(dirname "$dest")"',
    'echo "正在下载文件到远端：$dest"',
    'curl --fail --silent --show-error --location --connect-timeout 30 --max-time 3600 --output "$tmp" "$src"',
  ]
  if (checksum) {
    lines.push(
      'actual=$(shasum -a 256 "$tmp" | awk \'{print $1}\' | tr \'A-F\' \'a-f\')',
      `if [ "$actual" != ${shellQuote(checksum)} ]; then echo "sha256 校验失败：期望 ${checksum}，实际 $actual" >&2; rm -f "$tmp"; exit 1; fi`,
    )
  }
  lines.push('mv -f "$tmp" "$dest"', 'echo "文件已写入：$dest"')
  return lines.join('\n')
}

export function buildJob(kind, params = {}, ctx = {}) {
  const baseUrl = ctx.baseUrl || ''
  const token = ctx.token || ''
  const jobId = ctx.jobId || 'job'
  if (kind === 'shell') {
    const script = String(params.script || '').trim()
    if (!script) throw new Error('缺少 zsh 脚本')
    return {
      title: String(params.title || '自定义 zsh').trim().slice(0, 80) || '自定义 zsh',
      script,
      timeoutMs: params.timeoutMs,
    }
  }
  if (kind === 'applescript') {
    const script = String(params.script || '').trim()
    if (!script) throw new Error('缺少 AppleScript')
    return {
      title: String(params.title || 'AppleScript').trim().slice(0, 80) || 'AppleScript',
      script: appleScriptJob(script),
      timeoutMs: params.timeoutMs,
    }
  }
  if (kind === 'screenshot') {
    return {
      title: '截取屏幕',
      script: screenshotScript({ jobId, baseUrl, token }),
      timeoutMs: 5 * 60 * 1000,
    }
  }
  if (kind === 'preflight') {
    return { title: '环境预检', script: preflightScript(), timeoutMs: 5 * 60 * 1000 }
  }
  if (kind === 'test') {
    return { title: '测试 Agent', script: testScript(), timeoutMs: 2 * 60 * 1000 }
  }
  if (kind === 'fetch-artifact') {
    const remotePath = String(params.path || '').trim()
    if (!remotePath) throw new Error('缺少远端路径')
    return {
      title: `取回产物 ${path.basename(remotePath)}`,
      script: fetchArtifactScript({ remotePath, baseUrl, token }),
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  if (kind === 'put-artifact') {
    const artifactName = String(params.artifactName || '').trim()
    const remotePath = String(params.remotePath || '').trim()
    if (!artifactName || !remotePath) throw new Error('缺少 artifactName 或 remotePath')
    return {
      title: `下发文件 ${artifactName}`,
      script: putArtifactScript({ artifactName, remotePath, sha256: params.sha256, baseUrl, token }),
      timeoutMs: 2 * 60 * 60 * 1000,
    }
  }
  throw new Error(`macOS 不支持任务类型：${kind}`)
}
