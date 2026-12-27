import { AI_ACCESS_BASE_MODE, AI_ACCESS_BASE_ENTRIES, assertAiAccessBaseline, AI_ACCESS_MODE, AI_ACCESS_ENTRIES, assertAiAccessEntries, EFFECTIVE_MODE, EFFECTIVE_ENTRY, assertEffectiveEntries, NOTICE_MODE, RELEASE_NOTICE_ENTRY, assertNoticeEntries } from './dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE, AI_CONNECTION_ENTRIES, AI_PRODUCTION_ENV, assertAiConnectionEntries } from './dev074-ai-connection-migration.mjs'
import { LOGIN_RELEASED_COUNTS, assertPriorLoginEntries, LOGIN_PERFORMANCE_ENTRIES, LOGIN_PERFORMANCE_ENTRY, LOGIN_PERFORMANCE_MODE, LOGIN_PERFORMANCE_SLICE, assertLoginPerformanceEntries, assertLoginPerformanceAppend, assertLoginPerformanceReleaseAuthority } from './dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_ENTRIES, GOVERNANCE_READ_MODE, assertGovernanceReadEntries } from './dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_ENTRIES, ERP_EXPENSE_ENTRY, ERP_EXPENSE_MODE, assertErpExpenseEntries } from './dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_ENTRIES, UNIFIED_ROOT_MODE, assertUnifiedRootEntries } from './dev070-unified-root-migration.mjs'
import { PROJET_NAME_ENTRY, PROJET_NAME_MODE, assertProjetNameEntries } from './dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_MODE, EMPLOYEE_DEADLINE_ENTRY, PROJET_SIGNIN_ENTRY, PROJET_SIGNIN_MODE, assertCurrentOrgmasterMigrationEntries, assertProjetSigninEntries } from './dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_ENTRY, UNIFIED_PDM_MODE, assertUnifiedPdmEntries } from './dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_ENTRIES, CENTRAL_EMPLOYEE_MODE, assertCentralEmployeeEntries } from "./dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_ENTRY, EMPLOYEE_LINK_MODE, assertEmployeeLinkEntries } from './dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_SLICE, GOVERNANCE_UPDATE_REMEDIATION, assertGovernanceUpdateEntries, assertGovernanceUpdateAppend, assertGovernanceUpdateReleaseAuthority } from './dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './dev038-grease-admin-migration.mjs'
import { assertDbFreeMaintenanceBinding } from './dev038-db-free-release.mjs'
import {FULL_ACCESS_ENTRY,FULL_ACCESS_MODE,assertFullAccessEntries,GREASE_TRAP_ENTRY,GREASE_TRAP_MODE,assertGreaseTrapEntries,ADMIN_SCOPE_ENTRY,ADMIN_SCOPE_MODE,assertAdminScopeEntries,FMS_PROJECTION_CURRENT,FMS_PROJECTION_CURRENT_RELEASE_MODE} from './dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_ENTRY, CANONICAL_WRITE_MODE, assertCanonicalWriteEntries } from './dev070-canonical-write-migration.mjs'
import { DEV057_USERS_MIGRATIONS } from './dev057-projed-users-migration.mjs'
import { DEV057_EXTERNAL_MIGRATION, DEV057_EXTERNAL_RELEASE_MODE, assertDev057ExternalMigrationEntries } from './dev057-projed-external-migration.mjs'
import { DEV014_LIFECYCLE_RUNTIME_TARGET } from './dev014-principal-lifecycle-release.mjs'
import { assertPrincipalOnlyRecoveryBinding } from './dev057-principal-only-release.mjs'
import { createHash } from 'node:crypto'
import { createMigrationBundle } from './dev012-production-migration-runner.mjs'
import { DEV058_MIGRATION_ENTRIES } from './dev058-role-policy-migration.mjs'
import { DEV070_MIGRATION_ENTRIES } from './dev070-administration-migration.mjs'
import { DEV057_PROJED_MIGRATIONS, DEV057_PROJED_RELEASE_MODE, DEV057_PROJED_MIGRATION_ENTRY_COUNT, assertDev057ProjedMigrationEntries } from './dev057-projed-principal-migration.mjs'
import { DEV059_FMS_AUTHORITY_MIGRATIONS } from './dev059-fms-authority-migration.mjs'
import { OWNER_EXECUTION_MODES } from './dev012-owner-release-runtime.mjs'

const H40 = /^[a-f0-9]{40}$/

