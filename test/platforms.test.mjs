import assert from 'node:assert/strict'
import test from 'node:test'
import * as macos from '../lib/platforms/macos.mjs'
import * as windows from '../lib/platforms/windows.mjs'
import { effectiveLabels, resolvePlatformName } from '../lib/platforms/index.mjs'

test('platform aliases resolve to canonical node platform names', () => {
  assert.equal(resolvePlatformName('macos'), 'darwin')
  assert.equal(resolvePlatformName('windows'), 'win32')
  assert.equal(resolvePlatformName('linux'), 'linux')
  assert.equal(resolvePlatformName('BSD'), null)
})

test('macOS agent script embeds base URL, token, labels and capabilities', () => {
  const script = macos.buildAgentScript({
    baseUrl: 'http://192.168.1.20:47833',
    token: 'secret-token',
    labels: effectiveLabels('darwin', ['worker']),
  })
  assert.match(script, /BASE_URL='http:\/\/192\.168\.1\.20:47833'/)
  assert.match(script, /TOKEN='secret-token'/)
  assert.match(script, /\\"platform\\":\\"darwin\\"/)
  assert.match(script, /LABELS_JSON='\["lan","macos","worker"\]'/)
  assert.match(script, /applescript/)
  assert.match(script, /capabilities/)
})

test('Windows agent script and jobs include PowerShell capabilities', () => {
  const script = windows.buildAgentScript({ baseUrl: 'http://192.168.1.20:47833', token: 'secret-token' })
  assert.match(script, /platform='win32'/)
  assert.match(script, /X-AIBridge-Token/)
  assert.match(script, /'powershell','screenshot','preflight','test','install-env','install-artifact'/)
  const job = windows.buildJob('powershell', { script: 'hostname' }, { baseUrl: 'http://x', token: 't', jobId: 'j1' })
  assert.equal(job.script, 'hostname')
  assert.equal(job.title, '自定义 PowerShell')
})

test('macOS and Windows job builders produce platform-native scripts', () => {
  const macScreenshot = macos.buildJob('screenshot', {}, { baseUrl: 'http://x:1', token: 't', jobId: 'j1' })
  assert.match(macScreenshot.script, /screencapture/)
  assert.match(macScreenshot.script, /screenshot-upload\?jobId=j1/)
  const macFetch = macos.buildJob('fetch-artifact', { path: '/tmp/a b.txt' }, { baseUrl: 'http://x:1', token: 't', jobId: 'j2' })
  assert.match(macFetch.script, /artifact-upload/)
  const macPut = macos.buildJob('put-artifact', { artifactName: 'a.txt', remotePath: '/tmp/a.txt', sha256: 'abc' }, { baseUrl: 'http://x:1', token: 't', jobId: 'j3' })
  assert.match(macPut.script, /shasum -a 256/)
  const winScreenshot = windows.buildJob('screenshot', {}, { baseUrl: 'http://x:1', token: 't', jobId: 'j4' })
  assert.match(winScreenshot.script, /System\.Drawing/)
  const winFetch = windows.buildJob('fetch-artifact', { path: 'C:\\Temp\\a.txt' }, { baseUrl: 'http://x:1', token: 't', jobId: 'j5' })
  assert.match(winFetch.script, /artifact-upload/)
})

test('unsupported job kinds fail with clear errors', () => {
  assert.throws(() => macos.buildJob('powershell', { script: 'x' }, {}), /macOS 不支持任务类型/)
  assert.throws(() => windows.buildJob('applescript', { script: 'x' }, {}), /Windows 不支持任务类型/)
})
