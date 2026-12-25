import * as macos from './macos.mjs'
import * as windows from './windows.mjs'
import * as linux from './linux.mjs'

export const platformMap = {
  darwin: macos,
  win32: windows,
  linux,
}

const aliases = {
  mac: 'darwin',
  macos: 'darwin',
  darwin: 'darwin',
  win: 'win32',
  windows: 'win32',
  win32: 'win32',
  linux: 'linux',
}

export function resolvePlatformName(value) {
  return aliases[String(value || '').trim().toLowerCase()] || null
}

export function getPlatform(name) {
  const resolved = resolvePlatformName(name) || name
  return platformMap[resolved] || null
}

export function getPlatformAdapter(name) {
  const adapter = getPlatform(name)
  if (!adapter) return null
  return adapter
}

export function effectiveLabels(platformName, configuredLabels = []) {
  const adapter = getPlatform(platformName)
  const defaults = adapter?.defaultLabels || []
  const labels = [...defaults, ...(Array.isArray(configuredLabels) ? configuredLabels : [])]
  return [...new Set(labels.map((item) => String(item || '').trim().toLowerCase()).filter(Boolean))]
}

export function platformCapabilities(platformName) {
  return getPlatform(platformName)?.capabilities || []
}

export function platformLabel(platformName) {
  return getPlatform(platformName)?.label || String(platformName || 'Unknown')
}
