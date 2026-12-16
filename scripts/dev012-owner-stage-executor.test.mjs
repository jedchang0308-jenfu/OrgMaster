import {LOGIN_PERFORMANCE_ENTRY,LOGIN_APPEND_START,LOGIN_PERFORMANCE_MODE,LOGIN_PERFORMANCE_SLICE,LOGIN_PERFORMANCE_REMEDIATION} from './lib/dev057-login-performance-migration.mjs'
import { captureMaintenanceBaseline, buildHoldingTemplate } from './lib/dev038-db-free-maintenance.mjs'
import { dbFreeDescriptor } from './lib/dev038-db-free-release.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE, DEV057_EXTERNAL_REMEDIATION } from './lib/dev057-projed-external-migration.mjs'
import { DEV057_PROJED_CALLER_PINS } from './lib/dev057-projed-caller-profile.mjs'
import { DEV057_PROJED_MIGRATION_ENTRY_COUNT, DEV057_PROJED_RELEASE_MODE, DEV057_PROJED_REMEDIATION } from './lib/dev057-projed-principal-migration.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { buildRuntimeConfig, canonicalize, OWNER_EXECUTION_MODES, releasePaths, sha256, stageReceipt } from './lib/dev012-owner-release-runtime.mjs'
import { assertMigrationReceipt, assertStaleControlSafeToSupersede, candidateTagUriMatches, executeOwnerStage, verifyMigrationOnlyContinuation } from './lib/dev012-owner-stage-executor.mjs'
import { DEV058_MIGRATION_ENTRIES, DEV058_MIGRATION_ENTRY_COUNT, DEV058_RELEASE_MODE, DEV058_ROLE_POLICY_REMEDIATION } from './lib/dev058-role-policy-migration.mjs'
import { DEV059_FMS_AUTHORITY_REMEDIATION, DEV059_MIGRATION_ENTRY_COUNT, DEV059_RELEASE_MODE } from './lib/dev059-fms-authority-migration.mjs'
import {DEV070_MIGRATION_ENTRY_COUNT,DEV070_RELEASE_MODE,DEV070_ADMINISTRATION_REMEDIATION} from './lib/dev070-administration-migration.mjs'
import { DEV060_FMS_CATALOG_ACTIVATION_REMEDIATION, DEV060_MIGRATION_ENTRY_COUNT, DEV060_RELEASE_MODE } from './lib/dev060-fms-catalog-activation-migration.mjs'
import { resumeDeployProductionRelease } from './dev040-deploy-production.mjs'
import { assertRequiredToolSourceQc } from './dev040-tool-image-rotation.mjs'
import fs from 'node:fs'
import { buildDev040MigrationBundle, buildDev040MigrationBundleForIntent } from './lib/dev040-orgmaster-independent-release.mjs'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'

const H40 = 'a'.repeat(40)
const baselineRef = { uri: 'gs://jenfu-platform-prod-platform-release/receipts/baseline.json', sha256: 'e'.repeat(64) }
const verifiedBaseline = async ({ intent }) => ({ baselineIntentRef: intent.baselineIntentRef, baselineMigrationRef: { uri: baselineRef.uri, sha256: baselineRef.sha256 }, migrationDisposition: 'UNCHANGED_VERIFIED' })
const bucket = 'jenfu-platform-prod-platform-release'
const previousRevision = 'jenfu-platform-prod-previous'
const candidateRevision = 'jenfu-platform-prod-candidate'
const candidateTag = 'candidate-0123456789ab'
const canonicalOrigin = 'https://jenfu-platform-prod-9536592944.asia-east1.run.app'
const candidateOrigin = `https://${candidateTag}---jenfu-platform-prod-9536592944.asia-east1.run.app`
const migrationRunnerDigest = 'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner@sha256:' + 'c'.repeat(64)

test('DEV-057 principal contract requires exact 26-row forward migration receipt', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const plan = { releaseMode: 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION' }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 26, applied: 5, replayed: 21,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = (value) => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  assert.doesNotThrow(() => assertMigrationReceipt(receipt(core), profile, intent, { allowForward: true, forwardPlan: plan }))
  for (const changed of [{ ledgerCount: 25 }, { applied: 6, replayed: 20 }, { replayed: 20 }, { sourceRevision: 'c'.repeat(40) }]) {
    assert.throws(() => assertMigrationReceipt(receipt({ ...core, ...changed }), profile, intent, { allowForward: true, forwardPlan: plan }), /MIGRATION_RECEIPT_INVALID/u)
  }
})

test('DEV-057 principal-only grant v3 requires exact 28-row forward migration receipt', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const plan = { releaseMode: 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION' }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 28, applied: 1, replayed: 27,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = (value) => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  assert.doesNotThrow(() => assertMigrationReceipt(receipt(core), profile, intent, { allowForward: true, forwardPlan: plan }))
  for (const changed of [{ ledgerCount: 27 }, { applied: 2, replayed: 26 }, { replayed: 26 }]) {
    assert.throws(() => assertMigrationReceipt(receipt({ ...core, ...changed }), profile, intent, { allowForward: true, forwardPlan: plan }), /MIGRATION_RECEIPT_INVALID/u)
  }
})

function recordedHarness(ownerApplicationId = 'platform', login = false) {
  const serviceName = login ? 'orgmaster-prod' : 'jenfu-platform-prod'
  const bucket = login ? 'jenfu-platform-prod-orgmaster-release' : 'jenfu-platform-prod-platform-release'
  const previousRevision = serviceName+'-previous', candidateRevision = serviceName+'-candidate'
  const canonicalOrigin = `https://${serviceName}-9536592944.asia-east1.run.app`
  const candidateOrigin = canonicalOrigin.replace('https://',`https://${candidateTag}---`)
  const objects = new Map()
  let generation = 0
  let service = {
    name: 'projects/jenfu-platform-prod/locations/asia-east1/services/jenfu-platform-prod', etag: 'e1', reconciling: false,
    generation: '1', observedGeneration: '1', terminalCondition: { state: 'CONDITION_SUCCEEDED' },
    ingress: 'INGRESS_TRAFFIC_INTERNAL_ONLY', defaultUriDisabled: true, invokerIamDisabled: false, uri: null, urls: [],
    template: { serviceAccount: 'platform-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com', containers: [{ image: 'old@sha256:' + '0'.repeat(64) }] },
    traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision: previousRevision, percent: 100 }],
    trafficStatuses: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION', revision: previousRevision, percent: 100 }],
  }
  const encode = (value) => Buffer.from(`${canonicalize(value)}\n`)
  const readBytes = async (uri, { expectedSha256 = null } = {}) => {
    const row = objects.get(uri)
    if (!row) { const error = new Error('MISSING'); error.code = 'MISSING'; throw error }
    if (expectedSha256 && expectedSha256 !== sha256(row.bytes)) throw new Error('HASH')
    return { bytes: row.bytes, metadata: { generation: String(row.generation), crc32c: row.crc32c }, ref: { uri, sha256: sha256(row.bytes) } }
  }
  const putBytes = async (uri, bytes, options = {}) => {
    const existing = objects.get(uri)
    const expected = String(options.ifGenerationMatch ?? '0')
    if (existing && expected === '0') {
      if (!existing.bytes.equals(bytes)) throw new Error('IMMUTABILITY')
      return { ...(await readBytes(uri)), reused: true }
    }
    if (existing && expected !== String(existing.generation)) throw new Error('CAS')
    const row = { bytes: Buffer.from(bytes), generation: ++generation, crc32c: 'recorded-crc32c' }
    objects.set(uri, row)
    return { ...(await readBytes(uri)), reused: false }
  }
  const putJson = (uri, value, options) => putBytes(uri, encode(value), options)
  const readJson = async (ref) => ({ ...(await readBytes(ref.uri, { expectedSha256: ref.sha256 })), value: JSON.parse((await readBytes(ref.uri)).bytes.toString()) })
  const effectiveRevision = (value) => value.trafficStatuses.find((row) => !row.tag && Number(row.percent) === 100).revision
  const entrypointSnapshot = (value) => ({ ingress: value.ingress, defaultUriDisabled: value.defaultUriDisabled, invokerIamDisabled: value.invokerIamDisabled, uri: value.uri, urls: [...value.urls], serviceEtag: value.etag, generation: String(value.generation) })
  const transport = {
    now: () => '2026-09-08T00:00:00.000Z', readBytes, putBytes, putJson, readJson, effectiveRevision,
    candidateOrigin: (_profile, tag) => { assert.match(tag, /^candidate-[a-f0-9]{12}$/u); return canonicalOrigin.replace('https://',`https://${tag}---`) },
    assertServiceSettled(value, code = 'RUN_SERVICE_NOT_SETTLED') { if (value.reconciling !== false || value.terminalCondition?.state !== 'CONDITION_SUCCEEDED' || String(value.generation) !== String(value.observedGeneration)) throw new Error(code); return value },
    entrypointSnapshot,
    assertCanonicalEntrypoint(_profile, value) { if (value.uri !== canonicalOrigin || !value.urls.includes(canonicalOrigin) || value.ingress !== 'INGRESS_TRAFFIC_ALL' || value.defaultUriDisabled === true || value.invokerIamDisabled !== true) throw new Error('ENTRYPOINT_READBACK_MISMATCH'); return value },
    assertRevisionReady(_profile, value, artifactDigest) { if (value.conditions?.find((row) => row.type === 'Ready')?.state !== 'CONDITION_SUCCEEDED' || value.containers?.[0]?.image !== artifactDigest) throw new Error('CANDIDATE_REVISION_READBACK_MISMATCH'); return value },
    async getService() { return structuredClone(service) },
    async createBuild({ profile, intent, sourceObject }) {
      const artifactDigest = `${profile.artifact.uri}@sha256:${'d'.repeat(64)}`
      return { artifactDigest, build: { name: 'projects/p/locations/r/builds/b1', id: 'b1', projectId: profile.target.projectId, status: 'SUCCESS', serviceAccount: `projects/${profile.target.projectId}/serviceAccounts/${profile.identities.builder}`, sourceProvenance: { resolvedStorageSource: { bucket, object: sourceObject.ref.uri.split('/').slice(3).join('/'), generation: sourceObject.metadata.generation } }, results: { images: [{ name: `${profile.artifact.uri}:release-${intent.sourceRevision}`, digest: 'sha256:' + 'd'.repeat(64) }] }, options: { requestedVerifyOption: 'VERIFIED' } } }
    },
    async readArtifactImage(_profile, artifactDigest) { return { name: 'projects/p/dockerImages/i@sha256:x', uri: artifactDigest } },
    async waitArtifactEvidence({ artifactDigest }) { return { resourceUrl: `https://${artifactDigest}`, buildOccurrenceNames: ['build'], discoveryOccurrenceNames: ['discovery'], sbomOccurrenceNames: ['sbom'], vulnerabilityCount: 0, blockingVulnerabilityCount: 0, sbomExport: { resourceUrl: `https://${artifactDigest}`, discoveryOccurrence: 'discovery' }, observedAt: this.now(), status: 'PASS' } },
    async runMigrationJob() { assert.fail('application releases must never run a migration job') },
    async createCandidate({ artifactDigest }) {
      service = { ...service, etag: 'e2', generation: '2', observedGeneration: '2', latestCreatedRevision: candidateRevision, traffic: [...service.traffic, { revision: candidateRevision, tag: candidateTag }], trafficStatuses: [...service.trafficStatuses, { revision: candidateRevision, tag: candidateTag, uri: candidateOrigin }] }
      return { candidateRevision, tag: candidateTag, tagUri: candidateOrigin, artifactDigest, previousRevision, beforeTraffic: service.traffic.slice(0, 1), etag: 'e2', revisionName: `projects/p/revisions/${candidateRevision}` }
    },
    async getRevision(_profile, revision) { return { name: `projects/p/services/s/revisions/${revision}`, service: 'projects/p/services/s', containers: [{ image: `${profile.artifact.uri}@sha256:${'d'.repeat(64)}` }], conditions: [{ type: 'Ready', state: 'CONDITION_SUCCEEDED' }] } },
    async runAuthenticatedSmoke({ origin }) { return { origin, observations: [{ id: 'session-reload', status: 200 }], status: 'PASS', observedAt: this.now() } },
    async runInternalCandidateSmoke({ origin }) { return { origin, observations: [{ id: 'internal-candidate', status: 200 }], status: 'PASS', observedAt: this.now() } },
    async configureEntrypoint({ candidate }) {
      const before = entrypointSnapshot(service)
      assert.equal(candidate.tagUri, candidateOrigin)
      const templateHash = sha256(canonicalize(service.template)); const trafficHash = sha256(canonicalize(service.traffic))
      service = { ...service, etag: 'e-entry', generation: '3', observedGeneration: '3', ingress: 'INGRESS_TRAFFIC_ALL', defaultUriDisabled: false, invokerIamDisabled: true, uri: canonicalOrigin, urls: [canonicalOrigin] }
      return { before, after: entrypointSnapshot(service), changed: true, updateMask: 'ingress,defaultUriDisabled,invokerIamDisabled', templateSha256Before: templateHash, templateSha256After: templateHash, trafficSha256Before: trafficHash, trafficSha256After: trafficHash, providerOperationRef: { name: 'operations/entrypoint' } }
    },
    async restoreEntrypoint({ baseline }) {
      const before = entrypointSnapshot(service)
      const changed = before.ingress !== baseline.ingress || before.defaultUriDisabled !== baseline.defaultUriDisabled || before.invokerIamDisabled !== baseline.invokerIamDisabled
      if (changed) service = { ...service, etag: 'e-restore', generation: '6', observedGeneration: '6', ingress: baseline.ingress, defaultUriDisabled: baseline.defaultUriDisabled, invokerIamDisabled: baseline.invokerIamDisabled, uri: baseline.uri, urls: baseline.urls }
      return { changed, before, after: entrypointSnapshot(service), providerOperationRef: changed ? { name: 'operations/restore' } : null }
    },
    async setTraffic({ revision, candidateTag: releaseTag }) {
      service = { ...service, etag: 'e3', generation: '4', observedGeneration: '4', traffic: [{ revision, percent: 100 }, ...(releaseTag ? [{ revision, tag: releaseTag }] : [])], trafficStatuses: [{ revision, percent: 100 }, ...(releaseTag ? [{ revision, tag: releaseTag, uri: candidateOrigin }] : [])] }
      if (service.defaultUriDisabled === false) delete service.defaultUriDisabled
      return structuredClone(service)
    },
    async removeCandidateTag({ candidateRevision: exact, expectedActiveRevision }) { assert.equal(exact, candidateRevision); const tagged = service.traffic.find((row) => row.tag); if (tagged && tagged.revision !== exact) throw new Error('CANDIDATE_TAG_OWNER_MISMATCH'); assert.equal(effectiveRevision(service), expectedActiveRevision); service = { ...service, etag: 'e4', generation: '5', observedGeneration: '5', traffic: service.traffic.filter((row) => !row.tag), trafficStatuses: service.trafficStatuses.filter((row) => !row.tag) }; return structuredClone(service) },
    async publishIncident() { return { messageIds: ['1'] } },
  }
  const profile = {
    application: { id: ownerApplicationId, repository: 'owner/repo', branch: 'main' },
    profileVersion: 'CONTINUOUS_NO_DWELL_V3_DIRECT_RUN_APP', contractSha256: 'f'.repeat(64),
    target: { projectId: 'jenfu-platform-prod', projectNumber: '9536592944', region: 'asia-east1', serviceName: 'jenfu-platform-prod', runtimeServiceAccount: 'platform-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com', canonicalOrigin, entryPolicy: { ingress: 'INGRESS_TRAFFIC_ALL', defaultUriDisabled: false, invokerIamDisabled: true } },
    runtime: { containerName: 'platform', cloudSqlProxyContainer: 'cloud-sql-proxy', cloudSqlProxyImage: `proxy@sha256:${'f'.repeat(64)}`, cloudSqlProxyPort: 5432, cloudSqlProxyMaximumConnections: 24, cloudSqlConnectionName: 'p:r:i', network: 'runtime-vpc', subnet: 'runtime-subnet', port: 8080, startupProbePath: '/ready', cpu: '1', memory: '512Mi', concurrency: 20, timeoutSeconds: 60, maxInstances: 1, poolMax: 4 },
    schemas: { releaseIntent: 'owner.intent.v2', deploymentCapsule: 'owner.deployment.v2' },
    artifact: { releaseBucket: bucket, repository: 'platform-release', uri: 'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform', migrationRunnerUri: 'asia-east1-docker.pkg.dev/jenfu-platform-prod/platform-release/platform-migration-runner', migrationBundlePrefix: 'source/migration-bundles' },
    identities: { builder: 'platform-prod-builder@jenfu-platform-prod.iam.gserviceaccount.com' }, build: { maximumAllowedSeverity: 'MEDIUM' }, workflow: { path: '.github/workflows/deploy.yml' }, environment: { requiredPlainEnvironmentNames: ['NODE_ENV'], requiredSecretNames: ['SESSION_SECRET'], allowedSecretIds: { SESSION_SECRET: 'platform-prod-session-pepper' }, candidateOriginEnvironmentName: 'PORTAL_RELEASE_CANDIDATE_ORIGIN' }, sideEffects: { notification: 'DISABLED' },
  }
  if (login) {
    Object.assign(profile.target,{serviceName,runtimeServiceAccount:'orgmaster-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com'})
    profile.runtime.poolMax = 6
    service.name = 'projects/jenfu-platform-prod/locations/asia-east1/services/'+serviceName
    service.template.serviceAccount = profile.target.runtimeServiceAccount
  }
  const sourceIdentityBytes = Buffer.from('recorded-source-tree-manifest')
  const sourceArchiveBytes = Buffer.from('recorded-source-archive')
  const migrationBytes = Buffer.from('{"recorded":"migration"}\n')
  const migrationManifestSha256 = sha256('migration-manifest')
  const environment = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: profile.application.repository, GITHUB_REPOSITORY_ID: '1234', GITHUB_REPOSITORY_OWNER_ID: '5678', GITHUB_SHA: H40, GITHUB_WORKFLOW_SHA: H40, GITHUB_WORKFLOW_REF: 'owner/repo/.github/workflows/deploy.yml@refs/heads/main', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://token.actions.example', GOOGLE_OAUTH_ACCESS_TOKEN: 'x'.repeat(32), GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '1' }
  return { objects, transport, profile, sourceIdentityBytes, sourceArchiveBytes, migrationBytes, migrationManifestSha256, environment, service: () => service }
}
async function authorizedRecordedInput(h, releaseId) {
  const bucket = h.profile.artifact.releaseBucket, previousRevision=h.service().trafficStatuses[0].revision
  const baselineRef = { uri: `gs://${bucket}/receipts/baseline.json`, sha256: 'e'.repeat(64) }
  const refFor = async (name, value) => (await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-${name}.json`, value, { bucket, prefix: 'receipts' })).ref
  const common = { releaseAuthority: true, evidenceScope: 'PROVIDER' }
  const sourceLockRef = await refFor('source-lock', { ...common, status: 'SOURCE_FROZEN', sourceRevision: H40, clean: true, migrationManifestSha256: h.migrationManifestSha256 })
  const authorizationPolicyRef = await refFor('authorization', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z' })
  const readinessReceiptRef = await refFor('readiness', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z', projectId: 'jenfu-platform-prod' })
  const foundationReceiptRef = await refFor('foundation', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod' })
  const infraReceiptRef = await refFor('infra', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod', migrationRunnerDigest })
  const runtimeConfigRef = await refFor('runtime', { ...common, status: 'VERIFIED', projectId: 'jenfu-platform-prod', ...buildRuntimeConfig(h.profile, { plainEnvironment: { NODE_ENV: 'production' }, secretVersions: { SESSION_SECRET: '1' } }) })
  const intent = { baselineIntentRef: baselineRef, schemaVersion: 'owner.intent.v2', ownerApplicationId: h.profile.application.id, releaseId, sourceRevision: H40, sourceSha256: sha256(h.sourceIdentityBytes), sourceLockRef, authorizationPolicyRef, readinessReceiptRef, foundationReceiptRef, infraReceiptRef, runtimeConfigRef, migrationManifestSha256: h.migrationManifestSha256, previousRevision, deadlineAt: '2999-01-01T00:00:00.000Z' }
  const intentResult = await h.transport.putJson(`gs://${bucket}/receipts/intents/${releaseId}.json`, intent, { bucket, prefix: 'receipts' })
  return {
    intentResult,
    input: { capsuleRef: intentResult.ref.uri, capsuleSha256: intentResult.ref.sha256, profile: h.profile, transport: h.transport, environment: h.environment, verifyRoutineRelease: verifiedBaseline, validateIntent: (value) => value, createSourceIdentity: async () => h.sourceIdentityBytes, createSourceArchive: async () => h.sourceArchiveBytes, buildMigrationBundle: async () => ({ bundle: { manifestSha256: h.migrationManifestSha256 }, bytes: h.migrationBytes, bundleSha256: sha256(h.migrationBytes) }) },
  }
}

test('application-only release preserves all ten stages without importing data or executing a migration job', async () => {
  const h = recordedHarness()
  const { input, intentResult } = await authorizedRecordedInput(h, 'ROUTINE-ALL-STAGES')
  const intent = JSON.parse((await h.transport.readBytes(intentResult.ref.uri)).bytes)
  intent.baselineIntentRef = { uri: `gs://${bucket}/receipts/baseline.json`, sha256: 'e'.repeat(64) }
  const next = await h.transport.putJson(`gs://${bucket}/receipts/routine-intent.json`, intent)
  input.capsuleRef = next.ref.uri; input.capsuleSha256 = next.ref.sha256
  // The baseline verifier is independently covered with hash/source/provider negatives.
  input.verifyRoutineRelease = async () => ({ baselineIntentRef: intent.baselineIntentRef, baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) }, migrationDisposition: 'UNCHANGED_VERIFIED' })
  h.transport.runMigrationJob = async () => assert.fail('routine releases must not run migration/import/bootstrap jobs')
  let terminal
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) terminal = await executeOwnerStage({ ...input, stage })
  const result = JSON.parse((await h.transport.readBytes(terminal.ref.uri)).bytes)
  assert.equal(result.facts.databaseDisposition, 'UNCHANGED_VERIFIED')
  assert.equal(result.facts.result, 'RELEASED')
  assert.equal(h.service().traffic.length, 1)
})

