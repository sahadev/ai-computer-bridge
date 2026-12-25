#!/usr/bin/env node
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  formatPairingCode,
  isSixDigitPairingCode,
  pairingCodeDecisions,
  resolveCredentialAuthorization,
  resolvePairingCodeDecision,
  secureMatches,
} from './lib/auth.mjs'
import { loadConfig, repoRoot } from './lib/config.mjs'
import {
  agentBaseUrl,
  findAgent,
  publicAgentView,
  selectAgent,
  touchAgent,
  upsertAgent,
} from './lib/agents.mjs'
import {
  cancelJob,
  enqueueJob,
  findJob,
  newJobId,
  setJobProgress,
  setJobResult,
} from './lib/jobs.mjs'
import {
  artifacts,
  latestInstaller,
  screenshots,
  storeLog,
  storeMessage,
  upsertDevice,
} from './lib/files.mjs'
import { createStateStore, decodeText } from './lib/state.mjs'
import { effectiveLabels, getPlatform } from './lib/platforms/index.mjs'
import { headerValue, htmlEscape } from './lib/escape.mjs'
import { renderConsolePage, renderPairingCodePage, renderPairingPage } from './lib/http/pages.mjs'

const config = loadConfig(process.env)
const { state, save: saveState } = createStateStore(config.statePath)
const failedPairingAttempts = new Map()
const server = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(error)
    if (!res.headersSent) send(res, error.statusCode || 500, { error: error.message || String(error) })
    else res.end()
  })
})

function ensurePairingToken() {
  try {
    const existing = readFileSync(config.tokenPath, 'utf8').trim()
    if (existing.length >= 24) return existing
  } catch {
    // Create a local pairing token on first run.
  }
  mkdirSync(config.stateDir, { recursive: true })
  const token = randomBytes(24).toString('base64url')
  writeFileSync(config.tokenPath, `${token}\n`, { mode: 0o600 })
  return token
}

function resolvePairingToken() {
  const explicit = config.pairingTokenEnv
  if (!explicit) return ensurePairingToken()
  mkdirSync(config.stateDir, { recursive: true })
  writeFileSync(config.tokenPath, `${explicit}\n`, { mode: 0o600 })
  return explicit
}

function resolvePairingCode() {
  const explicit = config.pairingCodeEnv
  if (explicit) {
    if (!isSixDigitPairingCode(explicit)) throw new Error('AIBRIDGE_PAIRING_CODE 必须正好包含 6 位数字')
    return explicit
  }
  return formatPairingCode(randomInt(0, 1000000))
}

const pairingToken = config.tokenAuthRequired ? resolvePairingToken() : ''
const pairingCode = config.tokenAuthRequired ? resolvePairingCode() : ''
const macosAdapter = getPlatform('darwin')
const windowsAdapter = getPlatform('win32')

function lanAddresses() {
  const addresses = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address)
    }
  }
  return addresses
}

function normalizeRemoteAddress(value) {
  if (!value) return null
  return String(value).replace(/^::ffff:/, '')
}

function defaultHostAddress(req) {
  const localAddress = normalizeRemoteAddress(req?.socket?.localAddress)
  if (localAddress && !localAddress.startsWith('127.')) return localAddress
  return lanAddresses()[0] || localAddress || '127.0.0.1'
}

function requestBaseUrl(req) {
  if (config.publicBaseUrl) return config.publicBaseUrl
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  const protocol = forwardedProto === 'https' ? 'https' : 'http'
  const hostHeader = String(req.headers.host || '').trim()
  if (hostHeader) return `${protocol}://${hostHeader}`
  return `http://${defaultHostAddress(req)}:${config.port}`
}

function publicUrl(address = 'HOST_IP') {
  return `http://${address}:${config.port}`
}

function addTokenToUrl(url) {
  if (!config.tokenAuthRequired) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}token=${encodeURIComponent(pairingToken)}`
}

function addPairingCodeToUrl(url) {
  if (!config.tokenAuthRequired) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}code=${encodeURIComponent(pairingCode)}`
}

