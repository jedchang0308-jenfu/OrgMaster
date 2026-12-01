import { createHash } from 'node:crypto'

const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]` : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}` : JSON.stringify(value)
const hash = value => createHash('sha256').update(canonical(value)).digest('hex')
const fail = code => { throw Object.assign(new Error(code), { code }) }
const name = d => `projects/${d.projectId}/locations/${d.region}/services/${d.serviceName}`
const short = value => String(value ?? '').split('/').at(-1)
const imagePattern = /^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/(?:platform-release\/platform-migration-runner|orgmaster-release\/orgmaster-migration-runner)@sha256:[a-f0-9]{64}$/u
const holdingProofs = new WeakSet()
const restoreProofs = new WeakSet()

function descriptor(d) {
  const owners = { platform: ['jenfu-platform-prod', 4, 'platform-prod-runtime'], orgmaster: ['orgmaster-prod', 6, 'orgmaster-prod-runtime'] }
  const row = owners[d?.applicationId]
  if (!row || d.projectId !== 'jenfu-platform-prod' || d.region !== 'asia-east1' || d.serviceName !== row[0] || d.poolMax !== row[1]
    || d.runtimeServiceAccount !== `${row[2]}@jenfu-platform-prod.iam.gserviceaccount.com`
    || d.canonicalOrigin !== `https://${row[0]}-9536592944.asia-east1.run.app`) fail('DEV038_MAINTENANCE_DESCRIPTOR_INVALID')
  return d
}
function revisionName(d, revision) {
  if (!new RegExp(`^${d.serviceName}-dev038-(hold|restore)-[a-f0-9]{12}$`, 'u').test(revision ?? '')) fail('DEV038_MAINTENANCE_REVISION_INVALID')
}
function settled(d, service) {
  descriptor(d)
  if (service?.name !== name(d) || !service.etag || service.reconciling === true || service.terminalCondition?.state !== 'CONDITION_SUCCEEDED'
    || String(service.generation) !== String(service.observedGeneration)) fail('DEV038_MAINTENANCE_SERVICE_NOT_SETTLED')
}
export function captureMaintenanceBaseline({ descriptor: d, service, sourceRevision, servingRevision }) {
  settled(d, service)
  if (!/^[a-f0-9]{40}$/u.test(sourceRevision ?? '') || !Array.isArray(service.traffic) || !service.traffic.length
    || service.template?.serviceAccount !== d.runtimeServiceAccount || service.template?.scaling?.maxInstanceCount !== 1) fail('DEV038_MAINTENANCE_BASELINE_INVALID')
  const resolved = service.trafficStatuses
  if (!Array.isArray(resolved) || resolved.some(row => !short(row.revision).startsWith(`${d.serviceName}-`))
    || resolved.reduce((sum, row) => sum + Number(row.percent ?? 0), 0) !== 100) fail('DEV038_MAINTENANCE_TRAFFIC_UNRESOLVED')
  const core = { schemaVersion: 'jenfu.dev038.db-free-maintenance-baseline.v1', descriptor: d, sourceRevision,
    service: structuredClone(service), originalRevisions: [...new Set(resolved.map(row => short(row.revision)))].sort(),
    ...(servingRevision ? { servingRuntimeImages: Object.fromEntries(servingRevision.containers.map(row => [row.name, row.image])) } : {}) }
  return { ...core, baselineSha256: hash(core) }
}
function baseline(d, value) {
  const { baselineSha256, ...core } = value ?? {}
  if (hash(core) !== baselineSha256 || canonical(core.descriptor) !== canonical(descriptor(d)) || core.schemaVersion !== 'jenfu.dev038.db-free-maintenance-baseline.v1') fail('DEV038_MAINTENANCE_BASELINE_HASH_INVALID')
}
export function buildHoldingTemplate({ descriptor: d, image, revision }) {
  descriptor(d); revisionName(d, revision)
  if (!revision.includes('-hold-') || !imagePattern.test(image ?? '') || !image.includes(`/${d.applicationId === 'platform' ? 'platform' : 'orgmaster'}-release/`)) fail('DEV038_MAINTENANCE_IMAGE_INVALID')
  return { revision, serviceAccount: d.runtimeServiceAccount, scaling: { minInstanceCount: 0, maxInstanceCount: 1 }, timeout: '10s', maxInstanceRequestConcurrency: 20,
    containers: [{ name: 'holding', image, command: ['node'], args: ['scripts/dev038-platform-holding-server.mjs'],
      env: [{ name: 'DEV038_HOLDING_OWNER', value: d.applicationId }], ports: [{ name: 'http1', containerPort: 8080 }],
      resources: { limits: { cpu: '1', memory: '256Mi' }, cpuIdle: true }, startupProbe: { httpGet: { path: '/healthz', port: 8080 } } }] }
}
export function buildHoldingPatch({ descriptor: d, baseline: b, current, image, revision }) {
  baseline(d, b); settled(d, current)
  if (current.etag !== b.service.etag || hash(current.template) !== hash(b.service.template) || hash(current.traffic) !== hash(b.service.traffic)) fail('DEV038_MAINTENANCE_BASELINE_DRIFT')
  return { name: name(d), etag: current.etag, template: buildHoldingTemplate({ descriptor: d, image, revision }) }
}
export function assertHoldingRevision({ descriptor: d, revision, image }) {
  descriptor(d)
  const id = short(revision?.name)
  const expected = buildHoldingTemplate({ descriptor: d, image, revision: id })
  const ready = revision.conditions?.find(row => row.type === 'Ready')
  if (ready?.state !== 'CONDITION_SUCCEEDED' || revision.serviceAccount !== d.runtimeServiceAccount || revision.vpcAccess
    || (revision.volumes?.length ?? 0) || revision.containers?.length !== 1 || hash(revision.containers[0].env ?? []) !== hash(expected.containers[0].env)
    || revision.containers[0].image !== image || hash(revision.containers[0].command) !== hash(['node'])
    || hash(revision.containers[0].args) !== hash(expected.containers[0].args) || (revision.containers[0].volumeMounts?.length ?? 0)
    || revision.scaling?.maxInstanceCount !== 1 || revision.maxInstanceRequestConcurrency !== 20 || revision.timeout !== '10s'
    || revision.containers[0].name !== 'holding' || hash(revision.containers[0].ports) !== hash(expected.containers[0].ports)
    || hash(revision.containers[0].resources?.limits) !== hash(expected.containers[0].resources.limits) || revision.containers[0].resources?.cpuIdle !== true
    || hash(revision.containers[0].startupProbe?.httpGet) !== hash(expected.containers[0].startupProbe.httpGet)) fail('DEV038_MAINTENANCE_HOLDING_NOT_DB_FREE')
  const proof = { revision: id, image, poolMax: 0, dbFree: true, templateSha256: hash(expected) }
  holdingProofs.add(proof)
  return proof
}
export function buildMaintenanceTrafficPatch({ descriptor: d, current, revision }) {
  settled(d, current); revisionName(d, revision)
  return { name: name(d), etag: current.etag, traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision, percent: 100 }] }
}
export function assertRetiredRevisions({ descriptor: d, baseline: b, revisions, holdingProof, restoreProof }) {
  baseline(d, b)
  if (!Array.isArray(revisions) || !revisions.length || revisions.some(row => !row.metadata?.name?.startsWith(`${d.serviceName}-`))) fail('DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID')
  // Includes every original traffic/tag target. Native v1 Active=False/Retired is
  // required; 0% traffic alone leaves tagged revisions callable and is insufficient.
  for (const id of b.originalRevisions) {
    const row = revisions.find(value => value.metadata?.name === id)
    const active = row?.status?.conditions?.find(value => value.type === 'Active')
    if (active?.status !== 'False' || active.reason !== 'Retired') fail('DEV038_MAINTENANCE_OLD_REVISION_NOT_RETIRED')
  }
  for (const row of revisions) {
    if (holdingProofs.has(holdingProof) && row.metadata.name === holdingProof.revision) {
      if (row.spec?.containers?.length !== 1 || row.spec.containers[0].image !== holdingProof.image) fail('DEV038_MAINTENANCE_HOLDING_NOT_DB_FREE')
      continue
    }
    if (restoreProofs.has(restoreProof) && row.metadata.name === restoreProof.revision) {
      if (hash((row.spec?.containers ?? []).map(c => ({ name: c.name, image: c.image?.replace(/:[^/@]+(?=@sha256:)/u, '') })).sort((a, b) => a.name.localeCompare(b.name))) !== restoreProof.imagesSha256) fail('DEV038_MAINTENANCE_RESTORE_READBACK_INVALID')
      continue
    }
    const active = row.status?.conditions?.find(value => value.type === 'Active')
    if (active?.status !== 'False' || active.reason !== 'Retired') fail('DEV038_MAINTENANCE_OLD_REVISION_NOT_RETIRED')
  }
  return { status: 'PASS', retiredRevisions: b.originalRevisions, originalPoolMax: d.poolMax, holdingPoolMax: 0 }
}
export function buildRestoreTemplatePatch({ descriptor: d, baseline: b, current, revision }) {
  baseline(d, b); settled(d, current); revisionName(d, revision)
  if (!revision.includes('-restore-')) fail('DEV038_MAINTENANCE_REVISION_INVALID')
  const template = structuredClone(b.service.template)
  template.revision = revision
  return { name: name(d), etag: current.etag, template }
}

