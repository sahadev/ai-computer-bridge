# AI Computer Bridge

A local-first operation layer for driving macOS, Windows, and future Linux execution nodes from local AI tools through one control plane.

## Status

Architecture planning stage. This repository will unify the capabilities of:

- [ai-macos-bridge](https://github.com/sahadev/ai-macos-bridge) — macOS agent, LaunchAgent installer, AppleScript, SSH reverse tunnel
- [ai-windows-bridge](https://github.com/sahadev/ai-windows-bridge) — Windows PowerShell agent, build environment bootstrap, artifact install, OpenSSH bootstrap

`ai-macos-bridge` was forked from `ai-windows-bridge`, then diverged heavily. This repository rebuilds the shared core with platform adapters so both platforms, plus future ones, share one control plane.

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
