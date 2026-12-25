import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeState, decodeText } from '../lib/state.mjs'
import { normalizeAgentRegistration, selectAgent } from '../lib/agents.mjs'

test('state normalization migrates legacy fields and drops job scripts', () => {
  const state = normalizeState({
    agents: [{ id: 'legacy', queue: [{ id: 'j1', title: 'x', script: 'echo hi', timeoutMs: 1000 }] }],
    jobs: [{ id: 'j1', command: '[agent] x', script: 'secret-token', log: 'done' }],
  })
  assert.equal(state.schemaVersion, 2)
  assert.equal(state.agents[0].queue[0].script, 'echo hi')
  assert.equal(state.jobs[0].script, undefined)
  assert.equal(state.jobs[0].command, '[agent] x')
})

test('decodeText prefers base64 fields', () => {
  assert.equal(decodeText({ usernameBase64: Buffer.from('ray').toString('base64') }, 'username'), 'ray')
  assert.equal(decodeText({ username: 'ray' }, 'username'), 'ray')
})

test('legacy macOS registration infers darwin platform and default capabilities', () => {
  const agent = normalizeAgentRegistration({
    agentId: 'mac-1',
    usernameBase64: Buffer.from('ray').toString('base64'),
    computerNameBase64: Buffer.from('Ray Mac').toString('base64'),
  }, '192.168.1.20')
  assert.equal(agent.platform, 'darwin')
  assert.ok(agent.capabilities.includes('shell'))
  assert.ok(agent.capabilities.includes('applescript'))
  assert.deepEqual(agent.labels, ['lan', 'macos'])
})

test('agent selector supports id, platform and label selectors and capability checks', () => {
  const state = normalizeState({
    agents: [
      { id: 'mac-a', platform: 'darwin', capabilities: ['shell'], lastSeenAt: new Date().toISOString(), labels: ['worker'] },
      { id: 'win-a', platform: 'win32', capabilities: ['powershell'], lastSeenAt: new Date().toISOString(), labels: ['builder'] },
    ],
  })
  assert.equal(selectAgent(state, 'mac-a').id, 'mac-a')
  assert.equal(selectAgent(state, 'platform:win32').id, 'win-a')
  assert.equal(selectAgent(state, 'label:worker').id, 'mac-a')
  assert.throws(() => selectAgent(state, 'win-a', { kind: 'applescript' }), /不支持任务类型/)
  assert.throws(() => selectAgent(state, ''), /多个在线 Agent/)
})