function runtimeShape(value, d) {
  const secret = ref => {
    const result = structuredClone(ref)
    for (const project of [d.projectId, '9536592944']) result.secret = result.secret.replace(`projects/${project}/secrets/`, '')
    return result
  }
  const probe = value => value ? { initialDelaySeconds: value.initialDelaySeconds ?? 0, timeoutSeconds: value.timeoutSeconds ?? 1,
    periodSeconds: value.periodSeconds ?? 10, failureThreshold: value.failureThreshold ?? 3,
    ...(value.httpGet ? { httpGet: value.httpGet } : {}), ...(value.tcpSocket ? { tcpSocket: value.tcpSocket } : {}) } : null
  return { serviceAccount: value.serviceAccount, executionEnvironment: value.executionEnvironment,
    maxInstanceRequestConcurrency: value.maxInstanceRequestConcurrency, timeout: value.timeout,
    scaling: { minInstanceCount: value.scaling?.minInstanceCount ?? 0, maxInstanceCount: value.scaling?.maxInstanceCount },
    vpcAccess: value.vpcAccess ?? null, volumes: value.volumes ?? [],
    containers: (value.containers ?? []).map(row => ({ name: row.name, image: row.image?.replace(/:[^/@]+(?=@sha256:)/u, ''),
      command: row.command ?? [], args: row.args ?? [], dependsOn: row.dependsOn ?? [], ports: row.ports ?? [], volumeMounts: row.volumeMounts ?? [],
      env: (row.env ?? []).map(entry => entry.valueSource?.secretKeyRef ? { name: entry.name, valueSource: { secretKeyRef: secret(entry.valueSource.secretKeyRef) } } : entry).sort((a, b) => a.name.localeCompare(b.name)),
      resources: { limits: row.resources?.limits, cpuIdle: row.resources?.cpuIdle ?? true, startupCpuBoost: row.resources?.startupCpuBoost ?? false }, startupProbe: probe(row.startupProbe), livenessProbe: probe(row.livenessProbe) })).sort((a, b) => a.name.localeCompare(b.name)) }
}
export function assertMaintenanceServingBaseline({ descriptor: d, service, servingRevision, expectedTemplate, resolvedProxyImage }) {
  settled(d, service)
  const expectedNative = structuredClone(expectedTemplate)
  if (resolvedProxyImage) {
    const proxy = expectedNative.containers.find(row => row.name === 'cloud-sql-proxy')
    if (!proxy || !/^gcr\.io\/cloud-sql-connectors\/cloud-sql-proxy@sha256:[a-f0-9]{64}$/u.test(resolvedProxyImage)) fail('DEV038_MAINTENANCE_SERVING_BASELINE_MISMATCH')
    proxy.image = resolvedProxyImage
  }
  const id = short(servingRevision?.name), targets = service.trafficStatuses ?? []
  if (targets.length !== 1 || short(targets[0].revision) !== id || Number(targets[0].percent) !== 100 || targets[0].tag
    || short(service.latestCreatedRevision) !== id || short(service.latestReadyRevision) !== id
    || servingRevision.conditions?.find(row => row.type === 'Ready')?.state !== 'CONDITION_SUCCEEDED'
    || hash(runtimeShape(service.template, d)) !== hash(runtimeShape(expectedTemplate, d))
    || hash(runtimeShape(servingRevision, d)) !== hash(runtimeShape(expectedNative, d))) fail('DEV038_MAINTENANCE_SERVING_BASELINE_MISMATCH')
  return { revision: id, templateSha256: hash(runtimeShape(servingRevision, d)) }
}
export function assertRestoredRevision({ descriptor: d, baseline: b, revision }) {
  baseline(d, b)
  const id = short(revision?.name); revisionName(d, id)
  const expected = structuredClone(b.service.template)
  for (const container of expected.containers ?? []) if (b.servingRuntimeImages?.[container.name]) container.image = b.servingRuntimeImages[container.name]
  if (!id.includes('-restore-') || revision.conditions?.find(row => row.type === 'Ready')?.state !== 'CONDITION_SUCCEEDED'
    || hash(runtimeShape(revision, d)) !== hash(runtimeShape(expected, d))) fail('DEV038_MAINTENANCE_RESTORE_READBACK_INVALID')
  const proof = { revision: id, imagesSha256: hash((revision.containers ?? []).map(c => ({ name: c.name, image: c.image?.replace(/:[^/@]+(?=@sha256:)/u, '') })).sort((a, b) => a.name.localeCompare(b.name))) }
  restoreProofs.add(proof)
  return proof
}
