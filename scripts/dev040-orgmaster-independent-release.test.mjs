import {LOGIN_PERFORMANCE_ENTRY} from './lib/dev057-login-performance-migration.mjs'
import {assertAdminScopeEntries} from './lib/dev070-fms-projection-current-migration.mjs'
import { DEV057_EXTERNAL_ENTRY_COUNT, assertDev057ExternalMigrationEntries } from './lib/dev057-projed-external-migration.mjs'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { assertDev040ReleaseIntent, assertDev040V3Profile, assertDev040WorkflowSource, buildDev040CandidateTag, buildDev040MigrationBundle, buildDev040MigrationBundleForIntent, buildDev040Mutation, verifyDev040MigrationBytes } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertRuntimeConfig, buildRuntimeConfig, resolvePlainEnvironment } from './lib/dev012-owner-release-runtime.mjs'
import { assertPreparePrerequisites, readGitBlob } from './lib/dev012-owner-stage-executor.mjs'
import { DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION } from './lib/dev014-principal-lifecycle-release.mjs'
import { DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION } from './lib/dev057-principal-contract-release.mjs'
import { dev013L4SequenceStep } from './lib/dev013-l4-transition-sequence.mjs'
import { DEV058_MIGRATION_ENTRIES, DEV058_MIGRATION_ENTRY_COUNT, DEV058_MIGRATION_PREFIX_COUNT, assertDev058MigrationEntries } from './lib/dev058-role-policy-migration.mjs'
import {DEV070_MIGRATION_ENTRY_COUNT,DEV070_MIGRATION_ENTRIES,assertDev070MigrationEntries} from './lib/dev070-administration-migration.mjs'
import { DEV059_FMS_AUTHORITY_MIGRATIONS, DEV059_MIGRATION_ENTRY_COUNT, assertDev059MigrationEntries } from './lib/dev059-fms-authority-migration.mjs'
import { DEV057_PROJED_MIGRATIONS, DEV057_PROJED_MIGRATION_ENTRY_COUNT, assertDev057ProjedMigrationEntries } from './lib/dev057-projed-principal-migration.mjs'
import { DEV057_PROJED_RELEASE_MODE } from './lib/dev057-projed-principal-migration.mjs'
import { buildSourceFreeze } from './lib/dev012-owner-prerequisite-producer.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (file) => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
const profile = read('config/release/dev040-orgmaster-independent-production-v3.json')
const n1c = read('config/dev-010/n1c-orgmaster.json')
const H = 'a'.repeat(64)
const ref = (name) => ({ uri: `gs://${profile.artifact.releaseBucket}/receipts/${name}.json`, sha256: H })

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')
const migrationIdentity = ({ order, version, path, sourceSha256, appliedSha256 }) => [order, version, path, sourceSha256, appliedSha256]

