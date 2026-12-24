import test from 'node:test'
import assert from 'node:assert/strict'
import { validateReleaseIdentity } from './release-identity-preflight.mjs'

test('release identity preflight rejects missing, malformed and expired inputs without exposing values', () => {
  for (const site of ['PLATFORM', 'ORGMASTER', 'AIPDM']) {
    const env = { ['DEV012_' + site + '_FIREBASE_API_KEY']: 'a'.repeat(30),
      ['DEV012_' + site + '_FIREBASE_REFRESH_TOKEN']: 'b'.repeat(40) }
    const end = Date.parse('2027-12-22T16:00:00.000Z')
    assert.equal(validateReleaseIdentity(site, env, end - 1).authentication, 'pending_native_smoke')
    assert.throws(() => validateReleaseIdentity(site, {}, end - 1), /MISSING_OR_INVALID/)
    assert.throws(() => validateReleaseIdentity(site, { ...env, ['DEV012_' + site + '_FIREBASE_REFRESH_TOKEN']: 'private value' }, end - 1), /REFRESH_TOKEN_MISSING_OR_INVALID/)
    if (site !== 'PLATFORM') assert.throws(() => validateReleaseIdentity(site, env, end), /GRANT_EXPIRED/)
  }
  assert.throws(() => validateReleaseIdentity('OTHER', {}), /SITE_INVALID/)
})

test('production workflow runs identity preflight before prepare', async () => {
  const { readFile } = await import('node:fs/promises')
  const workflow = await readFile(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml', import.meta.url), 'utf8')
  const preflight = workflow.indexOf('name: Preflight release identity configuration')
  const prepare = workflow.indexOf('name: Execute prepare')
  assert.ok(preflight >= 0 && prepare > preflight)
  assert.ok(workflow.slice(preflight, prepare).includes('release-identity-preflight-cli.mjs ORGMASTER'))
})

test('workflow contract rejects altered preflight credentials and command', async () => {
  const { assertDev040WorkflowSource: validate } = await import('./lib/dev040-orgmaster-independent-release.mjs')
  const { readFile } = await import('node:fs/promises')
  const source = (await readFile(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml', import.meta.url), 'utf8')).replace(/\r\n/gu, '\n')
  const step = 'name: Preflight release identity configuration'
  assert.ok(source.includes(step))
  assert.throws(() => validate(source.replace(step, 'name: skipped identity preflight')))
  assert.throws(() => validate(source.replace('release-identity-preflight-cli.mjs ORGMASTER', 'unverified.mjs ORGMASTER')))
})