const H64 = /^[a-f0-9]{64}$/
const V3_CONTRACT_SHA256 = '857f8a94ab13f63071156f85e76e5c675b348588b1126c147e0e54b431b6e8c5'
const DEV057_MIGRATION_PREFIX_001_029_SHA256 = 'c5548028cbf44d474d23666aed1723fe5c55f614d7ddc280e5aa725cb5257376'
const REQUIRED_PLAIN_ENV = [
  'ORGMASTER_PERSISTENCE_MODE', 'ORGMASTER_PUBLIC_BASE_URL',
  'ORGMASTER_POSTGRES_POOL_MAX', 'ORGMASTER_POSTGRES_CONNECTION_TIMEOUT_MS',
  'ORGMASTER_POSTGRES_IDLE_TIMEOUT_MS', 'ORGMASTER_POSTGRES_STATEMENT_TIMEOUT_MS', 'ORGMASTER_POSTGRES_QUERY_TIMEOUT_MS',
  'JENFU_FIREBASE_PROJECT_ID', 'JENFU_IDENTITY_ISSUER', 'JENFU_IDENTITY_AUDIENCE',
  'VITE_JENFU_FIREBASE_API_KEY', 'VITE_JENFU_FIREBASE_AUTH_DOMAIN',
  'VITE_JENFU_FIREBASE_PROJECT_ID', 'VITE_JENFU_FIREBASE_APP_ID',
  'ORGMASTER_JENFU_SSO_HANDOFF_MODE', 'ORGMASTER_JENFU_SSO_BROKER_ORIGIN',
  'ORGMASTER_MANAGED_IDENTITY_ENABLED', 'ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID',
  'ORGMASTER_GOOGLE_DIRECTORY_DOMAIN', 'ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT',
  'ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL',
  'ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL', 'ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT',
  'ORGMASTER_PROJED_CALLER_EMAIL', 'ORGMASTER_PROJED_CALLER_SUBJECT',
  'ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED', 'ORGMASTER_FMS_SESSION_REVOCATION_ENABLED', ...Object.keys(DEV014_LIFECYCLE_RUNTIME_TARGET),
]
const REQUIRED_SECRET_ENV = ['ORGMASTER_POSTGRES_URL', 'ORGMASTER_SESSION_HASH_PEPPER']
const PRODUCTION_MIGRATION_PATHS = [
  'db/migrations/001_dev004_orgmaster_app_sessions.sql',
  'db/migrations/002_dev006_orgmaster_persistence.sql',
  'db/migrations/003_dev006_orgmaster_runtime_repository.sql',
  'db/migrations/004_dev040_active_principal_view.sql',
  'db/migrations/005_dev005_entitlement_governance.sql',
  'db/migrations/006_dev040_identity_admission_projection.sql',
  'db/migrations/007_dev009_privileged_governance.sql',
  'db/migrations/008_dev002_portal_app_visibility.sql',
  'db/migrations/009_dev039_application_entitlement_v2.sql',
  'db/migrations/010_dev010_neutral_schema_boundary.sql',
  'db/migrations/011_dev046_workbench_list_width_preferences.sql',
  'db/migrations/012_dev047_managed_identity_bridge.sql',
  'db/migrations/013_dev049_existing_google_primary_account_link.sql',
  'db/migrations/014_dev050_orgmaster_session_admission.sql',
  'db/migrations/015_dev013_restore_runtime_session_dml.sql',
  'db/migrations/016_dev014_managed_identity_lifecycle_contract.sql',
  'db/migrations/017_dev014_invalidation_application_registration.sql',
  'db/migrations/018_dev014_employee_activation_contract.sql',
  'db/migrations/019_dev014_workspace_revision_contract.sql',
  'db/migrations/020_dev014_current_projection_contract.sql',
  'db/migrations/021_dev057_identity_grant_writer_fence.sql',
  'db/migrations/022_dev014_managed_login_session_admission.sql',
  'db/migrations/023_dev014_authority_principal_projection_contract.sql',
  'db/migrations/024_dev057_principal_identity_invariants.sql',
  'db/migrations/025_dev057_ai_pdm_principal_effective_grants_v2.sql',
  'db/migrations/026_dev057_session_principal_policy_path.sql',
  'db/migrations/027_dev057_principal_cutover_source_manifest.sql',
  'db/migrations/028_dev057_ai_pdm_principal_effective_grants_v3.sql',
  'db/migrations/029_dev057_human_business_principal_grants_v4.sql',
  'db/migrations/030_dev057_employee_number_command_receipt.sql',
  'db/migrations/031_dev014_principal_lifecycle_v2.sql',
  ...DEV058_MIGRATION_ENTRIES.map(entry => entry.path),
  ...DEV059_FMS_AUTHORITY_MIGRATIONS.map(entry => entry.path),
  ...DEV070_MIGRATION_ENTRIES.map(entry => entry.path),
  ...DEV057_PROJED_MIGRATIONS.map(entry => entry.path),
  DEV057_EXTERNAL_MIGRATION.path,
  ...DEV057_USERS_MIGRATIONS.map(entry => entry.path),
  FMS_PROJECTION_CURRENT.path,
  ADMIN_SCOPE_ENTRY.path,
  GREASE_TRAP_ENTRY.path,
  FULL_ACCESS_ENTRY.path,
  CANONICAL_WRITE_ENTRY.path,
  GREASE_ADMIN_ENTRY.path,
  ...GOVERNANCE_UPDATE_ENTRIES.map(entry => entry.path),
  EMPLOYEE_LINK_ENTRY.path,
  ...APP_ADMIN_FULL_ENTRIES.map(entry => entry.path),
  ...CENTRAL_EMPLOYEE_ENTRIES.map(entry => entry.path),
  UNIFIED_PDM_ENTRY.path,
  PROJET_SIGNIN_ENTRY.path,
  EMPLOYEE_DEADLINE_ENTRY.path,
]

function assertProfileMigrationEntries(entries) {
  return entries?.length === 118 ? assertAiConnectionEntries(entries) : entries?.length === 90 ? assertCurrentOrgmasterMigrationEntries(entries) : entries?.length === 105 ? assertGovernanceReadEntries(entries) : LOGIN_RELEASED_COUNTS.includes(entries?.length) ? assertPriorLoginEntries(entries) : assertLoginPerformanceEntries(entries)
}

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}:${detail}` : code)
  error.code = code
  throw error
}

export function sourceSha256(bytes) {
  return createHash('sha256').update(Buffer.isBuffer(bytes) ? bytes.toString('utf8').replace(/\r\n/gu, '\n') : String(bytes).replace(/\r\n/gu, '\n')).digest('hex')
}

export function assertDev040ReleaseIntent(value, profile) {
  const expected = ['schemaVersion', 'ownerApplicationId', 'releaseId', 'sourceRevision', 'sourceSha256', 'sourceLockRef', 'authorizationPolicyRef', 'readinessReceiptRef', 'foundationReceiptRef', 'infraReceiptRef', 'runtimeConfigRef', 'migrationManifestSha256', 'previousRevision', 'deadlineAt'].sort()
  if (value?.baselineIntentRef) {
    expected.push('baselineIntentRef'); expected.sort()
    const ref = value.baselineIntentRef
    if (!ref.uri?.startsWith(`gs://${profile.artifact.releaseBucket}/receipts/`) || ref.uri.includes('..') || !H64.test(ref.sha256 ?? '') || Object.keys(ref).sort().join(',') !== 'sha256,uri') fail('RELEASE_INTENT_REF_INVALID', 'baselineIntentRef')
  }
  if (Object.hasOwn(value ?? {}, 'dbFreeMaintenance')) { expected.push('dbFreeMaintenance'); expected.sort(); assertDbFreeMaintenanceBinding(value, profile.artifact.releaseBucket) }
  if (Object.hasOwn(value ?? {}, 'principalOnlyRecovery')) { expected.push('principalOnlyRecovery'); expected.sort(); assertPrincipalOnlyRecoveryBinding(value, profile.artifact.releaseBucket) }
  if (!value || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(expected) || value.schemaVersion !== profile.schemas.releaseIntent || value.ownerApplicationId !== 'orgmaster' || !/^[A-Z0-9][A-Z0-9-]{5,63}$/.test(value.releaseId ?? '') || !H40.test(value.sourceRevision ?? '') || !H64.test(value.sourceSha256 ?? '') || !H64.test(value.migrationManifestSha256 ?? '') || !value.previousRevision || value.previousRevision === 'latest' || !Number.isFinite(Date.parse(value.deadlineAt))) fail('RELEASE_INTENT_INVALID')
  for (const name of ['sourceLockRef', 'authorizationPolicyRef', 'readinessReceiptRef', 'foundationReceiptRef', 'infraReceiptRef', 'runtimeConfigRef']) if (!new RegExp(`^gs://${profile.artifact.releaseBucket}/receipts/[A-Za-z0-9._/-]+\\.json$`).test(value[name]?.uri ?? '') || !H64.test(value[name]?.sha256 ?? '') || JSON.stringify(Object.keys(value[name] ?? {}).sort()) !== JSON.stringify(['sha256', 'uri'])) fail('RELEASE_INTENT_REF_INVALID', name)
  return value
}

