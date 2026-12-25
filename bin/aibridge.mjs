#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSixDigitPairingCode, shouldRequireTokenAuth } from '../lib/auth.mjs'
import { defaultPort, loadConfig } from '../lib/config.mjs'
import { FINISHED_JOB_STATUSES } from '../lib/jobs.mjs'
import {
  buildProxyCommand,
  buildSshTunnelArgs,
  defaultTunnelRetrySeconds,
  normalizeTunnelTarget,
  parsePort,
  parseTunnelRetrySeconds,
} from '../lib/tunnel.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const invokedName = path.basename(process.argv[1] || 'aibridge').replace(/\.mjs$/i, '')

function usage() {
  console.log(`用法:
  aibridge start [options]
  aibridge tunnel <user@host> [options]
  aibridge status [--json]
  aibridge agents [--json]
  aibridge run [--agent <selector>] [--wait] [--timeout <秒>] <shell 脚本>
  aibridge shell [...]                 # run 的别名
  aibridge applescript [--agent <selector>] [--wait] <AppleScript>
  aibridge powershell [--agent <selector>] [--wait] <PowerShell>
  aibridge test [--agent <selector>] [--wait]
  aibridge preflight [--agent <selector>] [--wait]
  aibridge screenshot [--agent <selector>] [--wait] [--out <本地文件>]
  aibridge fetch <远端路径> [--agent <selector>] [--wait] [--out <本地文件>]
  aibridge get <远端路径> [...]         # fetch 的别名
  aibridge put <本地文件> <远端路径> [--agent <selector>] [--wait]
  aibridge install-env [--agent <selector>] [--wait]
  aibridge install-artifact [--agent <selector>] [--wait]
  aibridge message <文本>
  aibridge job <任务 ID> [--wait] [--json]
  aibridge cancel <任务 ID>
  aibridge doctor
  aibridge migrate --from <旧状态目录>   # 预留

目标选择:
  --agent <id|name|platform:darwin|platform:win32|label:worker>
  或环境变量 AIBRIDGE_AGENT

跨网络（SSH 反向隧道）:
  aibridge start --tunnel <user@host> --code 123456
  aibridge tunnel <user@host>

环境变量:
  AIBRIDGE_URL=http://127.0.0.1:${defaultPort}
  AIBRIDGE_PORT=${defaultPort}
  AIBRIDGE_PAIRING_CODE=<6 位数字>
  AIBRIDGE_PAIRING_TOKEN=<内部 token>
  AIBRIDGE_AUTH_DISABLED=1
  AIBRIDGE_AGENT=<默认目标 selector>`) 
}

function runtimeSettings(env = process.env) {
  const config = loadConfig(env)
  const baseUrl = (env.AIBRIDGE_URL || env.MACBRIDGE_URL || env.WINBRIDGE_URL || `http://127.0.0.1:${config.port}`).replace(/\/+$/, '')
  const tokenAuthRequired = shouldRequireTokenAuth(env)
  return { config, baseUrl, tokenAuthRequired }
}

function readToken(settings = runtimeSettings()) {
  if (!settings.tokenAuthRequired) return ''
  const env = process.env
  const explicit = env.AIBRIDGE_PAIRING_TOKEN || env.MACBRIDGE_PAIRING_TOKEN || env.WINBRIDGE_PAIRING_TOKEN
  if (explicit) return explicit
  if (existsSync(settings.config.tokenPath)) return readFileSync(settings.config.tokenPath, 'utf8').trim()
  return ''
}

function requestHeaders(settings, json = true) {
  const headers = {}
  if (json) headers['Content-Type'] = 'application/json'
  const token = readToken(settings)
  if (token) headers['X-AIBridge-Token'] = token
  return headers
}

