import fs from 'node:fs'
import { canonicalize, sha256, assertCapacityReceipt } from './dev012-production-capacity-runner.mjs'
import { assertHoldingRevision } from './dev038-db-free-maintenance.mjs'
import { checkFirstOwnerAdmission, readOfficialSixQualification, requiresServingProof } from './dev038-six-baseline.mjs'
const CONFIG = JSON.parse(fs.readFileSync(new URL('../../config/dev-038/six-system-capacity-rehearsal.json', import.meta.url), 'utf8'))
const hash = value => sha256(canonicalize(value))
const fail = code => { throw Object.assign(new Error(code), { code }) }
const short = value => String(value ?? '').split('/').at(-1)
const H40 = /^[a-f0-9]{40}$/u, H64 = /^[a-f0-9]{64}$/u
export const SIX_SYSTEM_CAPACITY = Object.freeze({
  platform: { service: 'jenfu-platform-prod', pool: 4 }, orgmaster: { service: 'orgmaster-prod', pool: 6 },
  'ai-pdm': { service: 'ai-pdm-prod', pool: 8 }, fms: { service: 'jf-fms-prod', pool: 8 },
  projed: { service: 'projed-prod', pool: 5 }, 'grease-trap': { service: 'grease-trap-prod', pool: 2 },
})
// Native OCI config/layer/module-closure evidence inspected by the owners on
// 2026-11-30, Platform refreshed with the reviewed #306 controller proof.
export const DB_FREE_CONTROLLERS = Object.freeze({
  'aipdm-prod-abort-controller': { image: 'asia-east1-docker.pkg.dev/jenfu-platform-prod/aipdm-release/ai-pdm-abort-controller@sha256:e806e8eb87cc0d92eafbd3014c3120cacad3a6a2692dafbdf3992b3f39ff414e', resolved: 'sha256:4ffb68a4c5d86cf135baf91a20301e8d19d4b3edaa5c8f363d12ba5074f20044', proofSha256: '8bbab6431c32b499e2600267f3d37809e100bab99e40c3ad0ecc1f4d536e46c0' },
  'orgmaster-prod-abort-controller': { image: 'asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-abort-controller@sha256:a9532645f7ca5787125267872eabe9a7f7d55067cca331f7129e39cb480b4e6b', resolved: 'sha256:bd6db105fa808ced90098b377be5005df6fcc633df598cb03f3f9ef3ce95c1a0', proofSha256: 'e22e29d0c34401f3bef488009cc696e1ebe07f8661a12be19209fdfa8456306f' },
  'platform-prod-abort-controller': { image: 'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-abort-controller@sha256:c744cd6a389b7a6940f241056c726eb258eb49fb038fb72aedf4fb1089b9b240', resolved: null, proofSha256: '84ceaebaaf775bf6da0b44be4fd1b574b455f891fe6b55b829fc6eb1f78f078e' },
})
export function assertSixSystemAdmission({ value, intent, profile, now = new Date() }) {
  const { receiptSha256, ...core } = value ?? {}
  if (hash(core) !== receiptSha256 || value.schemaVersion !== 'jenfu.dev038.six-system-capacity-admission.v1'
    || value.ownerApplicationId !== intent.ownerApplicationId || value.releaseId !== intent.releaseId || value.sourceRevision !== intent.sourceRevision
    || value.status !== 'QUALIFIED' || value.releaseAuthority !== false || value.productionAdmissionRequired !== true
    || !Number.isFinite(Date.parse(value.qualifiedAt)) || !Number.isFinite(Date.parse(value.expiresAt))
    || now.getTime() < Date.parse(value.qualifiedAt) || now.getTime() >= Date.parse(value.expiresAt)
    || Date.parse(value.expiresAt) - Date.parse(value.qualifiedAt) > 168 * 3600_000
    || !Number.isFinite(now.getTime()) || !H40.test(intent.sourceRevision) || !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(intent.releaseId)
    || profile.target.projectId !== 'jenfu-platform-prod' || !Object.hasOwn(SIX_SYSTEM_CAPACITY,profile.application.id)
    || profile.application.id !== intent.ownerApplicationId) fail('DEV038_CAPACITY_ADMISSION_INVALID')
  assertCapacityReceipt(value.benchmark, CONFIG)
  if (!H64.test(value.benchmarkRef?.sha256 ?? '') || !value.benchmarkRef.uri?.startsWith('gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity/')
    || value.benchmarkVerification?.status !== 'PASS' || value.benchmarkVerification?.benchmarkReceiptSha256 !== value.benchmark.receiptSha256
    || !/^dev012-capacity-[a-f0-9]{12}$/u.test(value.benchmarkVerification?.nativeJobName ?? '')
    || !H64.test(value.benchmarkVerification?.nativeLogSha256 ?? '') || !H64.test(value.benchmarkVerification?.nativeJobSha256 ?? '')
    || !H64.test(value.benchmarkVerification?.runnerInputsSha256 ?? '') || !H40.test(value.benchmarkVerification?.runnerSourceRevision ?? '')
    || !value.benchmarkVerification?.runnerImageDigest?.match(/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/platform-release\/platform-migration-runner@sha256:[a-f0-9]{64}$/u)
    || now.getTime() < Date.parse(value.benchmark.completedAt) || now.getTime() - Date.parse(value.benchmark.completedAt) >= 168 * 3600_000) fail('DEV038_CAPACITY_BENCHMARK_PROOF_INVALID')
  if (!Array.isArray(value.bindings) || value.bindings.length !== 6 || new Set(value.bindings.map(row => row.applicationId)).size !== 6) fail('DEV038_CAPACITY_POOL_BINDINGS_INVALID')
  for (const row of value.bindings) {
    const expected = SIX_SYSTEM_CAPACITY[row.applicationId]
    if (!Object.hasOwn(SIX_SYSTEM_CAPACITY,row.applicationId) || row.serviceName !== expected.service || row.poolMax !== expected.pool || !H40.test(row.sourceRevision ?? '')
      || !H64.test(row.sourceProofSha256 ?? '') || !row.imageDigest?.match(/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/[a-z0-9-]+\/[a-z0-9-]+@sha256:[a-f0-9]{64}$/u)) fail('DEV038_CAPACITY_POOL_BINDINGS_INVALID')
  }
  const v = value.benchmarkVerification
  if (Object.hasOwn(v,'servingBaseline')) checkFirstOwnerAdmission(value,SIX_SYSTEM_CAPACITY,CONFIG,now)
  else if (requiresServingProof(value.benchmark,value.benchmarkRef) ||
    v.runnerSourceRevision !== value.benchmark.sourceRevisions.platform || Object.hasOwn(v,'validatorSourceRevision')
    || Object.hasOwn(value,'servingQualificationRef') || Object.hasOwn(value,'orgmasterAdvance')) fail('DEV038_CAPACITY_SERVING_BASELINE_REQUIRED')
  return value
}