function publicPairingUrl(address = 'HOST_IP') {
  return addPairingCodeToUrl(`${publicUrl(address)}/`)
}

function publicConsoleUrl(address = '127.0.0.1') {
  return addPairingCodeToUrl(`${publicUrl(address)}/console`)
}

function readCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';')
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=')
    if (separator < 0) continue
    const key = cookie.slice(0, separator).trim()
    if (key !== name) continue
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim())
    } catch {
      return ''
    }
  }
  return ''
}

function requestBearerToken(req) {
  const authHeader = String(req.headers.authorization || '')
  return authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || ''
}

function isAuthorizedRequest(req, url) {
  const legacyCookieTokens = (config.legacyCookieNames || []).map((name) => readCookie(req, name))
  return resolveCredentialAuthorization({
    authRequired: config.tokenAuthRequired,
    expectedToken: pairingToken,
    headerToken: String(req.headers['x-aibridge-token'] || ''),
    extraHeaderTokens: [
      String(req.headers['x-macbridge-token'] || ''),
      String(req.headers['x-winbridge-token'] || ''),
      ...legacyCookieTokens,
    ],
    bearerToken: requestBearerToken(req),
    queryToken: String(url.searchParams.get('token') || ''),
    cookieToken: readCookie(req, config.sessionCookieName),
  })
}

function recentFailedPairingAttempts(address, now = Date.now()) {
  const attempts = (failedPairingAttempts.get(address) || []).filter(
    (attemptedAt) => now - attemptedAt < config.pairingAttemptWindowMs,
  )
  if (attempts.length > 0) failedPairingAttempts.set(address, attempts)
  else failedPairingAttempts.delete(address)
  return attempts
}

function isPairingRateLimited(address) {
  return recentFailedPairingAttempts(address).length >= config.pairingAttemptLimit
}

function recordFailedPairingAttempt(address) {
  const attempts = recentFailedPairingAttempts(address)
  attempts.push(Date.now())
  failedPairingAttempts.set(address, attempts)
}

function clearFailedPairingAttempts(address) {
  failedPairingAttempts.delete(address)
}

function pairingCodeRequest(req, url) {
  const address = normalizeRemoteAddress(req.socket.remoteAddress) || 'unknown'
  const providedCode = String(url.searchParams.get('code') || '').trim()
  return {
    address,
    providedCode,
    decision: resolvePairingCodeDecision({
      authRequired: config.tokenAuthRequired,
      hasCode: url.searchParams.has('code'),
      codeMatches: secureMatches(pairingCode, providedCode),
      rateLimited: isPairingRateLimited(address),
    }),
  }
}

function sessionCookie() {
  return `${config.sessionCookieName}=${encodeURIComponent(pairingToken)}; Path=/; HttpOnly; SameSite=Strict`
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body, null, 2)
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(payload)
}

function redirect(res, location, headers = {}) {
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end()
}

