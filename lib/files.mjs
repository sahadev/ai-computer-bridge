import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

export function listFiles(dir, hrefPrefix) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .map((name) => {
      const filePath = path.join(dir, name)
      try {
        const stat = statSync(filePath)
        if (!stat.isFile()) return null
        return {
          name,
          size: stat.size,
          mtime: stat.mtime.toISOString(),
          href: `${hrefPrefix}/${encodeURIComponent(name)}`,
        }
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)))
}

export function artifacts(artifactsDir) {
  return listFiles(artifactsDir, '/artifacts')
}

export function screenshots(screenshotsDir) {
  return listFiles(screenshotsDir, '/screenshots')
}

export function latestInstaller(artifactsDir) {
  return artifacts(artifactsDir).find((artifact) => /\.(exe|msi)$/i.test(artifact.name)) || null
}

export function storeLog(state, payload, requestAddress) {
  const logText =
    typeof payload.log === 'string'
      ? payload.log
      : payload.log == null
        ? ''
        : JSON.stringify(payload.log, null, 2)
  const log = {
    source: String(payload.source || 'agent').trim(),
    agentId: payload.agentId ? String(payload.agentId) : null,
    username: String(payload.username || '').trim(),
    computerName: String(payload.computerName || '').trim(),
    exitCode: payload.exitCode ?? null,
    remoteAddress: requestAddress,
    receivedAt: new Date().toISOString(),
    log: logText,
    diagnostics: payload.diagnostics ?? null,
  }
  state.logs.unshift(log)
  state.logs = state.logs.slice(0, 80)
  return log
}

export function normalizeMessageDirection(value) {
  const direction = String(value || '').trim().toLowerCase()
  if (direction === 'mac' || direction === 'macos' || direction === 'control') return 'control'
  if (direction === 'windows' || direction === 'win' || direction === 'remote' || direction === 'agent') return 'remote'
  return direction || 'remote'
}

export function storeMessage(state, payload, requestAddress) {
  const message = {
    id: `msg_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
    direction: normalizeMessageDirection(payload.direction),
    author: String(payload.author || '').trim(),
    text: String(payload.text || '').trim().slice(0, 4000),
    agentId: payload.agentId ? String(payload.agentId) : null,
    remoteAddress: requestAddress,
    createdAt: new Date().toISOString(),
  }
  state.messages.unshift(message)
  state.messages = state.messages.slice(0, 80)
  return message
}

export function upsertDevice(state, device, requestAddress) {
  const addresses = Array.isArray(device.addresses) ? device.addresses.filter(Boolean) : []
  if (requestAddress && !addresses.includes(requestAddress)) addresses.unshift(requestAddress)
  const normalized = {
    username: String(device.username || '').trim(),
    computerName: String(device.computerName || '').trim(),
    port: Number(device.port || 22),
    addresses: [...new Set(addresses)],
    pairedAt: new Date().toISOString(),
  }
  if (!normalized.username || !normalized.computerName || normalized.addresses.length === 0) {
    throw new Error('缺少 username、computerName 或 addresses')
  }
  const index = state.devices.findIndex(
    (existing) => existing.username === normalized.username && existing.computerName === normalized.computerName,
  )
  if (index >= 0) state.devices[index] = normalized
  else state.devices.unshift(normalized)
  return normalized
}