export function assertFirstReleaseAdmission({value, receipt, intent, profile, now = new Date()}) {
  assertSixSystemAdmission({value,intent,profile,now})
  // Historical same-source qualifications remain inspectable, never an
  // alternative to the measurement binding for this first release.
  const own = value.benchmarkVerification.servingBaseline?.bindings.find(row=>row.applicationId==='orgmaster')
  if (!own || canonicalize(own.intentRef) !== canonicalize(receipt.baselineIntentRef) ||
      (intent.previousRevision !== undefined && intent.previousRevision !== own.revision))
    fail('DEV038_CAPACITY_SERVING_BASELINE_REQUIRED')
}

async function readReleaseAdmission({transport, receipt, intent, profile, now}) {
  const ref = receipt.capacityAdmissionRef, bucket = profile.artifact.releaseBucket
  if (bucket !== 'jenfu-platform-prod-orgmaster-release' || !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(intent.releaseId) ||
      !ref || Object.keys(ref).sort().join(',') !== 'sha256,uri' ||
      !H64.test(ref.sha256) || ref.uri !== `gs://${bucket}/receipts/releases/${intent.releaseId}/six-system-capacity-admission.json`)
    fail('DEV038_CAPACITY_ADMISSION_REF_INVALID')
  const {value} = await transport.readJson(ref,bucket,['receipts'])
  assertFirstReleaseAdmission({value,receipt,intent,profile,now})
  return value
}