function sendText(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function establishBrowserSession(res, pathname) {
  return redirect(res, pathname, { 'Set-Cookie': sessionCookie() })
}

function handleBrowserPage(req, res, url, render) {
  if (isAuthorizedRequest(req, url)) {
    if (url.searchParams.has('token') || url.searchParams.has('code')) {
      return establishBrowserSession(res, url.pathname)
    }
    return send(res, 200, render())
  }

  const pairingRequest = pairingCodeRequest(req, url)
  if (pairingRequest.decision === pairingCodeDecisions.accepted) {
    clearFailedPairingAttempts(pairingRequest.address)
    return establishBrowserSession(res, url.pathname)
  }
  if (pairingRequest.decision === pairingCodeDecisions.rateLimited) {
    return send(res, 429, renderPairingCodePage({
      productName: config.productName,
      urls: lanAddresses().map((address) => publicUrl(address)),
      action: url.pathname,
      errorMessage: '错误次数过多，请在一分钟后重试。',
    }), { 'Retry-After': '60' })
  }
  if (pairingRequest.decision === pairingCodeDecisions.rejected) {
    recordFailedPairingAttempt(pairingRequest.address)
    return send(res, 401, renderPairingCodePage({
      productName: config.productName,
      urls: lanAddresses().map((address) => publicUrl(address)),
      action: url.pathname,
      errorMessage: '配对码不正确。',
    }))
  }
  return send(res, 200, renderPairingCodePage({
    productName: config.productName,
    urls: lanAddresses().map((address) => publicUrl(address)),
    action: url.pathname,
  }))
}

function renderPage(req) {
  const base = requestBaseUrl(req)
  return renderPairingPage({
    productName: config.productName,
    base,
    pairingCode,
    tunnelTarget: config.tunnelTarget,
    port: config.port,
    commands: {
      macTemp: macosAdapter.buildAgentCommand({ baseUrl: base, token: pairingToken }),
      macInstall: macosAdapter.buildInstallCommand({ baseUrl: base, token: pairingToken }),
      winAgent: windowsAdapter.buildAgentCommand({ baseUrl: base, token: pairingToken }),
      winInstallEnv: windowsAdapter.buildInstallEnvCommand({ baseUrl: base, token: pairingToken }),
    },
  })
}

function parseBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const data = Buffer.concat(chunks).toString('utf8')
      if (!data) return resolve({})
      try {
        resolve(JSON.parse(data))
      } catch (error) {
        const fallback = parseLenientAgentPayload(data)
        if (fallback) return resolve(fallback)
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function parseLenientAgentPayload(data) {
  const agentId = data.match(/"agentId"\s*:\s*"([^"]+)"/)?.[1]
  const commandId = data.match(/"commandId"\s*:\s*"([^"]+)"/)?.[1]
  const exitCodeMatches = [...data.matchAll(/"exitCode"\s*:\s*(-?\d+)/g)]
  const exitCodeValue = exitCodeMatches.at(-1)?.[1]
  if (!agentId && !commandId) return null
  return {
    agentId: agentId || '',
    commandId: commandId || '',
    exitCode: exitCodeValue == null ? undefined : Number(exitCodeValue),
    logBase64: '',
  }
}

function pickSelector(req, url, body = {}) {
  return (
    body.agentId ||
    body.agent ||
    body.selector ||
    url.searchParams.get('agentId') ||
    url.searchParams.get('agent') ||
    url.searchParams.get('selector') ||
    ''
  )
}

function selectForRequest(req, url, body, kind) {
  return selectAgent(state, pickSelector(req, url, body), { kind })
}

function buildAndQueueJob(agent, kind, params = {}) {
  const adapter = getPlatform(agent.platform)
  if (!adapter) throw new Error(`不支持的 Agent 平台：${agent.platform}`)
  const jobId = newJobId()
  const baseUrl = agentBaseUrl(agent, config.port)
  const built = adapter.buildJob(kind, params, {
    jobId,
    baseUrl,
    token: pairingToken,
    agent,
    artifact: latestInstaller(config.artifactsDir),
  })
  const job = enqueueJob(state, agent, {
    id: jobId,
    kind,
    title: built.title,
    script: built.script,
    timeoutMs: built.timeoutMs,
  })
  saveState()
  return job
}

function handleAgentCommandPost(req, res, url, kind, paramsFromBody) {
  return parseBody(req).then((body) => {
    const agent = selectForRequest(req, url, body, kind)
    const params = paramsFromBody(body)
    const job = buildAndQueueJob(agent, kind, params)
    send(res, 200, job)
  })
}

