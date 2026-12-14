import { readFileSync } from 'node:fs'
import { canonicalize, sha256, assertCapacityReceipt } from './dev012-production-capacity-runner.mjs'

const pins = JSON.parse(readFileSync(new URL('../../config/dev-038/six-serving-1214.json', import.meta.url)))
const platform = 'jenfu-platform-prod-platform-release'
const hash = value => sha256(canonicalize(value))
const equal = (a,b) => canonicalize(a) === canonicalize(b)
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const invalid = () => {
  const code = 'DEV038_CAPACITY_SERVING_BASELINE_INVALID'
  throw Object.assign(new Error(code), {code})
}
const exact = (value, fields) => value && equal(Object.keys(value).sort(), fields.split(' ').sort())
const ref = (value, owner) => exact(value, 'uri sha256') && digest(value.sha256) &&
  typeof value.uri === 'string' && value.uri.startsWith('gs://jenfu-platform-prod-'+owner+'-release/receipts/') &&
  !value.uri.includes('..') && /^[a-zA-Z0-9_./-]+[.]json$/u.test(value.uri.slice(5))
const buckets = {platform:'platform',orgmaster:'orgmaster','ai-pdm':'aipdm'}
const rowKeys = 'applicationId serviceName poolMax sourceRevision imageDigest sourceProofSha256'
export const splitQualificationUri = `gs://${platform}/receipts/dev-038/capacity-qualified/${pins.runnerSourceRevision}/${pins.nativeJobName}.json`
export const requiresServingProof = (benchmark,benchmarkRef) =>
  benchmark?.receiptSha256 === pins.benchmarkReceiptSha256 || benchmarkRef?.uri === pins.benchmarkRef.uri

// Platform #306 owns native Job, artifact, source and ancestry verification.
// Only the operator reads its bucket. Every stage can reconstruct the exact
// sealed qualification bytes from the release-bound OrgMaster admission.
function qualification(benchmark, benchmarkRef, verification) {
  const b = verification.servingBaseline
  const core = { schemaVersion:'jenfu.dev038.verified-scoped-qualification.v1',
    status:'QUALIFIED', releaseAuthority:false, benchmark, benchmarkRef, verification,
    sourceLockRef:b.validatorSourceLockRef, runnerProvenanceRef:b.runnerProvenanceRef, toolProofSha256:b.toolProofSha256 }
  return {...core, receiptSha256:hash(core)}
}