async function api(pathname, options = {}, settings = runtimeSettings()) {
  const isBinary = Buffer.isBuffer(options.body)
  const headers = {
    ...(options.body != null && !isBinary ? { 'Content-Type': 'application/json' } : {}),
    ...requestHeaders(settings, false),
    ...(options.headers || {}),
  }
  const response = await fetch(`${settings.baseUrl}${pathname}`, {
    ...options,
    headers,
  })
  const text = await response.text()
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    payload = text
  }
  if (!response.ok) {
    const message = typeof payload === 'string' ? payload : payload.error || response.statusText
    throw new Error(message)
  }
  return payload
}

async function uploadArtifact(filePath, settings = runtimeSettings()) {
  if (!existsSync(filePath)) throw new Error(`找不到本地文件：${filePath}`)
  const data = readFileSync(filePath)
  const name = path.basename(filePath)
  const sha256 = createHash('sha256').update(data).digest('hex')
  const result = await api(
    `/api/agent/artifact-upload?filename=${encodeURIComponent(name)}&sha256=${sha256}`,
    {
      method: 'POST',
      body: data,
      headers: { 'Content-Type': 'application/octet-stream' },
    },
    settings,
  )
  return { ...result, name, sha256, localPath: filePath }
}

async function downloadArtifact(href, outPath, settings = runtimeSettings()) {
  const response = await fetch(`${settings.baseUrl}${href}`, { headers: requestHeaders(settings, false) })
  if (!response.ok) throw new Error(`下载失败：${response.status} ${response.statusText}`)
  const data = Buffer.from(await response.arrayBuffer())
  writeFileSync(outPath, data)
  return data.length
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2))
}

function summarizeStatus(status) {
  console.log(`Agent：${status.agents.length}`)
  for (const agent of status.agents) {
    console.log(
      `  - ${agent.username || ''}@${agent.computerName || agent.id} [${agent.platformLabel || agent.platform}] ${agent.online ? (agent.status === 'busy' ? '忙碌' : '在线') : '离线'} (${agent.id})`,
    )
  }
  if (status.tunnel?.configured) console.log(`隧道：SSH 反向隧道（${status.tunnel.target}）`)
  console.log(`任务：${status.jobs.length}`)
  console.log(`截图：${status.screenshots.length}`)
  console.log(`产物：${status.artifacts.length}`)
  console.log(`日志：${status.logs.length}`)
  console.log(`消息：${status.messages.length}`)
}