function saveUpload(req, destDir, filename, maxBytes, sha256Expected = '') {
  return new Promise((resolve, reject) => {
    const safeName = path.basename(filename || '')
    if (!safeName || safeName === '.' || safeName === '..') {
      reject(new Error('缺少文件名'))
      return
    }
    mkdirSync(destDir, { recursive: true })
    const outPath = path.join(destDir, safeName)
    const tempPath = `${outPath}.${process.pid}.${Date.now()}.tmp`
    const writer = createWriteStream(tempPath)
    const hash = createHash('sha256')
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      try { writer.destroy() } catch { /* ignore */ }
      try { unlinkSync(tempPath) } catch { /* ignore */ }
      reject(error)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        fail(new Error('上传文件过大'))
        req.destroy()
        return
      }
      hash.update(chunk)
    })
    req.on('error', fail)
    writer.on('error', fail)
    writer.on('finish', () => {
      if (settled) return
      const actualHash = hash.digest('hex')
      if (sha256Expected && actualHash.toLowerCase() !== String(sha256Expected).toLowerCase()) {
        try { unlinkSync(tempPath) } catch { /* ignore */ }
        settled = true
        reject(new Error('sha256 校验失败'))
        return
      }
      try {
        renameSync(tempPath, outPath)
        settled = true
        resolve({ path: outPath, name: safeName, size, sha256: actualHash })
      } catch (error) {
        fail(error)
      }
    })
    req.pipe(writer)
  })
}

function streamFile(res, filePath, contentType, extraHeaders = {}) {
  if (!existsSync(filePath)) return send(res, 404, { error: '找不到文件' })
  const stat = statSync(filePath)
  if (!stat.isFile()) return send(res, 404, { error: '找不到文件' })
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  createReadStream(filePath).pipe(res)
  return undefined
}

function powershellScriptBody(text) {
  return `\uFEFF${String(text || '').replace(/^\uFEFF/, '')}`
}

