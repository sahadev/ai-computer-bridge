import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { shouldRequireTokenAuth } from './auth.mjs'

export const productName = 'AI Computer Bridge'
export const version = '0.1.0'
export const defaultPort = 47833
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const ENV_PREFIXES = ['AIBRIDGE', 'MACBRIDGE', 'WINBRIDGE']

export function getEnvValue(env, suffix, fallback = '') {
  for (const prefix of ENV_PREFIXES) {
    const value = env?.[`${prefix}_${suffix}`]
    if (value != null && String(value).trim() !== '') return String(value).trim()
  }
  return fallback
}

export function hasEnvValue(env, suffix) {
  return ENV_PREFIXES.some((prefix) => {
    const value = env?.[`${prefix}_${suffix}`]
    return value != null && String(value).trim() !== ''
  })
}

export function defaultDataDir(env = process.env) {
  const explicit = getEnvValue(env, 'DATA_DIR', '')
  if (explicit) return path.resolve(explicit)
  if (process.platform === 'win32') {
    return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'aibridge')
  }
  return path.join(env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'aibridge')
}

export function normalizePort(value, fallback = defaultPort) {
  const parsed = Number(value ?? fallback)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`端口必须是 1 到 65535 之间的整数：${value}`)
  }
  return parsed
}

export function sanitizeLabel(value) {
  const label = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '')
  return label.slice(0, 32)
}

export function parseAgentLabels(env = process.env) {
  const raw = getEnvValue(env, 'AGENT_LABELS', '')
  if (!raw) return []
  return [...new Set(raw.split(',').map(sanitizeLabel).filter(Boolean))]
}

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(defaultDataDir(env))
  const stateDir = path.resolve(getEnvValue(env, 'STATE_DIR', path.join(dataDir, 'state')))
  const artifactsDir = path.resolve(getEnvValue(env, 'ARTIFACTS_DIR', path.join(dataDir, 'artifacts')))
  const port = normalizePort(getEnvValue(env, 'PORT', String(defaultPort)), defaultPort)
  const host = getEnvValue(env, 'HOST', '0.0.0.0') || '0.0.0.0'
  const publicBaseUrl = getEnvValue(env, 'PUBLIC_URL', '').replace(/\/+$/, '')
  const tunnelTarget = getEnvValue(env, 'TUNNEL_TARGET', '')
  return {
    productName,
    version,
    dataDir,
    stateDir,
    artifactsDir,
    screenshotsDir: path.join(stateDir, 'screenshots'),
    statePath: path.join(stateDir, 'state.json'),
    tokenPath: path.join(stateDir, 'pairing-token'),
    port,
    host,
    publicBaseUrl,
    tunnelTarget,
    tokenAuthRequired: shouldRequireTokenAuth(env),
    pairingCodeEnv: getEnvValue(env, 'PAIRING_CODE', ''),
    pairingTokenEnv: getEnvValue(env, 'PAIRING_TOKEN', ''),
    agentLabels: parseAgentLabels(env),
    sessionCookieName: 'aibridge_session',
    legacyCookieNames: ['macbridge_session', 'winbridge_session'],
    pairingAttemptLimit: 5,
    pairingAttemptWindowMs: 60 * 1000,
    maxArtifactBytes: 512 * 1024 * 1024,
    maxScreenshotBytes: 20 * 1024 * 1024,
    maxJobLogBytes: 200000,
  }
}
