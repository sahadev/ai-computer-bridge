# AI Computer Bridge

<p align="center">
  <img src="website/logo.svg" alt="AI Computer Bridge" width="88" />
</p>

A local-first operation layer for driving macOS, Windows, and future Linux execution nodes from local AI tools through one control plane.

Website (GitHub Pages): https://sahadev.github.io/ai-computer-bridge/  
Website source: `website/` · Marketing kit: `docs/marketing/`

## Status

Working unified implementation (v0.1.0). Shared control plane, macOS agent (temporary / LaunchAgent persistent), Windows agent and PowerShell jobs, multi-agent selection, CLI, web console, LAN pairing, SSH reverse tunnel, bidirectional file transfer (`get`/`put`), screenshots, preflight and legacy `macbridge` / `winbridge` compatibility shims are implemented.

## Quick Start

```bash
cd ~/Code/other/ai-computer-bridge
node bin/aibridge.mjs start --code 123456
```

Open the printed LAN pairing URL on the remote machine, copy the macOS install command (or Windows PowerShell agent command) and run it. Then:

```bash
node bin/aibridge.mjs status
node bin/aibridge.mjs run --agent platform:darwin --wait 'sw_vers; whoami'
node bin/aibridge.mjs screenshot --agent platform:darwin --wait --out /tmp/shot.png
node bin/aibridge.mjs get /remote/file --agent platform:darwin --wait --out ./file
node bin/aibridge.mjs put ./local.txt /remote/path --agent platform:darwin --wait
```

Run `npm link` to use `aibridge` directly.

## Goals

- One control plane (CLI + HTTP API + Web console; MCP-ready) running on Node.js 18+ with zero runtime dependencies.
- Agents need no Node.js or AI runtime: macOS uses bash + curl, Windows uses PowerShell.
- LAN direct polling and SSH reverse tunnel transport modes.
- Multiple online agents with platform/label/name targeting.
- Unified job model: shell, PowerShell, AppleScript, screenshot, preflight, install-env, install-artifact, fetch/put files, cancellation and streaming logs.
- Bidirectional file transfer (`get` / `put`) with checksum verification.
- Backward-compatible migration from the two legacy packages and CLI names.

## Architecture at a glance

```text
AI tools (CLI / MCP / HTTP API)
              │
              ▼
     Control plane (Node.js 18+)
     ├─ pairing & auth
     ├─ agent registry & selector
     ├─ job orchestrator (queue / stream / cancel / timeout)
     ├─ platform adapters (macOS / Windows / Linux)
     ├─ artifact & screenshot store
     ├─ web console
     └─ transport manager (LAN HTTP / SSH reverse tunnel)
              ▲
              │ outbound polling
     ┌────────┴────────┐
     ▼                 ▼
 macOS Agent       Windows Agent
 bash + curl       PowerShell
 zsh / osascript   powershell.exe
 screencapture     System.Drawing
 launchd           OpenSSH bootstrap
```

## Docs

- [Architecture (ZH)](docs/architecture.md)
- [Agent Protocol (ZH)](docs/protocol.md)
- [Platform matrix (ZH)](docs/platform-matrix.md)
- [Migration (ZH)](docs/migration.md)
- [Roadmap (ZH)](docs/roadmap.md)
- [中文 README](README_CN.md)