async function handleRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${config.port}`}`)

  if (req.method === 'GET' && url.pathname === '/') {
    return handleBrowserPage(req, res, url, () => renderPage(req))
  }
  if (req.method === 'GET' && url.pathname === '/console') {
    return handleBrowserPage(req, res, url, () =>
      renderConsolePage({ productName: config.productName, pairingCode, tunnelTarget: config.tunnelTarget }),
    )
  }

  if (!isAuthorizedRequest(req, url)) {
    return send(res, 401, { error: '未授权。请先在浏览器中配对，或提供 AI Computer Bridge 内部 token。' })
  }

  if (req.method === 'GET' && url.pathname === '/run_agent.sh') {
    const base = requestBaseUrl(req)
    const labels = effectiveLabels('darwin', config.agentLabels)
    const script = macosAdapter.buildAgentScript({ baseUrl: base, token: pairingToken, labels })
    return sendText(res, 200, script, 'text/x-shellscript; charset=utf-8')
  }
  if (req.method === 'GET' && url.pathname === '/run_install_agent.sh') {
    const base = requestBaseUrl(req)
    return sendText(res, 200, macosAdapter.buildInstallScript({ baseUrl: base, token: pairingToken }), 'text/x-shellscript; charset=utf-8')
  }
  if (req.method === 'GET' && url.pathname === '/run_agent.ps1') {
    const base = requestBaseUrl(req)
    const labels = effectiveLabels('win32', config.agentLabels)
    const script = windowsAdapter.buildAgentScript({ baseUrl: base, token: pairingToken, labels })
    return sendText(res, 200, powershellScriptBody(script), 'text/plain; charset=utf-8')
  }
  if (req.method === 'GET' && url.pathname === '/run_install_env.ps1') {
    const base = requestBaseUrl(req)
    const built = windowsAdapter.buildJob('install-env', {}, { baseUrl: base, token: pairingToken })
    return sendText(res, 200, powershellScriptBody(built.script), 'text/plain; charset=utf-8')
  }
  if (req.method === 'GET' && url.pathname === '/run_bootstrap.ps1') {
    const base = requestBaseUrl(req)
    const script = [
      "$ErrorActionPreference='Stop'",
      `$u='${base.replaceAll("'", "''")}'`,
      "$p=Join-Path $env:TEMP 'aibridge-bootstrap_windows_ssh.ps1'",
      `Invoke-WebRequest -UseBasicParsing -Uri "$u/scripts/bootstrap_windows_ssh.ps1?token=${encodeURIComponent(pairingToken)}" -OutFile $p`,
      '& powershell -NoProfile -ExecutionPolicy Bypass -File $p',
    ].join('\n')
    return sendText(res, 200, powershellScriptBody(script), 'text/plain; charset=utf-8')
  }
  if (req.method === 'GET' && (url.pathname === '/scripts/bootstrap_windows_ssh.ps1' || url.pathname === '/scripts/install_windows_build_env.ps1')) {
    const filename = path.basename(url.pathname)
    const filePath = path.join(repoRoot, 'agent', 'windows', filename === 'bootstrap_windows_ssh.ps1' ? 'bootstrap-openssh.ps1' : 'install-build-env.ps1')
    if (!existsSync(filePath)) return send(res, 404, { error: '找不到脚本' })
    return sendText(res, 200, powershellScriptBody(readFileSync(filePath, 'utf8')), 'text/plain; charset=utf-8')
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return send(res, 200, {
      productName: config.productName,
      version: config.version,
      agents: state.agents.map((agent) => publicAgentView(state, agent)),
      jobs: state.jobs,
      logs: state.logs,
      messages: state.messages,
      devices: state.devices,
      artifacts: artifacts(config.artifactsDir),
      screenshots: screenshots(config.screenshotsDir),
      tunnel: { configured: Boolean(config.tunnelTarget), target: config.tunnelTarget || null },
    })
  }

  if (req.method === 'GET' && url.pathname === '/api/agents') {
    return send(res, 200, { agents: state.agents.map((agent) => publicAgentView(state, agent)) })
  }

  if (req.method === 'POST' && url.pathname === '/api/pair') {
    const body = await parseBody(req)
    if (body && typeof body.code === 'string') {
      const address = normalizeRemoteAddress(req.socket.remoteAddress) || 'unknown'
      if (!config.tokenAuthRequired) return send(res, 200, { ok: true })
      if (isPairingRateLimited(address)) return send(res, 429, { error: '错误次数过多，请在一分钟后重试。' })
      if (!secureMatches(pairingCode, body.code.trim())) {
        recordFailedPairingAttempt(address)
        return send(res, 401, { error: '配对码不正确。' })
      }
      clearFailedPairingAttempts(address)
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie() })
    }
    const device = upsertDevice(state, body, normalizeRemoteAddress(req.socket.remoteAddress))
    saveState()
    return send(res, 200, { ok: true, device })
  }

  if (req.method === 'POST' && url.pathname === '/api/log') {
    const body = await parseBody(req)
    const log = storeLog(state, body, normalizeRemoteAddress(req.socket.remoteAddress))
    saveState()
    console.log(`已收到日志：${log.source}，退出码=${log.exitCode}`)
    return send(res, 200, { ok: true })
  }

  if (req.method === 'POST' && url.pathname === '/api/message') {
    const body = await parseBody(req)
    const message = storeMessage(state, body, normalizeRemoteAddress(req.socket.remoteAddress))
    saveState()
    return send(res, 200, { ok: true, message })
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/register') {
    const body = await parseBody(req)
    const agent = upsertAgent(state, body, normalizeRemoteAddress(req.socket.remoteAddress))
    saveState()
    console.log(`Agent 已连接：${agent.id}（${agent.platformLabel}，${agent.username}@${agent.computerName}）`)
    return send(res, 200, { ok: true, agentId: agent.id })
  }

  if (req.method === 'GET' && url.pathname === '/api/agent/next') {
    const agent = findAgent(state, url.searchParams.get('agentId') || '')
    touchAgent(state, agent.id)
    const command = agent.queue.shift() || null
    if (command) {
      const job = state.jobs.find((candidate) => candidate.id === command.id)
      if (job) {
        job.status = 'running'
        job.startedAt = new Date().toISOString()
        job.agentId = agent.id
      }
    }
    saveState()
    const format = String(url.searchParams.get('format') || '').toLowerCase()
    if (format === 'shell' || format === 'base64') {
      if (!command) return sendText(res, 200, '')
      const lines = [
        `JOB_ID=${command.id}`,
        `JOB_TITLE_B64=${Buffer.from(command.title || '', 'utf8').toString('base64')}`,
        `JOB_KIND=${command.kind || 'shell'}`,
        `JOB_TIMEOUT_MS=${command.timeoutMs || 1800000}`,
        `JOB_SCRIPT_B64=${Buffer.from(command.script || '', 'utf8').toString('base64')}`,
      ]
      return sendText(res, 200, `${lines.join('\n')}\n`)
    }
    return send(res, 200, command || {})
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/progress') {
    const body = await parseBody(req)
    touchAgent(state, String(body.agentId || ''))
    const job = setJobProgress(state, body)
    saveState()
    return send(res, 200, { ok: true, cancel: Boolean(job?.cancelRequested) })
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/result') {
    const body = await parseBody(req)
    touchAgent(state, String(body.agentId || ''))
    setJobResult(state, body)
    saveState()
    return send(res, 200, { ok: true })
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/cancel') {
    const body = await parseBody(req)
    const job = cancelJob(state, String(body.jobId || body.id || ''))
    saveState()
    return send(res, 200, { ok: true, job })
  }

  if (req.method === 'POST' && url.pathname === '/api/jobs') {
    const body = await parseBody(req)
    const kind = String(body.kind || '').trim()
    if (!kind) return send(res, 400, { error: '缺少任务类型 kind' })
    const params = body.params && typeof body.params === 'object' ? { ...body.params } : {}
    if (body.script != null && params.script == null) params.script = body.script
    if (body.title != null && params.title == null) params.title = body.title
    if (body.timeoutMs != null && params.timeoutMs == null) params.timeoutMs = body.timeoutMs
    if (body.path != null && params.path == null) params.path = body.path
    if (body.artifactName != null && params.artifactName == null) params.artifactName = body.artifactName
    if (body.remotePath != null && params.remotePath == null) params.remotePath = body.remotePath
    if (body.sha256 != null && params.sha256 == null) params.sha256 = body.sha256
    const agent = selectForRequest(req, url, body, kind)
    const job = buildAndQueueJob(agent, kind, params)
    return send(res, 200, job)
  }

  const jobCancelMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/)
  if (req.method === 'POST' && jobCancelMatch) {
    const body = await parseBody(req).catch(() => ({}))
    void body
    const job = cancelJob(state, decodeURIComponent(jobCancelMatch[1]))
    saveState()
    return send(res, 200, { ok: true, job })
  }

  const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/)
  if (req.method === 'GET' && jobMatch) {
    const job = findJob(state, decodeURIComponent(jobMatch[1]))
    return send(res, 200, job)
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/test') {
    return handleAgentCommandPost(req, res, url, 'test', () => ({}))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/preflight') {
    return handleAgentCommandPost(req, res, url, 'preflight', () => ({}))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/capture-screenshot') {
    return handleAgentCommandPost(req, res, url, 'screenshot', () => ({}))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/run-command') {
    return handleAgentCommandPost(req, res, url, 'shell', (body) => ({
      script: body.script,
      title: body.title || '自定义 zsh',
      timeoutMs: body.timeoutMs,
    }))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/run-powershell') {
    return handleAgentCommandPost(req, res, url, 'powershell', (body) => ({
      script: body.script,
      title: body.title || '自定义 PowerShell',
      timeoutMs: body.timeoutMs,
    }))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/run-applescript') {
    return handleAgentCommandPost(req, res, url, 'applescript', (body) => ({
      script: body.script,
      title: body.title || 'AppleScript',
      timeoutMs: body.timeoutMs,
    }))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/fetch-artifact') {
    return handleAgentCommandPost(req, res, url, 'fetch-artifact', (body) => ({
      path: body.path,
      timeoutMs: body.timeoutMs,
    }))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/put-artifact') {
    return handleAgentCommandPost(req, res, url, 'put-artifact', (body) => ({
      artifactName: body.artifactName,
      remotePath: body.remotePath,
      sha256: body.sha256,
      timeoutMs: body.timeoutMs,
    }))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/install-env') {
    return handleAgentCommandPost(req, res, url, 'install-env', () => ({}))
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/install-artifact') {
    return handleAgentCommandPost(req, res, url, 'install-artifact', () => ({}))
  }

  if (req.method === 'POST' && url.pathname === '/api/test-ssh') {
    return send(res, 200, { ok: true, devices: state.devices })
  }

  if (req.method === 'POST' && url.pathname === '/api/agent/screenshot-upload') {
    const filename = url.searchParams.get('filename') || ''
    try {
      const saved = await saveUpload(req, config.screenshotsDir, filename, config.maxScreenshotBytes)
      console.log(`已收到截图：${saved.path}`)
      return send(res, 200, { ok: true, path: saved.path, name: saved.name, size: saved.size })
    } catch (error) {
      return send(res, 400, { error: error.message || String(error) })
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/agent/artifact-upload') {
    const filename = url.searchParams.get('filename') || ''
    const sha256 = url.searchParams.get('sha256') || ''
    try {
      const saved = await saveUpload(req, config.artifactsDir, filename, config.maxArtifactBytes, sha256)
      console.log(`已收到产物：${saved.path}`)
      return send(res, 200, { ok: true, path: saved.path, name: saved.name, size: saved.size, sha256: saved.sha256 })
    } catch (error) {
      return send(res, 400, { error: error.message || String(error) })
    }
  }

  if (req.method === 'GET' && url.pathname.startsWith('/artifacts/')) {
    const filename = path.basename(decodeURIComponent(url.pathname.slice('/artifacts/'.length)))
    const filePath = path.join(config.artifactsDir, filename)
    return streamFile(res, filePath, 'application/octet-stream', {
      'Content-Disposition': `attachment; filename="${headerValue(filename)}"`,
    })
  }
  if (req.method === 'GET' && url.pathname.startsWith('/screenshots/')) {
    const filename = path.basename(decodeURIComponent(url.pathname.slice('/screenshots/'.length)))
    const filePath = path.join(config.screenshotsDir, filename)
    return streamFile(res, filePath, 'image/png')
  }

  return send(res, 404, { error: '找不到请求的资源' })
}