test('release-executor-only continuation reuses the provider build and never submits a new image build', async () => {
  const h = recordedHarness()
  const { input, intentResult } = await authorizedRecordedInput(h, 'ROUTINE-APP-ARTIFACT-REUSE')
  const intent = (await h.transport.readJson(intentResult.ref)).value
  const artifactSourceRevision = 'b'.repeat(40)
  const artifactSourceObject = { uri: `gs://${bucket}/source/archives/${'b'.repeat(64)}/source.tar.gz`, sha256: 'b'.repeat(64), generation: '7', crc32c: 'old-crc32c' }
  const association = { schemaVersion: 'orgmaster.release-executor-only-app-artifact-reuse.v1',
    releaseSourceRevision: intent.sourceRevision, artifactSourceRevision,
    artifactDigest: `${h.profile.artifact.uri}@sha256:${'d'.repeat(64)}`,
    appliedSchema: { migrationReceiptRef: { uri: `gs://${bucket}/receipts/sealed65-migrate.json`, sha256: 'e'.repeat(64) }, ledgerCount: 65, applicationReleased: false } }
  input.verifyRoutineRelease = async () => ({ baselineIntentRef: intent.baselineIntentRef,
    baselineMigrationRef: { uri: `gs://${bucket}/receipts/released60-migrate.json`, sha256: 'f'.repeat(64) },
    migrationDisposition: 'UNCHANGED_VERIFIED', pendingMigrationCount: 0, appliedSchemaReuse: association.appliedSchema, appArtifactReuse: association })
  h.transport.createBuild = async () => assert.fail('cross-source continuation must not submit or select a current-source build')
  h.transport.runMigrationJob = async () => assert.fail('sealed schema65 reuse must not execute migration 069 or any DB Job')
  let observedEvidenceSource = null
  const originalEvidence = h.transport.waitArtifactEvidence
  h.transport.waitArtifactEvidence = async inputValue => { observedEvidenceSource = inputValue.sourceRevision; return originalEvidence.call(h.transport, inputValue) }
  input.reuseAppArtifact = async ({ association: actual }) => {
    assert.deepEqual(actual, association)
    return { artifactDigest: association.artifactDigest, buildInputSha256: 'c'.repeat(64), sourceArchiveSha256: artifactSourceObject.sha256,
      reused: true, disposition: 'REUSED_CROSS_SOURCE_RELEASE_EXECUTOR_ONLY', artifactSourceRevision, artifactSourceObject,
      association, build: { name: 'projects/p/locations/r/builds/b-old', id: 'b-old', projectId: h.profile.target.projectId,
        status: 'SUCCESS', serviceAccount: `projects/${h.profile.target.projectId}/serviceAccounts/${h.profile.identities.builder}`,
        sourceProvenance: { resolvedStorageSource: { bucket, object: artifactSourceObject.uri.split('/').slice(3).join('/'), generation: artifactSourceObject.generation } },
        results: { images: [{ name: `${h.profile.artifact.uri}:release-${artifactSourceRevision}`, digest: 'sha256:' + 'd'.repeat(64) }] },
        options: { requestedVerifyOption: 'VERIFIED' } } }
  }
  await executeOwnerStage({ ...input, stage: 'prepare' })
  const deploymentRef = await executeOwnerStage({ ...input, stage: 'build' })
  const deployment = (await h.transport.readJson(deploymentRef.ref)).value
  assert.equal(deployment.artifactSourceRevision, artifactSourceRevision)
  assert.deepEqual(deployment.artifactSourceObject, artifactSourceObject)
  assert.deepEqual(deployment.appArtifactReuse, association)
  assert.equal(observedEvidenceSource, artifactSourceRevision)
  const migrated = await executeOwnerStage({ ...input, stage: 'migrate' })
  const receipt = (await h.transport.readJson(migrated.ref)).value
  assert.equal(receipt.facts.disposition, 'UNCHANGED_VERIFIED')
  assert.equal(receipt.facts.migrationsExecuted, 0)
  assert.equal(receipt.facts.dataImportsExecuted, 0)
  assert.deepEqual(receipt.facts.appliedSchemaReuse, association.appliedSchema)
  assert.equal(receipt.facts.baselineMigrationRef.uri, `gs://${bucket}/receipts/released60-migrate.json`)
})

test('native rotation prepare seals the summary and migrate requires exact live Job readback before any candidate', async () => {
  async function preparedRotationCase(releaseId) {
    const h = recordedHarness()
    const { input, intentResult } = await authorizedRecordedInput(h, releaseId)
    const intent = (await h.transport.readJson(intentResult.ref)).value
    const priorInfra = (await h.transport.readJson(intent.infraReceiptRef)).value
    const migrationRunnerDigest = priorInfra.migrationRunnerDigest
    const infra = {
      ...priorInfra,
      mutationProfile: 'APP_INFRA_IMAGE_ROTATION',
      toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' },
    }
    const infraResult = await h.transport.putJson(
      `gs://${bucket}/receipts/prerequisites/${releaseId}-tool-rotation-infra.json`, infra, { bucket, prefix: 'receipts' })
    const revisedIntent = { ...intent, infraReceiptRef: infraResult.ref }
    const capsule = await h.transport.putJson(
      `gs://${bucket}/receipts/intents/${releaseId}-tool-rotation.json`, revisedIntent, { bucket, prefix: 'receipts' })
    input.capsuleRef = capsule.ref.uri
    input.capsuleSha256 = capsule.ref.sha256
    input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
      ...(await verifiedBaseline({ intent: currentIntent })),
      toolImageRotation: {
        evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION',
        sourceRevision: currentIntent.sourceRevision,
        migrationRunnerDigest,
      },
    })
    await executeOwnerStage({ ...input, stage: 'prepare' })
    await executeOwnerStage({ ...input, stage: 'build' })
    return { h, input, infra, migrationRunnerDigest }
  }

  async function denyCandidateAfterMigrationGate(context, verifyToolJobReadback, expectedError) {
    let migrationJobs = 0
    let candidateCreates = 0
    const createCandidate = context.h.transport.createCandidate
    context.h.transport.runMigrationJob = async () => { migrationJobs += 1 }
    context.h.transport.createCandidate = async (...args) => {
      candidateCreates += 1
      return createCandidate(...args)
    }
    await assert.rejects(() => executeOwnerStage({
      ...context.input,
      stage: 'migrate',
      ...(verifyToolJobReadback ? { verifyToolJobReadback } : {}),
    }), error => error?.code === expectedError)
    assert.equal(migrationJobs, 0)
    assert.equal([...context.h.objects.keys()].some(uri => uri.endsWith('/migrate.json')), false)
    await assert.rejects(() => executeOwnerStage({ ...context.input, stage: 'candidate' }), error => error?.code === 'MISSING')
    assert.equal(candidateCreates, 0)
  }

  const accepted = await preparedRotationCase('TOOL-ROTATION-LIVE-READBACK')
  let liveReadbacks = 0
  let migrationJobs = 0
  accepted.h.transport.runMigrationJob = async () => { migrationJobs += 1 }
  const migration = await executeOwnerStage({
    ...accepted.input,
    stage: 'migrate',
    verifyToolJobReadback: async infra => {
      liveReadbacks += 1
      assert.equal(infra.mutationProfile, 'APP_INFRA_IMAGE_ROTATION')
      assert.equal(infra.migrationRunnerDigest, accepted.migrationRunnerDigest)
      return { migrationRunnerDigest: accepted.migrationRunnerDigest, generation: '12' }
    },
  })
  assert.equal(liveReadbacks, 1)
  assert.equal(migrationJobs, 0)
  assert.equal(migration.value.facts.toolImageLiveReadback.generation, '12')
  assert.equal(migration.value.facts.disposition, 'UNCHANGED_VERIFIED')

  const missing = await preparedRotationCase('TOOL-ROTATION-MISSING-LIVE-READBACK')
  await denyCandidateAfterMigrationGate(missing, null, 'TOOL_JOB_READBACK_REQUIRED')

  const drifted = await preparedRotationCase('TOOL-ROTATION-DRIFTED-LIVE-READBACK')
  let driftChecks = 0
  await denyCandidateAfterMigrationGate(drifted, async () => {
    driftChecks += 1
    throw Object.assign(new Error('TOOL_ROTATION_LIVE_JOB_DRIFT'), { code: 'TOOL_ROTATION_LIVE_JOB_DRIFT' })
  }, 'TOOL_ROTATION_LIVE_JOB_DRIFT')
  assert.equal(driftChecks, 1)
})