function parseStartOptions(args) {
  const env = { ...process.env }
  const tunnel = {
    target: '',
    sshPort: 22,
    identity: '',
    proxy: '',
    sshOptions: [],
    retrySeconds: defaultTunnelRetrySeconds,
  }
  let hostExplicit = false
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index]
    const value = args[index + 1]
    const requireValue = () => {
      if (!value || String(value).startsWith('--')) throw new Error(`${option} 缺少参数`)
      return value
    }
    if (['--port', '--host', '--public-url', '--data-dir', '--state-dir', '--artifacts-dir', '--code', '--token', '--labels'].includes(option)) {
      const parsedValue = requireValue()
      if (option === '--port') env.AIBRIDGE_PORT = String(parsePort(parsedValue, defaultPort))
      if (option === '--host') {
        env.AIBRIDGE_HOST = parsedValue
        hostExplicit = true
      }
      if (option === '--public-url') env.AIBRIDGE_PUBLIC_URL = parsedValue
      if (option === '--data-dir') env.AIBRIDGE_DATA_DIR = parsedValue
      if (option === '--state-dir') env.AIBRIDGE_STATE_DIR = parsedValue
      if (option === '--artifacts-dir') env.AIBRIDGE_ARTIFACTS_DIR = parsedValue
      if (option === '--labels') env.AIBRIDGE_AGENT_LABELS = parsedValue
      if (option === '--code') {
        if (!isSixDigitPairingCode(parsedValue)) throw new Error('配对码必须正好包含 6 位数字')
        env.AIBRIDGE_PAIRING_CODE = parsedValue
        delete env.AIBRIDGE_AUTH_DISABLED
      }
      if (option === '--token') {
        env.AIBRIDGE_PAIRING_TOKEN = parsedValue
        delete env.AIBRIDGE_AUTH_DISABLED
      }
      index += 1
      continue
    }
    if (option === '--tunnel') {
      tunnel.target = normalizeTunnelTarget(requireValue())
      env.AIBRIDGE_TUNNEL_TARGET = tunnel.target
      index += 1
      continue
    }
    if (option === '--ssh-port') {
      tunnel.sshPort = parsePort(requireValue(), 22)
      index += 1
      continue
    }
    if (option === '--ssh-identity') {
      tunnel.identity = requireValue()
      index += 1
      continue
    }
    if (option === '--ssh-proxy') {
      tunnel.proxy = requireValue()
      buildProxyCommand(tunnel.proxy)
      index += 1
      continue
    }
    if (option === '--ssh-option') {
      tunnel.sshOptions.push(requireValue())
      index += 1
      continue
    }
    if (option === '--tunnel-retry') {
      tunnel.retrySeconds = parseTunnelRetrySeconds(requireValue())
      index += 1
      continue
    }
    if (option === '--auth') {
      const parsedValue = requireValue()
      if (parsedValue === 'token') {
        env.AIBRIDGE_AUTH_REQUIRED = '1'
        delete env.AIBRIDGE_AUTH_DISABLED
        delete env.MACBRIDGE_AUTH_DISABLED
        delete env.WINBRIDGE_AUTH_DISABLED
      } else if (parsedValue === 'none') {
        env.AIBRIDGE_AUTH_DISABLED = '1'
      } else {
        throw new Error('--auth 只能是 token 或 none')
      }
      index += 1
      continue
    }
    throw new Error(`未知的启动选项：${option}`)
  }
  if (tunnel.target && !hostExplicit) env.AIBRIDGE_HOST = '127.0.0.1'
  return { env, tunnel }
}

function createTunnelSupervisor(tunnel, tunnelPort) {
  let stopping = false
  let current = null
  let retryTimer = null
  let resolveDone
  let launchedOnce = false
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })

  function stop() {
    if (stopping) return
    stopping = true
    if (retryTimer) clearTimeout(retryTimer)
    if (current && !current.killed) {
      try { current.kill('SIGTERM') } catch { /* ignore */ }
    }
    resolveDone()
  }

  function scheduleRetry() {
    if (stopping) return
    if (tunnel.retrySeconds <= 0) {
      console.error('aibridge：SSH 反向隧道已断开（未启用自动重连）。')
      resolveDone()
      return
    }
    console.error(`aibridge：SSH 反向隧道已断开，${tunnel.retrySeconds} 秒后重连…`)
    retryTimer = setTimeout(launch, tunnel.retrySeconds * 1000)
  }

  function launch() {
    if (stopping) return
    let args
    try {
      args = buildSshTunnelArgs({
        port: tunnelPort,
        target: tunnel.target,
        sshPort: tunnel.sshPort,
        identity: tunnel.identity,
        proxy: tunnel.proxy,
        sshOptions: tunnel.sshOptions,
      })
    } catch (error) {
      console.error(`aibridge：${error.message}`)
      resolveDone()
      return
    }
    if (!launchedOnce) {
      console.log(`正在建立 SSH 反向隧道：远端 127.0.0.1:${tunnelPort} -> 本机 127.0.0.1:${tunnelPort}（${tunnel.target}）`)
      launchedOnce = true
    }
    const child = spawn('ssh', args, { stdio: 'inherit' })
    current = child
    let settled = false
    const finish = (reason) => {
      if (settled) return
      settled = true
      if (current === child) current = null
      if (stopping) return
      if (reason) console.error(`aibridge：${reason}`)
      scheduleRetry()
    }
    child.once('error', (error) => finish(`无法启动 ssh：${error.message}`))
    child.once('exit', (code, signal) => finish(`SSH 反向隧道退出（${code ?? signal}）。`))
  }

  launch()
  return { stop, done }
}