mkdirSync(config.artifactsDir, { recursive: true })
mkdirSync(config.screenshotsDir, { recursive: true })
server.listen(config.port, config.host, () => {
  console.log(`${config.productName} 服务已启动。`)
  console.log(`状态目录：${config.stateDir}`)
  console.log(`产物目录：${config.artifactsDir}`)
  console.log(`认证：${config.tokenAuthRequired ? '已启用 6 位配对码' : '已通过显式配置关闭'}`)
  if (config.tokenAuthRequired) console.log(`配对码：${pairingCode}`)
  if (config.tunnelTarget) console.log(`SSH 反向隧道：${config.tunnelTarget}`)
  console.log('')
  console.log('在控制电脑上打开控制台：')
  console.log(`  ${publicConsoleUrl('127.0.0.1')}`)
  console.log('')
  console.log('在远端电脑上打开以下配对地址（macOS / Windows）：')
  const addresses = config.publicBaseUrl
    ? [new URL(config.publicBaseUrl).hostname]
    : lanAddresses()
  if (addresses.length === 0) console.log(`  ${publicPairingUrl('127.0.0.1')}`)
  else for (const address of addresses) console.log(`  ${publicPairingUrl(address)}`)
  if (config.tunnelTarget) console.log(`  （隧道）http://127.0.0.1:${config.port}/?code=${pairingCode}`)
})