test('DEV-058 controlled append may consume the rotated runner only after exact live Job digest readback', async () => {
  async function preparedControlledRotationCase(releaseId) {
    const h = recordedHarness()
    const { input, intentResult } = await authorizedRecordedInput(h, releaseId)
    const intent = (await h.transport.readJson(intentResult.ref)).value
    const priorInfra = (await h.transport.readJson(intent.infraReceiptRef)).value
    const rotatedInfra = {
      ...priorInfra,
      mutationProfile: 'APP_INFRA_IMAGE_ROTATION',
      toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' },
    }
    const common = {
      releaseAuthority: true,
      evidenceScope: 'PROVIDER',
      status: 'PASS',
      environment: 'production',
      projectId: 'jenfu-platform-prod',
      remainingHumanAction: 0,
      expiresAt: '2999-01-01T00:00:00.000Z',
      ownerApplicationId: intent.ownerApplicationId,
      sourceRevision: intent.sourceRevision,
      releaseId: intent.releaseId,
      baselineIntentRef: intent.baselineIntentRef,
      devId: 'DEV-058',
      slice: '058-ROLE-POLICY',
      remediation: DEV058_ROLE_POLICY_REMEDIATION,
    }
    const authorization = await h.transport.putJson(
      `gs://${bucket}/receipts/prerequisites/${releaseId}-dev058-authorization.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' },
      { bucket, prefix: 'receipts' })
    const readiness = await h.transport.putJson(
      `gs://${bucket}/receipts/prerequisites/${releaseId}-dev058-readiness.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-readiness.v1' },
      { bucket, prefix: 'receipts' })
    const infra = await h.transport.putJson(
      `gs://${bucket}/receipts/prerequisites/${releaseId}-dev058-infra.json`, rotatedInfra,
      { bucket, prefix: 'receipts' })
    const revisedIntent = { ...intent, authorizationPolicyRef: authorization.ref, readinessReceiptRef: readiness.ref, infraReceiptRef: infra.ref }
    const capsule = await h.transport.putJson(
      `gs://${bucket}/receipts/intents/${releaseId}-dev058-rotation.json`, revisedIntent,
      { bucket, prefix: 'receipts' })
    input.capsuleRef = capsule.ref.uri
    input.capsuleSha256 = capsule.ref.sha256
    input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
      baselineIntentRef: currentIntent.baselineIntentRef,
      baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) },
      migrationDisposition: 'FORWARD_APPLY',
      pendingMigrationCount: DEV058_MIGRATION_ENTRIES.length,
      releaseMode: DEV058_RELEASE_MODE,
      controlledTransition: { releaseMode: DEV058_RELEASE_MODE },
      toolImageRotation: {
        evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION',
        sourceRevision: currentIntent.sourceRevision,
        migrationRunnerDigest: rotatedInfra.migrationRunnerDigest,
      },
    })
    await executeOwnerStage({ ...input, stage: 'prepare' })
    await executeOwnerStage({ ...input, stage: 'build' })
    return { h, input, infra: rotatedInfra }
  }

  const accepted = await preparedControlledRotationCase('DEV058-ROTATION-READBACK')
  let jobs = 0
  accepted.h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    jobs += 1
    const core = {
      schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: accepted.h.profile.application.id,
      sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: accepted.h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10,
      ledgerCount: DEV058_MIGRATION_ENTRY_COUNT, applied: DEV058_MIGRATION_ENTRIES.length,
      replayed: DEV058_MIGRATION_ENTRY_COUNT - DEV058_MIGRATION_ENTRIES.length,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
      boundaryStatus: 'PASS', status: 'PASS',
    }
    await accepted.h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  let readbacks = 0
  const migration = await executeOwnerStage({
    ...accepted.input,
    stage: 'migrate',
    verifyToolJobReadback: async infra => {
      readbacks += 1
      assert.equal(infra.migrationRunnerDigest, accepted.infra.migrationRunnerDigest)
      return { migrationRunnerDigest: accepted.infra.migrationRunnerDigest, generation: '12' }
    },
  })
  assert.equal(readbacks, 1)
  assert.equal(jobs, 1)
  assert.equal(migration.value.schemaVersion, 'jenfu.dev012.migration-receipt.v1')
  assert.equal(migration.value.ledgerCount, DEV058_MIGRATION_ENTRY_COUNT)
  assert.equal(migration.value.applied, DEV058_MIGRATION_ENTRIES.length)

  const mismatched = await preparedControlledRotationCase('DEV058-ROTATION-BAD-READBACK')
  mismatched.h.transport.runMigrationJob = async () => assert.fail('digest mismatch must stop before the migration Job')
  await assert.rejects(() => executeOwnerStage({
    ...mismatched.input,
    stage: 'migrate',
    verifyToolJobReadback: async () => ({ migrationRunnerDigest: 'wrong-digest' }),
  }), error => error?.code === 'TOOL_JOB_READBACK_REQUIRED')
  assert.equal([...mismatched.h.objects.keys()].some(uri => uri.endsWith('/migrate.json')), false)

  const ordinaryForward = recordedHarness()
  const ordinaryInput = await authorizedRecordedInput(ordinaryForward, 'ORDINARY-FORWARD-ROTATION')
  const ordinaryIntent = (await ordinaryForward.transport.readJson(ordinaryInput.intentResult.ref)).value
  const ordinaryInfra = (await ordinaryForward.transport.readJson(ordinaryIntent.infraReceiptRef)).value
  const ordinaryInfraResult = await ordinaryForward.transport.putJson(
    `gs://${bucket}/receipts/prerequisites/ORDINARY-FORWARD-ROTATION-rotated-infra.json`,
    { ...ordinaryInfra, mutationProfile: 'APP_INFRA_IMAGE_ROTATION', toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' } },
    { bucket, prefix: 'receipts' })
  const ordinaryCapsule = await ordinaryForward.transport.putJson(
    `gs://${bucket}/receipts/intents/ORDINARY-FORWARD-ROTATION-rotated.json`,
    { ...ordinaryIntent, infraReceiptRef: ordinaryInfraResult.ref }, { bucket, prefix: 'receipts' })
  ordinaryInput.input.capsuleRef = ordinaryCapsule.ref.uri
  ordinaryInput.input.capsuleSha256 = ordinaryCapsule.ref.sha256
  ordinaryInput.input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
    baselineIntentRef: currentIntent.baselineIntentRef,
    baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) },
    migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 4,
  })
  await executeOwnerStage({ ...ordinaryInput.input, stage: 'prepare' })
  await executeOwnerStage({ ...ordinaryInput.input, stage: 'build' })
  let ordinaryReadback = 0
  ordinaryForward.transport.runMigrationJob = async () => assert.fail('ordinary forward rotation must stop before the migration Job')
  await assert.rejects(() => executeOwnerStage({
    ...ordinaryInput.input,
    stage: 'migrate',
    verifyToolJobReadback: async () => { ordinaryReadback += 1; return { migrationRunnerDigest: ordinaryInfra.migrationRunnerDigest } },
  }), error => error?.code === 'TOOL_JOB_READBACK_REQUIRED')
  assert.equal(ordinaryReadback, 0)
  assert.equal([...ordinaryForward.objects.keys()].some(uri => uri.endsWith('/migrate.json')), false)
})

test('controlled forward migration completes before candidate and is preserved in terminal disposition', async () => {
  const h = recordedHarness()
  const { input } = await authorizedRecordedInput(h, 'CONTROLLED-FORWARD-MIGRATION')
  input.verifyRoutineRelease = async ({ intent }) => ({ baselineIntentRef: intent.baselineIntentRef, baselineMigrationRef: { uri: baselineRef.uri, sha256: baselineRef.sha256 }, migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 4 })
  let executions = 0
  h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    executions += 1
    const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: h.profile.application.id, sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'platform_core.schema_migrations', manifestSha256: h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 15, applied: 4, replayed: 11, crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }], boundaryStatus: 'PASS', executionName: 'projects/p/locations/r/jobs/j/executions/e', startedAt: '2026-09-18T00:00:00.000Z', completedAt: '2026-09-18T00:00:01.000Z', status: 'PASS' }
    await h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  let terminal
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) terminal = await executeOwnerStage({ ...input, stage })
  const result = JSON.parse((await h.transport.readBytes(terminal.ref.uri)).bytes)
  assert.equal(executions, 1)
  assert.equal(result.facts.databaseDisposition, 'FORWARD_APPLIED')
})

test('DEV-014 producer remediation accepts only the exact sixteen-row migration receipt', async () => {
  const h = recordedHarness()
  const { input } = await authorizedRecordedInput(h, 'DEV014-PRODUCER-REMEDIATION')
  input.verifyRoutineRelease = async ({ intent }) => ({ baselineIntentRef: intent.baselineIntentRef, baselineMigrationRef: { uri: baselineRef.uri, sha256: baselineRef.sha256 }, migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, releaseMode: 'DEV014_PRODUCER_CONTRACT_REMEDIATION' })
  let executions = 0
  h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    executions += 1
    const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: h.profile.application.id, sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', manifestSha256: h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 16, applied: 1, replayed: 15, crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }], boundaryStatus: 'PASS', executionName: 'projects/p/locations/r/jobs/j/executions/e', startedAt: '2026-09-21T00:00:00.000Z', completedAt: '2026-09-21T00:00:01.000Z', status: 'PASS' }
    await h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  let terminal
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) terminal = await executeOwnerStage({ ...input, stage })
  const result = JSON.parse((await h.transport.readBytes(terminal.ref.uri)).bytes)
  assert.equal(executions, 1)
  assert.equal(result.facts.databaseDisposition, 'FORWARD_APPLIED')
})

test('DEV-014 application registration remediation accepts only the exact seventeen-row migration receipt', async () => {
  const h = recordedHarness()
  const { input } = await authorizedRecordedInput(h, 'DEV014-APPLICATION-REGISTRATION-REMEDIATION')
  input.verifyRoutineRelease = async ({ intent }) => ({ baselineIntentRef: intent.baselineIntentRef, baselineMigrationRef: { uri: baselineRef.uri, sha256: baselineRef.sha256 }, migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, releaseMode: 'DEV014_APPLICATION_REGISTRATION_REMEDIATION' })
  let executions = 0
  h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    executions += 1
    const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: h.profile.application.id, sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', manifestSha256: h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 17, applied: 1, replayed: 16, crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }], boundaryStatus: 'PASS', executionName: 'projects/p/locations/r/jobs/j/executions/e', startedAt: '2026-09-21T00:00:00.000Z', completedAt: '2026-09-21T00:00:01.000Z', status: 'PASS' }
    await h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  let terminal
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) terminal = await executeOwnerStage({ ...input, stage })
  const result = JSON.parse((await h.transport.readBytes(terminal.ref.uri)).bytes)
  assert.equal(executions, 1)
  assert.equal(result.facts.databaseDisposition, 'FORWARD_APPLIED')
})

test('application-only intent cannot skip baseline verification by omitting the verifier', async () => {
  const h = recordedHarness()
  const { input, intentResult } = await authorizedRecordedInput(h, 'ROUTINE-NO-VERIFIER')
  const intent = JSON.parse((await h.transport.readBytes(intentResult.ref.uri)).bytes)
  intent.baselineIntentRef = { uri: `gs://${bucket}/receipts/baseline.json`, sha256: 'e'.repeat(64) }
  const next = await h.transport.putJson(`gs://${bucket}/receipts/routine-no-verifier.json`, intent)
  await assert.rejects(() => executeOwnerStage({ ...input, verifyRoutineRelease: undefined, capsuleRef: next.ref.uri, capsuleSha256: next.ref.sha256, stage: 'prepare' }), /ROUTINE_VERIFIER_REQUIRED/)
})

test('historical intent is readable for recovery but cannot re-enter any release stage', async () => {
  const h = recordedHarness()
  const { input, intentResult } = await authorizedRecordedInput(h, 'LEGACY-READ-ONLY')
  const intent = JSON.parse((await h.transport.readBytes(intentResult.ref.uri)).bytes)
  delete intent.baselineIntentRef
  const legacy = await h.transport.putJson(`gs://${bucket}/receipts/legacy-intent.json`, intent)
  const legacyInput = { ...input, capsuleRef: legacy.ref.uri, capsuleSha256: legacy.ref.sha256 }
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) {
    await assert.rejects(() => executeOwnerStage({ ...legacyInput, stage }), /RELEASE_BASELINE_REQUIRED/)
  }
  const result = await executeOwnerStage({ ...legacyInput, stage: 'rollback' })
  assert.equal(JSON.parse((await h.transport.readBytes(result.ref.uri)).bytes).facts.databaseDisposition, 'NOT_APPLIED')
  assert.equal(h.transport.effectiveRevision(h.service()), previousRevision)
})

