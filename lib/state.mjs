import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const SCHEMA_VERSION = 2

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function normalizeAgent(agent) {
  const normalized = { ...agent }
  normalized.id = String(agent.id || '').trim()
  normalized.platform = String(agent.platform || 'unknown').trim()
  normalized.platformLabel = String(agent.platformLabel || agent.platform || 'Unknown').trim()
  normalized.username = String(agent.username || '').trim()
  normalized.computerName = String(agent.computerName || '').trim()
  normalized.osVersion = String(agent.osVersion || '').trim()
  normalized.arch = String(agent.arch || '').trim()
  normalized.baseUrl = String(agent.baseUrl || '').trim()
  normalized.remoteAddress = agent.remoteAddress || null
  normalized.startedAt = agent.startedAt || new Date().toISOString()
  normalized.lastSeenAt = agent.lastSeenAt || new Date().toISOString()
  normalized.capabilities = asArray(agent.capabilities).map(String).filter(Boolean)
  normalized.labels = asArray(agent.labels).map(String).filter(Boolean)
  normalized.queue = asArray(agent.queue)
    .filter((command) => command && command.id)
    .map((command) => ({
      id: String(command.id),
      kind: String(command.kind || 'shell'),
      title: String(command.title || '任务'),
      script: String(command.script || ''),
      timeoutMs: Number(command.timeoutMs) || 30 * 60 * 1000,
    }))
  return normalized
}

function normalizeJob(job) {
  const normalized = { ...job }
  normalized.id = String(job.id || '').trim()
  normalized.agentId = job.agentId ? String(job.agentId) : null
  normalized.kind = String(job.kind || 'shell')
  normalized.title = String(job.title || job.command || '任务')
  normalized.command = String(job.command || `[agent] ${normalized.title}`)
  normalized.status = String(job.status || 'queued')
  normalized.exitCode = job.exitCode == null ? null : Number(job.exitCode)
  normalized.cancelRequested = Boolean(job.cancelRequested)
  normalized.log = typeof job.log === 'string' ? job.log : ''
  normalized.createdAt = job.createdAt || job.startedAt || new Date().toISOString()
  normalized.startedAt = job.startedAt || normalized.createdAt
  normalized.finishedAt = job.finishedAt || null
  if (job.timeoutMs != null) normalized.timeoutMs = Number(job.timeoutMs)
  delete normalized.script
  return normalized
}

function normalizeDevice(device) {
  return {
    username: String(device.username || '').trim(),
    computerName: String(device.computerName || '').trim(),
    port: Number(device.port || 22),
    addresses: asArray(device.addresses).map(String).filter(Boolean),
    pairedAt: device.pairedAt || new Date().toISOString(),
  }
}

export function normalizeState(raw) {
  const state = raw && typeof raw === 'object' ? { ...raw } : {}
  state.schemaVersion = SCHEMA_VERSION
  state.agents = asArray(state.agents).map(normalizeAgent).filter((agent) => agent.id)
  state.jobs = asArray(state.jobs).map(normalizeJob)
  state.logs = asArray(state.logs)
  state.messages = asArray(state.messages)
  state.devices = asArray(state.devices).map(normalizeDevice)
  if (state.defaultAgentId != null) state.defaultAgentId = String(state.defaultAgentId)
  state.jobs = state.jobs.slice(0, 200)
  state.logs = state.logs.slice(0, 80)
  state.messages = state.messages.slice(0, 80)
  state.devices = state.devices.slice(0, 80)
  return state
}

export function createStateStore(statePath) {
  let rawState = null
  if (existsSync(statePath)) {
    try {
      rawState = JSON.parse(readFileSync(statePath, 'utf8'))
    } catch {
      rawState = null
    }
  }
  const state = normalizeState(rawState)
  const dir = path.dirname(statePath)

  function save() {
    mkdirSync(dir, { recursive: true })
    const tempPath = `${statePath}.${process.pid}.tmp`
    writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`)
    renameSync(tempPath, statePath)
  }

  if (!rawState) save()
  return { state, save, statePath }
}

export function decodeText(payload, name) {
  const encoded = payload?.[`${name}Base64`]
  if (typeof encoded === 'string' && encoded.length > 0) {
    try {
      return Buffer.from(encoded, 'base64').toString('utf8')
    } catch {
      return ''
    }
  }
  return payload?.[name] == null ? '' : String(payload[name])
}