function checkServingBaseline({benchmark, benchmarkRef, verification:v}, policy, config, now) {
  assertCapacityReceipt(benchmark, config)
  const b = v?.servingBaseline
  const { baselineSha256, ...body } = b ?? {}
  const end = Date.parse(benchmark.completedAt)
  // The object digest and the hash of the sealed receipt's contents are different.
  // The exact reviewed measurement binds both runs, thresholds and provider samples.
  if (!equal(benchmarkRef,pins.benchmarkRef) || benchmark.receiptSha256 !== pins.benchmarkReceiptSha256 ||
      !equal(benchmark.denominator,config.denominator) || !equal(benchmark.runProfile,config.runProfile) ||
      !Number.isFinite(now.getTime()) || !(Date.parse(benchmark.startedAt) < end && end <= now.getTime()) ||
      !exact(v,'status nativeJobName nativeLogSha256 nativeJobSha256 benchmarkReceiptSha256 runnerInputsSha256 runnerSourceRevision runnerImageDigest validatorSourceRevision servingBaseline') ||
      v.status !== 'PASS' || v.nativeJobName !== pins.nativeJobName || !digest(v.nativeLogSha256) || !digest(v.nativeJobSha256) ||
      !exact(b,'schemaVersion bindings benchmarkGeneration benchmarkReceiptSha256 expiresAt runnerSourceRevision runnerSourceLockRef runnerProvenanceRef validatorSourceRevision validatorSourceLockRef providerBuildSha256 runnerInputsSha256 runnerImageDigest toolProofSha256 inputEquivalence ancestrySha256 baselineSha256') ||
      b.schemaVersion !== 'jenfu.dev038.six-serving-baseline.v1' || baselineSha256 !== hash(body) ||
      b.expiresAt !== new Date(end + 168*3600000).toISOString() || now.getTime() >= Date.parse(b.expiresAt) ||
      ['benchmarkGeneration','benchmarkReceiptSha256','runnerSourceRevision','runnerImageDigest','runnerSourceLockRef','runnerProvenanceRef'].some(key => !equal(b[key],pins[key])) ||
      ['runnerSourceRevision','runnerImageDigest','runnerInputsSha256','validatorSourceRevision','benchmarkReceiptSha256'].some(key => b[key] !== v[key]) ||
      ['providerBuildSha256','runnerInputsSha256','toolProofSha256','ancestrySha256'].some(key => !digest(b[key])) ||
      !/^[a-f0-9]{40}$/u.test(b.validatorSourceRevision) || [b.runnerSourceRevision,benchmark.sourceRevisions.platform].includes(b.validatorSourceRevision) ||
      !ref(b.validatorSourceLockRef,'platform') || b.validatorSourceLockRef.uri === b.runnerSourceLockRef.uri) invalid()
  const eq = b.inputEquivalence
  if (!exact(eq,'schemaVersion originalSourceRevision currentSourceRevision originalManifestSha256 currentManifestSha256 inputCount recipeSha256') ||
      eq.schemaVersion !== 'jenfu.dev012.runner-tool-input-equivalence.v1' ||
      eq.originalSourceRevision !== b.runnerSourceRevision || eq.currentSourceRevision !== b.validatorSourceRevision ||
      !digest(eq.originalManifestSha256) || eq.originalManifestSha256 !== eq.currentManifestSha256 ||
      !digest(eq.recipeSha256) || !Number.isSafeInteger(eq.inputCount) || eq.inputCount <= 0) invalid()
  if (!Array.isArray(b.bindings) || b.bindings.length !== 6 || new Set(b.bindings.map(r=>r.applicationId)).size !== 6) invalid()
  for (const row of b.bindings) {
    const id = row.applicationId
    if (!Object.hasOwn(policy,id) || !Object.hasOwn(pins.bindings,id)) invalid()
    const pin = pins.bindings[id]
    const owner = buckets[id]
    if (!exact(row,rowKeys+' revision serviceUpdatedAt revisionCreatedAt nativeProofSha256 '+(owner?'intentRef factorySha256':'evidenceSha256')) ||
        row.serviceName !== policy[id].service || row.poolMax !== policy[id].pool ||
        row.sourceRevision !== benchmark.sourceRevisions[pin.sourceKey] || row.sourceRevision !== pin.sourceRevision ||
        row.revision !== pin.revision || row.imageDigest !== pin.imageDigest ||
        !digest(row.sourceProofSha256) || !digest(row.nativeProofSha256) ||
        !(Date.parse(row.serviceUpdatedAt) <= Date.parse(benchmark.startedAt)) ||
        !(Date.parse(row.revisionCreatedAt) <= Date.parse(benchmark.startedAt)) ||
        (owner ? !ref(row.intentRef,owner) || !digest(row.factorySha256) : !digest(row.evidenceSha256))) invalid()
  }
}

function checkRef(qualificationRef, q) {
  if (!exact(qualificationRef,'uri sha256') || qualificationRef.uri !== splitQualificationUri ||
      qualificationRef.sha256 !== sha256(canonicalize(q)+'\n')) invalid()
}

export function checkFirstOwnerAdmission(value, policy, config, now) {
  const {benchmark,benchmarkRef,benchmarkVerification:v,servingQualificationRef} = value
  if (!exact(value,'schemaVersion ownerApplicationId releaseId sourceRevision status releaseAuthority productionAdmissionRequired benchmark benchmarkRef benchmarkVerification bindings qualifiedAt expiresAt servingQualificationRef receiptSha256') ||
      value.ownerApplicationId !== 'orgmaster' || value.qualifiedAt !== benchmark.completedAt) invalid()
  checkServingBaseline({benchmark, benchmarkRef, verification:v},policy,config,now)
  if (value.expiresAt !== v.servingBaseline.expiresAt) invalid()
  checkRef(servingQualificationRef,qualification(benchmark,benchmarkRef,v))
  // Source proofs may change when the issuer checks the candidate factory
  // and paused ProJED job. The six serving revisions cannot advance here.
  for (const row of value.bindings) {
    const before = v.servingBaseline.bindings.find(r=>r.applicationId === row.applicationId)
    if (!exact(row,rowKeys) || !before || row.sourceRevision !== before.sourceRevision ||
        row.imageDigest !== before.imageDigest) invalid()
  }
}

export async function readOfficialSixQualification(transport, qualificationRef, policy, config, now = new Date()) {
  if (!ref(qualificationRef,'platform') || qualificationRef.uri !== splitQualificationUri) invalid()
  const {value:q} = await transport.readJson(qualificationRef,platform,['receipts'])
  checkServingBaseline(q,policy,config,now)
  if (!equal(q,qualification(q.benchmark,q.benchmarkRef,q.verification))) invalid()
  checkRef(qualificationRef,q)
  const original = await transport.readJson(q.benchmarkRef,platform,['receipts'])
  if (original.metadata?.generation !== pins.benchmarkGeneration || !equal(original.value,q.benchmark)) invalid()
  return q
}