test('candidate smoke failure leaves production data and serving traffic unchanged', async () => {
  const h = recordedHarness()
  const { input } = await authorizedRecordedInput(h, 'CANDIDATE-SMOKE-FAIL')
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint']) await executeOwnerStage({ ...input, stage })
  h.transport.runInternalCandidateSmoke = async () => { throw new Error('CANDIDATE_SMOKE_FAILED') }
  await assert.rejects(() => executeOwnerStage({ ...input, stage: 'verify' }), /CANDIDATE_SMOKE_FAILED/)
  const result = await executeOwnerStage({ ...input, stage: 'rollback' })
  const terminal = JSON.parse((await h.transport.readBytes(result.ref.uri)).bytes)
  assert.equal(terminal.facts.result, 'PRE_ACTIVATION_ABORTED')
  assert.equal(terminal.facts.databaseDisposition, 'UNCHANGED_VERIFIED')
  assert.equal(h.transport.effectiveRevision(h.service()), previousRevision)
  assert.equal(h.service().trafficStatuses.some((row) => row.tag), false)
})


test('recorded provider transport executes the ten immutable owner stages without sibling state', async () => {
  const h = recordedHarness()
  const refFor = async (name, value) => (await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${name}.json`, value, { bucket, prefix: 'receipts' })).ref
  const common = { releaseAuthority: true, evidenceScope: 'PROVIDER' }
  const sourceLockRef = await refFor('source-lock', { ...common, status: 'SOURCE_FROZEN', sourceRevision: H40, clean: true })
  const authorizationPolicyRef = await refFor('authorization', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z' })
  const readinessReceiptRef = await refFor('readiness', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z', projectId: 'jenfu-platform-prod' })
  const foundationReceiptRef = await refFor('foundation', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod' })
  const infraReceiptRef = await refFor('infra', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod', migrationRunnerDigest })
  const runtimeConfigRef = await refFor('runtime', { ...common, status: 'VERIFIED', projectId: 'jenfu-platform-prod', ...buildRuntimeConfig(h.profile, { plainEnvironment: { NODE_ENV: 'production' }, secretVersions: { SESSION_SECRET: '1' } }) })
  const intent = { baselineIntentRef: baselineRef, schemaVersion: 'owner.intent.v2', ownerApplicationId: 'platform', releaseId: 'REL-RECORDED-001', sourceRevision: H40, sourceSha256: sha256(h.sourceIdentityBytes), sourceLockRef, authorizationPolicyRef, readinessReceiptRef, foundationReceiptRef, infraReceiptRef, runtimeConfigRef, migrationManifestSha256: h.migrationManifestSha256, previousRevision, deadlineAt: '2999-01-01T00:00:00.000Z' }
  const intentResult = await h.transport.putJson(`gs://${bucket}/receipts/intents/release.json`, intent, { bucket, prefix: 'receipts' })
  const input = { capsuleRef: intentResult.ref.uri, capsuleSha256: intentResult.ref.sha256, profile: h.profile, transport: h.transport, environment: h.environment, verifyRoutineRelease: verifiedBaseline, validateIntent: (value) => value, createSourceIdentity: async () => h.sourceIdentityBytes, createSourceArchive: async () => h.sourceArchiveBytes, buildMigrationBundle: async () => ({ bundle: { manifestSha256: h.migrationManifestSha256 }, bytes: h.migrationBytes, bundleSha256: sha256(h.migrationBytes) }) }
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) await executeOwnerStage({ ...input, stage })
  const activation = [...h.objects.entries()].find(([uri]) => uri.endsWith('/activate.json'))
  assert.ok(activation)
  assert.equal(JSON.parse(activation[1].bytes.toString()).facts.defaultUriDisabled, false)
  const archivedSource = [...h.objects.entries()].find(([uri]) => uri.endsWith('/source.tar.gz'))
  assert.ok(archivedSource)
  assert.deepEqual(gunzipSync(archivedSource[1].bytes), h.sourceArchiveBytes)
  const terminal = [...h.objects.entries()].find(([uri]) => uri.endsWith('/terminal.json'))
  assert.ok(terminal)
  assert.equal(JSON.parse(terminal[1].bytes.toString()).facts.result, 'RELEASED')
  assert.equal(h.service().trafficStatuses.some((row) => row.tag), false)
  assert.equal(h.transport.effectiveRevision(h.service()), candidateRevision)
})
test('candidate tag readback accepts deterministic and provider-derived run.app URLs only', () => {
  const candidate = { tag: candidateTag, tagUri: candidateOrigin }
  const service = { uri: 'https://jenfu-platform-prod-56gnizku7q-de.a.run.app', urls: [canonicalOrigin, 'https://jenfu-platform-prod-56gnizku7q-de.a.run.app'] }
  assert.equal(candidateTagUriMatches(service, candidate, candidateOrigin), true)
  assert.equal(candidateTagUriMatches(service, candidate, `https://${candidateTag}---jenfu-platform-prod-56gnizku7q-de.a.run.app`), true)
  assert.equal(candidateTagUriMatches(service, candidate, `https://${candidateTag}---sibling-56gnizku7q-de.a.run.app`), false)
})

test('expired control is superseded only after terminal owner-run and settled baseline readback', () => {
  const profile = { application: { id: 'platform', repository: 'owner/repo' }, target: { serviceName: 'jenfu-platform-prod' }, artifact: { releaseBucket: bucket } }
  const core = {
    schemaVersion: 'jenfu.dev012.owner-control-head.v1', inputFingerprint: '1'.repeat(64), ownerApplicationId: 'platform',
    service: 'jenfu-platform-prod', controlBucket: bucket, releaseId: 'REL-OLD-001', sourceRevision: H40,
    sourceLockSha256: '2'.repeat(64), candidateRevision, previousRevision, ownerRunRef: 'https://api.github.com/repos/owner/repo/actions/runs/99',
    leaseExpiresAt: '2026-09-08T00:00:00.000Z', deadlineAt: '2026-09-08T02:00:00.000Z', state: 'GO', result: null,
  }
  const current = { ...core, controlSha256: sha256(canonicalize(core)) }
  const ownerRun = { id: '99', status: 'completed', conclusion: 'failure', event: 'workflow_dispatch', headSha: H40 }
  const service = { traffic: [{ revision: previousRevision, percent: 100 }], trafficStatuses: [{ revision: previousRevision, percent: 100 }] }
  const input = { current, profile, intent: { previousRevision }, ownerRun, service, activeRevision: previousRevision, now: '2026-09-08T01:00:00.000Z' }
  assert.equal(assertStaleControlSafeToSupersede(input), true)
  const newCandidate = { tag: 'candidate-newcontrol', candidateRevision: 'jenfu-platform-prod-newcontrol' }
  const taggedService = {
    traffic: [...service.traffic, { revision: newCandidate.candidateRevision, percent: 0, tag: newCandidate.tag }],
    trafficStatuses: [...service.trafficStatuses, { revision: newCandidate.candidateRevision, percent: 0, tag: newCandidate.tag }],
  }
  assert.equal(assertStaleControlSafeToSupersede({ ...input, service: taggedService, candidate: newCandidate, nextState: 'CANDIDATE_CREATED' }), true)
  assert.throws(() => assertStaleControlSafeToSupersede({ ...input, service: taggedService, candidate: { ...newCandidate, tag: 'candidate-wrong' }, nextState: 'CANDIDATE_CREATED' }), /CONTROL_HEAD_TAKEOVER_UNSAFE/u)
  assert.throws(() => assertStaleControlSafeToSupersede({ ...input, ownerRun: { ...ownerRun, status: 'in_progress', conclusion: null } }), /CONTROL_HEAD_TAKEOVER_UNSAFE/u)
  assert.throws(() => assertStaleControlSafeToSupersede({ ...input, service: { ...service, trafficStatuses: [...service.trafficStatuses, { revision: candidateRevision, tag: candidateTag }] } }), /CONTROL_HEAD_TAKEOVER_UNSAFE/u)
  assert.throws(() => assertStaleControlSafeToSupersede({ ...input, activeRevision: candidateRevision }), /CONTROL_HEAD_TAKEOVER_UNSAFE/u)
})

test('rollback reports no database mutation when migrate receipt was never produced', async () => {
  const h = recordedHarness()
  const refFor = async (name, value) => (await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/rollback-${name}.json`, value, { bucket, prefix: 'receipts' })).ref
  const common = { releaseAuthority: true, evidenceScope: 'PROVIDER' }
  const sourceLockRef = await refFor('source-lock', { ...common, status: 'SOURCE_FROZEN', sourceRevision: H40, clean: true })
  const authorizationPolicyRef = await refFor('authorization', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z' })
  const readinessReceiptRef = await refFor('readiness', { ...common, status: 'PASS', environment: 'production', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z', projectId: 'jenfu-platform-prod' })
  const foundationReceiptRef = await refFor('foundation', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod' })
  const infraReceiptRef = await refFor('infra', { ...common, status: 'APPLIED', projectId: 'jenfu-platform-prod', migrationRunnerDigest })
  const runtimeConfigRef = await refFor('runtime', { ...common, status: 'VERIFIED', projectId: 'jenfu-platform-prod', ...buildRuntimeConfig(h.profile, { plainEnvironment: { NODE_ENV: 'production' }, secretVersions: { SESSION_SECRET: '1' } }) })
  const intent = { baselineIntentRef: baselineRef, schemaVersion: 'owner.intent.v2', ownerApplicationId: 'platform', releaseId: 'REL-RECORDED-ROLLBACK', sourceRevision: H40, sourceSha256: sha256(h.sourceIdentityBytes), sourceLockRef, authorizationPolicyRef, readinessReceiptRef, foundationReceiptRef, infraReceiptRef, runtimeConfigRef, migrationManifestSha256: h.migrationManifestSha256, previousRevision, deadlineAt: '2999-01-01T00:00:00.000Z' }
  const intentResult = await h.transport.putJson(`gs://${bucket}/receipts/intents/rollback.json`, intent, { bucket, prefix: 'receipts' })
  const input = { capsuleRef: intentResult.ref.uri, capsuleSha256: intentResult.ref.sha256, profile: h.profile, transport: h.transport, environment: h.environment, verifyRoutineRelease: verifiedBaseline, validateIntent: (value) => value, createSourceIdentity: async () => h.sourceIdentityBytes, createSourceArchive: async () => h.sourceArchiveBytes, buildMigrationBundle: async () => ({ bundle: { manifestSha256: h.migrationManifestSha256 }, bytes: h.migrationBytes, bundleSha256: sha256(h.migrationBytes) }) }
  await executeOwnerStage({ ...input, stage: 'prepare' })
  await executeOwnerStage({ ...input, stage: 'rollback' })
  const terminal = [...h.objects.entries()].find(([uri]) => uri.includes(intentResult.ref.sha256) && uri.endsWith('/terminal.json'))
  assert.ok(terminal)
  const value = JSON.parse(terminal[1].bytes.toString())
  assert.equal(value.facts.result, 'PRE_ACTIVATION_ABORTED')
  assert.equal(value.facts.databaseDisposition, 'NOT_APPLIED')
})
test('post-activation rollback switches to the previous revision without rebinding the candidate tag', async () => {
  const h = recordedHarness()
  const { input, intentResult } = await authorizedRecordedInput(h, 'REL-RECORDED-ACTIVE-ROLLBACK')
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate']) await executeOwnerStage({ ...input, stage })
  await executeOwnerStage({ ...input, stage: 'rollback' })
  const terminal = [...h.objects.entries()].find(([uri]) => uri.includes(intentResult.ref.sha256) && uri.endsWith('/terminal.json'))
  assert.ok(terminal)
  const value = JSON.parse(terminal[1].bytes.toString())
  assert.equal(value.facts.result, 'ROLLED_BACK')
  assert.equal(value.facts.databaseDisposition, 'UNCHANGED_VERIFIED')
  assert.equal(h.transport.effectiveRevision(h.service()), previousRevision)
  assert.equal(h.service().trafficStatuses.some((row) => row.tag), false)
  assert.equal(h.service().ingress, 'INGRESS_TRAFFIC_INTERNAL_ONLY')
  assert.equal(h.service().defaultUriDisabled, true)
})

test('DEV-057 grant v4 verifies exact 29-row receipt, replay and isolation',()=>{
 const profile={application:{id:'orgmaster'}},intent={sourceRevision:H40,migrationManifestSha256:'b'.repeat(64)},forwardPlan={releaseMode:'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION'};
 const core={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:H40,manifestSha256:intent.migrationManifestSha256,status:'PASS',boundaryStatus:'PASS',baselineCount:10,minimumLedgerCount:10,ledgerCount:29,applied:1,replayed:28,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]};
 const check=value=>assertMigrationReceipt({...value,receiptSha256:sha256(canonicalize(value))},profile,intent,{allowForward:true,forwardPlan});
 assert.doesNotThrow(()=>check(core));assert.doesNotThrow(()=>check({...core,applied:0,replayed:29}));
 for(const changed of [{ledgerCount:28},{applied:2,replayed:27},{replayed:27},{crossDatabaseDenials:[{database:'jenfu_dev',denied:false},{database:'jenfu_stg',denied:true}]}])assert.throws(()=>check({...core,...changed}),/MIGRATION_RECEIPT_INVALID/);
});

test('DEV-057 employee number command v2 verifies exact 30-row receipt, replay and isolation',()=>{
 const profile={application:{id:'orgmaster'}},intent={sourceRevision:H40,migrationManifestSha256:'b'.repeat(64)},forwardPlan={releaseMode:'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION'};
 const core={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:H40,manifestSha256:intent.migrationManifestSha256,status:'PASS',boundaryStatus:'PASS',baselineCount:10,minimumLedgerCount:10,ledgerCount:30,applied:1,replayed:29,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]};
 const check=value=>assertMigrationReceipt({...value,receiptSha256:sha256(canonicalize(value))},profile,intent,{allowForward:true,forwardPlan});
 assert.doesNotThrow(()=>check(core));assert.doesNotThrow(()=>check({...core,applied:0,replayed:30}));
 for(const changed of [{ledgerCount:29},{applied:2,replayed:28},{replayed:28},{crossDatabaseDenials:[{database:'jenfu_dev',denied:false},{database:'jenfu_stg',denied:true}]}])assert.throws(()=>check({...core,...changed}),/MIGRATION_RECEIPT_INVALID/);
});

test('DEV-014 lifecycle v2 receipt proves 31 rows, at most one append and exact replay', () => {
  const profile = { application: { id: 'orgmaster' } }, intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }, forwardPlan = { releaseMode: 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION' }
  const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40, manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS', baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 31, applied: 1, replayed: 30, crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }] }
  const check = value => assertMigrationReceipt({ ...value, receiptSha256: sha256(canonicalize(value)) }, profile, intent, { allowForward: true, forwardPlan })
  assert.doesNotThrow(() => check(core)); assert.doesNotThrow(() => check({ ...core, applied: 0, replayed: 31 }))
  for (const changed of [{ ledgerCount: 30 }, { applied: 2, replayed: 29 }, { replayed: 29 }, { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: false }, { database: 'jenfu_stg', denied: true }] }]) assert.throws(() => check({ ...core, ...changed }), /MIGRATION_RECEIPT_INVALID/)
})

