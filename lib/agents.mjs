import { decodeText } from './state.mjs'
import { sanitizeLabel } from './config.mjs'
import {
  effectiveLabels,
  getPlatform,
  platformCapabilities,
  platformLabel,
  resolvePlatformName,
} from './platforms/index.mjs'

const ONLINE_WINDOW_MS = 60 * 1000

function badRequest(message) {
  const error = new Error(message)
  error.statusCode = 400
  return error
}

function asCleanArray(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => String(item || '').trim()).filter(Boolean))]
}

export function detectPlatform(payload = {}) {
  const explicit = resolvePlatformName(payload.platform)
  if (explicit) return explicit
  if (payload.usernameBase64 || payload.computerNameBase64 || payload.osVersionBase64) return 'darwin'
  return 'win32'
}

export function normalizeAgentRegistration(payload, requestAddress) {
  const id = String(payload.agentId || '').trim()
  if (!id) throw new Error('缺少 agentId')
  const platformName = detectPlatform(payload)
  const adapter = getPlatform(platformName)
  const payloadCapabilities = asCleanArray(payload.capabilities)
  const capabilities = payloadCapabilities.length > 0 ? payloadCapabilities : platformCapabilities(platformName)
  const payloadLabels = Array.isArray(payload.labels)
    ? payload.labels
    : String(payload.labels || '').split(',')
  const labels = payloadLabels.map(sanitizeLabel).filter(Boolean)
  const now = new Date().toISOString()
  return {
    id,
    platform: platformName,
    platformLabel: String(payload.platformLabel || adapter?.label || platformLabel(platformName)),
    username: decodeText(payload, 'username').trim(),
    computerName: decodeText(payload, 'computerName').trim(),
    osVersion: decodeText(payload, 'osVersion').trim(),
    arch: decodeText(payload, 'arch').trim(),
    capabilities: asCleanArray(capabilities),
    labels: labels.length ? labels : effectiveLabels(platformName, []),
    remoteAddress: requestAddress,
    baseUrl: String(payload.baseUrl || '').trim(),
    startedAt: String(payload.startedAt || now),
    lastSeenAt: now,
  }
}

export function upsertAgent(state, payload, requestAddress) {
  const incoming = normalizeAgentRegistration(payload, requestAddress)
  const index = state.agents.findIndex((candidate) => candidate.id === incoming.id)
  if (index >= 0) {
    const existing = state.agents[index]
    state.agents[index] = {
      ...existing,
      ...incoming,
      queue: Array.isArray(existing.queue) ? existing.queue : [],
    }
    return state.agents[index]
  }
  const agent = { ...incoming, queue: [] }
  state.agents.unshift(agent)
  return agent
}

export function findAgent(state, agentId) {
  const agent = state.agents.find((candidate) => candidate.id === agentId)
  if (!agent) throw badRequest(`未知 Agent：${agentId}`)
  if (!Array.isArray(agent.queue)) agent.queue = []
  return agent
}

export function touchAgent(state, agentId) {
  const agent = state.agents.find((candidate) => candidate.id === agentId)
  if (agent) agent.lastSeenAt = new Date().toISOString()
  return agent
}

export function agentBaseUrl(agent, port) {
  return String(agent?.baseUrl || '').trim() || `http://127.0.0.1:${port}`
}

export function isAgentOnline(agent, now = Date.now()) {
  const timestamp = Date.parse(agent?.lastSeenAt || '')
  return Number.isFinite(timestamp) && now - timestamp <= ONLINE_WINDOW_MS
}

function matchesSelector(agent, selector) {
  const raw = String(selector || '').trim()
  if (!raw) return false
  if (raw.toLowerCase().startsWith('platform:')) {
    const value = raw.slice('platform:'.length)
    const resolved = resolvePlatformName(value)
    if (!resolved) throw new Error(`未知平台：${value}`)
    return agent.platform === resolved
  }
  if (raw.toLowerCase().startsWith('label:')) {
    const wanted = sanitizeLabel(raw.slice('label:'.length))
    return (agent.labels || []).some((label) => sanitizeLabel(label) === wanted)
  }
  if (raw.toLowerCase().startsWith('name:')) {
    const wanted = raw.slice('name:'.length).trim().toLowerCase()
    return [agent.computerName, agent.username, agent.id].some((value) =>
      String(value || '').toLowerCase().includes(wanted),
    )
  }
  const lower = raw.toLowerCase()
  if (agent.id === raw) return true
  if (agent.id.toLowerCase().startsWith(lower)) return true
  return [agent.computerName, agent.username].some((value) => String(value || '').toLowerCase().includes(lower))
}

export function describeAgent(agent) {
  const name = [agent.username, agent.computerName].filter(Boolean).join('@') || agent.id
  return `${name} [${agent.platformLabel || agent.platform}]`
}

export function checkCapability(agent, kind) {
  if (!kind) return
  const capabilities = Array.isArray(agent.capabilities) ? agent.capabilities : []
  if (!capabilities.includes(kind)) {
    throw badRequest(
      `Agent ${describeAgent(agent)} 不支持任务类型“${kind}”（能力：${capabilities.join(', ') || '无'}）`,
    )
  }
}

export function selectAgent(state, selector, { kind } = {}) {
  const rawSelector = String(selector || '').trim()
  const sorted = [...state.agents].sort((a, b) => String(b.lastSeenAt).localeCompare(String(a.lastSeenAt)))
  let selected = null

  if (rawSelector) {
    const matches = sorted.filter((agent) => matchesSelector(agent, rawSelector))
    if (matches.length === 0) throw badRequest(`找不到匹配的 Agent：${rawSelector}`)
    if (matches.length > 1) {
      const exact = sorted.find((agent) => agent.id === rawSelector)
      if (exact) selected = exact
      else {
        const recent = matches.filter((agent) => isAgentOnline(agent))
        if (recent.length === 1) selected = recent[0]
        else {
          const candidates = matches.map(describeAgent).join('；')
          throw badRequest(`有多个 Agent 匹配“${rawSelector}”：${candidates}。请使用更精确的 --agent`)
        }
      }
    } else {
      selected = matches[0]
    }
  } else {
    const defaultAgent = state.defaultAgentId
      ? sorted.find((agent) => agent.id === state.defaultAgentId)
      : null
    if (defaultAgent) selected = defaultAgent
    else if (sorted.length === 1) selected = sorted[0]
    else if (sorted.length === 0) throw badRequest('没有已连接的 Agent')
    else {
      const online = sorted.filter((agent) => isAgentOnline(agent))
      if (online.length === 1) selected = online[0]
      else if (online.length === 0) throw badRequest('没有在线的 Agent，请先在远端启动 Agent')
      else {
        const candidates = online.map(describeAgent).join('；')
        throw badRequest(`存在多个在线 Agent，请使用 --agent 指定目标：${candidates}`)
      }
    }
  }

  checkCapability(selected, kind)
  return selected
}

export function publicAgentView(state, agent) {
  const now = Date.now()
  const busy = state.jobs.some(
    (job) => job.agentId === agent.id && ['running', 'cancelling'].includes(job.status),
  )
  const online = isAgentOnline(agent, now)
  return {
    ...agent,
    online,
    status: busy ? 'busy' : online ? 'idle' : 'offline',
    queueLength: (agent.queue || []).length,
    queue: (agent.queue || []).map((command) => ({
      id: command.id,
      kind: command.kind,
      title: command.title,
      timeoutMs: command.timeoutMs,
    })),
  }
}