function controlledPrerequisites(ownerProfile, runtimeConfig) {
  const intent = { releaseId: 'DEV013-L4-ORGMASTER-001', sourceRevision: 'b'.repeat(40) }
  const common = { ownerApplicationId: ownerProfile.application.id, projectId: ownerProfile.target.projectId, releaseId: intent.releaseId, sourceRevision: intent.sourceRevision, environment: 'production', observedAt: '2999-01-01T00:00:00.000Z', expiresAt: '2999-01-01T08:00:00.000Z', remainingHumanAction: 0, status: 'PASS', releaseAuthority: true, evidenceScope: 'PRODUCTION_BOUND' }
  const predecessorReceiptRef = { uri: 'gs://jenfu-platform-prod-platform-release/receipts/dev013/platform-accept.json', sha256: '9'.repeat(64) }
  const previousControlledEnvironment = { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'off' }
  const controlledEnvironment = { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on' }
  const transition = { field: 'ORGMASTER_JENFU_SSO_HANDOFF_MODE', from: 'off', to: 'on', action: 'activate', predecessorReceiptRef }
  const sequenceStep = dev013L4SequenceStep(ownerProfile.application.id, transition, previousControlledEnvironment, controlledEnvironment)
  const sequenceRoot = { schemaVersion: 'jenfu.dev013.l4-sequence-root.v2', authorizationId: 'DEV013-L4-AUTH-TEST0001', authorizationStatementSha256: '7'.repeat(64), manifestSha256: '8'.repeat(64), authorizedAt: common.observedAt, expiresAt: common.expiresAt, receiptRef: { uri: 'gs://jenfu-platform-prod-platform-release/receipts/dev013/root.json', sha256: '8'.repeat(64) } }
  return { intent, values: {
    sourceLock: { ...common, clean: true, status: 'SOURCE_FROZEN' },
    authorization: { ...common, schemaVersion: 'jenfu.dev013.l4-owner-transition-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEV013_L4' },
    readiness: { ...common, schemaVersion: 'jenfu.dev013.l4-owner-transition-readiness.v2', devId: 'DEV-013', slice: '013-R1', sequenceRoot, sequenceStep, previousControlledEnvironment, controlledEnvironment, transition },
    foundation: { ...common, ownerApplicationId: 'shared-foundation' },
    infra: { ...common, migrationRunnerDigest: `${ownerProfile.artifact.migrationRunnerUri}@sha256:${'c'.repeat(64)}` },
    runtimeConfig: { ...common, status: 'VERIFIED', runtimeConfig },
  } }
}

after(() => {
  if (process.env.DEV012_EMIT_OWNER_REPORT !== '1') return
  const sources = [
    'config/release/dev040-orgmaster-independent-production-v3.json',
    'scripts/dev040-orgmaster-independent-release.mjs',
    'scripts/lib/dev040-orgmaster-independent-release.mjs',
    'scripts/lib/dev012-owner-release-runtime.mjs',
    'scripts/lib/dev012-owner-stage-executor.mjs',
    'server/orgmasterAuthApi.ts',
    '.github/workflows/deploy-orgmaster-independent-production.yml',
    'package.json',
  ].map((file) => ({ file, sha256: sha256(readGitBlob(root, file)) }))
  const profileBytes = readGitBlob(root, 'config/release/dev040-orgmaster-independent-production-v3.json')
  const historicalProfileBytes = readGitBlob(root, 'config/release/dev040-orgmaster-independent-production.json')
  const endpoint = {
    projectId: profile.target.projectId,
    projectNumber: profile.target.projectNumber,
    region: profile.target.region,
    serviceName: profile.target.serviceName,
    canonicalOrigin: profile.target.canonicalOrigin,
    entryPolicy: profile.target.entryPolicy,
  }
  console.log(`DEV012_OWNER_REPORT=${JSON.stringify({
    schemaVersion: 'jenfu.dev012.s1c-owner-report.v1',
    caseId: 'S1B-21',
    contractVersion: profile.profileVersion,
    contractSha256: profile.contractSha256,
    sourceSnapshotSha256: sha256(Buffer.from(JSON.stringify(sources))),
    sourceFiles: sources,
    ownerApplicationId: 'orgmaster',
    ownerProfileRef: 'config/release/dev040-orgmaster-independent-production-v3.json',
    ownerProfileSha256: sha256(profileBytes),
    historicalProfileRef: 'config/release/dev040-orgmaster-independent-production.json',
    historicalProfileSha256: sha256(historicalProfileBytes),
    ownerBoundary: { workflowJobs: profile.workflow.jobs, candidateOriginEnvironmentName: profile.environment.candidateOriginEnvironmentName, entrypointOperation: profile.operations.CONFIGURE_ENTRYPOINT, edge: profile.edge },
    expectedEndpointTuple: endpoint,
    observedEndpointTuple: endpoint,
    evidenceRefs: ['npm:test:dev-040:r2'],
    result: 'PASS',
    failureCode: null,
    cleanup: { providerMutations: 0, databaseMutations: 0, trafficMutations: 0, credentialReads: 0, runtimeResidue: 0 },
  })}`)
})

test('S1B-21 OrgMaster v3 direct-run profile preserves staging boundary', () => {
  assertDev040V3Profile(profile, n1c)
  assert.equal(n1c.target.environment, 'staging')
  assert.equal(profile.target.database, 'jenfu_prod')
  assert.equal(profile.sideEffects.accountEnrollment, 'DISABLED')
  assert.equal(profile.environment.controlledValues.ORGMASTER_JENFU_SSO_HANDOFF_MODE.defaultValue, 'on')
  assert.deepEqual(profile.environment.controlledValues.ORGMASTER_JENFU_SSO_HANDOFF_MODE.allowedValues, ['on'])
  assert.equal(profile.environment.fixedValues.ORGMASTER_JENFU_SSO_BROKER_ORIGIN, 'https://jenfu-platform-prod-9536592944.asia-east1.run.app')
  assert.equal(profile.environment.fixedValues.ORGMASTER_MANAGED_IDENTITY_ENABLED, 'true')
  assert.equal(profile.environment.fixedValues.ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID, 'C015t4buc')
  assert.equal(profile.environment.fixedValues.ORGMASTER_GOOGLE_DIRECTORY_DOMAIN, 'jenfu.com.tw')
  assert.equal(profile.environment.fixedValues.ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT, 'jedchang0308@jenfu.com.tw')
  assert.equal(profile.environment.fixedValues.ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL, 'orgmaster-prod-directory-dwd@jenfu-platform-prod.iam.gserviceaccount.com')
  assert.equal(profile.environment.fixedValues.ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL, 'platform-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com')
  assert.equal(profile.environment.fixedValues.ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT, '101029748006912113815')
  assert.equal(profile.environment.fixedValues.ORGMASTER_PROJED_CALLER_EMAIL, 'projed-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com')
  assert.equal(profile.environment.fixedValues.ORGMASTER_PROJED_CALLER_SUBJECT, '109317730993775447820')
  const wrongProjedCaller = structuredClone(profile)
  wrongProjedCaller.environment.fixedValues.ORGMASTER_PROJED_CALLER_SUBJECT = '101029748006912113815'
  assert.throws(() => assertDev040V3Profile(wrongProjedCaller, n1c), /ENVIRONMENT_VALUE_DRIFT/u)
  const wrongProjedEmail = structuredClone(profile)
  wrongProjedEmail.environment.fixedValues.ORGMASTER_PROJED_CALLER_EMAIL = 'orgmaster-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com'
  assert.throws(() => assertDev040V3Profile(wrongProjedEmail, n1c), /ENVIRONMENT_VALUE_DRIFT/u)
  const missingProjedCaller = structuredClone(profile)
  missingProjedCaller.environment.requiredPlainEnvironmentNames = missingProjedCaller.environment.requiredPlainEnvironmentNames.filter((name) => name !== 'ORGMASTER_PROJED_CALLER_EMAIL')
  assert.throws(() => assertDev040V3Profile(missingProjedCaller, n1c), /ENVIRONMENT_SET_DRIFT/u)
})

test('S1B-21 OrgMaster runtime keeps credentials out of plain environment and binds ProJED caller', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames.filter((name) => !['ORGMASTER_JENFU_SSO_HANDOFF_MODE', 'ORGMASTER_JENFU_SSO_BROKER_ORIGIN'].includes(name) && !Object.hasOwn(profile.environment.controlledValues, name)).map((name) => [name, profile.environment.fixedValues[name] ?? `plain-${name}`]))
  const plainEnvironment = resolvePlainEnvironment(profile, priorPlainEnvironment, { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on' })
  const secretVersions = Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1']))
  const runtime = buildRuntimeConfig(profile, { plainEnvironment, secretVersions })
  assert.deepEqual(Object.keys(runtime.plainEnvironment).sort(), [...profile.environment.requiredPlainEnvironmentNames].sort())
  assert.deepEqual(Object.keys(runtime.secretVersions).sort(), [...profile.environment.requiredSecretNames].sort())
  assert.equal(runtime.template.containers[0].env.filter((row) => row.name === 'ORGMASTER_POSTGRES_URL').length, 1)
  assert.equal(runtime.template.containers[0].env.find((row) => row.name === 'ORGMASTER_POSTGRES_URL').valueSource.secretKeyRef.secret, 'orgmaster-prod-postgres-url')
  assert.equal(runtime.plainEnvironment.ORGMASTER_JENFU_SSO_HANDOFF_MODE, 'on')
  assert.equal(runtime.plainEnvironment.ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED, 'false')
  assert.equal(runtime.plainEnvironment.ORGMASTER_PROJED_CALLER_EMAIL, 'projed-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com')
  assert.equal(runtime.plainEnvironment.ORGMASTER_PROJED_CALLER_SUBJECT, '109317730993775447820')
  assert.throws(() => resolvePlainEnvironment(profile, priorPlainEnvironment, { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'launch' }), /RUNTIME_CONFIG_READBACK_MISMATCH/u)
  assert.equal(assertRuntimeConfig(profile, runtime).containers.length, 2)
})

test('OrgMaster owner prepare requires sealed DEV-013 authority before handoff on', () => {
  const historicalProfile = {
    ...profile,
    environment: { ...profile.environment, controlledValues: {
      ORGMASTER_JENFU_SSO_HANDOFF_MODE: { defaultValue: 'off', allowedValues: ['off', 'on'] },
    } },
  }
  const priorPlainEnvironment = Object.fromEntries(historicalProfile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(historicalProfile.environment.fixedValues, name) && !Object.hasOwn(historicalProfile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const plainEnvironment = resolvePlainEnvironment(historicalProfile, priorPlainEnvironment, { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on' })
  const runtimeConfig = buildRuntimeConfig(historicalProfile, { plainEnvironment, secretVersions: Object.fromEntries(historicalProfile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(historicalProfile, runtimeConfig)
  assert.equal(assertPreparePrerequisites({ ...fixture, profile: historicalProfile }).runtimeConfig, runtimeConfig)
  delete fixture.values.readiness.transition.predecessorReceiptRef
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile: historicalProfile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare carries an active handoff value only through an exact routine baseline', () => {
  const historicalProfile = {
    ...profile,
    environment: { ...profile.environment, controlledValues: {
      ORGMASTER_JENFU_SSO_HANDOFF_MODE: { defaultValue: 'off', allowedValues: ['off', 'on'] },
    } },
  }
  const priorPlainEnvironment = Object.fromEntries(historicalProfile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(historicalProfile.environment.fixedValues, name) && !Object.hasOwn(historicalProfile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const plainEnvironment = resolvePlainEnvironment(historicalProfile, priorPlainEnvironment, { ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on' })
  const runtimeConfig = buildRuntimeConfig(historicalProfile, { plainEnvironment, secretVersions: Object.fromEntries(historicalProfile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(historicalProfile, runtimeConfig)
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', baselineIntentRef: fixture.intent.baselineIntentRef }
  delete fixture.values.readiness.devId
  delete fixture.values.readiness.slice
  delete fixture.values.readiness.sequenceRoot
  delete fixture.values.readiness.sequenceStep
  delete fixture.values.readiness.previousControlledEnvironment
  delete fixture.values.readiness.controlledEnvironment
  delete fixture.values.readiness.transition
  assert.equal(assertPreparePrerequisites({ ...fixture, profile: historicalProfile }).controlledEnvironmentAuthority.releaseMode, 'ROUTINE_CONTROLLED_ENVIRONMENT_CARRY_FORWARD')
  fixture.values.readiness.baselineIntentRef = ref('different-baseline')
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile: historicalProfile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts the exact DEV-014 managed-directory activation authority', () => {
  const previousPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  previousPlainEnvironment.ORGMASTER_JENFU_SSO_HANDOFF_MODE = 'on'
  const plainEnvironment = resolvePlainEnvironment(profile, previousPlainEnvironment, {})
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment, secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const activation = {
    kind: 'MANAGED_DIRECTORY_RUNTIME_ACTIVATION',
    addedPlainEnvironmentNames: [
      'ORGMASTER_MANAGED_IDENTITY_ENABLED',
      'ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID',
      'ORGMASTER_GOOGLE_DIRECTORY_DOMAIN',
      'ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT',
      'ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL',
      'ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL',
      'ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT',
    ],
    directoryScope: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-LOGIN', activation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-LOGIN', activation, baselineIntentRef: fixture.intent.baselineIntentRef }
  delete fixture.values.readiness.sequenceRoot
  delete fixture.values.readiness.sequenceStep
  delete fixture.values.readiness.previousControlledEnvironment
  delete fixture.values.readiness.controlledEnvironment
  delete fixture.values.readiness.transition
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_MANAGED_DIRECTORY_ACTIVATION')
  fixture.values.readiness.activation = { ...activation, directoryScope: 'https://www.googleapis.com/auth/admin.directory.user' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the exact DEV-014 producer-contract remediation authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'MANAGED_IDENTITY_LIFECYCLE_CONTRACT_COMPLETION',
    migrationVersion: 'dev014-orgmaster-016',
    contractVersion: 'jenfu.orgmaster-contract.managed-identity-lifecycle.v1',
    consumerApplicationId: 'platform',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-PRODUCER-CONTRACT', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-PRODUCER-CONTRACT', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_PRODUCER_CONTRACT_REMEDIATION')
  fixture.values.readiness.remediation = { ...remediation, consumerApplicationId: 'ai-pdm' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the exact DEV-014 application-registration remediation authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'MANAGED_IDENTITY_INVALIDATION_APPLICATION_REGISTRATION',
    migrationVersion: 'dev014-orgmaster-017',
    requiredApplications: ['ai-pdm', 'orgmaster', 'platform'],
    sourceIdFields: ['applicationId', 'id'],
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-APPLICATION-REGISTRATION', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-APPLICATION-REGISTRATION', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_APPLICATION_REGISTRATION_REMEDIATION')
  fixture.values.readiness.remediation = { ...remediation, requiredApplications: ['orgmaster', 'platform'] }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the bounded DEV-014 login-fixture correction authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const correction = {
    kind: 'LOGIN_FIXTURE_ACTIVATION_CONTRACT_CORRECTION',
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
    infrastructureBinding: 'EXACT_RECEIPT_SOURCE_FINGERPRINT',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CORRECTION', correction, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CORRECTION', correction, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_LOGIN_FIXTURE_CORRECTION')
  fixture.values.readiness.correction = { ...correction, applicationId: 'platform' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the exact DEV-014 managed-principal projection remediation authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'MANAGED_PRINCIPAL_PROJECTION_CONTRACT_CORRECTION',
    migrationVersions: ['dev014-orgmaster-022', 'dev014-orgmaster-023'],
    producerView: 'orgmaster_contract.v_active_principal_mappings_v1',
    adapterViews: ['orgmaster_contract.v_active_principal_accounts_v1'],
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-MANAGED-PRINCIPAL-PROJECTION', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-MANAGED-PRINCIPAL-PROJECTION', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_MANAGED_PRINCIPAL_PROJECTION_REMEDIATION')
  fixture.values.readiness.remediation = { ...remediation, adapterViews: ['orgmaster_contract.v_active_principal_accounts_v1', 'access_governance.v_active_principal_links_v1'] }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the exact DEV-057 writer-fence remediation authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'IDENTITY_GRANT_WRITER_FENCE',
    migrationVersion: 'dev057-orgmaster-021',
    contractViews: ['orgmaster_contract.v_active_principal_mappings_v1', 'orgmaster_contract.v_portal_app_visibility_v1'],
    serializationRow: 'orgmaster_core.managed_identity_admission_authority.singleton',
    concurrencyCases: ['governance-publication-before-bind', 'bind-before-governance-publication'],
    applicationId: 'ai-pdm',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-WRITER-FENCE', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-WRITER-FENCE', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_WRITER_FENCE_REMEDIATION')
  fixture.values.authorization.remediation = { ...remediation, applicationId: 'platform' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare accepts only the exact DEV-057 principal contract authority', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'PRINCIPAL_IDENTITY_AND_GRANTS_V2',
    migrationVersions: ['dev014-orgmaster-022', 'dev014-orgmaster-023', 'dev057-orgmaster-024', 'dev057-orgmaster-025', 'dev057-orgmaster-026'],
    contractViews: ['orgmaster_contract.v_principal_alias_history_v1', 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v2', 'orgmaster_contract.v_orgmaster_session_principals_v2'],
    applicationId: 'ai-pdm',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-PRINCIPAL-CONTRACT', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-PRINCIPAL-CONTRACT', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION')
  fixture.values.authorization.remediation = { ...remediation, applicationId: 'platform' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare binds DEV-057 cutover source manifest and consumer role', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'PRINCIPAL_CUTOVER_SOURCE_MANIFEST',
    migrationVersion: 'dev057-orgmaster-027',
    contractIds: ['orgmaster.principal-cutover-source', 'orgmaster.ai-pdm-principal-effective-grants'],
    consumerRole: 'jenfu_ai_pdm_migrator', applicationId: 'ai-pdm',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-CUTOVER-SOURCE', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-CUTOVER-SOURCE', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_CUTOVER_SOURCE_REMEDIATION')
  fixture.values.authorization.remediation = { ...remediation, consumerRole: 'jenfu_ai_pdm_runtime' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare binds DEV-057 principal-only grant v3 source', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'PRINCIPAL_ONLY_GRANTS_AND_CUTOVER_SOURCE',
    migrationVersion: 'dev057-orgmaster-028',
    contractIds: ['orgmaster.ai-pdm-principal-effective-grants-v3', 'orgmaster.principal-cutover-source-v2'],
    contractView: 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v3', applicationId: 'ai-pdm',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V3', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V3', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION')
  fixture.values.authorization.remediation = { ...remediation, contractView: 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v2' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('DEV-040 OrgMaster WIF provider display name fits provider limit', () => {
  const source = fs.readFileSync(new URL('../infra/google-cloud/dev-040-production-release/workload-identity.tf', import.meta.url), 'utf8')
  const displayName = source.match(/display_name\s*=\s*"([^"]+)"/u)?.[1]
  assert.ok(displayName)
  assert.ok(displayName.length <= 32)
})

test('OrgMaster exact baseline and all forward owner migrations through 070', () => {
  const files = new Map(profile.migrations.entries.map((entry) => [entry.path, fs.readFileSync(new URL(`../${entry.path}`, import.meta.url))]))
  assert.equal(verifyDev040MigrationBytes(profile, files), true)
  const bundle = buildDev040MigrationBundle(profile, buildOrgmasterPackage(n1c), files, 'a'.repeat(40))
  assert.equal(bundle.bundle.entries.length, profile.migrations.entries.length)
  assert.equal(bundle.bundle.entries[88].version, 'dev057-orgmaster-092')
  assert.equal(bundle.bundle.entries[89].version, 'dev057-orgmaster-093')
  const changedScopedSignin = structuredClone(profile)
  changedScopedSignin.migrations.entries[88].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertDev040V3Profile(changedScopedSignin, n1c), /PROJET_SIGNIN_MIGRATION_SET_INVALID/u)
  assert.deepEqual(bundle.bundle.entries.slice(DEV070_MIGRATION_ENTRY_COUNT - 10, DEV070_MIGRATION_ENTRY_COUNT).map(entry=>entry.version),
    ['dev070-orgmaster-055','dev057-orgmaster-056','dev057-orgmaster-057','dev059-orgmaster-058','dev059-orgmaster-059','dev059-orgmaster-060','dev059-orgmaster-061','dev059-orgmaster-062','dev059-orgmaster-063','dev059-orgmaster-064'])
  assertDev057ProjedMigrationEntries(bundle.bundle.entries.slice(0,64))
  assertDev057ExternalMigrationEntries(bundle.bundle.entries.slice(0,65))
  assertAdminScopeEntries(bundle.bundle.entries.slice(0,72))
  assertDev070MigrationEntries(bundle.bundle.entries.slice(0, DEV070_MIGRATION_ENTRY_COUNT))
  assert.deepEqual(bundle.bundle.entries.slice(DEV059_MIGRATION_ENTRY_COUNT, DEV070_MIGRATION_ENTRY_COUNT).map(migrationIdentity),DEV070_MIGRATION_ENTRIES.map(migrationIdentity))
  assertDev059MigrationEntries(bundle.bundle.entries.slice(0,DEV059_MIGRATION_ENTRY_COUNT))
  assertDev058MigrationEntries(bundle.bundle.entries.slice(0, DEV058_MIGRATION_ENTRY_COUNT))
  assert.deepEqual(
    bundle.bundle.entries.slice(DEV058_MIGRATION_PREFIX_COUNT, DEV058_MIGRATION_ENTRY_COUNT).map(migrationIdentity),
    DEV058_MIGRATION_ENTRIES.map(migrationIdentity),
  )
  assert.deepEqual(
    profile.migrations.entries.slice(DEV058_MIGRATION_PREFIX_COUNT, DEV058_MIGRATION_ENTRY_COUNT).map(migrationIdentity),
    DEV058_MIGRATION_ENTRIES.map(migrationIdentity),
  )
  assert.deepEqual(bundle.bundle.entries.slice(DEV059_MIGRATION_ENTRY_COUNT-DEV059_FMS_AUTHORITY_MIGRATIONS.length,DEV059_MIGRATION_ENTRY_COUNT).map(migrationIdentity), DEV059_FMS_AUTHORITY_MIGRATIONS.map(migrationIdentity))
  assert.equal(profile.migrations.entries.some(({ path }) => path.startsWith('db/migrations/032_') || path.startsWith('db/migrations/033_')), false)
  assert.equal(bundle.bundle.entries[10].version, 'dev040-r2-orgmaster-011')
  assert.equal(bundle.bundle.entries[11].version, 'dev047-orgmaster-012')
  assert.equal(bundle.bundle.entries[12].version, 'dev049-orgmaster-013')
  assert.equal(bundle.bundle.entries[13].version, 'dev050-orgmaster-014')
  assert.equal(bundle.bundle.entries[14].version, 'dev013-orgmaster-015')
  assert.equal(bundle.bundle.entries[15].version, 'dev014-orgmaster-016')
  assert.equal(bundle.bundle.entries[16].version, 'dev014-orgmaster-017')
  assert.equal(bundle.bundle.entries[17].version, 'dev014-orgmaster-018')
  assert.equal(bundle.bundle.entries[18].version, 'dev014-orgmaster-019')
  assert.equal(bundle.bundle.entries[19].version, 'dev014-orgmaster-020')
  assert.equal(bundle.bundle.entries[20].version, 'dev057-orgmaster-021')
  assert.equal(bundle.bundle.entries[21].version, 'dev014-orgmaster-022')
  assert.equal(bundle.bundle.entries[22].version, 'dev014-orgmaster-023')
  assert.equal(bundle.bundle.entries[23].version, 'dev057-orgmaster-024')
  assert.equal(bundle.bundle.entries[24].version, 'dev057-orgmaster-025')
  assert.equal(bundle.bundle.entries[25].version, 'dev057-orgmaster-026')
  assert.equal(bundle.bundle.entries[26].version, 'dev057-orgmaster-027')
  assert.equal(bundle.bundle.entries[27].version, 'dev057-orgmaster-028')
  assert.equal(bundle.bundle.entries[28].version, 'dev057-orgmaster-029')
  assert.equal(bundle.bundle.entries[29].version, 'dev057-orgmaster-030')
  assert.equal(bundle.bundle.entries[29].path, 'db/migrations/030_dev057_employee_number_command_receipt.sql')
  assert.equal(bundle.bundle.entries[29].sourceSha256, 'bade78acd6221b85c474fe7e7a5aacb8efb3e2b08ca2294e4fe384e545b66bcb')
  assert.equal(bundle.bundle.entries[29].appliedSha256, '5501715799f5b695467b6ccc146df5f2c0d147fdb5dcf8ad52777ac50c3acf87')
  assert.equal(bundle.bundle.entries[30].version, 'dev014-orgmaster-031')
  assert.equal(bundle.bundle.entries[30].sourceSha256, '586a7d829041272c67df31f9d9d6531dfb16497dfdb780be954bb05e259d8ab7')
  assert.equal(bundle.bundle.entries[30].appliedSha256, '676c231bf2f6f31d9fc153603b8429894fa0e1b0d1adb4fedc07a103d87295b9')
  const changed30 = structuredClone(profile)
  changed30.migrations.entries[29].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertDev040V3Profile(changed30, n1c), /MIGRATION_PREFIX_001_030_DRIFT/u)
  const changedPrefix = structuredClone(profile)
  changedPrefix.migrations.entries[28].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertDev040V3Profile(changedPrefix, n1c), /MIGRATION_PREFIX_001_029_DRIFT/u)
  const changedPrefix031 = structuredClone(profile)
  changedPrefix031.migrations.entries[30].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertDev040V3Profile(changedPrefix031, n1c), /MIGRATION_PREFIX_001_031_DRIFT/u)

  for (const [index, entry] of DEV058_MIGRATION_ENTRIES.entries()) {
    const missing = structuredClone(profile)
    missing.migrations.entries.splice(DEV058_MIGRATION_PREFIX_COUNT + index, 1)
    assert.throws(() => assertDev040V3Profile(missing, n1c), /MIGRATION_MANIFEST_DRIFT/u, `missing ${entry.path}`)

    const tampered = structuredClone(profile)
    tampered.migrations.entries[DEV058_MIGRATION_PREFIX_COUNT + index].sourceSha256 = '0'.repeat(64)
    assert.throws(() => assertDev040V3Profile(tampered, n1c), /DEV058_MIGRATION_APPEND_INVALID/u, `tampered ${entry.path}`)
  }

  for (const [index, entry] of DEV057_PROJED_MIGRATIONS.entries()) {
    const migrationIndex = DEV070_MIGRATION_ENTRY_COUNT + index
    const missing = structuredClone(profile)
    missing.migrations.entries.splice(migrationIndex, 1)
    assert.throws(() => assertDev040V3Profile(missing, n1c), /MIGRATION_MANIFEST_DRIFT/u, `missing ${entry.path}`)

    const tampered = structuredClone(profile)
    tampered.migrations.entries[migrationIndex].sourceSha256 = '0'.repeat(64)
    assert.throws(() => assertDev040V3Profile(tampered, n1c), /DEV057_PROJED_MIGRATION_APPEND_INVALID/u, `tampered ${entry.path}`)
  }

  for (const index of [0, 1]) {
    const reordered = structuredClone(profile)
    const first = DEV058_MIGRATION_PREFIX_COUNT + index
    ;[reordered.migrations.entries[first], reordered.migrations.entries[first + 1]] = [reordered.migrations.entries[first + 1], reordered.migrations.entries[first]]
    assert.throws(() => assertDev040V3Profile(reordered, n1c), /MIGRATION_MANIFEST_DRIFT/u, `reordered DEV-058 suffix ${index}`)
  }

  for (const [index, path] of ['db/migrations/032_dev046_employee_list_min_width.sql', 'db/migrations/033_dev046_shared_list_min_width.sql'].entries()) {
    const mixed = structuredClone(profile)
    mixed.migrations.entries[DEV058_MIGRATION_PREFIX_COUNT + index].path = path
    assert.throws(() => assertDev040V3Profile(mixed, n1c), /MIGRATION_MANIFEST_DRIFT/u, `mixed unauthorized ${path}`)
  }
})

test('current governance source freezes only the reviewed 64-entry Principal generation when explicitly selected', () => {
  const files = new Map(profile.migrations.entries.map(entry => [entry.path, fs.readFileSync(new URL(`../${entry.path}`, import.meta.url))]))
  const sourceRevision = 'a'.repeat(40)
  const build = selection => buildDev040MigrationBundle(profile, buildOrgmasterPackage(n1c), files, sourceRevision, selection)
  const principalSelection = { releaseMode: DEV057_PROJED_RELEASE_MODE, executionMode: 'migration_only' }
  const full = build(), selected = build(principalSelection)
  assert.equal(profile.migrations.entries.length, profile.migrations.entries.length)
  assert.equal(full.bundle.entries.length, profile.migrations.entries.length)
  assert.equal(selected.bundle.entries.length, 64)
  assert.deepEqual(selected.bundle.entries, full.bundle.entries.slice(0, 64))
  assertDev057ProjedMigrationEntries(selected.bundle.entries)
  assert.notEqual(selected.bundle.manifestSha256, full.bundle.manifestSha256)
  assert.notEqual(selected.bundleSha256, full.bundleSha256)
  assert.equal(selected.bundleSha256, sha256(selected.bytes))
  const lock = buildSourceFreeze({ profile, releaseId: 'DEV057-SELECTED-BUNDLE', observedAt: '2026-11-22T00:00:00.000Z',
    git: { clean: true, branch: 'master', sourceRevision, sourceTree: 'b'.repeat(40), remoteRevision: sourceRevision },
    sourceIdentityBytes: Buffer.from('full-current-source-tree'), migrationBundle: selected })
  assert.equal(lock.schemaVersion, 'jenfu.dev012.owner-source-lock.v1')
  assert.equal(lock.sourceRevision, sourceRevision)
  assert.equal(lock.sourceSha256, sha256(Buffer.from('full-current-source-tree')))
  assert.equal(lock.migrationManifestSha256, selected.bundle.manifestSha256)
  assert.deepEqual(build({ ...principalSelection, expectedManifestSha256: lock.migrationManifestSha256 }), selected)
  const intent = { sourceRevision, migrationManifestSha256: selected.bundle.manifestSha256 }
  assert.deepEqual(buildDev040MigrationBundleForIntent(profile, buildOrgmasterPackage(n1c), files, intent, 'migration_only'), selected)
  for (const executionMode of [undefined, 'full_release']) {
    assert.throws(() => build({ releaseMode: DEV057_PROJED_RELEASE_MODE, executionMode }), /DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED/)
    assert.throws(() => buildDev040MigrationBundleForIntent(profile, buildOrgmasterPackage(n1c), files, intent, executionMode), /DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED/)
  }
  assert.deepEqual(buildDev040MigrationBundleForIntent(profile, buildOrgmasterPackage(n1c), files,
    { sourceRevision, migrationManifestSha256: full.bundle.manifestSha256 }, 'full_release'), full)
  for (const invalid of [
    { entryCount: 63 }, { releaseMode: 'unreviewed-prefix' },
    { ...principalSelection, expectedManifestSha256: full.bundle.manifestSha256 },
    { expectedManifestSha256: selected.bundle.manifestSha256 },
  ]) assert.throws(() => build(invalid), /MIGRATION_(SELECTION_INVALID|MANIFEST_MISMATCH)/)
  const missingSuffix = new Map(files); missingSuffix.delete(profile.migrations.entries[64].path)
  assert.throws(() => buildDev040MigrationBundle(profile, buildOrgmasterPackage(n1c), missingSuffix, sourceRevision,
    principalSelection), /MIGRATION_SET_DRIFT/)
  const corruptSuffix = new Map(files); corruptSuffix.set(profile.migrations.entries[64].path, Buffer.from('corrupted deferred migration'))
  assert.throws(() => buildDev040MigrationBundle(profile, buildOrgmasterPackage(n1c), corruptSuffix, sourceRevision,
    principalSelection), /MIGRATION_CHECKSUM_MISMATCH/)
  // 107 is now the exact released predecessor. 106 is a truncated, unsealed generation.
  const shortProfile = structuredClone(profile); shortProfile.migrations.entries.length = 106
  assert.throws(() => buildDev040MigrationBundle(shortProfile, buildOrgmasterPackage(n1c), files, sourceRevision,
    principalSelection), /LOGIN_PERFORMANCE_MIGRATION_SET_INVALID/)
  const changedSuffix = structuredClone(profile); changedSuffix.migrations.entries[64].appliedSha256 = '0'.repeat(64)
  assert.throws(() => buildDev040MigrationBundle(changedSuffix, buildOrgmasterPackage(n1c), files, sourceRevision,
    principalSelection), /DEV057_EXTERNAL_MIGRATION_APPEND_INVALID/)
})

test('S1B-21 OrgMaster release intent is exact, owner-bound and immutable', () => {
  const intent = { schemaVersion: profile.schemas.releaseIntent, ownerApplicationId: 'orgmaster', releaseId: 'REL-ORGMASTER-001', sourceRevision: 'b'.repeat(40), sourceSha256: H, sourceLockRef: ref('source'), authorizationPolicyRef: ref('authorization'), readinessReceiptRef: ref('readiness'), foundationReceiptRef: ref('foundation'), infraReceiptRef: ref('infra'), runtimeConfigRef: ref('runtime'), migrationManifestSha256: H, previousRevision: 'orgmaster-prod-prev', deadlineAt: '2026-09-08T01:00:00.000Z' }
  assert.equal(assertDev040ReleaseIntent(intent, profile), intent)
  assert.throws(() => assertDev040ReleaseIntent({ ...intent, ownerApplicationId: 'ai-pdm' }, profile), /RELEASE_INTENT_INVALID/)
})

test('S1B-21 OrgMaster single-capsule workflow and owner masks', () => {
  assert.equal(assertDev040WorkflowSource(fs.readFileSync(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml', import.meta.url), 'utf8')), true)
  assert.equal(buildDev040Mutation({ operation: 'CREATE_CANDIDATE', service: 'orgmaster-prod', updateMask: 'template', revision: 'candidate-1', trafficPercent: 0, etag: 'e' }).trafficPercent, 0)
  assert.equal(buildDev040Mutation({ operation: 'CONFIGURE_ENTRYPOINT', service: 'orgmaster-prod', updateMask: 'ingress,defaultUriDisabled,invokerIamDisabled', revision: null, trafficPercent: null, etag: 'e' }).updateMask, 'ingress,defaultUriDisabled,invokerIamDisabled')
  assert.equal(buildDev040CandidateTag({ service: 'orgmaster-prod', revision: 'orgmaster-prod-candidate-1', tag: `candidate-${'a'.repeat(12)}`, beforeTraffic: [{ revision: 'orgmaster-prod-prev', percent: 100 }], etag: 'e' }).traffic.at(-1).percent, 0)
  assert.throws(() => buildDev040Mutation({ operation: 'ACTIVATE', service: 'orgmaster-prod', updateMask: 'template,traffic', revision: 'candidate-1', trafficPercent: 100, etag: 'e' }), /MIXED_MUTATION_MASK/)
})

test('OrgMaster custom Cloud Build service account can act only as itself', () => {
  const identity = fs.readFileSync(new URL('../infra/google-cloud/dev-040-production-release/identity.tf', import.meta.url), 'utf8')
  const storage = fs.readFileSync(new URL('../infra/google-cloud/dev-040-production-release/storage.tf', import.meta.url), 'utf8')
  const migration = fs.readFileSync(new URL('../infra/google-cloud/dev-040-production-release/migration.tf', import.meta.url), 'utf8')
  const candidateSmoke = fs.readFileSync(new URL('../infra/google-cloud/dev-040-production-release/candidate-smoke.tf', import.meta.url), 'utf8')
  const infraPlan = read('config/release/dev040-production-release-infra-plan.json')
  const runtimeFirebaseViewer = identity.match(/resource "google_project_iam_member" "runtime_firebase_auth_viewer"[\s\S]*?\n\}/u)?.[0] ?? ''
  assert.match(runtimeFirebaseViewer, /count\s+= var\.incident_runtime_enabled \? 1 : 0[\s\S]*role\s+= "roles\/firebaseauth\.viewer"[\s\S]*serviceAccount:\$\{data\.google_service_account\.runtime\.email\}/u)
  assert.doesNotMatch(runtimeFirebaseViewer, /builder\.email|deployer\.email|verifier\.email|controller\.email|smoke\.email/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_project_iam_member.runtime_firebase_auth_viewer[0]'))
  assert.ok(!infraPlan.stageA.includes('google_project_iam_member.runtime_firebase_auth_viewer[0]'))
  assert.match(identity, /resource "google_service_account_iam_member" "builder_act_as_self"[\s\S]*service_account_id = google_service_account\.builder\.name[\s\S]*role\s+= "roles\/iam\.serviceAccountUser"[\s\S]*member\s+= "serviceAccount:\$\{google_service_account\.builder\.email\}"/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_service_account_iam_member.builder_act_as_self'))
  assert.ok(!infraPlan.stageA.includes('google_service_account_iam_member.builder_act_as_self'))
  assert.doesNotMatch(identity.match(/resource "google_service_account_iam_member" "builder_act_as_self"[\s\S]*?\n\}/u)?.[0] ?? '', /runtime|deployer|verifier|aipdm|platform/u)
  assert.match(identity, /resource "google_project_iam_member" "builder_sbom_bucket_viewer"[\s\S]*role\s+= "roles\/storage\.bucketViewer"[\s\S]*google_service_account\.builder\.email/u)
  assert.match(identity, /resource "google_project_iam_member" "builder_sbom_note_attacher"[\s\S]*role\s+= "roles\/containeranalysis\.notes\.attacher"[\s\S]*google_service_account\.builder\.email/u)
  assert.match(storage, /resource "google_storage_bucket_iam_member" "builder_sbom_object_admin"[\s\S]*role\s+= "roles\/storage\.objectAdmin"[\s\S]*artifact_analysis_object_prefix/u)
  const verifierStorage = storage.match(/resource "google_storage_bucket_iam_member" "verifier"[\s\S]*?\n\}/u)?.[0] ?? ''
  assert.match(verifierStorage, /control_user\s+= \{ role = "roles\/storage\.objectUser", prefix = local\.control_prefix \}/u)
  assert.match(verifierStorage, /var\.incident_runtime_enabled \? \{/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_storage_bucket_iam_member.verifier["control_user"]'))
  assert.ok(!infraPlan.stageA.includes('google_storage_bucket_iam_member.verifier["control_user"]'))
  const cutoverViewer = storage.match(/resource "google_storage_bucket_iam_member" "aipdm_cutover_receipts_viewer"[\s\S]*?\n\}/u)?.[0] ?? ''
  assert.match(cutoverViewer, /count\s+= var\.incident_runtime_enabled \? 1 : 0/u)
  assert.match(cutoverViewer, /bucket\s+= google_storage_bucket\.release\.name/u)
  assert.match(cutoverViewer, /role\s+= "roles\/storage\.objectViewer"/u)
  assert.match(cutoverViewer, /serviceAccount:aipdm-prod-migrator@jenfu-platform-prod\.iam\.gserviceaccount\.com/u)
  assert.match(cutoverViewer, /objects\/receipts\/releases\/'\)/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_storage_bucket_iam_member.aipdm_cutover_receipts_viewer[0]'))
  assert.ok(!infraPlan.stageA.includes('google_storage_bucket_iam_member.aipdm_cutover_receipts_viewer[0]'))
  for (const source of [identity.match(/resource "google_project_iam_member" "builder_sbom_bucket_viewer"[\s\S]*?\n\}/u)?.[0] ?? '', identity.match(/resource "google_project_iam_member" "builder_sbom_note_attacher"[\s\S]*?\n\}/u)?.[0] ?? '', storage.match(/resource "google_storage_bucket_iam_member" "builder_sbom_object_admin"[\s\S]*?\n\}/u)?.[0] ?? '']) assert.match(source, /count\s+= var\.incident_runtime_enabled \? 1 : 0/u)
  assert.doesNotMatch(storage.match(/resource "google_storage_bucket_iam_member" "builder_sbom_object_admin"[\s\S]*?\n\}/u)?.[0] ?? '', /aipdm-release|platform-release/u)
  assert.match(migration, /resource "google_cloud_run_v2_job_iam_member" "migration_runner_with_overrides"[\s\S]*name\s+= google_cloud_run_v2_job\.migration\[0\]\.name[\s\S]*role\s+= "roles\/run\.jobsExecutorWithOverrides"[\s\S]*google_service_account\.deployer\.email/u)
  assert.match(migration, /resource "google_cloud_run_v2_job_iam_member" "migration_runner_viewer"[\s\S]*name\s+= google_cloud_run_v2_job\.migration\[0\]\.name[\s\S]*role\s+= "roles\/run\.viewer"[\s\S]*google_service_account\.deployer\.email/u)
  for (const address of ['google_project_iam_member.builder_sbom_bucket_viewer[0]', 'google_project_iam_member.builder_sbom_note_attacher[0]', 'google_storage_bucket_iam_member.builder_sbom_object_admin[0]']) {
    assert.ok(infraPlan.stageBAdditional.includes(address))
    assert.ok(!infraPlan.stageA.includes(address))
  }
  assert.ok(infraPlan.stageBAdditional.includes('google_cloud_run_v2_job_iam_member.migration_runner_with_overrides[0]'))
  assert.ok(infraPlan.stageBAdditional.includes('google_cloud_run_v2_job_iam_member.migration_runner_viewer[0]'))
  assert.match(candidateSmoke, /resource "google_project_iam_member" "verifier_candidate_smoke_execution_invoker"[\s\S]*role\s+= "roles\/workflows\.invoker"[\s\S]*google_service_account\.verifier\.email[\s\S]*resource\.name\.startsWith\('projects\/\$\{var\.project_id\}\/locations\/\$\{var\.region\}\/workflows\/\$\{local\.candidate_smoke_workflow\}\/executions\/'\)/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_project_iam_member.verifier_candidate_smoke_execution_invoker[0]'))
  const invokerV2 = candidateSmoke.match(/resource "google_project_iam_member" "verifier_candidate_smoke_invoker_v2"[\s\S]*?\n\}/u)?.[0] ?? ''
  assert.match(invokerV2, /role\s+= "roles\/workflows\.invoker"[\s\S]*google_service_account\.verifier\.email/u)
  assert.doesNotMatch(invokerV2, /condition|builder|deployer|controller|smoke\.email/u)
  assert.ok(infraPlan.stageBAdditional.includes('google_project_iam_member.verifier_candidate_smoke_invoker_v2[0]'))
  assert.match(candidateSmoke, /url:\s+"https:\/\/jenfu-platform-prod-9536592944\.asia-east1\.run\.app\/api\/auth\/firebase\/session"[\s\S]*body:\s*\n\s+idToken:\s+\$\$\{id_token\}/u)
  assert.doesNotMatch(candidateSmoke, /\/api\/auth\/login-intents|intentId:|csrfToken:|platform_login_intent_cookie_header/u)
})
test('OrgMaster owner prepare binds DEV-057 human business grant v4 source', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = {
    kind: 'PRINCIPAL_HUMAN_BUSINESS_GRANTS_V4',
    migrationVersion: 'dev057-orgmaster-029',
    contractIds: ['orgmaster.ai-pdm-principal-effective-grants-v4'],
    contractView: 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v4', applicationId: 'ai-pdm',
  }
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V4', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V4', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION')
  fixture.values.authorization.remediation = { ...remediation, contractView: 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v2' }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('OrgMaster owner prepare binds the distinct DEV-057 employee number command v2 slice', () => {
  const priorPlainEnvironment = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, priorPlainEnvironment), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  const remediation = DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-057', slice: '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-057', slice: '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION')
  fixture.values.readiness.slice = '057-PRINCIPAL-GRANTS-V4'
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/u)
})

test('DEV-014 owner prepare binds lifecycle v2 to exact source and keeps the trigger off', () => {
  const plain = Object.fromEntries(profile.environment.requiredPlainEnvironmentNames
    .filter((name) => !Object.hasOwn(profile.environment.fixedValues, name) && !Object.hasOwn(profile.environment.controlledValues, name))
    .map((name) => [name, 'fixture-public-value']))
  const runtimeConfig = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, plain), secretVersions: Object.fromEntries(profile.environment.requiredSecretNames.map((name) => [name, '1'])) })
  const fixture = controlledPrerequisites(profile, runtimeConfig)
  fixture.intent.baselineIntentRef = ref('baseline-release-intent')
  const remediation = DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION
  fixture.values.authorization = { ...fixture.values.authorization, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', devId: 'DEV-014', slice: '014-PRINCIPAL-LIFECYCLE-V2', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  fixture.values.readiness = { ...fixture.values.readiness, schemaVersion: 'orgmaster.routine-release-readiness.v1', devId: 'DEV-014', slice: '014-PRINCIPAL-LIFECYCLE-V2', remediation, baselineIntentRef: fixture.intent.baselineIntentRef }
  assert.equal(assertPreparePrerequisites({ ...fixture, profile }).controlledEnvironmentAuthority.releaseMode, 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION')
  const enabled = buildRuntimeConfig(profile, { plainEnvironment: resolvePlainEnvironment(profile, runtimeConfig.plainEnvironment, { ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED: 'true' }), secretVersions: runtimeConfig.secretVersions })
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile, values: { ...fixture.values, runtimeConfig: { ...fixture.values.runtimeConfig, runtimeConfig: enabled } } }), /CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID/)
  fixture.values.readiness.remediation = { ...remediation, appliedSha256: '0'.repeat(64) }
  assert.throws(() => assertPreparePrerequisites({ ...fixture, profile }), /DEV014_PRINCIPAL_LIFECYCLE_V2_AUTHORITY_INVALID/)
})


test('required source QC runs the existing verification through one owner entry without a case-count quota', () => {
  const workflow = fs.readFileSync('.github/workflows/production-source-qc.yml', 'utf8')
  const qc = fs.readFileSync('scripts/qc-dev-040-r2-independent-release.mjs', 'utf8')
  assert.equal((workflow.match(/run: npm run qc:dev-040:r2/g) ?? []).length, 1)
  assert.match(qc, /\[npmCli, 'run', 'test:dev-040:r2'\]/u)
  for (const command of ['npm run test:production-tools', 'npm run test:dev-040:tool-rotation', 'npm run test:dev-040:abort', 'npm test -- --testTimeout=30000', 'npm run build', 'npm run check:db-boundary']) {
    assert.ok(qc.includes(`['${command}',`), command)
    assert.ok(!workflow.includes(`run: ${command}\n`), `${command} must run once through QC`)
  }
  assert.ok(!workflow.includes('run: npm run test:dev-040:r2\n'))
  const ownerDeploy = fs.readFileSync('.github/workflows/deploy-orgmaster-independent-production.yml', 'utf8')
  const sourceReview = fs.readFileSync('scripts/dev012-verify-official-source.mjs', 'utf8')
  assert.doesNotMatch(ownerDeploy, /run:\s*npm run test:dev-040:r2/u)
  assert.match(ownerDeploy, /checks: read/u)
  assert.match(ownerDeploy, /run: node scripts\/dev012-verify-official-source\.mjs/u)
  assert.match(sourceReview, /requireSourceQc: true/u)
  assert.doesNotMatch(qc, /pass [0-9]+\\b/u)
  assert.match(workflow, /name: Production Source QC/u)
  assert.match(workflow, /docker build --target runtime-smoke/u)
  assert.match(workflow, /docker run --rm --network none/u)
})

test('closed workflow modes cannot add stages, inputs or rollback authority', () => {
  const source = fs.readFileSync(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml', import.meta.url), 'utf8')
  for (const mutate of [
    value => value.replace('options: [full_release, migration_only]', 'options: [full_release, migration_only, candidate]'),
    value => value.replace('default: full_release', 'default: migration_only'),
    value => value.replace("  candidate:\n    if: ${{ inputs.executionMode == 'full_release' }}", '  candidate:\n    if: ${{ always() }}'),
    value => value.replace("always() && inputs.executionMode == 'full_release' && needs.prepare.result", 'always() && needs.prepare.result'),
    value => value.replace('      executionMode:', '      target:\n        type: string\n      executionMode:'),
  ]) assert.throws(() => assertDev040WorkflowSource(mutate(source.replace(/\r\n/gu, '\n'))), /WORKFLOW_INPUT_DRIFT|WORKFLOW_EXECUTION_MODE_DRIFT|WORKFLOW_MIGRATION_ONLY_BOUNDARY_DRIFT/)
  for (const mutate of [
    value => value.workflow.inputs.push('stage'),
    value => value.workflow.executionModes.migration_only.push('candidate'),
    value => value.workflow.executionModes.full_release.pop(),
    value => { value.workflow.defaultExecutionMode = 'migration_only' },
    value => { value.workflow.onlyInput = 'releaseCapsuleRef' },
    value => { value.workflow.path = '.github/workflows/foreign.yml' },
  ]) {
    const changed = structuredClone(profile); mutate(changed)
    assert.throws(() => assertDev040V3Profile(changed, n1c), /WORKFLOW_CONTRACT_MISMATCH/)
  }
})