test('DEV-058 role-policy append requires the native receipt, exact append counts, and isolation', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const forwardPlan = { releaseMode: DEV058_RELEASE_MODE, pendingMigrationCount: DEV058_MIGRATION_ENTRIES.length }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10, minimumLedgerCount: 10,
    ledgerCount: DEV058_MIGRATION_ENTRY_COUNT, applied: 1, replayed: DEV058_MIGRATION_ENTRY_COUNT - 1,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = (value) => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  const check = (value, plan = forwardPlan) => assertMigrationReceipt(receipt(value), profile, intent, { allowForward: true, forwardPlan: plan })

  for (let applied = 0; applied <= DEV058_MIGRATION_ENTRIES.length; applied += 1) {
    assert.doesNotThrow(() => check({ ...core, applied, replayed: DEV058_MIGRATION_ENTRY_COUNT - applied }))
  }
  for (const changed of [
    { ledgerCount: DEV058_MIGRATION_ENTRY_COUNT - 1 },
    { ledgerCount: DEV058_MIGRATION_ENTRY_COUNT + 1 },
    { applied: -1, replayed: DEV058_MIGRATION_ENTRY_COUNT + 1 },
    { applied: DEV058_MIGRATION_ENTRIES.length + 1, replayed: DEV058_MIGRATION_ENTRY_COUNT - DEV058_MIGRATION_ENTRIES.length - 1 },
    { replayed: DEV058_MIGRATION_ENTRY_COUNT },
    { database: 'jenfu_dev' },
    { ledger: 'platform_core.schema_migrations' },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }] },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_dev', denied: true }] },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: false }, { database: 'jenfu_stg', denied: true }] },
  ]) {
    assert.throws(() => check({ ...core, ...changed }), /MIGRATION_RECEIPT_INVALID/)
  }
  assert.throws(() => check(core, { ...forwardPlan, pendingMigrationCount: DEV058_MIGRATION_ENTRIES.length - 1 }), /MIGRATION_RECEIPT_INVALID/)

  const stageReceipt = { schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40, stage: 'migrate', status: 'PASS' }
  assert.throws(() => assertMigrationReceipt(stageReceipt, profile, intent, { allowForward: true, forwardPlan }), /MIGRATION_RECEIPT_INVALID/)
})

test('DEV-059 FMS authority append requires the 36-row native receipt and planned recovery count', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const forwardPlan = { releaseMode: DEV059_RELEASE_MODE, pendingMigrationCount: DEV059_MIGRATION_ENTRY_COUNT - 31 }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10, minimumLedgerCount: 10,
    ledgerCount: DEV059_MIGRATION_ENTRY_COUNT, applied: 1, replayed: DEV059_MIGRATION_ENTRY_COUNT - 1,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = value => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  const check = (value, plan = forwardPlan) => assertMigrationReceipt(receipt(value), profile, intent, { allowForward: true, forwardPlan: plan })
  for (let applied = 0; applied <= forwardPlan.pendingMigrationCount; applied += 1) {
    assert.doesNotThrow(() => check({ ...core, applied, replayed: DEV059_MIGRATION_ENTRY_COUNT - applied }))
  }
  for (const changes of [
    { ledgerCount: DEV059_MIGRATION_ENTRY_COUNT - 1 },
    { applied: forwardPlan.pendingMigrationCount + 1, replayed: DEV059_MIGRATION_ENTRY_COUNT - forwardPlan.pendingMigrationCount - 1 },
    { database: 'jenfu_dev' },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }] },
  ]) assert.throws(() => check({ ...core, ...changes }), /MIGRATION_RECEIPT_INVALID/u)
  for (const pendingMigrationCount of [0, DEV059_MIGRATION_ENTRY_COUNT - 30]) {
    assert.throws(() => check(core, { ...forwardPlan, pendingMigrationCount }), /MIGRATION_RECEIPT_INVALID/u)
  }
})

test('DEV-060 catalog activation receipt allows only one 041 append or a full replay', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const forwardPlan = { releaseMode: DEV060_RELEASE_MODE, pendingMigrationCount: 1 }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10, minimumLedgerCount: 10,
    ledgerCount: DEV060_MIGRATION_ENTRY_COUNT, applied: 1, replayed: DEV060_MIGRATION_ENTRY_COUNT - 1,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = value => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  const check = (value, plan = forwardPlan) => assertMigrationReceipt(receipt(value), profile, intent, { allowForward: true, forwardPlan: plan })
  assert.doesNotThrow(() => check(core))
  assert.doesNotThrow(() => check({ ...core, applied: 0, replayed: DEV060_MIGRATION_ENTRY_COUNT }))
  for (const changes of [
    { ledgerCount: DEV060_MIGRATION_ENTRY_COUNT - 1 },
    { applied: 2, replayed: DEV060_MIGRATION_ENTRY_COUNT - 2 },
    { database: 'jenfu_dev' },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }] },
  ]) assert.throws(() => check({ ...core, ...changes }), /MIGRATION_RECEIPT_INVALID/u)
  assert.throws(() => check(core, { ...forwardPlan, pendingMigrationCount: 0 }), /MIGRATION_RECEIPT_INVALID/u)
  const stageReceipt = { schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40, stage: 'migrate', status: 'PASS' }
  assert.throws(() => assertMigrationReceipt(stageReceipt, profile, intent, { allowForward: true, forwardPlan }), /MIGRATION_RECEIPT_INVALID/u)
})

test('DEV-059 rotated runner requires exact live digest readback before its migration Job', async () => {
  async function prepared(releaseId) {
    const h = recordedHarness()
    const { input, intentResult } = await authorizedRecordedInput(h, releaseId)
    const intent = (await h.transport.readJson(intentResult.ref)).value
    const priorInfra = (await h.transport.readJson(intent.infraReceiptRef)).value
    const rotatedInfra = { ...priorInfra, mutationProfile: 'APP_INFRA_IMAGE_ROTATION', toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' } }
    const common = {
      releaseAuthority: true, evidenceScope: 'PROVIDER', status: 'PASS', environment: 'production',
      projectId: 'jenfu-platform-prod', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z',
      ownerApplicationId: intent.ownerApplicationId, sourceRevision: intent.sourceRevision, releaseId: intent.releaseId,
      baselineIntentRef: intent.baselineIntentRef, devId: 'DEV-059', slice: '059-FMS-AUTHORITY', remediation: DEV059_FMS_AUTHORITY_REMEDIATION,
    }
    const authorization = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-dev059-authorization.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' }, { bucket, prefix: 'receipts' })
    const readiness = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-dev059-readiness.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-readiness.v1' }, { bucket, prefix: 'receipts' })
    const infra = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-dev059-infra.json`, rotatedInfra, { bucket, prefix: 'receipts' })
    const revisedIntent = { ...intent, authorizationPolicyRef: authorization.ref, readinessReceiptRef: readiness.ref, infraReceiptRef: infra.ref }
    const capsule = await h.transport.putJson(`gs://${bucket}/receipts/intents/${releaseId}-dev059-rotation.json`, revisedIntent, { bucket, prefix: 'receipts' })
    input.capsuleRef = capsule.ref.uri
    input.capsuleSha256 = capsule.ref.sha256
    input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
      baselineIntentRef: currentIntent.baselineIntentRef,
      baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) },
      migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: DEV059_MIGRATION_ENTRY_COUNT - 31,
      releaseMode: DEV059_RELEASE_MODE, controlledTransition: { releaseMode: DEV059_RELEASE_MODE },
      toolImageRotation: { evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION', sourceRevision: currentIntent.sourceRevision, migrationRunnerDigest: rotatedInfra.migrationRunnerDigest },
    })
    await executeOwnerStage({ ...input, stage: 'prepare' })
    await executeOwnerStage({ ...input, stage: 'build' })
    return { h, input, infra: rotatedInfra }
  }

  const accepted = await prepared('DEV059-ROTATION-READBACK')
  let jobs = 0
  accepted.h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    jobs += 1
    const core = {
      schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: accepted.h.profile.application.id,
      sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: accepted.h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10,
      ledgerCount: DEV059_MIGRATION_ENTRY_COUNT, applied: DEV059_MIGRATION_ENTRY_COUNT - 31, replayed: 31,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
      boundaryStatus: 'PASS', status: 'PASS',
    }
    await accepted.h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  const migration = await executeOwnerStage({ ...accepted.input, stage: 'migrate', verifyToolJobReadback: async () => ({ migrationRunnerDigest: accepted.infra.migrationRunnerDigest, generation: '13' }) })
  assert.equal(jobs, 1)
  assert.equal(migration.value.ledgerCount, DEV059_MIGRATION_ENTRY_COUNT)

  const mismatched = await prepared('DEV059-ROTATION-BAD-READBACK')
  mismatched.h.transport.runMigrationJob = async () => assert.fail('digest mismatch must stop before the migration Job')
  await assert.rejects(() => executeOwnerStage({ ...mismatched.input, stage: 'migrate', verifyToolJobReadback: async () => ({ migrationRunnerDigest: 'wrong-digest' }) }), error => error?.code === 'TOOL_JOB_READBACK_REQUIRED')
  assert.equal([...mismatched.h.objects.keys()].some(uri => uri.endsWith('/migrate.json')), false)
})

for(const administration of[false,true])test(`${administration?'DEV-070':'DEV-060'} owner executor binds its exact runner mode and immutable receipt`, async () => {
  const mode=administration?DEV070_RELEASE_MODE:DEV060_RELEASE_MODE,count=administration?DEV070_MIGRATION_ENTRY_COUNT:DEV060_MIGRATION_ENTRY_COUNT,pending=administration?3:1
  const h = recordedHarness()
  if(administration)h.profile.application.id='orgmaster' // Recorded protocol fixture; the real Org job target is tested separately.
  const { input, intentResult } = await authorizedRecordedInput(h, 'DEV060-CATALOG-ACTIVATION')
  const intent = (await h.transport.readJson(intentResult.ref)).value
  const priorInfra = (await h.transport.readJson(intent.infraReceiptRef)).value
  const rotatedInfra = { ...priorInfra, mutationProfile: 'APP_INFRA_IMAGE_ROTATION', toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' } }
  const common = {
    releaseAuthority: true, evidenceScope: 'PROVIDER', status: 'PASS', environment: 'production',
    projectId: 'jenfu-platform-prod', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z',
    ownerApplicationId: intent.ownerApplicationId, sourceRevision: intent.sourceRevision, releaseId: intent.releaseId,
    baselineIntentRef: intent.baselineIntentRef, devId: administration?'DEV-070':'DEV-060', slice:administration?'070-ADMINISTRATION':'060-FMS-CATALOG-ACTIVATION',
    remediation:administration?DEV070_ADMINISTRATION_REMEDIATION:DEV060_FMS_CATALOG_ACTIVATION_REMEDIATION,
  }
  const authorization = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/DEV060-authorization.json`,
    { ...common, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' }, { bucket, prefix: 'receipts' })
  const readiness = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/DEV060-readiness.json`,
    { ...common, schemaVersion: 'orgmaster.routine-release-readiness.v1' }, { bucket, prefix: 'receipts' })
  const infra = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/DEV060-infra.json`, rotatedInfra, { bucket, prefix: 'receipts' })
  const revisedIntent = { ...intent, authorizationPolicyRef: authorization.ref, readinessReceiptRef: readiness.ref, infraReceiptRef: infra.ref }
  const capsule = await h.transport.putJson(`gs://${bucket}/receipts/intents/DEV060-catalog-activation.json`, revisedIntent, { bucket, prefix: 'receipts' })
  input.capsuleRef = capsule.ref.uri
  input.capsuleSha256 = capsule.ref.sha256
  input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
    baselineIntentRef: currentIntent.baselineIntentRef,
    baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) },
    migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount:pending,
    releaseMode:mode, controlledTransition: { releaseMode:mode },
    toolImageRotation: { evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION', sourceRevision: currentIntent.sourceRevision, migrationRunnerDigest: rotatedInfra.migrationRunnerDigest },
  })
  await executeOwnerStage({ ...input, stage: 'prepare' })
  await executeOwnerStage({ ...input, stage: 'build' })

  let observedMode = null
  h.transport.runMigrationJob = async ({ deployment, outputUri, migrationMode }) => {
    observedMode = migrationMode
    const core = {
      schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: h.profile.application.id,
      sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10,
      ledgerCount:count,applied:pending,replayed:count-pending,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
      boundaryStatus: 'PASS', status: 'PASS',
    }
    await h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  if(administration){
    await assert.rejects(()=>executeOwnerStage({...input,stage:'migrate'}),/TOOL_JOB_READBACK_REQUIRED/)
    await assert.rejects(()=>executeOwnerStage({...input,stage:'migrate',verifyToolJobReadback:async()=>({migrationRunnerDigest:'wrong-digest'})}),/TOOL_JOB_READBACK_REQUIRED/)
    assert.equal(observedMode,null)
    let candidateCreates=0
    const createCandidate=h.transport.createCandidate
    h.transport.createCandidate=async(...args)=>{candidateCreates++;return createCandidate(...args)}
    await assert.rejects(()=>executeOwnerStage({...input,stage:'candidate'}),error=>error.code==='MISSING')
    assert.equal(candidateCreates,0)
  }
  const migration = await executeOwnerStage({ ...input, stage: 'migrate', verifyToolJobReadback: async () => ({ migrationRunnerDigest: rotatedInfra.migrationRunnerDigest, generation: '14' }) })
  assert.equal(observedMode,mode)
  assert.equal(migration.value.applied,pending)
  assert.equal(migration.value.ledgerCount,count)
  if(administration){
    const recovery=await executeOwnerStage({...input,stage:'rollback'})
    assert.equal(JSON.parse(recovery.bytes).facts.databaseDisposition,'FORWARD_APPLIED')
    assert.equal(JSON.parse(recovery.bytes).facts.administrationRecovery.legacyRevisionGovernanceWrites,'DENIED_AFTER_045')
    assert.equal(JSON.parse(recovery.bytes).facts.administrationRecovery.schemaRollbackAllowed,false)
    assert.equal(JSON.parse(recovery.bytes).facts.administrationRecovery.legacyWriterFallbackAllowed,false)
    assert.equal(JSON.parse(recovery.bytes).facts.administrationRecovery.forwardRepairSourceRevision,H40)
    assert.ok(JSON.parse(recovery.bytes).facts.administrationRecovery.forwardRepairArtifactDigest)
  }
})