async function startServer(args) {
  const { env, tunnel } = parseStartOptions(args)
  const tunnelPort = parsePort(env.AIBRIDGE_PORT || env.MACBRIDGE_PORT || env.WINBRIDGE_PORT || defaultPort, defaultPort)
  const child = spawn(process.execPath, [path.join(root, 'server.mjs')], { env, stdio: 'inherit' })
  const supervisor = tunnel.target ? createTunnelSupervisor(tunnel, tunnelPort) : null
  const onSignal = () => {
    if (supervisor) supervisor.stop()
    if (!child.killed) child.kill('SIGTERM')
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      process.exitCode = signal ? 1 : code ?? 0
      if (supervisor) supervisor.stop()
      resolve()
    })
  })
  if (supervisor) await supervisor.done
  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)
}

async function runTunnel(args) {
  const [target, ...rest] = args
  if (!target) throw new Error('缺少 SSH 目标（例如 user@host）')
  const { env, tunnel } = parseStartOptions(['--tunnel', target, ...rest])
  const tunnelPort = parsePort(env.AIBRIDGE_PORT || env.MACBRIDGE_PORT || env.WINBRIDGE_PORT || defaultPort, defaultPort)
  const supervisor = createTunnelSupervisor(tunnel, tunnelPort)
  const onSignal = () => supervisor.stop()
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  await supervisor.done
  process.off('SIGINT', onSignal)
  process.off('SIGTERM', onSignal)
}

function parseFlags(args) {
  const rest = []
  let wait = false
  let json = false
  let timeoutMs
  let agent = process.env.AIBRIDGE_AGENT || process.env.MACBRIDGE_AGENT || process.env.WINBRIDGE_AGENT || ''
  let out = ''
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--wait') { wait = true; continue }
    if (arg === '--json') { json = true; continue }
    if (arg === '--timeout' || arg === '--timeout-seconds') {
      const value = Number(args[index + 1])
      if (!Number.isFinite(value) || value < 1) throw new Error(`${arg} 需要正整数秒数`)
      timeoutMs = Math.round(value * 1000)
      index += 1
      continue
    }
    if (arg.startsWith('--timeout=')) {
      const value = Number(arg.slice('--timeout='.length))
      if (!Number.isFinite(value) || value < 1) throw new Error('--timeout 需要正整数秒数')
      timeoutMs = Math.round(value * 1000)
      continue
    }
    if (arg === '--agent') {
      const value = args[index + 1]
      if (!value || String(value).startsWith('--')) throw new Error('--agent 缺少参数')
      agent = value
      index += 1
      continue
    }
    if (arg.startsWith('--agent=')) { agent = arg.slice('--agent='.length); continue }
    if (arg === '--out') {
      const value = args[index + 1]
      if (!value || String(value).startsWith('--')) throw new Error('--out 缺少参数')
      out = value
      index += 1
      continue
    }
    if (arg.startsWith('--out=')) { out = arg.slice('--out='.length); continue }
    rest.push(arg)
  }
  return { wait, json, timeoutMs, agent, out, rest }
}

