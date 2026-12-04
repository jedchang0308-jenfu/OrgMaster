import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { request } from 'playwright'

// Run only in the owner business-data window, after the administration window.
// Uses the normal two entrypoints, cookies, server guards and CAS writer.
if (!process.argv.includes('--execute') || process.env.NODE_ENV === 'production' || process.env.K_SERVICE) {
  throw Error('Use --execute only in the assigned disposable business-data window')
}
const standalone = 'http://localhost:12111', integrated = 'http://localhost:12010', portal = 'http://localhost:12000'
const output = 'output/dev060-local-host/org-cross-mode-duty-http-result.json'
const http = await request.newContext({ timeout: 120000 }), viewer = await request.newContext({ timeout: 120000 })
const result = { startedAt: new Date().toISOString(), source: 'normal standalone + integrated native HTTP', checks: [] }
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
let originalState, endpoint, lastDescription, changed = false
async function call(context, origin, route, method = 'GET', data, expected = 200) {
  const response = await context.fetch(origin + route, { method, data, headers: { Origin: origin }, maxRedirects: 0 })
  const value = await response.json()
  assert.equal(response.status(), expected, JSON.stringify({ route, status: response.status(), code: value.code ?? value.error }))
  return value
}
const read = origin => call(http, origin, endpoint)
function target(state) {
  assert(state.positions.some(row => row.id === 'dev021-position'))
  const duty = state.duties.find(row => row.id === 'dev021-duty'); assert(duty)
  return duty
}
async function save(origin, description, restore = false) {
  const current = await read(origin), document = structuredClone(current.document), state = document.state
  assert.equal(target(state).description, lastDescription, 'Target changed outside this observation window; do not overwrite')
  const untouched = structuredClone(state)
  target(untouched).description = target(originalState).description
  untouched.dutyPositionRelations = untouched.dutyPositionRelations.filter(row => row.id !== 'dev021-cross-mode-duty-position')
  assert.deepEqual(untouched, originalState, 'Unrelated state changed; hold for readback instead of restoring over it')
  target(state).description = description
  if (restore) state.dutyPositionRelations = structuredClone(originalState.dutyPositionRelations)
  else if (!state.dutyPositionRelations.some(row => row.id === 'dev021-cross-mode-duty-position')) {
    state.dutyPositionRelations.push({ id: 'dev021-cross-mode-duty-position', dutyId: 'dev021-duty', relationType: 'execute',
      target: { kind: 'position', positionId: 'dev021-position' }, isPrimaryExecutor: true, order: 0 })
  }
  // Save the intended state before an unknown HTTP outcome; never blindly retry.
  result.nextWrite = { origin, expectedRevision: current.version.revision, description, restore }
  await writeFile(output, JSON.stringify(result, null, 2) + '\n')
  await call(http, origin, endpoint, 'PUT', { document, expectedVersionRevision: current.version.revision, mode: 'current-maintenance' })
  lastDescription = description; changed = !restore
  const after = await read(origin)
  assert.equal(target(after.document.state).description, description)
  return after
}
try {
  await mkdir('output/dev060-local-host', { recursive: true })
  await call(http, standalone, '/api/auth/development/session', 'POST', { profileId: 'administrator' })
  await call(http, portal, '/api/auth/local-test/session', 'POST', { identityId: 'active' })
  let response = await http.get(integrated + '/api/auth/jenfu-sso/start', { maxRedirects: 0 }); assert.equal(response.status(), 303)
  let next = response.headers().location; assert.equal(new URL(next).origin, portal)
  response = await http.get(next, { maxRedirects: 0 }); assert.equal(response.status(), 303)
  next = response.headers().location; assert.equal(new URL(next).origin, integrated)
  response = await http.get(next, { maxRedirects: 0 }); assert.equal(response.status(), 303)
  assert.equal((await call(http, integrated, '/api/auth/me')).user.principalId, 'local-active')
  const index = await call(http, standalone, '/api/orgmaster/workspace')
  assert.equal((await call(http, integrated, '/api/orgmaster/workspace')).currentVersionId, index.currentVersionId)
  endpoint = '/api/orgmaster/workspace/versions/' + index.currentVersionId
  const initial = await read(standalone)
  originalState = structuredClone(initial.document.state); lastDescription = target(originalState).description
  assert.equal(originalState.dutyPositionRelations.some(row => row.dutyId === 'dev021-duty'), false, 'Expected unlinked test duty before this case')
  assert.deepEqual((await read(integrated)).document.state, originalState)
  result.before = { versionId: index.currentVersionId, revision: initial.version.revision, stateSha256: hash(originalState),
    duty: target(originalState), relations: originalState.dutyPositionRelations }
  const names = (await http.storageState()).cookies.map(row => row.name)
  assert(names.includes('orgmaster_standalone_session') && names.includes('orgmaster_session'))
  result.checks.push('two distinct native cookies coexist; same protected workspace before mutation')
  const first = 'DEV021 linked position standalone ' + result.startedAt
  await save(standalone, first)
  const cross = await read(integrated)
  assert.equal(target(cross.document.state).description, first)
  assert(cross.document.state.dutyPositionRelations.some(row => row.dutyId === 'dev021-duty' && row.target?.positionId === 'dev021-position'))
  result.checks.push('standalone save of position-associated duty; integrated protected read returns exact description and relation')
  const second = 'DEV021 linked position integrated ' + result.startedAt
  await save(integrated, second)
  const latest = await read(standalone); assert.equal(target(latest.document.state).description, second)
  result.checks.push('integrated verified writer saves; standalone protected read returns exact description')
  await call(viewer, standalone, '/api/auth/development/session', 'POST', { profileId: 'employee' })
  const readonly = await call(viewer, standalone, endpoint)
  assert.equal(target(readonly.document.state).description, second)
  const forbidden = structuredClone(readonly.document); target(forbidden.state).description = 'forbidden readonly write'
  await call(viewer, standalone, endpoint, 'PUT', { document: forbidden, expectedVersionRevision: readonly.version.revision, mode: 'current-maintenance' }, 403)
  assert.equal((await read(standalone)).version.revision, readonly.version.revision)
  result.checks.push('ordinary read200; modification403; unchanged revision and value')
  const restored = await save(integrated, result.before.duty.description, true)
  assert.deepEqual(restored.document.state, originalState)
  assert.deepEqual((await read(standalone)).document.state, originalState)
  result.after = { revision: restored.version.revision, stateSha256: hash(restored.document.state) }
  result.checks.push('normal integrated CAS restores original description and all original relations; both modes exact original state')
  result.result = 'PASS'
} catch (error) {
  result.result = 'FAIL'; result.error = String(error.message).split('\n')[0]
  // Leave any unknown outcome for native readback; no silent retry or data rewrite.
  result.needsReadback = changed || Boolean(result.nextWrite)
  process.exitCode = 1
} finally {
  for (const [context, origin] of [[viewer, standalone], [http, standalone], [http, integrated], [http, portal]]) {
    await context.post(origin + '/api/auth/logout', { headers: { Origin: origin } }).catch(() => {})
  }
  await viewer.dispose(); await http.dispose()
  result.completedAt = new Date().toISOString()
  await writeFile(output, JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result))
}