test('DEV070 missing migration receipt stays unknown and preserves a v3-compatible forward repair source',async()=>{
 const h=recordedHarness();h.profile.application.id='orgmaster'
 const {input,intentResult}=await authorizedRecordedInput(h,'DEV070-MISSING-MIGRATION-RECEIPT'),intent=(await h.transport.readJson(intentResult.ref)).value
 const common={ownerApplicationId:'orgmaster',sourceRevision:H40,releaseId:intent.releaseId,baselineIntentRef:intent.baselineIntentRef,devId:'DEV-070',slice:'070-ADMINISTRATION',remediation:DEV070_ADMINISTRATION_REMEDIATION,releaseAuthority:true,evidenceScope:'PROVIDER',status:'PASS',environment:'production',projectId:'jenfu-platform-prod',remainingHumanAction:0,expiresAt:'2999-01-01T00:00:00Z'}
 const authorization=await h.transport.putJson(`gs://${bucket}/receipts/dev070-unknown-auth.json`,{...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'},{bucket,prefix:'receipts'})
 const readiness=await h.transport.putJson(`gs://${bucket}/receipts/dev070-unknown-ready.json`,{...common,schemaVersion:'orgmaster.routine-release-readiness.v1'},{bucket,prefix:'receipts'})
 const capsule=await h.transport.putJson(`gs://${bucket}/receipts/intents/dev070-unknown.json`,{...intent,authorizationPolicyRef:authorization.ref,readinessReceiptRef:readiness.ref},{bucket,prefix:'receipts'})
 input.capsuleRef=capsule.ref.uri;input.capsuleSha256=capsule.ref.sha256
 input.verifyRoutineRelease=async({intent})=>({baselineIntentRef:intent.baselineIntentRef,baselineMigrationRef:baselineRef,migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:3,releaseMode:DEV070_RELEASE_MODE,controlledTransition:{releaseMode:DEV070_RELEASE_MODE}})
 await executeOwnerStage({...input,stage:'prepare'});await executeOwnerStage({...input,stage:'build'})
 const result=await executeOwnerStage({...input,stage:'rollback'})
 assert.equal(JSON.parse(result.bytes).facts.databaseDisposition,'UNKNOWN_REQUIRES_LEDGER_READBACK')
 assert.equal(JSON.parse(result.bytes).facts.administrationRecovery.legacyRevisionGovernanceWrites,'UNKNOWN_UNTIL_LEDGER_READBACK')
 assert.equal(JSON.parse(result.bytes).facts.administrationRecovery.requiredAction,'LEDGER_READBACK_AND_V3_COMPATIBLE_FORWARD_REPAIR')
 assert.ok(JSON.parse(result.bytes).facts.administrationRecovery.forwardRepairArtifactDigest)
})

 test('unsealed failed candidate is cleaned before a terminal abort can be sealed',async()=>{
  const h=recordedHarness(),{input,intentResult}=await authorizedRecordedInput(h,'UNSEALED-FAILURE')
  for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...input,stage})
  const intent=(await h.transport.readJson(intentResult.ref)).value
  const control={inputFingerprint:sha256(canonicalize({ownerApplicationId:h.profile.application.id,releaseId:intent.releaseId,sourceRevision:intent.sourceRevision,releaseIntentSha256:input.capsuleSha256}))}
  const tag='candidate-'+control.inputFingerprint.slice(0,12),revision=h.profile.target.serviceName+'-'+control.inputFingerprint.slice(0,12)
  let service={...h.service(),terminalCondition:{state:'CONDITION_FAILED'},traffic:[{revision:previousRevision,percent:100},{tag,revision,percent:0}],trafficStatuses:[{revision:previousRevision,percent:100}]}
  const patches=[]
  h.transport.getService=async()=>structuredClone(service)
  h.transport.getRevision=async()=>({conditions:[{type:'Ready',state:'CONDITION_FAILED'}]})
  h.transport.patchService=async(_profile,request,mask)=>{assert.equal(mask,'traffic');assert.equal(request.etag,service.etag);patches.push(request);service={...service,etag:'cleanup-e2',traffic:request.traffic,terminalCondition:{state:'CONDITION_SUCCEEDED'}};return {operationRef:{name:'operations/exact-cleanup'}}}
  const terminal=await executeOwnerStage({...input,stage:'rollback'})
  assert.equal(patches.length,1);assert.deepEqual(patches[0].traffic,[{revision:previousRevision,percent:100}])
  assert.equal(JSON.parse((await h.transport.readBytes(terminal.ref.uri)).bytes).facts.result,'PRE_ACTIVATION_ABORTED')
  assert.equal(JSON.parse(h.objects.get('gs://'+bucket+'/control/active.json').bytes).state,'FINALIZED')
})

async function migrationOnlyRecordedInput() {
  const h = recordedHarness()
  h.profile.application.id = 'orgmaster'
  h.profile.workflow.executionModes = OWNER_EXECUTION_MODES
  h.environment.OWNER_EXECUTION_MODE = 'migration_only'
  const { input, intentResult } = await authorizedRecordedInput(h, 'MIGRATION-ONLY-CONTINUATION')
  input.verifyRoutineRelease = async ({ intent }) => ({ baselineIntentRef: intent.baselineIntentRef,
    baselineMigrationRef: baselineRef, migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 4 })
  let jobs = 0, builds = 0
  const createBuild = h.transport.createBuild.bind(h.transport)
  h.transport.createBuild = async (...args) => {
    builds++
    const value = await createBuild(...args)
    return { ...value, build: { ...value.build, createTime: '2026-09-18T00:00:00Z',
      startTime: '2026-09-18T00:00:01Z', finishTime: '2026-09-18T00:00:02Z' } }
  }
  h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    jobs++
    const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster',
      sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10,
      ledgerCount: 15, applied: 4, replayed: 11,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
      boundaryStatus: 'PASS', status: 'PASS' }
    await h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  const intent = JSON.parse(intentResult.bytes)
  const paths = releasePaths(h.profile, intent, intentResult.ref.sha256)
  const continuationInput = { ...input, sourceRevision: H40, expectedSourceSha256: sha256(h.sourceIdentityBytes),
    expectedManifestSha256: h.migrationManifestSha256, baselineIntentRef: baselineRef, previousRevision }
  return { h, input, intent, paths, continuationInput, counts: () => ({ jobs, builds }) }
}

test('migration-only seals the three stages without service/control/terminal writes, then full new-run continuation replays them', async () => {
  const c = await migrationOnlyRecordedInput(), beforeService = c.h.service()
  for (const stage of ['prepare', 'build', 'migrate']) await executeOwnerStage({ ...c.input, stage })
  assert.deepEqual(c.counts(), { jobs: 1, builds: 1 })
  assert.deepEqual(c.h.service(), beforeService)
  assert.equal(c.h.objects.has(c.paths.control), false)
  assert.equal(c.h.objects.has(c.paths.terminal), false)
  const objectCount = c.h.objects.size
  const admitted = await verifyMigrationOnlyContinuation(c.continuationInput)
  assert.equal(admitted.applicationReleased, false)
  assert.equal(admitted.status, 'MIGRATION_APPLIED_CONTINUATION_READY')
  assert.equal(c.h.objects.size, objectCount)
  c.input.environment = { ...c.h.environment, OWNER_EXECUTION_MODE: 'full_release', GITHUB_RUN_ID: '456' }
  for (const stage of ['prepare', 'build', 'migrate']) await executeOwnerStage({ ...c.input, stage })
  assert.deepEqual(c.counts(), { jobs: 1, builds: 1 })
  assert.equal(c.h.objects.size, objectCount)
  await executeOwnerStage({ ...c.input, stage: 'candidate' })
  const control = JSON.parse(c.h.objects.get(c.paths.control).bytes)
  assert.equal(control.state, 'CANDIDATE_CREATED')
  assert.equal(control.ownerRunRef.endsWith('/456'), true)
})

test('migration-only denies every runtime/rollback stage and unknown modes before any provider read or write', async () => {
  const c = await migrationOnlyRecordedInput()
  c.h.transport.readJson = async () => assert.fail('mode denial must precede provider access')
  for (const stage of ['candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize', 'rollback']) {
    await assert.rejects(executeOwnerStage({ ...c.input, stage }), /MIGRATION_ONLY_STAGE_DENIED/)
  }
  for (const mode of ['', 'prepare', 'full', 'migration_only,full_release']) {
    await assert.rejects(executeOwnerStage({ ...c.input, stage: 'prepare',
      environment: { ...c.h.environment, OWNER_EXECUTION_MODE: mode } }), /OWNER_EXECUTION_MODE_INVALID/)
  }
})

test('continuation rejects missing or re-sealed foreign receipts, changed source/manifest/baseline and expiry without writes', async () => {
  const c = await migrationOnlyRecordedInput()
  for (const stage of ['prepare', 'build', 'migrate']) await executeOwnerStage({ ...c.input, stage })
  const snapshot = structuredClone(c.h.objects), originalService = c.h.service()
  const reset = () => { c.h.objects.clear(); for (const [key, value] of snapshot) c.h.objects.set(key, { ...value, bytes: Buffer.from(value.bytes) }) }
  for (const path of [c.paths.prepare, c.paths.build, c.paths.deployment, c.paths.migrate]) {
    reset(); c.h.objects.delete(path)
    await assert.rejects(verifyMigrationOnlyContinuation(c.continuationInput), /MISSING/)
  }
  for (const change of [
    { sourceRevision: 'b'.repeat(40) }, { expectedSourceSha256: 'b'.repeat(64) },
    { expectedManifestSha256: 'b'.repeat(64) }, { previousRevision: 'foreign-revision' },
    { baselineIntentRef: { ...baselineRef, sha256: 'b'.repeat(64) } },
  ]) {
    reset(); await assert.rejects(verifyMigrationOnlyContinuation({ ...c.continuationInput, ...change }), /MIGRATION_CONTINUATION_SOURCE_OR_BASELINE_MISMATCH/)
  }
  for (const stage of ['prepare', 'build']) {
    reset()
    const row = c.h.objects.get(c.paths[stage]), value = JSON.parse(row.bytes)
    const { receiptSha256: _, ...core } = value
    core.releaseId = 'FOREIGN-SEALED-RELEASE'
    row.bytes = Buffer.from(canonicalize({ ...core, receiptSha256: sha256(canonicalize(core)) }) + '\n')
    await assert.rejects(verifyMigrationOnlyContinuation(c.continuationInput), /MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID/)
  }
  reset()
  await assert.rejects(verifyMigrationOnlyContinuation({ ...c.continuationInput,
    transport: { ...c.h.transport, now: () => '2999-01-02T00:00:00.000Z' } }), /MIGRATION_CONTINUATION_SOURCE_OR_BASELINE_MISMATCH/)
  reset(); c.h.objects.set(c.paths.candidate, { bytes: Buffer.from('{}'), generation: 999 })
  await assert.rejects(verifyMigrationOnlyContinuation(c.continuationInput), /MIGRATION_CONTINUATION_ALREADY_STARTED/)
  assert.deepEqual(c.h.service(), originalService)
  assert.deepEqual(c.counts(), { jobs: 1, builds: 1 })
})

test('normal resume requires exact-head latest successful QC and complete sealed receipts before any dispatch', async () => {
  const c = await migrationOnlyRecordedInput()
  for (const stage of ['prepare', 'build', 'migrate']) await executeOwnerStage({ ...c.input, stage })
  let dispatches = 0
  const events = []
  const good = { id: 1, name: 'Production Source QC', app: { id: 15368 }, head_sha: H40, status: 'completed', conclusion: 'success' }
  const invoke = (checks, overrides = {}) => resumeDeployProductionRelease({
    options: { resumeCapsuleRef: { uri: c.input.capsuleRef, sha256: c.input.capsuleSha256 }, check: false },
    git: { sourceRevision: H40 }, profile: c.h.profile, transport: c.h.transport, service: c.h.service(),
    baselineIntentRef: baselineRef, previousRevision, sourceIdentitySha256: sha256(c.h.sourceIdentityBytes),
    buildMigrationBundle: c.input.buildMigrationBundle,
    verifySource: async () => { events.push('official-source'); events.push('exact-head-qc'); assertRequiredToolSourceQc(checks, H40) },
    dispatch: async args => { events.push('dispatch'); dispatches++; assert.ok(args.includes('executionMode=full_release')) },
    ...overrides,
  })
  for (const checks of [{ check_runs: [] }, { check_runs: [good, { ...good, id: 2, conclusion: 'failure' }] },
    { check_runs: [{ ...good, head_sha: 'b'.repeat(40) }] }, { check_runs: [{ ...good, status: 'in_progress', conclusion: null }] }]) {
    await assert.rejects(invoke(checks), /REQUIRED_SOURCE_QC_MISSING/)
    assert.equal(dispatches, 0)
  }
  await assert.rejects(invoke({ check_runs: [good] }, { verifySource: async () => { throw new Error('OFFICIAL_SOURCE_DENIED') } }), /OFFICIAL_SOURCE_DENIED/)
  assert.equal(dispatches, 0)
  const migration = c.h.objects.get(c.paths.migrate)
  c.h.objects.delete(c.paths.migrate)
  await assert.rejects(invoke({ check_runs: [good] }), /MISSING/)
  assert.equal(dispatches, 0)
  c.h.objects.set(c.paths.migrate, migration)
  const objectCount = c.h.objects.size
  const check = await invoke({ check_runs: [good] }, { options: { resumeCapsuleRef: {
    uri: c.input.capsuleRef, sha256: c.input.capsuleSha256 }, check: true } })
  assert.equal(check.status, 'CONTINUATION_READY'); assert.equal(dispatches, 0)
  events.length = 0
  const result = await invoke({ check_runs: [good] })
  assert.equal(result.status, 'DISPATCHED')
  assert.deepEqual(events, ['official-source', 'exact-head-qc', 'dispatch'])
  assert.equal(dispatches, 1)
  assert.equal(c.h.objects.size, objectCount)
  assert.deepEqual(c.counts(), { jobs: 1, builds: 1 })
})

