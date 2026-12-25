import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatPairingCode,
  isSixDigitPairingCode,
  pairingCodeDecisions,
  resolveCredentialAuthorization,
  resolvePairingCodeDecision,
  shouldRequireTokenAuth,
} from '../lib/auth.mjs'

test('token authentication is secure by default and supports legacy bypass flags', () => {
  assert.equal(shouldRequireTokenAuth({}), true)
  assert.equal(shouldRequireTokenAuth({ AIBRIDGE_AUTH_DISABLED: '1' }), false)
  assert.equal(shouldRequireTokenAuth({ MACBRIDGE_AUTH_DISABLED: 'true' }), false)
  assert.equal(shouldRequireTokenAuth({ WINBRIDGE_AUTH_DISABLED: 'yes' }), false)
})

test('six-digit pairing codes preserve leading zeroes', () => {
  assert.equal(formatPairingCode(42), '000042')
  assert.equal(isSixDigitPairingCode('000042'), true)
  assert.equal(isSixDigitPairingCode('42'), false)
  assert.equal(isSixDigitPairingCode('12345x'), false)
})

test('strong credentials authorize through header, legacy headers, bearer, query and cookie', () => {
  const base = { authRequired: true, expectedToken: 'strong-token' }
  assert.equal(resolveCredentialAuthorization({ ...base, headerToken: 'strong-token' }), true)
  assert.equal(resolveCredentialAuthorization({ ...base, extraHeaderTokens: ['strong-token'] }), true)
  assert.equal(resolveCredentialAuthorization({ ...base, bearerToken: 'strong-token' }), true)
  assert.equal(resolveCredentialAuthorization({ ...base, queryToken: 'strong-token' }), true)
  assert.equal(resolveCredentialAuthorization({ ...base, cookieToken: 'strong-token' }), true)
  assert.equal(resolveCredentialAuthorization({ ...base, headerToken: 'wrong' }), false)
  assert.equal(resolveCredentialAuthorization({ authRequired: false }), true)
})

test('pairing decisions cover every mutually exclusive outcome', () => {
  const cases = [
    [{ authRequired: false }, pairingCodeDecisions.authDisabled],
    [{ authRequired: true, hasCode: false }, pairingCodeDecisions.notSubmitted],
    [{ authRequired: true, hasCode: true, codeMatches: true, rateLimited: true }, pairingCodeDecisions.rateLimited],
    [{ authRequired: true, hasCode: true, codeMatches: true, rateLimited: false }, pairingCodeDecisions.accepted],
    [{ authRequired: true, hasCode: true, codeMatches: false, rateLimited: false }, pairingCodeDecisions.rejected],
  ]
  for (const [input, expected] of cases) assert.equal(resolvePairingCodeDecision(input), expected)
})