async function waitForJob(jobId, settings) {
  for (;;) {
    const job = await api(`/api/jobs/${encodeURIComponent(jobId)}`, {}, settings)
    if (FINISHED_JOB_STATUSES.has(job.status)) return job
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

async function outputJob(job, wait, settings) {
  const finalJob = wait ? await waitForJob(job.id, settings) : job
  printJson(finalJob)
  if (wait && finalJob.status !== 'success') process.exitCode = 1
  return finalJob
}

function buildJobPayload(kind, rest, flags, extraParams = {}) {
  const payload = { kind, agentId: flags.agent || undefined, params: { ...extraParams } }
  if (rest.length > 0 && ['shell', 'powershell', 'applescript'].includes(kind)) payload.params.script = rest.join(' ').trim()
  if (flags.timeoutMs) payload.params.timeoutMs = flags.timeoutMs
  return payload
}

async function handleFetch(rest, flags, settings) {
  const remotePath = rest[0]
  if (!remotePath) throw new Error('缺少远端文件路径')
  const before = await api('/api/status', {}, settings)
  const beforeNames = new Set((before.artifacts || []).map((artifact) => artifact.name))
  const job = await api('/api/jobs', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'fetch-artifact',
      agentId: flags.agent || undefined,
      params: { path: remotePath, timeoutMs: flags.timeoutMs },
    }),
  }, settings)
  if (!flags.wait) {
    printJson(job)
    return
  }
  const finalJob = await waitForJob(job.id, settings)
  let artifact = null
  if (finalJob.status === 'success') {
    const status = await api('/api/status', {}, settings)
    artifact = (status.artifacts || []).find((item) => !beforeNames.has(item.name)) || null
    if (!artifact) {
      const match = String(finalJob.log || '').match(/已收到产物|artifact\.bin|\.bin|\.zip|\.tar/gi)
      void match
      artifact = (status.artifacts || [])[0] || null
    }
  }
  if (flags.out && artifact) {
    const size = await downloadArtifact(artifact.href, flags.out, settings)
    printJson({ job: finalJob, artifact, downloadedTo: path.resolve(flags.out), size })
  } else {
    printJson({ job: finalJob, artifact })
  }
  if (finalJob.status !== 'success') process.exitCode = 1
}

async function handlePut(rest, flags, settings) {
  const localPath = rest[0]
  const remotePath = rest[1]
  if (!localPath || !remotePath) throw new Error('用法：aibridge put <本地文件> <远端路径>')
  const uploaded = await uploadArtifact(path.resolve(localPath), settings)
  const job = await api('/api/jobs', {
    method: 'POST',
    body: JSON.stringify({
      kind: 'put-artifact',
      agentId: flags.agent || undefined,
      params: {
        artifactName: uploaded.name,
        remotePath,
        sha256: uploaded.sha256,
        timeoutMs: flags.timeoutMs,
      },
    }),
  }, settings)
  if (flags.wait) {
    const finalJob = await waitForJob(job.id, settings)
    printJson({ uploaded, job: finalJob })
    if (finalJob.status !== 'success') process.exitCode = 1
  } else {
    printJson({ uploaded, job })
  }
}

async function handleScreenshot(flags, settings) {
  const job = await api('/api/jobs', {
    method: 'POST',
    body: JSON.stringify({ kind: 'screenshot', agentId: flags.agent || undefined, params: {} }),
  }, settings)
  if (!flags.wait || !flags.out) {
    await outputJob(job, flags.wait, settings)
    return
  }
  const finalJob = await waitForJob(job.id, settings)
  if (finalJob.status !== 'success') {
    printJson(finalJob)
    process.exitCode = 1
    return
  }
  const status = await api('/api/status', {}, settings)
  const shot = (status.screenshots || [])[0]
  if (!shot) throw new Error('任务成功但未找到截图')
  const size = await downloadArtifact(shot.href, flags.out, settings)
  printJson({ job: finalJob, screenshot: shot, downloadedTo: path.resolve(flags.out), size })
}