export function assertDev040V3Profile(profile, n1c) {
  if (profile?.schemaVersion !== 'jenfu.dev040.orgmaster-continuous-release.v3' || profile.profileVersion !== 'CONTINUOUS_NO_DWELL_V3_DIRECT_RUN_APP' || profile.contractSha256 !== V3_CONTRACT_SHA256) fail('UNSUPPORTED_PROFILE')
  if (profile.application?.id !== 'orgmaster' || profile.application?.repository !== 'jedchang0308-jenfu/OrgMaster' || profile.application?.branch !== 'master') fail('SOURCE_SCOPE_MISMATCH')
  const target = profile.target || {}
  if (target.projectId !== 'jenfu-platform-prod' || target.projectNumber !== '9536592944' || target.region !== 'asia-east1' || target.serviceName !== 'orgmaster-prod' || target.canonicalOrigin !== 'https://orgmaster-prod-9536592944.asia-east1.run.app' || target.databaseInstance !== 'jenfu-platform-prod-pg' || target.database !== 'jenfu_prod' || JSON.stringify(target.entryPolicy) !== JSON.stringify({ ingress: 'INGRESS_TRAFFIC_ALL', defaultUriDisabled: false, invokerIamDisabled: true })) fail('TARGET_MISMATCH')
  const runtime = profile.runtime || {}
  if (runtime.containerName !== 'orgmaster' || runtime.cpu !== '1' || runtime.memory !== '512Mi' || runtime.port !== 8080 || runtime.concurrency !== 20 || runtime.timeoutSeconds !== 60 || runtime.maxInstances !== 1 || runtime.poolMax !== 6 || runtime.startupProbePath !== '/api/auth/mode' || runtime.cloudSqlConnectionName !== 'jenfu-platform-prod:asia-east1:jenfu-platform-prod-pg' || runtime.cloudSqlProxyContainer !== 'cloud-sql-proxy' || runtime.cloudSqlProxyImage !== 'gcr.io/cloud-sql-connectors/cloud-sql-proxy:2.22.0@sha256:fa4c7308245407157c5e9c4e16f1c0f1113899d6f29dc8f8be3e30efae86467f' || runtime.cloudSqlProxyPort !== 5432 || runtime.cloudSqlProxyMaximumConnections !== 24 || runtime.network !== 'jenfu-platform-prod-vpc' || runtime.subnet !== 'jenfu-platform-prod-runtime' || profile.artifact?.releaseBucket !== 'jenfu-platform-prod-orgmaster-release' || profile.state?.backendKey !== 'dev-040-r2/production-release/default.tfstate') fail('RUNTIME_OR_STATE_MISMATCH')
  if (profile.identities?.smoke !== 'orgmaster-prod-smoke@jenfu-platform-prod.iam.gserviceaccount.com') fail('RUNTIME_OR_STATE_MISMATCH')
  if (profile.schemas?.releaseIntent !== 'jenfu.dev040.orgmaster-release-intent.v2' || profile.schemas?.deploymentCapsule !== 'jenfu.dev040.orgmaster-deployment-capsule.v2') fail('SCHEMA_PROFILE_MISMATCH')
  if (profile.workflow?.path !== '.github/workflows/deploy-orgmaster-independent-production.yml'
    || JSON.stringify(profile.workflow.inputs) !== JSON.stringify(['releaseCapsuleRef', 'failedOwnerRunId', 'executionMode'])
    || profile.workflow.defaultExecutionMode !== 'full_release'
    || JSON.stringify(profile.workflow.executionModes) !== JSON.stringify(OWNER_EXECUTION_MODES)
    || Object.hasOwn(profile.workflow, 'onlyInput')
    || profile.workflow.concurrency !== 'production-release-orgmaster-prod') fail('WORKFLOW_CONTRACT_MISMATCH')
  if (JSON.stringify(profile.workflow.jobs) !== JSON.stringify(['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize'])) fail('WORKFLOW_CONTRACT_MISMATCH')
  if (profile.artifact?.migrationRunnerUri !== 'asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-migration-runner' || profile.artifact?.migrationBundlePrefix !== 'source/migration-bundles') fail('MIGRATION_ARTIFACT_MISMATCH')
  if (profile.build?.dockerBuilderImage !== 'gcr.io/cloud-builders/docker@sha256:3d00b6c1a9b862621c30fc74d4f2abfc62bcbdee631ed3febd31e7edbdf6252c' || profile.build?.dockerfile !== 'Dockerfile' || profile.build?.dockerTarget !== 'runner' || profile.build?.sourceArchiveFormat !== 'tar.gz' || profile.build?.requestedVerifyOption !== 'VERIFIED' || profile.build?.maximumAllowedSeverity !== 'MEDIUM' || !Number.isFinite(Date.parse(profile.build?.builderDigestObservedAt))) fail('BUILD_PROFILE_MISMATCH')
  if (profile.verification?.refreshTokenEnvironmentName !== 'DEV012_ORGMASTER_FIREBASE_REFRESH_TOKEN' || profile.verification?.firebaseApiKeyEnvironmentName !== 'DEV012_ORGMASTER_FIREBASE_API_KEY' || profile.verification?.authModePath !== '/api/auth/mode' || profile.verification?.sessionMode !== 'PLATFORM_SSO_V2' || profile.verification?.brokerOrigin !== 'https://jenfu-platform-prod-9536592944.asia-east1.run.app' || 'sessionPath' in profile.verification || profile.verification?.mePath !== '/api/auth/me' || profile.verification?.logoutPath !== '/api/auth/logout' || profile.verification?.authenticatedProbes?.length !== 1 || profile.verification?.negativeProbes?.length !== 1) fail('VERIFICATION_PROFILE_MISMATCH')
  if (profile.verification?.candidateSmokeMode !== 'WORKFLOWS_INTERNAL_OIDC_V2_PRINCIPAL_SSO' || profile.verification?.candidateWorkflowName !== 'orgmaster-prod-candidate-smoke' || profile.verification?.candidateRefreshTokenSecretId !== 'orgmaster-prod-smoke-firebase-refresh-token') fail('VERIFICATION_PROFILE_MISMATCH')
  if (profile.incidentRuntime?.controllerAudience !== 'https://release-controller.jenfu.internal/orgmaster' || profile.incidentRuntime?.githubReadTokenSecretId !== 'orgmaster-prod-controller-github-read-token' || profile.incidentRuntime?.numericSecretVersionRequired !== true || profile.incidentRuntime?.activeControlObject !== 'control/active.json') fail('INCIDENT_RUNTIME_PROFILE_MISMATCH')
  if (profile.migrations?.jobName !== 'orgmaster-prod-migration-runner' || profile.migrations?.serviceAccount !== 'orgmaster-prod-migrator@jenfu-platform-prod.iam.gserviceaccount.com') fail('MIGRATION_JOB_MISMATCH')
  if ('productionData' in profile) fail('RELEASE_BOOTSTRAP_CONFIG_DENIED')
  if (JSON.stringify([...profile.environment.requiredPlainEnvironmentNames].sort()) !== JSON.stringify([...REQUIRED_PLAIN_ENV,...(profile.migrations.entries.some(e=>e.version==='dev074-orgmaster-122')?Object.keys(AI_PRODUCTION_ENV):[])].sort())
    || JSON.stringify([...profile.environment.requiredSecretNames].sort()) !== JSON.stringify([...REQUIRED_SECRET_ENV].sort())) fail('ENVIRONMENT_SET_DRIFT')
  const fixed = profile.environment.fixedValues || {}
  if(profile.migrations.entries.some(e=>e.version==='dev074-orgmaster-122') && Object.entries(AI_PRODUCTION_ENV).some(([key,value])=>fixed[key]!==value)) fail('ENVIRONMENT_VALUE_DRIFT')
  if (Object.entries(DEV014_LIFECYCLE_RUNTIME_TARGET).some(([name,value]) => fixed[name] !== value)) fail('ENVIRONMENT_VALUE_DRIFT')
  if (fixed.ORGMASTER_PERSISTENCE_MODE !== 'cloud-sql' || fixed.ORGMASTER_PUBLIC_BASE_URL !== target.canonicalOrigin || fixed.ORGMASTER_POSTGRES_POOL_MAX !== '6' || fixed.ORGMASTER_POSTGRES_QUERY_TIMEOUT_MS !== '35000'
    || fixed.JENFU_FIREBASE_PROJECT_ID !== target.projectId || fixed.JENFU_IDENTITY_ISSUER !== `https://securetoken.google.com/${target.projectId}` || fixed.JENFU_IDENTITY_AUDIENCE !== target.projectId
    || fixed.VITE_JENFU_FIREBASE_PROJECT_ID !== target.projectId
    || fixed.ORGMASTER_JENFU_SSO_BROKER_ORIGIN !== 'https://jenfu-platform-prod-9536592944.asia-east1.run.app'
    || fixed.ORGMASTER_MANAGED_IDENTITY_ENABLED !== 'true'
    || fixed.ORGMASTER_FMS_SESSION_REVOCATION_ENABLED !== 'true'
    || fixed.ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID !== 'C015t4buc'
    || fixed.ORGMASTER_GOOGLE_DIRECTORY_DOMAIN !== 'jenfu.com.tw'
    || fixed.ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT !== 'jedchang0308@jenfu.com.tw'
    || fixed.ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL !== 'orgmaster-prod-directory-dwd@jenfu-platform-prod.iam.gserviceaccount.com'
    || fixed.ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL !== 'platform-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com'
    || fixed.ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT !== '101029748006912113815'
    || fixed.ORGMASTER_PROJED_CALLER_EMAIL !== 'projed-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com'
    || fixed.ORGMASTER_PROJED_CALLER_SUBJECT !== '109317730993775447820'
    || profile.environment.candidateOriginEnvironmentName !== 'ORGMASTER_RELEASE_CANDIDATE_ORIGIN') fail('ENVIRONMENT_VALUE_DRIFT')
  if (JSON.stringify(profile.environment.controlledValues) !== JSON.stringify({ ORGMASTER_JENFU_SSO_HANDOFF_MODE: { defaultValue: 'on', allowedValues: ['on'] }, ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED: { defaultValue: 'false', allowedValues: ['false', 'true'] } })) fail('ENVIRONMENT_VALUE_DRIFT')
  if (profile.environment.allowedSecretIds?.ORGMASTER_POSTGRES_URL !== 'orgmaster-prod-postgres-url' || profile.environment.allowedSecretIds?.ORGMASTER_SESSION_HASH_PEPPER !== 'orgmaster-prod-session-pepper' || profile.environment.numericVersionsRequired !== true) fail('SECRET_BOUNDARY_DRIFT')
  const order = profile.migrations?.entries?.map((entry) => entry.path)
  if (profile.migrations?.ledger !== 'orgmaster_core.schema_migrations' || profile.migrations?.baselineCount !== 10 || JSON.stringify(order) !== JSON.stringify(profile.migrations.entries.length === 90 ? PRODUCTION_MIGRATION_PATHS : [...PRODUCTION_MIGRATION_PATHS,...GOVERNANCE_READ_ENTRIES.map(entry=>entry.path),...(LOGIN_PERFORMANCE_ENTRIES.filter(entry=>entry.order<=profile.migrations.entries.length).map(entry=>entry.path)),...(AI_CONNECTION_ENTRIES.filter(entry=>entry.order<=profile.migrations.entries.length).map(entry=>entry.path))]) || JSON.stringify(order.slice(0, 10)) !== JSON.stringify(n1c.migration.order)) fail('MIGRATION_MANIFEST_DRIFT')
  if (profile.migrations.entries.some((entry, index) => entry.order !== index + 1 || !H64.test(entry.sourceSha256) || !H64.test(entry.appliedSha256))) fail('MIGRATION_MANIFEST_DRIFT')
  const immutablePrefixSha256 = createHash('sha256').update(JSON.stringify(profile.migrations.entries.slice(0, 29).map(({ order: entryOrder, version, path, sourceSha256, appliedSha256 }) => [entryOrder, version, path, sourceSha256, appliedSha256]))).digest('hex')
  if (immutablePrefixSha256 !== DEV057_MIGRATION_PREFIX_001_029_SHA256) fail('MIGRATION_PREFIX_001_029_DRIFT')
  const prefix30Sha256 = createHash('sha256').update(JSON.stringify(profile.migrations.entries.slice(0, 30).map(({ order: entryOrder, version, path, sourceSha256, appliedSha256 }) => [entryOrder, version, path, sourceSha256, appliedSha256]))).digest('hex')
  if (prefix30Sha256 !== 'd02cb50e2d77a7c1b3e72a8e82e44677af17beae4eb7e0e81fc1816ed8e8e062') fail('MIGRATION_PREFIX_001_030_DRIFT')
  assertProfileMigrationEntries(profile.migrations.entries)
  if (Object.values(profile.sideEffects || {}).some((value) => value !== 'DISABLED')) fail('SIDE_EFFECT_ENABLED')
  if (profile.operations?.CONFIGURE_ENTRYPOINT !== 'run.projects.locations.services.patch?updateMask=ingress,defaultUriDisabled,invokerIamDisabled') fail('ENTRYPOINT_OPERATION_MISSING')
  if (JSON.stringify(profile.edge) !== JSON.stringify({ servingDependency: false, rollbackDependency: false, ordinaryReleaseMutations: 0, disposition: 'RETAINED_UNUSED_EDGE' })) fail('EDGE_BOUNDARY_DRIFT')
  return profile
}