// Operator-only prepare. The owner workflow reads only the sealed local copy.
export async function verifyOfficialAdmissionSource({transport, receipt, intent, profile, now = new Date()}) {
  const value = await readReleaseAdmission({transport,receipt,intent,profile,now})
  await readOfficialSixQualification(transport,value.servingQualificationRef,SIX_SYSTEM_CAPACITY,CONFIG,now)
}
export function evaluateSixSystemShape({ bindings, resources, activeExecutions = [] }) {
  const binding = new Map(bindings.map(row => [row.applicationId, row]))
  let demand = 0
  for (const [id, expected] of Object.entries(SIX_SYSTEM_CAPACITY)) {
    const rows = resources.filter(row => row.applicationId === id)
    if (!rows.length || rows.some(row => row.maxInstances !== 1 || row.poolMax < 0)) fail('DEV038_CAPACITY_RESOURCE_SHAPE_INVALID')
    const db = rows.filter(row => row.poolMax !== 0)
    if (db.length > 1 || rows.filter(row => row.kind === 'HOLDING').length > 1) fail('DEV038_CAPACITY_OLD_CANDIDATE_OVERLAP')
    for (const row of rows) {
      if (row.kind === 'HOLDING') { if (row.dbFreeVerified !== true || row.poolMax !== 0) fail('DEV038_CAPACITY_HOLDING_PROOF_INVALID') }
      else if (row.poolMax !== expected.pool || row.kind !== 'CANDIDATE' && row.imageDigest !== binding.get(id)?.imageDigest) fail('DEV038_CAPACITY_SOURCE_OR_POOL_DRIFT')
      demand += row.poolMax
    }
  }
  if (resources.some(row => !SIX_SYSTEM_CAPACITY[row.applicationId])) fail('DEV038_CAPACITY_UNKNOWN_RESOURCE')
  // All jobs must be finished before entry/candidate admission. The five fixed
  // operation slots cover the admitting owner workflow after this fresh read.
  if (activeExecutions.length) fail('DEV038_CAPACITY_CONCURRENT_JOB_EXECUTION')
  const total = demand + 5 + 30
  if (demand > 33 || total > 68 || total >= 70) fail('DEV038_CAPACITY_BUDGET_EXCEEDED')
  return { status: 'PASS', servingAndReplacementDemand: demand, operations: 5, reserve: 30, demand: demand + 5, total, maxConnections: 100, releaseGateExclusive: 70 }
}
async function listNative(transport, type, selector) {
  const items = [], tokens = new Set(); let token
  for (let page = 0; page < 200; page++) {
    const api = type === 'executions' ? 'run.googleapis.com' : 'serving.knative.dev'
    const url = new URL(`https://asia-east1-run.googleapis.com/apis/${api}/v1/namespaces/jenfu-platform-prod/${type}`)
    url.searchParams.set('limit', '100'); if (selector) url.searchParams.set('labelSelector', selector); if (token) url.searchParams.set('continue', token)
    const result = await transport.request(url.toString())
    if (!Array.isArray(result.items ?? [])) fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID')
    items.push(...(result.items ?? [])); token = result.metadata?.continue
    if (!token) { if (new Set(items.map(row => row.metadata?.name)).size !== items.length) fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID'); return items }
    if (tokens.has(token)) fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID'); tokens.add(token)
  }
  fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID')
}
export async function verifySixSystemCapacityAdmission({ intent, profile, transport, receipt, service, revisions, candidate, allowOriginal = false, restoring = false, now = new Date() }) {
  const value = await readReleaseAdmission({transport,receipt,intent,profile,now})
  const instance = await transport.request('https://sqladmin.googleapis.com/sql/v1beta4/projects/jenfu-platform-prod/instances/jenfu-platform-prod-pg')
  const flags = Object.fromEntries((instance.settings?.databaseFlags ?? []).map(row => [row.name, row.value]))
  if (instance.databaseVersion !== 'POSTGRES_17' || instance.settings?.tier !== 'db-custom-1-3840' || instance.settings.availabilityType !== 'ZONAL'
    || String(instance.settings.dataDiskSizeGb) !== '20' || instance.settings.dataDiskType !== 'PD_SSD' || flags.max_connections !== '100') fail('DEV038_CAPACITY_PRODUCTION_INSTANCE_DRIFT')
  const resources = []
  const allServices = await listNative(transport, 'services')
  const expectedServices = new Set([...Object.values(SIX_SYSTEM_CAPACITY).map(row => row.service), ...Object.keys(DB_FREE_CONTROLLERS)])
  if (allServices.length !== expectedServices.size || allServices.some(row => !expectedServices.has(row.metadata?.name))) fail('DEV038_CAPACITY_UNKNOWN_SERVICE')
  for (const nativeService of allServices.filter(row => DB_FREE_CONTROLLERS[row.metadata.name])) {
    const proof = DB_FREE_CONTROLLERS[nativeService.metadata.name]
    const native = await listNative(transport, 'revisions', `serving.knative.dev/service=${nativeService.metadata.name}`)
    for (const row of native) {
      const active = row.status?.conditions?.find(c => c.type === 'Active')
      if (active?.status === 'False' && active.reason === 'Retired') continue
      const task = row.spec, container = task?.containers?.[0]
      const permitted = [proof.image, ...(proof.resolved ? [proof.image.split('@')[0] + '@' + proof.resolved] : [])]
      if (task?.containers?.length !== 1 || !permitted.includes(container.image) || task.volumes?.length || container.volumeMounts?.length
        || container.env?.some(env => ['NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH'].includes(env.name))
        || container.command?.length && canonicalize(container.command) !== canonicalize(['node'])
        || container.args?.length && canonicalize(container.args) !== canonicalize(['server.mjs'])) fail('DEV038_CAPACITY_CONTROLLER_PROOF_DRIFT')
    }
  }
  for (const binding of value.bindings) {
    const expected = SIX_SYSTEM_CAPACITY[binding.applicationId], own = binding.applicationId === profile.application.id
    const current = own && service ? service : await transport.request(`https://run.googleapis.com/v2/projects/jenfu-platform-prod/locations/asia-east1/services/${expected.service}`)
    if (current.reconciling === true || current.terminalCondition?.state !== 'CONDITION_SUCCEEDED' || String(current.generation) !== String(current.observedGeneration)) fail('DEV038_CAPACITY_SERVICE_UNSETTLED')
    const native = own && revisions ? revisions : await listNative(transport, 'revisions', `serving.knative.dev/service=${expected.service}`)
    const targets = current.trafficStatuses ?? []
    const baseline = value.benchmarkVerification.servingBaseline.bindings.find(r=>r.applicationId===binding.applicationId)
    if (!current.generation || !current.uid || targets.some(t=>!Number.isInteger(t.percent??0) || (t.percent??0)<0) ||
        targets.reduce((total,t)=>total+Number(t.percent??0),0) !== 100 ||
        targets.some(t=>(t.tag || Number(t.percent)>0) && !native.some(row=>row.metadata?.name===short(t.revision))))
      fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID')
    for (const row of native) {
      const revision = row.metadata?.name, active = row.status?.conditions?.find(c => c.type === 'Active')
      const callable = targets.some(t => short(t.revision) === revision && (Number(t.percent ?? 0) > 0 || t.tag))
      if (!callable && active?.status === 'False' && active.reason === 'Retired') continue
      if (!revision?.startsWith(`${expected.service}-`)) fail('DEV038_CAPACITY_NATIVE_INVENTORY_INVALID')
      const revisionMax = Number(row.metadata.annotations?.['autoscaling.knative.dev/maxScale'])
      const serviceMax = current.scaling?.maxInstanceCount == null ? Infinity : Number(current.scaling.maxInstanceCount)
      const maxInstances = Math.min(revisionMax, serviceMax)
      const app = (row.spec?.containers ?? []).filter(c => c.name !== 'cloud-sql-proxy')
      if (app.length !== 1) fail('DEV038_CAPACITY_UNKNOWN_RESOURCE')
      const imageDigest = app[0].image.replace(/:[^/@]+(?=@sha256:)/u, '')
      if (own && revision === receipt.holdingRevision) {
        const holding = await transport.getRevision(profile, revision)
        assertHoldingRevision({ descriptor: receipt.baseline.descriptor, revision: holding, image: receipt.holdingImageDigest })
        resources.push({ applicationId: binding.applicationId, kind: 'HOLDING', revision, maxInstances, poolMax: 0, dbFreeVerified: true, imageDigest })
      } else if (own && candidate && revision === candidate.candidateRevision) {
        if (imageDigest !== candidate.artifactDigest || !targets.some(t => short(t.revision) === revision && t.tag === candidate.tag && Number(t.percent ?? 0) === 0)) fail('DEV038_CAPACITY_CANDIDATE_BINDING_INVALID')
        resources.push({ applicationId: binding.applicationId, kind: 'CANDIDATE', revision, maxInstances, poolMax: expected.pool, imageDigest })
      } else {
        if (own && !allowOriginal) fail('DEV038_CAPACITY_OLD_CANDIDATE_OVERLAP')
        const restored = own && restoring && revision === receipt.holdingRevision.replace('-hold-','-restore-')
        if (!restored && revision !== baseline.revision) fail('DEV038_CAPACITY_SERVING_REVISION_DRIFT')
        // Reconstruct the issuer's native observation until the authorized
        // holding transition changes this service's generation and targets.
        const holdingTransition = own && short(current.latestCreatedRevision) === receipt.holdingRevision &&
          native.some(r=>r.metadata?.name===receipt.holdingRevision)
        if (!holdingTransition && !restored &&
            (current.updateTime !== baseline.serviceUpdatedAt || hash({uid:current.uid,generation:current.generation,
              targets,revisionUid:row.metadata.uid,image:imageDigest}) !== baseline.nativeProofSha256))
          fail('DEV038_CAPACITY_SERVING_REVISION_DRIFT')
        resources.push({ applicationId: binding.applicationId, kind: 'SERVING', revision, maxInstances, poolMax: expected.pool, imageDigest })
      }
    }
  }
  const executions = await listNative(transport, 'executions')
  const activeExecutions = executions.filter(row => !row.status?.completionTime)
  return { ...evaluateSixSystemShape({ bindings: value.bindings, resources, activeExecutions }), qualificationRef: receipt.capacityAdmissionRef,
    providerShapeSha256: hash({ resources, activeExecutions }), observedAt: now.toISOString() }
}
