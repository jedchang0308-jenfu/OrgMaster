import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { createHoldingServer } from './dev038-platform-holding-server.mjs'
import { captureMaintenanceBaseline, buildHoldingTemplate, buildHoldingPatch, buildMaintenanceTrafficPatch, assertHoldingRevision, assertRetiredRevisions, buildRestoreTemplatePatch, assertMaintenanceServingBaseline } from './lib/dev038-db-free-maintenance.mjs'

const descriptor = { applicationId: 'platform', projectId: 'jenfu-platform-prod', region: 'asia-east1', serviceName: 'jenfu-platform-prod', runtimeServiceAccount: 'platform-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com', poolMax: 4, canonicalOrigin: 'https://jenfu-platform-prod-9536592944.asia-east1.run.app' }
const old = 'jenfu-platform-prod-old', hold = 'jenfu-platform-prod-dev038-hold-abcdef123456', restore = 'jenfu-platform-prod-dev038-restore-abcdef123456'
const image = `asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner@sha256:${'a'.repeat(64)}`
const service = { name: 'projects/jenfu-platform-prod/locations/asia-east1/services/jenfu-platform-prod', etag: 'v1', generation: '1', observedGeneration: '1', terminalCondition: { state: 'CONDITION_SUCCEEDED' }, template: { revision: old, serviceAccount: descriptor.runtimeServiceAccount, scaling: { maxInstanceCount: 1 }, containers: [{ name: 'platform', image: 'original', env: [{ name: 'SECRET', valueSource: { secretKeyRef: { secret: 'original', version: '1' } } }] }], vpcAccess: { networkInterfaces: [{ network: 'existing' }] } }, traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 100 }], trafficStatuses: [{ revision: old, percent: 100 }] }
const baseline = () => captureMaintenanceBaseline({ descriptor, service, sourceRevision: 'b'.repeat(40) })