export function verifyDev040MigrationBytes(profile, files) {
  if (!(files instanceof Map) || files.size !== profile.migrations.entries.length) fail('MIGRATION_SET_DRIFT')
  for (const entry of profile.migrations.entries) {
    if (!files.has(entry.path) || sourceSha256(files.get(entry.path)) !== entry.sourceSha256) fail('MIGRATION_CHECKSUM_MISMATCH', entry.path)
  }
  return true
}

export function assertDev040WorkflowSource(source) {
  const inputBlock = source.match(/workflow_dispatch:[^\S\r\n]*\r?\n\s*inputs:[^\S\r\n]*\r?\n([\s\S]*?)\r?\n\s*concurrency:/)?.[1] || ''
  const keys = [...inputBlock.matchAll(/^\s{6}([A-Za-z0-9_-]+):/gm)].map((match) => match[1])
  if (JSON.stringify(keys) !== JSON.stringify(['releaseCapsuleRef', 'failedOwnerRunId', 'executionMode'])) fail('WORKFLOW_INPUT_DRIFT')
  const failedRunInput = inputBlock.split(/^      failedOwnerRunId:\s*\r?\n/mu)[1]?.split(/^      executionMode:\s*\r?\n/mu)[0] ?? ''
  const failedRunKeys = [...failedRunInput.matchAll(/^ {8}([A-Za-z0-9_-]+):/gmu)].map(match => match[1])
  if (JSON.stringify(failedRunKeys) !== JSON.stringify(['description', 'required', 'type', 'default']) ||
      !/^ {8}required: false\r?$/mu.test(failedRunInput) || !/^ {8}type: string\r?$/mu.test(failedRunInput) ||
      !/^ {8}default: ""\r?$/mu.test(failedRunInput)) fail('WORKFLOW_FAILED_RECOVERY_INPUT_DRIFT')
  const modeBlock = inputBlock.split(/^      executionMode:\s*\r?\n/mu)[1] ?? ''
  const modeKeys = [...modeBlock.matchAll(/^ {8}([A-Za-z0-9_-]+):/gmu)].map(match => match[1])
  if (JSON.stringify(modeKeys) !== JSON.stringify(['description', 'required', 'type', 'default', 'options']) ||
      !/^ {8}required: true\r?$/mu.test(modeBlock) || !/^ {8}type: choice\r?$/mu.test(modeBlock) ||
      !/^ {8}default: full_release\r?$/mu.test(modeBlock) ||
      !/^ {8}options: \[full_release, migration_only\]\r?$/mu.test(modeBlock) ||
      !source.includes('OWNER_EXECUTION_MODE: "${{ inputs.executionMode }}"')) fail('WORKFLOW_EXECUTION_MODE_DRIFT')
  const jobBlock = job => source.split(new RegExp(`^  ${job}:\\s*\\r?\\n`, 'mu'))[1]?.split(/^  [a-z][a-z-]*:\s*\r?$/mu)[0] ?? ''
  for (const job of ['candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize']) {
    if (!/^ {4}if: \$\{\{ inputs\.executionMode == 'full_release' \}\}\r?$/mu.test(jobBlock(job))) fail('WORKFLOW_MIGRATION_ONLY_BOUNDARY_DRIFT', job)
  }
  if (!/^ {4}if: \$\{\{ always\(\) && inputs\.executionMode == 'full_release' && needs\.prepare\.result == 'success' && contains\(needs\.\*\.result, 'failure'\) \}\}\r?$/mu.test(jobBlock('failure'))) fail('WORKFLOW_MIGRATION_ONLY_BOUNDARY_DRIFT', 'failure')
  for (const forbidden of ['product_owner_decision:', 'artifact_receipt_ref:', 'candidate_receipt_ref:', 'stage:', 'approve:', 'skip:']) if (source.includes(forbidden)) fail('HISTORICAL_INPUT_ACTIVE', forbidden)
  if (!source.includes('group: production-release-orgmaster-prod')) fail('WORKFLOW_CONCURRENCY_DRIFT')
  for (const job of ['prepare:', 'build:', 'migrate:', 'candidate:', 'entrypoint:', 'verify:', 'decision:', 'activate:', 'canonical:', 'finalize:', 'failure:']) if (!source.includes(`\n  ${job}`)) fail('WORKFLOW_JOB_MISSING', job)
  if (/CAPSULE_PROVIDER_FETCH_REQUIRED|run:\s*echo\s/iu.test(source)) fail('PROVIDER_PLACEHOLDER_ACTIVE')
  const identityPreflight = "      - name: Preflight release identity configuration\n        env:\n          DEV012_ORGMASTER_FIREBASE_API_KEY: ${{ secrets.DEV012_ORGMASTER_FIREBASE_API_KEY }}\n          DEV012_ORGMASTER_FIREBASE_REFRESH_TOKEN: ${{ secrets.DEV012_ORGMASTER_FIREBASE_REFRESH_TOKEN }}\n        run: node scripts/release-identity-preflight-cli.mjs ORGMASTER"
  if (!source.replace(/\r\n/gu, "\n").includes(identityPreflight) || source.indexOf(identityPreflight) > source.indexOf('name: Execute prepare'))
    fail('WORKFLOW_AUTH_PREFLIGHT_DRIFT')
  if ((source.match(/^    environment: production$/gmu) ?? []).length !== 12 || (source.match(/DEV012_ORGMASTER_FIREBASE_REFRESH_TOKEN:/gu) ?? []).length !== 2 || (source.match(/DEV012_ORGMASTER_FIREBASE_API_KEY:/gu) ?? []).length !== 3 || source.includes('DEV012_ORGMASTER_FIREBASE_ID_TOKEN')) fail('WORKFLOW_AUTH_PREFLIGHT_DRIFT')
  for (const block of source.split(/^  (?=[a-z][a-z-]+:)/gmu).filter((value) => value.includes('google-github-actions/auth@v3'))) if (block.indexOf('actions/checkout@v4') < 0 || block.indexOf('actions/checkout@v4') > block.indexOf('google-github-actions/auth@v3')) fail('WORKFLOW_AUTH_ORDER_DRIFT')
  if (/\.\.\/Jenlkbz|\.\.\/Jenfu-Platform|\.\.\/AI_PDM|checkout[^\n]+repository:/i.test(source)) fail('SIBLING_CHECKOUT_DENIED')
  return true
}