test('DEV-057 ProJED principal append requires exact 64-row native receipt and four pending migrations', () => {
  const profile = { application: { id: 'orgmaster' } }
  const intent = { sourceRevision: H40, migrationManifestSha256: 'b'.repeat(64) }
  const forwardPlan = { releaseMode: DEV057_PROJED_RELEASE_MODE, pendingMigrationCount: 4 }
  const core = {
    schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40,
    manifestSha256: intent.migrationManifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10, minimumLedgerCount: 10,
    ledgerCount: DEV057_PROJED_MIGRATION_ENTRY_COUNT, applied: 1, replayed: DEV057_PROJED_MIGRATION_ENTRY_COUNT - 1,
    crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
  }
  const receipt = value => ({ ...value, receiptSha256: sha256(canonicalize(value)) })
  const check = (value, plan = forwardPlan) => assertMigrationReceipt(receipt(value), profile, intent, { allowForward: true, forwardPlan: plan })
  for (let applied = 0; applied <= 4; applied += 1) {
    assert.doesNotThrow(() => check({ ...core, applied, replayed: DEV057_PROJED_MIGRATION_ENTRY_COUNT - applied }))
  }
  for (const changed of [
    { ledgerCount: 40 },
    { ledgerCount: 42 },
    { applied: 5, replayed: DEV057_PROJED_MIGRATION_ENTRY_COUNT - 5 },
    { ownerApplicationId: 'platform' },
    { database: 'jenfu_dev' },
    { manifestSha256: 'f'.repeat(64) },
    { sourceRevision: 'c'.repeat(40) },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }] },
    { crossDatabaseDenials: [{ database: 'jenfu_dev', denied: false }, { database: 'jenfu_stg', denied: true }] },
  ]) assert.throws(() => check({ ...core, ...changed }), /MIGRATION_RECEIPT_INVALID/u)
  for (const pendingMigrationCount of [1, 2, 3, 5]) {
    assert.throws(() => check(core, { ...forwardPlan, pendingMigrationCount }), /MIGRATION_RECEIPT_INVALID/u)
  }

  const stageReceipt = { schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: H40, stage: 'migrate', status: 'PASS' }
  assert.throws(() => assertMigrationReceipt(stageReceipt, profile, intent, { allowForward: true, forwardPlan }), /MIGRATION_RECEIPT_INVALID/u)
})

async function projedInput(releaseId, remediation = DEV057_PROJED_REMEDIATION, actualBundle = false, external = false, login = false) {
    const h = recordedHarness('orgmaster',login)
    const bucket=h.profile.artifact.releaseBucket
    let rebuild, guard
    if (actualBundle) {
      const read = name => JSON.parse(fs.readFileSync(name, 'utf8'))
      const sourceProfile = read('config/release/dev040-orgmaster-independent-production-v3.json')
      const n1c = read('config/dev-010/n1c-orgmaster.json')
      const files = new Map(sourceProfile.migrations.entries.map(entry => [entry.path, fs.readFileSync(entry.path)]))
      rebuild = (revision, context = {}) => buildDev040MigrationBundle(sourceProfile, buildOrgmasterPackage(n1c), files, revision,
        { releaseMode: [LOGIN_PERFORMANCE_MODE,DEV057_PROJED_RELEASE_MODE].includes(context.releaseMode) ? context.releaseMode : null,
          executionMode: context.executionMode,
          expectedManifestSha256: context.expectedManifestSha256 })
      guard = (intent, executionMode) => buildDev040MigrationBundleForIntent(sourceProfile, buildOrgmasterPackage(n1c), files, intent, executionMode)
      const selected = rebuild(H40, { releaseMode: login ? LOGIN_PERFORMANCE_MODE : external ? null : DEV057_PROJED_RELEASE_MODE, executionMode: 'migration_only' })
      h.migrationBytes = selected.bytes
      h.migrationManifestSha256 = selected.bundle.manifestSha256
      const createBuild = h.transport.createBuild.bind(h.transport)
      h.transport.createBuild = async (...args) => {
        const result = await createBuild(...args)
        return { ...result, build: { ...result.build, createTime: '2026-11-22T00:00:00Z',
          startTime: '2026-11-22T00:00:01Z', finishTime: '2026-11-22T00:00:02Z' } }
      }
    }
    const { input, intentResult } = await authorizedRecordedInput(h, releaseId)
    if (rebuild) input.buildMigrationBundle = async (...args) => rebuild(...args)
    const intent = (await h.transport.readJson(intentResult.ref)).value
    const priorInfra = (await h.transport.readJson(intent.infraReceiptRef)).value
    const rotatedInfra = {
      ...priorInfra,
      mutationProfile: 'APP_INFRA_IMAGE_ROTATION',
      toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1' },
    }
    const common = {
      releaseAuthority: true, evidenceScope: 'PROVIDER', status: 'PASS', environment: 'production',
      projectId: 'jenfu-platform-prod', remainingHumanAction: 0, expiresAt: '2999-01-01T00:00:00.000Z',
      ownerApplicationId: intent.ownerApplicationId, sourceRevision: intent.sourceRevision, releaseId: intent.releaseId,
      baselineIntentRef: intent.baselineIntentRef, devId: 'DEV-057', slice: login ? LOGIN_PERFORMANCE_SLICE : external ? '057-PROJED-EXTERNAL' : '057-PROJED-PRINCIPAL', remediation,
    }
    const authorization = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-projed-authorization.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' }, { bucket, prefix: 'receipts' })
    const readiness = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-projed-readiness.json`,
      { ...common, schemaVersion: 'orgmaster.routine-release-readiness.v1' }, { bucket, prefix: 'receipts' })
    const infra = await h.transport.putJson(`gs://${bucket}/receipts/prerequisites/${releaseId}-projed-infra.json`, rotatedInfra, { bucket, prefix: 'receipts' })
    const revisedIntent = { ...intent, authorizationPolicyRef: authorization.ref, readinessReceiptRef: readiness.ref, infraReceiptRef: infra.ref }
    const capsule = await h.transport.putJson(`gs://${bucket}/receipts/intents/${releaseId}-projed-principal.json`, revisedIntent, { bucket, prefix: 'receipts' })
    input.capsuleRef = capsule.ref.uri
    input.capsuleSha256 = capsule.ref.sha256
    input.verifyRoutineRelease = async ({ intent: currentIntent }) => ({
      baselineIntentRef: currentIntent.baselineIntentRef,
      baselineMigrationRef: { uri: `gs://${bucket}/receipts/baseline-migrate.json`, sha256: 'e'.repeat(64) },
      migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: login ? LOGIN_PERFORMANCE_REMEDIATION.migrationEntries.length : external ? 1 : 4,
      releaseMode: login ? LOGIN_PERFORMANCE_MODE : external ? DEV057_EXTERNAL_RELEASE_MODE : DEV057_PROJED_RELEASE_MODE,
      controlledTransition: { releaseMode: login ? LOGIN_PERFORMANCE_MODE : external ? DEV057_EXTERNAL_RELEASE_MODE : DEV057_PROJED_RELEASE_MODE },
      toolImageRotation: {
        evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION',
        sourceRevision: currentIntent.sourceRevision,
        migrationRunnerDigest: rotatedInfra.migrationRunnerDigest,
      },
    })
    return { h, input, intent: revisedIntent, infra: rotatedInfra, rebuild, guard }
}

test('DEV-057 ProJED fresh prepare binds exact recipe and migrate requires live runner digest readback', async () => {
  const accepted = await projedInput('DEV057-PROJED-PREPARE-EXACT')
  const firstPrepare = await executeOwnerStage({ ...accepted.input, stage: 'prepare' })
  const sameAuthorityPrepare = await executeOwnerStage({ ...accepted.input, stage: 'prepare' })
  assert.equal(sameAuthorityPrepare.ref.sha256, firstPrepare.ref.sha256)
  await executeOwnerStage({ ...accepted.input, stage: 'build' })

  let jobs = 0
  accepted.h.transport.runMigrationJob = async ({ deployment, outputUri }) => {
    jobs += 1
    const core = {
      schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: accepted.h.profile.application.id,
      sourceRevision: deployment.sourceRevision, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: accepted.h.migrationManifestSha256, baselineCount: 10, minimumLedgerCount: 10,
      ledgerCount: DEV057_PROJED_MIGRATION_ENTRY_COUNT, applied: 4, replayed: DEV057_PROJED_MIGRATION_ENTRY_COUNT - 4,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }],
      boundaryStatus: 'PASS', status: 'PASS',
    }
    await accepted.h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) }, { bucket, prefix: 'receipts' })
  }
  let readbacks = 0
  const migration = await executeOwnerStage({
    ...accepted.input,
    stage: 'migrate',
    verifyToolJobReadback: async infra => {
      readbacks += 1
      assert.equal(infra.migrationRunnerDigest, accepted.infra.migrationRunnerDigest)
      return { migrationRunnerDigest: accepted.infra.migrationRunnerDigest, generation: '14' }
    },
  })
  assert.equal(readbacks, 1)
  assert.equal(jobs, 1)
  assert.equal(migration.value.ledgerCount, DEV057_PROJED_MIGRATION_ENTRY_COUNT)

  const wrongRecipe = await projedInput('DEV057-PROJED-WRONG-RECIPE', { ...DEV057_PROJED_REMEDIATION, contractVersion: 'wrong-contract' })
  await assert.rejects(() => executeOwnerStage({ ...wrongRecipe.input, stage: 'prepare' }), error => error?.code === 'DEV057_PROJED_PRINCIPAL_AUTHORITY_INVALID')
  assert.equal([...wrongRecipe.h.objects.keys()].some(uri => uri.endsWith('/prepare.json')), false)

  const wrongDigest = await projedInput('DEV057-PROJED-WRONG-DIGEST')
  await executeOwnerStage({ ...wrongDigest.input, stage: 'prepare' })
  await executeOwnerStage({ ...wrongDigest.input, stage: 'build' })
  let wrongDigestJobs = 0
  wrongDigest.h.transport.runMigrationJob = async () => { wrongDigestJobs += 1 }
  const objectsBefore = wrongDigest.h.objects.size
  await assert.rejects(() => executeOwnerStage({
    ...wrongDigest.input,
    stage: 'migrate',
    verifyToolJobReadback: async () => ({ migrationRunnerDigest: 'wrong-digest', generation: '15' }),
  }), error => error?.code === 'TOOL_JOB_READBACK_REQUIRED')
  assert.equal(wrongDigestJobs, 0)
  assert.equal(wrongDigest.h.objects.size, objectsBefore)
  assert.equal([...wrongDigest.h.objects.keys()].some(uri => uri.endsWith('/migrate.json')), false)
})

test('current source Principal bundle stays at 64 for migration-only and rejects every full stage or resume', async () => {
  const c = await projedInput('DEV057-PROJED-SELECTED-64', DEV057_PROJED_REMEDIATION, true)
  c.h.profile.workflow.executionModes = OWNER_EXECUTION_MODES
  c.input.environment = { ...c.input.environment, OWNER_EXECUTION_MODE: 'migration_only' }
  c.input.validateIntent = intent => { c.guard(intent, 'migration_only'); return intent }
  c.input.verifyToolJobReadback = async () => ({ migrationRunnerDigest: c.infra.migrationRunnerDigest })
  let jobs = 0
  c.h.transport.runMigrationJob = async ({ deployment, outputUri, migrationMode }) => {
    jobs++
    assert.equal(migrationMode, DEV057_PROJED_RELEASE_MODE)
    const bundle = (await c.h.transport.readJson(deployment.migrationBundleRef)).value
    assert.equal(bundle.entries.length, 64)
    assert.equal(bundle.manifestSha256, c.intent.migrationManifestSha256)
    const core = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster',
      sourceRevision: H40, database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations',
      manifestSha256: bundle.manifestSha256, baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 64, applied: 4, replayed: 60,
      crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }], boundaryStatus: 'PASS', status: 'PASS' }
    await c.h.transport.putJson(outputUri, { ...core, receiptSha256: sha256(canonicalize(core)) })
  }
  const beforeService = c.h.service()
  await executeOwnerStage({ ...c.input, stage: 'prepare' })
  const beforeBadBuild = c.h.objects.size
  await assert.rejects(executeOwnerStage({ ...c.input, stage: 'build', buildMigrationBundle: async () => c.rebuild(H40) }), /MIGRATION_MANIFEST_MISMATCH/)
  assert.equal(c.h.objects.size, beforeBadBuild, 'wrong 65-entry rebuild must fail before an upload/build')
  for (const stage of ['build', 'migrate']) await executeOwnerStage({ ...c.input, stage })
  assert.equal(jobs, 1)
  assert.deepEqual(c.h.service(), beforeService)
  const paths = releasePaths(c.h.profile, c.intent, c.input.capsuleSha256)
  assert.equal(c.h.objects.has(paths.control), false)
  assert.equal(c.h.objects.has(paths.terminal), false)
  let dispatches = 0
  const continuation = { options: { resumeCapsuleRef: { uri: c.input.capsuleRef, sha256: c.input.capsuleSha256 }, check: false },
    git: { sourceRevision: H40 }, profile: c.h.profile, transport: c.h.transport, service: c.h.service(),
    baselineIntentRef: c.intent.baselineIntentRef, previousRevision: c.intent.previousRevision,
    sourceIdentitySha256: sha256(c.h.sourceIdentityBytes), buildMigrationBundle: c.input.buildMigrationBundle,
    verifySource: async () => {}, dispatch: async () => { dispatches++ } }
  const objectCount = c.h.objects.size
  await assert.rejects(resumeDeployProductionRelease({ ...continuation, buildMigrationBundle: async () => c.rebuild(H40) }), /MIGRATION_CONTINUATION_SOURCE_OR_BASELINE_MISMATCH/)
  assert.equal(dispatches, 0)
  await assert.rejects(resumeDeployProductionRelease(continuation), /DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED/)
  assert.equal(dispatches, 0)
  assert.equal(jobs, 1)
  assert.equal(c.h.objects.size, objectCount, 'denied full resume must not write artifacts or rerun migration')
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) {
    await assert.rejects(executeOwnerStage({ ...c.input, stage,
      environment: { ...c.input.environment, OWNER_EXECUTION_MODE: 'full_release' },
      validateIntent: intent => { c.guard(intent, 'full_release'); return intent },
    }), /DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED/)
  }
  assert.equal(c.h.objects.size, objectCount)
  assert.equal(jobs, 1)

  const wrongLock = await projedInput('DEV057-PROJED-WRONG-LOCK')
  const wrongLockIntent = { ...wrongLock.intent }
  const lockRead = await wrongLock.h.transport.readJson(wrongLockIntent.sourceLockRef)
  const changedLock = await wrongLock.h.transport.putJson(lockRead.ref.uri.replace(/\.json$/u, '-manifest-drift.json'),
    { ...lockRead.value, migrationManifestSha256: 'f'.repeat(64) })
  wrongLockIntent.sourceLockRef = changedLock.ref
  const changedIntent = await wrongLock.h.transport.putJson(wrongLock.input.capsuleRef.replace(/\.json$/u, '-manifest-drift.json'), wrongLockIntent)
  await assert.rejects(executeOwnerStage({ ...wrongLock.input, stage: 'prepare', capsuleRef: changedIntent.ref.uri,
    capsuleSha256: changedIntent.ref.sha256 }), /SOURCE_LOCK_MIGRATION_MANIFEST_MISMATCH/)

  const original = c.h.objects.get(paths.prepare)
  const value = JSON.parse(original.bytes)
  value.facts.routine.releaseMode = DEV057_EXTERNAL_RELEASE_MODE
  const { receiptSha256: ignored, ...changed } = value
  c.h.objects.set(paths.prepare, { ...original, bytes: Buffer.from(canonicalize({ ...changed, receiptSha256: sha256(canonicalize(changed)) }) + '\n') })
  await assert.rejects(resumeDeployProductionRelease(continuation), /MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID/)
  assert.equal(dispatches, 0)
})