async function main() {
  const [rawCommand, ...rawArgs] = process.argv.slice(2)
  let command = rawCommand
  let args = rawArgs
  if (invokedName === 'macbridge' || invokedName === 'winbridge') {
    const legacyAgent = invokedName === 'macbridge' ? 'platform:darwin' : 'platform:win32'
    if (!args.includes('--agent') && !args.some((value) => String(value).startsWith('--agent='))) {
      args = ['--agent', legacyAgent, ...args]
    }
    if (command === 'run') command = invokedName === 'winbridge' ? 'powershell' : 'run'
    console.error(`提示：${invokedName} 已合并到 aibridge，正在按兼容模式执行。`)
  }
  try {
    if (!command || command === '-h' || command === '--help') { usage(); return }
    if (command === 'start') { await startServer(args); return }
    if (command === 'tunnel') { await runTunnel(args); return }

    const settings = runtimeSettings()
    if (command === 'status') {
      const status = await api('/api/status', {}, settings)
      if (args.includes('--json')) printJson(status)
      else summarizeStatus(status)
      return
    }
    if (command === 'agents') {
      const status = await api('/api/status', {}, settings)
      if (args.includes('--json')) printJson(status.agents)
      else summarizeStatus(status)
      return
    }
    if (command === 'doctor') {
      const status = await api('/api/status', {}, settings)
      printJson({
        baseUrl: settings.baseUrl,
        authRequired: settings.tokenAuthRequired,
        tokenPresent: Boolean(readToken(settings)),
        agents: status.agents.map((agent) => ({
          id: agent.id,
          name: `${agent.username}@${agent.computerName}`,
          platform: agent.platform,
          online: agent.online,
          capabilities: agent.capabilities,
          labels: agent.labels,
        })),
        tunnel: status.tunnel,
      })
      return
    }

    const flags = parseFlags(args)
    const { rest } = flags
    if (command === 'run' || command === 'shell') {
      if (rest.length === 0) throw new Error('缺少 shell 脚本')
      const job = await api('/api/jobs', {
        method: 'POST',
        body: JSON.stringify(buildJobPayload('shell', rest, flags)),
      }, settings)
      await outputJob(job, flags.wait, settings)
      return
    }
    if (command === 'powershell') {
      if (rest.length === 0) throw new Error('缺少 PowerShell 脚本')
      const job = await api('/api/jobs', {
        method: 'POST',
        body: JSON.stringify(buildJobPayload('powershell', rest, flags)),
      }, settings)
      await outputJob(job, flags.wait, settings)
      return
    }
    if (command === 'applescript') {
      if (rest.length === 0) throw new Error('缺少 AppleScript')
      const job = await api('/api/jobs', {
        method: 'POST',
        body: JSON.stringify(buildJobPayload('applescript', rest, flags)),
      }, settings)
      await outputJob(job, flags.wait, settings)
      return
    }
    if (command === 'test' || command === 'preflight' || command === 'install-env' || command === 'install-artifact') {
      const kind = command === 'test' ? 'test' : command
      const job = await api('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({ kind, agentId: flags.agent || undefined, params: { timeoutMs: flags.timeoutMs } }),
      }, settings)
      await outputJob(job, flags.wait, settings)
      return
    }
    if (command === 'screenshot') {
      await handleScreenshot(flags, settings)
      return
    }
    if (command === 'fetch' || command === 'get') {
      await handleFetch(rest, flags, settings)
      return
    }
    if (command === 'put') {
      await handlePut(rest, flags, settings)
      return
    }
    if (command === 'message') {
      const text = rest.join(' ').trim()
      if (!text) throw new Error('缺少消息文本')
      printJson(await api('/api/message', {
        method: 'POST',
        body: JSON.stringify({ direction: 'control', author: 'CLI', text, agentId: flags.agent || undefined }),
      }, settings))
      return
    }
    if (command === 'job') {
      const jobId = rest[0]
      if (!jobId) throw new Error('缺少任务 ID')
      const job = await api(`/api/jobs/${encodeURIComponent(jobId)}`, {}, settings)
      await outputJob(job, flags.wait, settings)
      return
    }
    if (command === 'cancel') {
      const jobId = rest[0]
      if (!jobId) throw new Error('缺少任务 ID')
      printJson(await api(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', body: '{}' }, settings))
      return
    }
    throw new Error(`未知命令：${command}`)
  } catch (error) {
    console.error(`aibridge：${error.message || String(error)}`)
    process.exitCode = 1
  }
}

await main()