export function buildDev040Mutation({ operation, service, updateMask, revision, trafficPercent, etag }) {
  if (service !== 'orgmaster-prod' || !etag || revision === 'latest' || (operation !== 'CONFIGURE_ENTRYPOINT' && !revision)) fail('TARGET_MISMATCH')
  if (operation === 'CREATE_CANDIDATE' && (updateMask !== 'template' || trafficPercent !== 0)) fail('MIXED_MUTATION_MASK')
  if (operation === 'CONFIGURE_ENTRYPOINT' && (updateMask !== 'ingress,defaultUriDisabled,invokerIamDisabled' || revision != null || trafficPercent != null)) fail('MIXED_MUTATION_MASK')
  if (['ACTIVATE', 'ROLLBACK'].includes(operation) && updateMask !== 'traffic') fail('MIXED_MUTATION_MASK')
  return { operation, service, updateMask, revision, trafficPercent, etag }
}

export function buildDev040CandidateTag({ service, revision, tag, beforeTraffic, etag }) {
  if (service !== 'orgmaster-prod' || !/^orgmaster-prod-[a-z0-9-]+$/.test(revision || '') || !/^candidate-[a-f0-9]{12}$/.test(tag || '') || !etag || !Array.isArray(beforeTraffic) || beforeTraffic.some((row) => row.latestRevision === true || row.tag)) fail('CANDIDATE_TAG_INVALID')
  return { operation: 'TAG_CANDIDATE', service, updateMask: 'traffic', etag, traffic: [...beforeTraffic, { revision, percent: 0, tag, type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION' }] }
}

export function assertN1cLedgerBaseline(profile, rows) {
  if (!Array.isArray(rows)) fail('LEDGER_READBACK_INVALID')
  const byVersion = new Map(rows.map((row) => [row.version, row]))
  for (const entry of profile.migrations.entries.slice(0, profile.migrations.baselineCount)) {
    const row = byVersion.get(entry.version)
    if (!row || (row.checksum_sha256 ?? row.checksumSha256) !== entry.appliedSha256) fail('N1C_LEDGER_BASELINE_MISMATCH', entry.version)
  }
  return true
}

export function buildDev040MigrationPlan(profile, files, ledgerRows) {
  verifyDev040MigrationBytes(profile, files)
  assertN1cLedgerBaseline(profile, ledgerRows)
  const pending = []
  const replayed = []
  for (const entry of profile.migrations.entries.slice(profile.migrations.baselineCount)) {
    const row = ledgerRows.find((item) => item.version === entry.version)
    if (!row) pending.push(entry)
    else {
      if ((row.checksum_sha256 ?? row.checksumSha256) !== entry.appliedSha256) fail('MIGRATION_CHECKSUM_MISMATCH', entry.version)
      replayed.push(entry)
    }
  }
  return { status: pending.length > 0 ? 'PENDING' : 'REPLAY', pending, replayed }
}

export function unwrapMigrationTransaction(bytes) {
  const normalized = Buffer.isBuffer(bytes) ? bytes.toString('utf8').replace(/\r\n/gu, '\n') : String(bytes).replace(/\r\n/gu, '\n')
  const beginCount = normalized.match(/^BEGIN;\s*$/gmu)?.length ?? 0
  const commitCount = normalized.match(/^COMMIT;\s*$/gmu)?.length ?? 0
  const envelope = /^(?<leading>(?:(?:--[^\n]*)?\n)*)BEGIN;\s*\n(?<body>[\s\S]*?)\nCOMMIT;\s*$/u.exec(normalized)
  if (!envelope || beginCount !== 1 || commitCount !== 1) fail('MIGRATION_TRANSACTION_SHAPE_MISMATCH')
  return `${envelope.groups?.leading ?? ''}${envelope.groups?.body ?? ''}\n`
}

export function buildDev040MigrationBundle(profile, n1cPackage, files, sourceRevision, selection = {}) {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)
    || Object.keys(selection).some(key => !['releaseMode', 'expectedManifestSha256', 'executionMode'].includes(key))
    || ![undefined, null, AI_ACCESS_BASE_MODE, AI_ACCESS_MODE, EFFECTIVE_MODE, NOTICE_MODE, AI_CONNECTION_MODE, LOGIN_PERFORMANCE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,EMPLOYEE_DEADLINE_MODE,GOVERNANCE_READ_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(selection.releaseMode)
    || ![undefined, 'full_release', 'migration_only'].includes(selection.executionMode)
    || (selection.expectedManifestSha256 != null && !H64.test(selection.expectedManifestSha256))) fail('MIGRATION_SELECTION_INVALID')
  if ([AI_ACCESS_BASE_MODE,AI_ACCESS_MODE,NOTICE_MODE,EFFECTIVE_MODE].includes(selection.releaseMode) && selection.executionMode !== 'full_release') fail('NOTICE_FULL_RELEASE_REQUIRED')
  if (selection.releaseMode === UNIFIED_ROOT_MODE && selection.executionMode === 'migration_only') fail('UNIFIED_ROOT_FULL_RELEASE_REQUIRED')
  if (selection.releaseMode === PROJET_NAME_MODE && selection.executionMode === 'migration_only') fail('PROJET_NAME_FULL_RELEASE_REQUIRED')
  if (selection.releaseMode === ERP_EXPENSE_MODE && selection.executionMode === 'migration_only') fail('ERP_EXPENSE_FULL_RELEASE_REQUIRED')
  if (selection.releaseMode === PROJET_SIGNIN_MODE && selection.executionMode !== 'migration_only') fail('PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED')
  if ([DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE].includes(selection.releaseMode) && selection.executionMode !== 'migration_only') fail('DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED')
  // Validate the entire current generation, including the deferred 069 SQL.
  // A selected release must never hide an unreviewed or corrupted suffix.
  assertProfileMigrationEntries(profile.migrations.entries)
  const authorities = [AI_ACCESS_BASE_MODE,AI_ACCESS_MODE,NOTICE_MODE,EFFECTIVE_MODE].includes(selection.releaseMode)
    ? [...profile.migrations.entries, ...ERP_EXPENSE_ENTRIES, PROJET_NAME_ENTRY, ...UNIFIED_ROOT_ENTRIES, RELEASE_NOTICE_ENTRY, ...(selection.releaseMode === AI_ACCESS_BASE_MODE ? [EFFECTIVE_ENTRY,...AI_ACCESS_BASE_ENTRIES] : selection.releaseMode === AI_ACCESS_MODE ? [EFFECTIVE_ENTRY,...AI_ACCESS_ENTRIES] : selection.releaseMode === EFFECTIVE_MODE ? [EFFECTIVE_ENTRY] : [])]
    : selection.releaseMode === LOGIN_PERFORMANCE_MODE ? [...profile.migrations.entries.slice(0,90),...GOVERNANCE_READ_ENTRIES,...LOGIN_PERFORMANCE_ENTRIES] : selection.releaseMode === GOVERNANCE_READ_MODE ? [...profile.migrations.entries.slice(0,90), ...GOVERNANCE_READ_ENTRIES] : selection.releaseMode === UNIFIED_ROOT_MODE ? [...profile.migrations.entries,...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES] : selection.releaseMode === PROJET_NAME_MODE ? [...profile.migrations.entries, ...ERP_EXPENSE_ENTRIES, PROJET_NAME_ENTRY] : selection.releaseMode === ERP_EXPENSE_MODE ? [...profile.migrations.entries, ...ERP_EXPENSE_ENTRIES] : profile.migrations.entries
  const selectedFiles = new Map(authorities.filter(entry => files.has(entry.path)).map(entry => [entry.path, files.get(entry.path)]))
  verifyDev040MigrationBytes({...profile,migrations:{...profile.migrations,entries:authorities}}, selectedFiles)
  if (!Array.isArray(n1cPackage?.entries) || n1cPackage.entries.length !== profile.migrations.baselineCount) fail('MIGRATION_PACKAGE_INVALID')
  const entries = authorities.map((authority, index) => {
    if (index < profile.migrations.baselineCount) {
      const item = n1cPackage.entries[index]
      if (item.sourcePath !== authority.path || item.sourceSha256 !== authority.sourceSha256 || item.outputSha256 !== authority.appliedSha256 || sourceSha256(item.sql) !== authority.appliedSha256) fail('MIGRATION_PACKAGE_INVALID', authority.path)
      return { order: authority.order, version: authority.version, name: item.name, path: authority.path, sourceSha256: authority.sourceSha256, appliedSha256: authority.appliedSha256, sqlBase64: Buffer.from(item.sql, 'utf8').toString('base64') }
    }
    const sql = unwrapMigrationTransaction(files.get(authority.path))
    if (sourceSha256(sql) !== authority.appliedSha256) fail('MIGRATION_PACKAGE_INVALID', authority.path)
    return { order: authority.order, version: authority.version, name: authority.path.split('/').at(-1).replace(/^\d{3}_/u, '').replace(/\.sql$/u, ''), path: authority.path, sourceSha256: authority.sourceSha256, appliedSha256: authority.appliedSha256, sqlBase64: Buffer.from(sql, 'utf8').toString('base64') }
  })
  if (selection.releaseMode === AI_ACCESS_BASE_MODE) assertAiAccessBaseline(entries)
  else if (selection.releaseMode === AI_ACCESS_MODE) assertAiAccessEntries(entries)
  else if (selection.releaseMode === EFFECTIVE_MODE) assertEffectiveEntries(entries)
  else if (selection.releaseMode === NOTICE_MODE) assertNoticeEntries(entries)
  else if (selection.releaseMode === AI_CONNECTION_MODE) assertAiConnectionEntries(entries)
    else if (selection.releaseMode === LOGIN_PERFORMANCE_MODE) assertLoginPerformanceEntries(entries)
  else if (selection.releaseMode === GOVERNANCE_READ_MODE) assertGovernanceReadEntries(entries)
  else if (selection.releaseMode === UNIFIED_ROOT_MODE) assertUnifiedRootEntries(entries)
  else if (selection.releaseMode === PROJET_NAME_MODE) assertProjetNameEntries(entries)
  else if (selection.releaseMode === ERP_EXPENSE_MODE) assertErpExpenseEntries(entries)
  else assertProfileMigrationEntries(entries)
  const selected = selection.releaseMode === PROJET_SIGNIN_MODE
    ? assertProjetSigninEntries(entries.slice(0, PROJET_SIGNIN_ENTRY.order))
    : selection.releaseMode === EMPLOYEE_DEADLINE_MODE ? assertCurrentOrgmasterMigrationEntries(entries.slice(0,90)) : selection.releaseMode === UNIFIED_PDM_MODE ? assertUnifiedPdmEntries(entries.slice(0,88)) : selection.releaseMode === CENTRAL_EMPLOYEE_MODE ? assertCentralEmployeeEntries(entries.slice(0,87)) : selection.releaseMode === APP_ADMIN_FULL_MODE ? assertAppAdminFullEntries(entries.slice(0,85)) : selection.releaseMode === EMPLOYEE_LINK_MODE ? assertEmployeeLinkEntries(entries.slice(0,79)) : selection.releaseMode === GOVERNANCE_UPDATE_MODE ? assertGovernanceUpdateEntries(entries.slice(0,78)) : selection.releaseMode === DEV057_PROJED_RELEASE_MODE
    ? assertDev057ProjedMigrationEntries(entries.slice(0, DEV057_PROJED_MIGRATION_ENTRY_COUNT))
    : selection.releaseMode === DEV057_EXTERNAL_RELEASE_MODE ? assertDev057ExternalMigrationEntries(entries.slice(0,65)) : selection.releaseMode === GREASE_ADMIN_MODE ? assertGreaseAdminEntries(entries.slice(0,76)) : selection.releaseMode === GREASE_TRAP_MODE ? assertGreaseTrapEntries(entries.slice(0,GREASE_TRAP_ENTRY.order)) : selection.releaseMode === CANONICAL_WRITE_MODE ? assertCanonicalWriteEntries(entries.slice(0,75)) : entries
  const result = createMigrationBundle({ target: { ownerApplicationId: 'orgmaster', ledger: profile.migrations.ledger, baselineCount: profile.migrations.baselineCount }, sourceRevision, entries: selected })
  if (selection.expectedManifestSha256 != null && result.bundle.manifestSha256 !== selection.expectedManifestSha256) fail('MIGRATION_MANIFEST_MISMATCH')
  return result
}

export function buildDev040OwnerMigrationBundle(profile, n1cPackage, files, sourceRevision, context = {}) {
  const { releaseMode, executionMode, expectedManifestSha256 } = context
  // A later ordinary release keeps an already-adopted reviewed generation through
  // its sealed manifest. Routine admission still requires an unchanged baseline;
  // this reconstruction is never authority for an initial forward append.
  // Prepare uses null for an unchanged release. Build receives the explicit
  // receipt label. Both must reconstruct the very same sealed generation.
  const ordinaryBuild = releaseMode === 'ROUTINE_UNCHANGED_RUNTIME' && executionMode === 'full_release'
  if ((!releaseMode || ordinaryBuild) && expectedManifestSha256 && executionMode !== 'migration_only') {
    const ordinary = buildDev040MigrationBundle(profile,n1cPackage,files,sourceRevision,{executionMode})
    if (ordinary.bundle.manifestSha256 === expectedManifestSha256) return ordinary
    // The sealed 124-entry release remains reconstructable but cannot authorize any forward work.
    if (ERP_EXPENSE_ENTRIES.every(entry=>files.has(entry.path))) {
      const full=buildDev040MigrationBundle(profile,n1cPackage,files,sourceRevision,{releaseMode:ERP_EXPENSE_MODE,executionMode:'full_release'})
      const prefix=createMigrationBundle({target:{ownerApplicationId:'orgmaster',ledger:profile.migrations.ledger,baselineCount:profile.migrations.baselineCount},sourceRevision,entries:full.bundle.entries.slice(0,124)})
      if (prefix.bundle.manifestSha256===expectedManifestSha256) return prefix
    }
    for (const count of [...LOGIN_RELEASED_COUNTS,116].filter(n=>n<profile.migrations.entries.length)) {
      const prior = buildDev040MigrationBundle(priorLoginProfile(profile,count),n1cPackage,files,sourceRevision,{executionMode})
      if (prior.bundle.manifestSha256 === expectedManifestSha256) return prior
    }
    const historicalProfile = {...profile,migrations:{...profile.migrations,entries:profile.migrations.entries.slice(0,90)}}
    const historical = buildDev040MigrationBundle(historicalProfile,n1cPackage,files,sourceRevision,{executionMode})
    if (historical.bundle.manifestSha256 === expectedManifestSha256) return historical
    for (const [mode, suffix] of [[AI_CONNECTION_MODE,[...GOVERNANCE_READ_ENTRIES,...LOGIN_PERFORMANCE_ENTRIES,...AI_CONNECTION_ENTRIES]],[LOGIN_PERFORMANCE_MODE,[...GOVERNANCE_READ_ENTRIES,...LOGIN_PERFORMANCE_ENTRIES]],[GOVERNANCE_READ_MODE,GOVERNANCE_READ_ENTRIES],[ERP_EXPENSE_MODE,ERP_EXPENSE_ENTRIES],[AI_ACCESS_BASE_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES,RELEASE_NOTICE_ENTRY,EFFECTIVE_ENTRY,...AI_ACCESS_BASE_ENTRIES]],[AI_ACCESS_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES,RELEASE_NOTICE_ENTRY,EFFECTIVE_ENTRY,...AI_ACCESS_ENTRIES]],[EFFECTIVE_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES,RELEASE_NOTICE_ENTRY,EFFECTIVE_ENTRY]],[NOTICE_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES,RELEASE_NOTICE_ENTRY]],[UNIFIED_ROOT_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY,...UNIFIED_ROOT_ENTRIES]],[PROJET_NAME_MODE,[...ERP_EXPENSE_ENTRIES,PROJET_NAME_ENTRY]]]) {
      if (!suffix.every(entry => files.has(entry.path))) continue
      const adopted = buildDev040MigrationBundle(profile,n1cPackage,files,sourceRevision,{releaseMode:mode,executionMode})
      if (adopted.bundle.manifestSha256 === expectedManifestSha256) return adopted
    }
    fail('MIGRATION_MANIFEST_MISMATCH')
  }
  return buildDev040MigrationBundle(profile, n1cPackage, files, sourceRevision, {
    releaseMode: [AI_ACCESS_BASE_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,GOVERNANCE_READ_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE, EMPLOYEE_DEADLINE_MODE, PROJET_SIGNIN_MODE, DEV057_PROJED_RELEASE_MODE].includes(releaseMode) ? releaseMode : null,
    executionMode, expectedManifestSha256,
  })
}