test('external owner migration receipt binds exact 65 rows and at most the single 069 append',()=>{
 const profile={application:{id:'orgmaster'}}
 const intent={sourceRevision:H40,migrationManifestSha256:'b'.repeat(64)}
 const core={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:H40,manifestSha256:intent.migrationManifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:65,applied:1,replayed:64,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=(value,plan={releaseMode:DEV057_EXTERNAL_RELEASE_MODE,pendingMigrationCount:1})=>assertMigrationReceipt({...value,receiptSha256:sha256(canonicalize(value))},profile,intent,{allowForward:true,forwardPlan:plan})
 assert.doesNotThrow(()=>check(core));assert.doesNotThrow(()=>check({...core,applied:0,replayed:65}))
 for(const changes of[{ledgerCount:64},{ledgerCount:66},{applied:2,replayed:63},{database:'jenfu_stg'},{ownerApplicationId:'platform'},{crossDatabaseDenials:[]}])assert.throws(()=>check({...core,...changes}),/MIGRATION_RECEIPT_INVALID/)
 assert.throws(()=>check(core,{releaseMode:DEV057_EXTERNAL_RELEASE_MODE,pendingMigrationCount:4}),/MIGRATION_RECEIPT_INVALID/)
})

test('external migration-only capsule retains the planned caller target and resumes full without another schema execution', async () => {
 const c=await projedInput('DEV057-EXTERNAL-PLANNED-CALLER',DEV057_EXTERNAL_REMEDIATION,true,true),h=c.h
 h.profile.workflow.executionModes=OWNER_EXECUTION_MODES
 h.profile.environment.fixedValues??={}
 for(const [name,value] of Object.entries(DEV057_PROJED_CALLER_PINS)){
  if(!h.profile.environment.requiredPlainEnvironmentNames.includes(name))h.profile.environment.requiredPlainEnvironmentNames.push(name)
  h.profile.environment.fixedValues[name]=value
 }
 const runtimeRow=await h.transport.readJson(c.intent.runtimeConfigRef),old=runtimeRow.value.runtimeConfig??runtimeRow.value
 const target=buildRuntimeConfig(h.profile,{plainEnvironment:{...old.plainEnvironment,...DEV057_PROJED_CALLER_PINS},secretVersions:old.secretVersions})
 const runtimeRef=(await h.transport.putJson(c.intent.runtimeConfigRef.uri.replace('.json','-planned-caller.json'),{...runtimeRow.value,runtimeConfig:target})).ref
 const schemaRef={uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/releases/SCHEMA-PREVIOUS/release-intent.json',sha256:'d'.repeat(64)}
 const updates={runtimeConfigRef:runtimeRef}
 for(const field of ['authorizationPolicyRef','readinessReceiptRef']){
  const row=await h.transport.readJson(c.intent[field])
  updates[field]=(await h.transport.putJson(row.ref.uri.replace('.json','-schema.json'),{...row.value,schemaPredecessorRef:schemaRef})).ref
 }
 const intent={...c.intent,...updates},capsule=await h.transport.putJson(c.input.capsuleRef.replace('.json','-planned-caller.json'),intent)
 const input={...c.input,capsuleRef:capsule.ref.uri,capsuleSha256:capsule.ref.sha256,environment:{...c.input.environment,OWNER_EXECUTION_MODE:'migration_only'},verifyToolJobReadback:async()=>({migrationRunnerDigest:c.infra.migrationRunnerDigest})}
 let jobs=0
 h.transport.runMigrationJob=async({deployment,outputUri,migrationMode})=>{
  jobs++;assert.equal(migrationMode,DEV057_EXTERNAL_RELEASE_MODE)
  const core={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:H40,database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',manifestSha256:intent.migrationManifestSha256,baselineCount:10,minimumLedgerCount:10,ledgerCount:65,applied:1,replayed:64,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}],boundaryStatus:'PASS',status:'PASS'}
  await h.transport.putJson(outputUri,{...core,receiptSha256:sha256(canonicalize(core))})
 }
 const before=h.service()
 for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...input,stage})
 assert.equal(jobs,1);assert.deepEqual(h.service(),before)
 const paths=releasePaths(h.profile,intent,capsule.ref.sha256),count=h.objects.size
 assert.equal(h.objects.has(paths.control),false);assert.equal(h.objects.has(paths.candidate),false)
 let dispatch
 const resumed=await resumeDeployProductionRelease({options:{resumeCapsuleRef:capsule.ref,check:false},git:{sourceRevision:H40},profile:h.profile,transport:h.transport,service:h.service(),baselineIntentRef:intent.baselineIntentRef,previousRevision:intent.previousRevision,sourceIdentitySha256:sha256(h.sourceIdentityBytes),buildMigrationBundle:input.buildMigrationBundle,verifySource:async()=>{},dispatch:async args=>{dispatch=args}})
 assert.equal(resumed.executionMode,'full_release');assert.equal(dispatch.at(-1),'executionMode=full_release');assert.equal(h.objects.size,count)
 const full={...input,environment:{...input.environment,OWNER_EXECUTION_MODE:'full_release',GITHUB_RUN_ID:'987'}}
 for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...full,stage})
 assert.equal(jobs,1);assert.equal(h.objects.size,count)
 await executeOwnerStage({...full,stage:'candidate'})
 assert.equal(jobs,1);assert.equal(h.objects.has(paths.candidate),true)
 const frozen=(await h.transport.readJson(runtimeRef)).value.runtimeConfig
 for(const [name,value]of Object.entries(DEV057_PROJED_CALLER_PINS))assert.equal(frozen.plainEnvironment[name],value)
})

async function recordedDbFreeMaintenanceInput(releaseId, login){
 const h=login?.h??recordedHarness(),{input,intentResult}=login??await authorizedRecordedInput(h,releaseId)
 const intent=login?.intent??(await h.transport.readJson(intentResult.ref)).value,d=dbFreeDescriptor(h.profile)
 const bucket=h.profile.artifact.releaseBucket,previousRevision=intent.previousRevision,candidateRevision=d.serviceName+'-candidate'
 if(login) intent.sourceLockRef=(await h.transport.putJson(`gs://${bucket}/receipts/releases/${releaseId}/source-lock.json`,(await h.transport.readJson(intent.sourceLockRef)).value)).ref
 const uid='12345678-1234-1234-1234-123456789abc',holding=d.serviceName+'-dev038-hold-abcdef123456'
 Object.assign(h.service(),{uid});h.service().template.scaling={maxInstanceCount:1}
 const baseline=captureMaintenanceBaseline({descriptor:d,service:h.service(),sourceRevision:intent.sourceRevision})
 const image=`asia-east1-docker.pkg.dev/jenfu-platform-prod/${d.applicationId}-release/${d.applicationId}-migration-runner@sha256:${'b'.repeat(64)}`
 const core={schemaVersion:'jenfu.dev038.db-free-maintenance-receipt.v1',ownerApplicationId:d.applicationId,releaseId,sourceRevision:intent.sourceRevision,sourceLockRef:intent.sourceLockRef,baselineIntentRef:intent.baselineIntentRef,runnerProvenanceRef:intent.infraReceiptRef,capacityAdmissionRef:intent.readinessReceiptRef,holdingRevision:holding,holdingImageDigest:image,serviceUid:uid,baseline,status:'PREPARED',releaseAuthority:false}
 const maintenance=await h.transport.putJson(`gs://${bucket}/receipts/releases/${releaseId}/db-free-maintenance.json`,{...core,receiptSha256:sha256(canonicalize(core))})
 intent.dbFreeMaintenance={receiptRef:maintenance.ref,holdingRevision:holding,holdingImageDigest:image,serviceUid:uid}
 const capsule=await h.transport.putJson(`gs://${bucket}/receipts/releases/${releaseId}/release-intent.json`,intent)
 input.capsuleRef=capsule.ref.uri;input.capsuleSha256=capsule.ref.sha256
 const template=buildHoldingTemplate({descriptor:d,image,revision:holding}),getRevision=h.transport.getRevision,setTraffic=h.transport.setTraffic,createCandidate=h.transport.createCandidate
 let candidateCreated=false,capacityChecks=0;const activated=[]
 h.transport.getRevision=async(p,id)=>id===holding?{...template,name:`${h.service().name}/revisions/${holding}`,conditions:[{type:'Ready',state:'CONDITION_SUCCEEDED'}]}:getRevision(p,id)
 h.transport.createCandidate=async args=>{const result=await createCandidate(args);candidateCreated=true;return {...result,previousRevision:holding}}
 h.transport.setTraffic=async args=>{activated.push(args.revision);return setTraffic(args)}
 h.transport.verifyDbFreeCapacityAdmission=async()=>{capacityChecks++;return {status:'PASS',demand:38,total:68}}
 h.transport.request=async()=>({items:[{metadata:{name:previousRevision},status:{conditions:[{type:'Active',status:'False',reason:'Retired'}]}},{metadata:{name:holding},spec:{containers:[{image}]},status:{conditions:[{type:'Active',status:'True'}]}},...(candidateCreated?[{metadata:{name:candidateRevision},status:{conditions:[{type:'Active',status:h.service().trafficStatuses.some(row=>row.revision===candidateRevision)?'True':'False',reason:h.service().trafficStatuses.some(row=>row.revision===candidateRevision)?'Serving':'Retired'}]}}]:[])]})
 return {...h,input,intent,holding,activated,capacityChecks:()=>capacityChecks,async hold(){await h.transport.setTraffic({revision:holding});h.service().template=structuredClone(template)}}
}
test('DB-free owner preserves sealed application baseline through prepare/build/migrate and requires holding before candidate',async()=>{
 const h=await recordedDbFreeMaintenanceInput('DBFREE-OWNER-FULL')
 for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...h.input,stage})
 await assert.rejects(executeOwnerStage({...h.input,stage:'candidate'}),/HOLDING_NOT_ACTIVE/)
 await h.hold()
 let terminal
 for(const stage of ['candidate','entrypoint','verify','decision','activate','canonical','finalize'])terminal=await executeOwnerStage({...h.input,stage})
 assert.equal((await h.transport.readJson(terminal.ref)).value.facts.result,'RELEASED')
 assert.equal(h.intent.previousRevision,previousRevision)
 assert.ok(h.capacityChecks()>=4)
 assert.deepEqual(h.activated,[h.holding,candidateRevision])
})
test('DB-free owner rollback returns to holding, removes tag and proves candidate retirement without restarting original pool',async()=>{
 const h=await recordedDbFreeMaintenanceInput('DBFREE-OWNER-ROLLBACK')
 for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...h.input,stage})
 await h.hold()
 for(const stage of ['candidate','entrypoint','verify','decision','activate'])await executeOwnerStage({...h.input,stage})
 const terminal=await executeOwnerStage({...h.input,stage:'rollback'})
 const result=(await h.transport.readJson(terminal.ref)).value
 assert.equal(result.facts.result,'ROLLED_BACK');assert.equal(result.facts.previousRevision,h.holding)
 assert.equal(h.transport.effectiveRevision(h.service()),h.holding)
 assert.equal(h.service().traffic.some(row=>row.tag),false)
 assert.deepEqual(h.activated,[h.holding,candidateRevision,h.holding])
 assert.equal(h.activated.includes(previousRevision),false)
})

for(const installed of [LOGIN_APPEND_START,LOGIN_PERFORMANCE_ENTRY.order])test(`login performance normal owner prepare/build/migrate carries exact mode and bounded ${installed}-row resume`,async()=>{
 const c=await projedInput('DEV057-LOGIN-PERFORMANCE-'+installed,LOGIN_PERFORMANCE_REMEDIATION,true,false,true),h=c.h
 await assert.rejects(executeOwnerStage({...c.input,stage:'prepare'}),/BINDING_REQUIRED/)
 const bound=await recordedDbFreeMaintenanceInput(c.intent.releaseId,c)
 let jobs=0
 h.transport.runMigrationJob=async({outputUri,migrationMode})=>{
  jobs++;assert.equal(migrationMode,LOGIN_PERFORMANCE_MODE)
  const core={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:H40,
    database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',manifestSha256:c.intent.migrationManifestSha256,
    baselineCount:10,minimumLedgerCount:10,ledgerCount:LOGIN_PERFORMANCE_ENTRY.order,applied:LOGIN_PERFORMANCE_ENTRY.order-installed,replayed:installed,
    crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}],boundaryStatus:'PASS',status:'PASS'}
  await h.transport.putJson(outputUri,{...core,receiptSha256:sha256(canonicalize(core))})
 }
 const input={...c.input,verifyToolJobReadback:async()=>({migrationRunnerDigest:c.infra.migrationRunnerDigest})}
 for(const stage of ['prepare','build','migrate'])await executeOwnerStage({...input,stage})
 await executeOwnerStage({...input,stage:'migrate'})
 assert.equal(jobs,1,'sealed completed receipt prevents a second schema execution')
 await assert.rejects(executeOwnerStage({...input,stage:'candidate'}),/HOLDING_NOT_ACTIVE/)
 await bound.hold()
 if(installed===LOGIN_APPEND_START) {
  let terminal
  for(const stage of ['candidate','entrypoint','verify','decision','activate','canonical','finalize']) terminal=await executeOwnerStage({...input,stage})
  const receipt=(await h.transport.readJson(terminal.ref)).value
  assert.equal(receipt.facts.result,'RELEASED')
  assert.ok(bound.capacityChecks()>=4)
  assert.equal(jobs,1)
 } else {
  for(const stage of ['candidate','entrypoint','verify','decision','activate'])await executeOwnerStage({...input,stage})
  const rollback=await executeOwnerStage({...input,stage:'rollback'})
  assert.equal((await h.transport.readJson(rollback.ref)).value.facts.result,'ROLLED_BACK')
  assert.equal(h.transport.effectiveRevision(h.service()),bound.holding)
  assert.equal(h.service().traffic.some(row=>row.tag),false)
  assert.equal(jobs,1)
 }
})