test('holding replaces the entire template with builtins-only command and no DB material', () => {
  const b = baseline(), template = buildHoldingTemplate({ descriptor, image, revision: hold })
  const patch = buildHoldingPatch({ descriptor, baseline: b, current: service, image, revision: hold })
  assert.deepEqual(patch.template, template)
  assert.equal(template.containers[0].resources.cpuIdle, true)
  assert.equal(JSON.stringify(template).includes('secretKeyRef'), false)
  const revision = { ...template, name: `${service.name}/revisions/${hold}`, conditions: [{ type: 'Ready', state: 'CONDITION_SUCCEEDED' }] }
  assert.equal(assertHoldingRevision({ descriptor, revision, image }).poolMax, 0)
  for (const mutation of [r => { delete r.containers[0].resources.cpuIdle }, r => { r.containers[0].resources.cpuIdle = false }, r => { r.vpcAccess = {} }, r => { r.volumes = [{}] }, r => { r.containers.push({}) }, r => { r.containers[0].env.push({ name: 'DB', value: 'x' }) }, r => { r.containers[0].volumeMounts = [{}] }]) {
    const changed = structuredClone(revision); mutation(changed)
    assert.throws(() => assertHoldingRevision({ descriptor, revision: changed, image }), /NOT_DB_FREE/)
  }
})
test('stale snapshot, owner change, mutable image and modified baseline fail closed', () => {
  assert.throws(() => buildHoldingPatch({ descriptor, baseline: baseline(), current: { ...service, etag: 'other' }, image, revision: hold }), /BASELINE_DRIFT/)
  const b = baseline(); b.service.template.containers[0].image = 'tampered'
  assert.throws(() => buildHoldingPatch({ descriptor, baseline: b, current: service, image, revision: hold }), /BASELINE_HASH/)
  assert.throws(() => buildHoldingTemplate({ descriptor: { ...descriptor, serviceName: 'orgmaster-prod' }, image, revision: hold }), /DESCRIPTOR/)
  assert.throws(() => buildHoldingTemplate({ descriptor, image: image.split('@')[0] + ':latest', revision: hold }), /IMAGE/)
})
test('traffic removes all previous tags and restore rebuilds the exact original configuration', () => {
  const b = baseline(), current = { ...service, etag: 'v2' }
  assert.deepEqual(buildMaintenanceTrafficPatch({ descriptor, current, revision: hold }).traffic, [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision: hold, percent: 100 }])
  const restored = buildRestoreTemplatePatch({ descriptor, baseline: b, current, revision: restore })
  assert.deepEqual(restored.template, { ...service.template, revision: restore })
  assert.equal(restored.etag, 'v2')
})
test('0% and unknown revision activity are insufficient; every DB revision must be natively retired', () => {
  const b = baseline(), retired = { metadata: { name: old }, status: { conditions: [{ type: 'Active', status: 'False', reason: 'Retired' }] } }
  assert.equal(assertRetiredRevisions({ descriptor, baseline: b, revisions: [retired] }).status, 'PASS')
  assert.throws(() => assertRetiredRevisions({ descriptor, baseline: b, revisions: [{ metadata: { name: old }, status: { conditions: [{ type: 'Active', status: 'True' }] } }] }), /NOT_RETIRED/)
  assert.throws(() => assertRetiredRevisions({ descriptor, baseline: b, revisions: [retired, { metadata: { name: old + '-unknown' } }] }), /NOT_RETIRED/)
  const template = buildHoldingTemplate({ descriptor, image, revision: hold })
  const proof = assertHoldingRevision({ descriptor, image, revision: { ...template, name: `${service.name}/revisions/${hold}`, conditions: [{ type: 'Ready', state: 'CONDITION_SUCCEEDED' }] } })
  const nativeHolding = { metadata: { name: hold }, spec: { containers: [{ image }] }, status: { conditions: [{ type: 'Active', status: 'True' }] } }
  assert.equal(assertRetiredRevisions({ descriptor, baseline: b, revisions: [retired, nativeHolding], holdingProof: proof }).status, 'PASS')
  assert.throws(() => assertRetiredRevisions({ descriptor, baseline: b, revisions: [retired, nativeHolding], holdingProof: { ...proof } }), /NOT_RETIRED/)
  assert.throws(() => assertRetiredRevisions({ descriptor, baseline: b, revisions: [retired, { ...nativeHolding, metadata: { name: hold + '-unknown' } }], holdingProof: proof }), /NOT_RETIRED/)
})
test('rollback baseline must match the actual serving revision and sealed app/proxy runtime, allowing only proven manifest resolution', () => {
  const source = structuredClone(service)
  source.latestCreatedRevision = `${service.name}/revisions/${old}`; source.latestReadyRevision = source.latestCreatedRevision
  source.template.containers.push({ name: 'cloud-sql-proxy', image: `gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.22.0@sha256:${'b'.repeat(64)}` })
  const resolvedProxyImage = `gcr.io/cloud-sql-connectors/cloud-sql-proxy@sha256:${'c'.repeat(64)}`
  const native = { ...structuredClone(source.template), name: `${service.name}/revisions/${old}`, conditions: [{ type: 'Ready', state: 'CONDITION_SUCCEEDED' }] }
  native.containers[1].image = resolvedProxyImage
  const input = { descriptor, service: source, servingRevision: native, expectedTemplate: source.template, resolvedProxyImage }
  assert.equal(assertMaintenanceServingBaseline(input).revision, old)
  assert.throws(() => assertMaintenanceServingBaseline({ ...input, service: { ...source, latestCreatedRevision: old + '-unserved' } }), /BASELINE_MISMATCH/)
  const changed = structuredClone(native); changed.containers[0].image = 'other-image'
  assert.throws(() => assertMaintenanceServingBaseline({ ...input, servingRevision: changed }), /BASELINE_MISMATCH/)
  const injected = structuredClone(source); injected.template.containers[0].env.push({ name: 'INJECTED', value: '1' })
  assert.throws(() => assertMaintenanceServingBaseline({ ...input, service: injected }), /BASELINE_MISMATCH/)
})
test('actual holding HTTP is healthy but all application paths return 503 without sessions', async () => {
  const server = createHoldingServer('platform')
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  try {
    assert.equal((await fetch(origin + '/healthz')).status, 200)
    for (const route of ['/', '/api/auth/me', '/api/sso/token', '/api/auth/google/start']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 503); assert.equal(response.headers.get('set-cookie'), null)
      assert.equal(response.headers.get('cache-control'), 'no-store')
    }
  } finally { await new Promise(resolve => server.close(resolve)) }
})