// The current source also contains the external 069 application endpoints.
// Its reviewed 64-entry generation is safe only for the three migration jobs,
// never for candidate creation/full continuation of that newer application.
function priorLoginProfile(profile,count) {
  return {...profile,migrations:{...profile.migrations,entries:profile.migrations.entries.slice(0,count)}}
}
export function buildDev040MigrationBundleForIntent(profile, n1cPackage, files, intent, executionMode = 'full_release') {
  const full = buildDev040MigrationBundle(profile, n1cPackage, files, intent.sourceRevision)
  if (full.bundle.manifestSha256 === intent.migrationManifestSha256) return full
  for (const count of [...LOGIN_RELEASED_COUNTS,116].filter(n=>n<profile.migrations.entries.length)) {
    const prior = buildDev040MigrationBundle(priorLoginProfile(profile,count),n1cPackage,files,intent.sourceRevision)
    if (prior.bundle.manifestSha256 === intent.migrationManifestSha256) return prior
  }
  const historicalProfile = {...profile,migrations:{...profile.migrations,entries:profile.migrations.entries.slice(0,90)}}
  const historical = buildDev040MigrationBundle(historicalProfile,n1cPackage,files,intent.sourceRevision)
  if (historical.bundle.manifestSha256 === intent.migrationManifestSha256) return historical
  if (LOGIN_PERFORMANCE_ENTRIES.every(entry => files.has(entry.path))) {
    const login = buildDev040OwnerMigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:LOGIN_PERFORMANCE_MODE,executionMode})
    if (login.bundle.manifestSha256 === intent.migrationManifestSha256) return login
  }
  if (GOVERNANCE_READ_ENTRIES.every(entry => files.has(entry.path))) {
    const governance = buildDev040OwnerMigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:GOVERNANCE_READ_MODE,executionMode})
    if (governance.bundle.manifestSha256 === intent.migrationManifestSha256) return governance
  }
  for (const [releaseMode,suffix] of [[AI_ACCESS_BASE_MODE,AI_ACCESS_BASE_ENTRIES],[AI_ACCESS_MODE,AI_ACCESS_ENTRIES]]) {
    if (![...suffix,EFFECTIVE_ENTRY,RELEASE_NOTICE_ENTRY].every(entry => files.has(entry.path))) continue
    const access = buildDev040MigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode,executionMode:'full_release'})
    if (access.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('AI_ACCESS_FULL_RELEASE_REQUIRED')
      return access
    }
  }
  if (files.has(EFFECTIVE_ENTRY.path) && files.has(RELEASE_NOTICE_ENTRY.path)) {
    const effective = buildDev040MigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:EFFECTIVE_MODE,executionMode:'full_release'})
    if (effective.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('EFFECTIVE_FULL_RELEASE_REQUIRED')
      return effective
    }
  }
  if (files.has(RELEASE_NOTICE_ENTRY.path) && UNIFIED_ROOT_ENTRIES.every(entry => files.has(entry.path))) {
    const notice = buildDev040MigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:NOTICE_MODE,executionMode:'full_release'})
    if (notice.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('NOTICE_FULL_RELEASE_REQUIRED')
      return notice
    }
  }
  if (UNIFIED_ROOT_ENTRIES.every(entry=>files.has(entry.path))) {
    const names = buildDev040OwnerMigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:UNIFIED_ROOT_MODE,executionMode:'full_release'})
    if (names.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('UNIFIED_ROOT_FULL_RELEASE_REQUIRED')
      return names
    }
  }
  if (files.has(PROJET_NAME_ENTRY.path)) {
    const names = buildDev040OwnerMigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:PROJET_NAME_MODE,executionMode:'full_release'})
    if (names.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('PROJET_NAME_FULL_RELEASE_REQUIRED')
      return names
    }
  }
  if (ERP_EXPENSE_ENTRIES.every(entry => files.has(entry.path))) {
    const erp = buildDev040OwnerMigrationBundle(profile,n1cPackage,files,intent.sourceRevision,{releaseMode:ERP_EXPENSE_MODE,executionMode:'full_release'})
    if (executionMode==='full_release') {
      const prefix=createMigrationBundle({target:{ownerApplicationId:'orgmaster',ledger:profile.migrations.ledger,baselineCount:profile.migrations.baselineCount},sourceRevision:intent.sourceRevision,entries:erp.bundle.entries.slice(0,124)})
      if(prefix.bundle.manifestSha256===intent.migrationManifestSha256)return prefix
    }
    if (erp.bundle.manifestSha256 === intent.migrationManifestSha256) {
      if (executionMode !== 'full_release') fail('ERP_EXPENSE_FULL_RELEASE_REQUIRED')
      return erp
    }
  }
  const employeeDeadline = buildDev040OwnerMigrationBundle(profile, n1cPackage, files, intent.sourceRevision,
    { releaseMode: EMPLOYEE_DEADLINE_MODE, executionMode: 'migration_only' })
  if (employeeDeadline.bundle.manifestSha256 === intent.migrationManifestSha256) {
    if (executionMode !== 'migration_only') fail('EMPLOYEE_DEADLINE_MIGRATION_ONLY_REQUIRED')
    return employeeDeadline
  }
  const projetSignin = buildDev040OwnerMigrationBundle(profile, n1cPackage, files, intent.sourceRevision,
    { releaseMode: PROJET_SIGNIN_MODE, executionMode: 'migration_only' })
  if (projetSignin.bundle.manifestSha256 === intent.migrationManifestSha256) {
    if (executionMode !== 'migration_only') fail('PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED')
    return projetSignin
  }
  const external = buildDev040MigrationBundle(profile, n1cPackage, files, intent.sourceRevision, {releaseMode:DEV057_EXTERNAL_RELEASE_MODE,executionMode:'migration_only'})
  if (external.bundle.manifestSha256 === intent.migrationManifestSha256) {
    if (executionMode !== 'migration_only') fail('DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED')
    return external
  }
  const principal = buildDev040MigrationBundle(profile, n1cPackage, files, intent.sourceRevision,
    { releaseMode: DEV057_PROJED_RELEASE_MODE, executionMode: 'migration_only' })
  if (principal.bundle.manifestSha256 !== intent.migrationManifestSha256) fail('MIGRATION_MANIFEST_MISMATCH')
  if (executionMode !== 'migration_only') fail('DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED')
  return principal
}
