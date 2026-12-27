import { AI_ACCESS_MODE, AI_ACCESS_PENDING, AI_ACCESS_ENTRIES, EFFECTIVE_MODE, EFFECTIVE_ENTRY, NOTICE_MODE, RELEASE_NOTICE_ENTRY, noticeAuthority } from './dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE, AI_CONNECTION_SLICE, AI_CONNECTION_ENTRY } from './dev074-ai-connection-migration.mjs'
import { verifyPairedAuthority, assertProjetNameDeploymentAuthority, assertAiDeploymentAuthority, verifyPredecessorJob } from './dev074-smoke-continuation.mjs'
import { LOGIN_PERFORMANCE_PENDING, LOGIN_PERFORMANCE_ENTRY, LOGIN_PERFORMANCE_MODE, LOGIN_PERFORMANCE_SLICE, assertLoginPerformanceEntries, assertLoginPerformanceAppend, assertLoginPerformanceReleaseAuthority } from './dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_ENTRIES, GOVERNANCE_READ_ENTRY, GOVERNANCE_READ_MODE, GOVERNANCE_READ_SLICE, assertGovernanceReadReleaseAuthority } from './dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_ENTRY, ERP_EXPENSE_MODE, ERP_EXPENSE_SLICE, assertErpExpenseReleaseAuthority } from './dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_ENTRIES, UNIFIED_ROOT_MODE, UNIFIED_ROOT_SLICE, assertUnifiedRootReleaseAuthority } from './dev070-unified-root-migration.mjs'
import { PROJET_NAME_ENTRY, PROJET_NAME_MODE, PROJET_NAME_SLICE } from './dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_MODE, EMPLOYEE_DEADLINE_SLICE, EMPLOYEE_DEADLINE_ENTRY, assertEmployeeDeadlineReleaseAuthority, PROJET_SIGNIN_MODE, PROJET_SIGNIN_SLICE, PROJET_SIGNIN_ENTRY, assertProjetSigninReleaseAuthority } from './dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_MODE, UNIFIED_PDM_SLICE, assertUnifiedPdmReleaseAuthority } from './dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_MODE, CENTRAL_EMPLOYEE_088_REPLAY_MODE, CENTRAL_EMPLOYEE_SLICE, assertCentralEmployeeReleaseAuthority } from "./dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_MODE, EMPLOYEE_LINK_SLICE, assertEmployeeLinkReleaseAuthority } from './dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_SLICE, GOVERNANCE_UPDATE_REMEDIATION, assertGovernanceUpdateEntries, assertGovernanceUpdateAppend, assertGovernanceUpdateReleaseAuthority } from './dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './dev038-grease-admin-migration.mjs'
import { assertDbFreeMaintenanceBinding, assertAppendMaintenanceAuthority, ownerServingBaseline, verifyDbFreeMaintenance } from './dev038-db-free-release.mjs'
import {FULL_ACCESS_MODE,FULL_ACCESS_SLICE,assertFullAccessReleaseAuthority,GREASE_TRAP_MODE,GREASE_TRAP_SLICE,assertGreaseTrapReleaseAuthority,ADMIN_SCOPE_MODE,ADMIN_SCOPE_SLICE,assertAdminScopeReleaseAuthority,FMS_PROJECTION_CURRENT_RELEASE_MODE,assertFmsProjectionCurrentReleaseAuthority} from './dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_MODE, CANONICAL_WRITE_SLICE, assertCanonicalWriteReleaseAuthority } from './dev070-canonical-write-migration.mjs'
import { DEV057_USERS_RELEASE_MODE, DEV057_USERS_ENTRY_COUNT, assertDev057UsersReleaseAuthority } from './dev057-projed-users-migration.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE, DEV057_EXTERNAL_ENTRY_COUNT, assertDev057ExternalReleaseAuthority } from './dev057-projed-external-migration.mjs'
import { cleanupUnsealedCandidateTag } from './dev012-unsealed-candidate-cleanup.mjs'
import { readGitSourceArchive } from './dev040-git-archive.mjs'
import { assertPrincipalOnlyRecoveryBinding, assertPrincipalOnlyRecoveryReadback, principalOnlyRollbackRevision } from './dev057-principal-only-release.mjs'
import { assertSmokeInfraReuseReceipt } from './dev057-smoke-rotation-continuation.mjs'
import { spawnSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { assertImmutableRef, assertOwnerExecutionMode, assertProtectedGitHubContext, assertRuntimeConfig, candidateTagUriMatches, canonicalize, releasePaths, sha256, stageReceipt } from './dev012-owner-release-runtime.mjs'
import { dev013L4SequenceStep, dev013TerminalTransitionFact } from './dev013-l4-transition-sequence.mjs'
import { buildDev014ConsumerConformance } from './dev014-consumer-conformance.mjs'
import { assertDev014PrincipalLifecycleContainment } from './dev014-principal-lifecycle-release.mjs'
import { DEV058_MIGRATION_ENTRIES, DEV058_MIGRATION_ENTRY_COUNT, DEV058_RELEASE_MODE, assertDev058RolePolicyAuthority } from './dev058-role-policy-migration.mjs'
import { DEV059_MIGRATION_ENTRY_COUNT, DEV059_RELEASE_MODE, assertDev059FmsAuthorityReleaseAuthority } from './dev059-fms-authority-migration.mjs'
import { DEV057_PROJED_MIGRATION_ENTRY_COUNT, DEV057_PROJED_MIGRATIONS, DEV057_PROJED_RELEASE_MODE, assertDev057ProjedReleaseAuthority } from './dev057-projed-principal-migration.mjs'
import {DEV070_MIGRATION_ENTRY_COUNT,DEV070_RELEASE_MODE,assertDev070AdministrationReleaseAuthority} from './dev070-administration-migration.mjs'
import { DEV060_MIGRATION_ENTRY_COUNT, DEV060_RELEASE_MODE, assertDev060FmsCatalogActivationReleaseAuthority } from './dev060-fms-catalog-activation-migration.mjs'
import { DEV057_CUTOVER_SOURCE_REMEDIATION, DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION, DEV057_PRINCIPAL_CONTRACT_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION } from './dev057-principal-contract-release.mjs'
export { candidateTagUriMatches } from './dev012-owner-release-runtime.mjs'

const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u
const STAGES = new Set(['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize', 'rollback'])
const CONTROL_STATES = new Set(['CANDIDATE_CREATED', 'ENTRYPOINT_CONFIGURED', 'CANDIDATE_VERIFIED', 'GO', 'ACTIVE', 'CANONICAL_VERIFIED', 'ABORT_REQUESTED', 'FINALIZED'])
const DEV014_MANAGED_DIRECTORY_FIELDS = Object.freeze([
  'ORGMASTER_MANAGED_IDENTITY_ENABLED',
  'ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID',
  'ORGMASTER_GOOGLE_DIRECTORY_DOMAIN',
  'ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT',
  'ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL',
  'ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL',
  'ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT',
])

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}:${detail}` : code)
  error.code = code
  throw error
}

export function readGitBlob(root, repositoryPath, revision = 'HEAD') {
  if ((!H40.test(revision) && revision !== 'HEAD') || !/^[A-Za-z0-9._/-]+$/u.test(repositoryPath ?? '') || repositoryPath.startsWith('/') || repositoryPath.includes('../')) fail('GIT_BLOB_REF_INVALID')
  const result = spawnSync('git', ['show', `${revision}:${repositoryPath}`], { cwd: root, encoding: null, maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout)) fail('GIT_SOURCE_INSPECTION_FAILED', repositoryPath)
  return result.stdout
}

export function parseOwnerStageArgs(argv, expectedBucket) {
  const value = {}
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]
    if (!['--stage', '--capsule-ref', '--capsule-sha256'].includes(key) || !argv[index + 1]) fail('INVALID_ARGUMENTS', key)
    value[key.slice(2).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase())] = argv[index + 1]
  }
  if (Object.keys(value).length !== 3 || !STAGES.has(value.stage) || !new RegExp(`^gs://${expectedBucket}/receipts/[A-Za-z0-9._/-]+\\.json$`, 'u').test(value.capsuleRef ?? '') || !H64.test(value.capsuleSha256 ?? '')) fail('INVALID_ARGUMENTS')
  return value
}

export function createGitArchive(root, sourceRevision) {
  if (!H40.test(sourceRevision ?? '')) fail('SOURCE_REVISION_INVALID')
  const run = (args, encoding = 'utf8') => {
    const result = spawnSync('git', args, { cwd: root, encoding, maxBuffer: 256 * 1024 * 1024, windowsHide: true })
    if (result.error || result.status !== 0) fail('GIT_SOURCE_INSPECTION_FAILED', args.join(' '))
    return result.stdout
  }
  if (String(run(['rev-parse', 'HEAD'])).trim() !== sourceRevision || String(run(['status', '--porcelain=v1', '--untracked-files=no'])).trim() !== '') fail('SOURCE_CHECKOUT_NOT_FROZEN')
  const bytes = readGitSourceArchive(root, sourceRevision)
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) fail('SOURCE_ARCHIVE_FAILED')
  return bytes
}

export function createGitSourceIdentity(root, sourceRevision) {
  if (!H40.test(sourceRevision ?? '')) fail('SOURCE_REVISION_INVALID')
  const run = (args, encoding = 'utf8') => {
    const result = spawnSync('git', args, { cwd: root, encoding, maxBuffer: 256 * 1024 * 1024, windowsHide: true })
    if (result.error || result.status !== 0) fail('GIT_SOURCE_INSPECTION_FAILED', args.join(' '))
    return result.stdout
  }
  if (String(run(['rev-parse', 'HEAD'])).trim() !== sourceRevision || String(run(['status', '--porcelain=v1', '--untracked-files=no'])).trim() !== '') fail('SOURCE_CHECKOUT_NOT_FROZEN')
  const bytes = run(['ls-tree', '-r', '-z', '--full-tree', sourceRevision], null)
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) fail('SOURCE_IDENTITY_FAILED')
  return bytes
}

function assertIntentBase(intent, profile, intentRef, intentSha256) {
  const exact = ['schemaVersion', 'ownerApplicationId', 'releaseId', 'sourceRevision', 'sourceSha256', 'sourceLockRef', 'authorizationPolicyRef', 'readinessReceiptRef', 'foundationReceiptRef', 'infraReceiptRef', 'runtimeConfigRef', 'migrationManifestSha256', 'previousRevision', 'deadlineAt'].sort()
  if (intent?.baselineIntentRef) { exact.push('baselineIntentRef'); exact.sort(); assertImmutableRef(intent.baselineIntentRef, profile.artifact.releaseBucket, ['receipts']) }
  if (Object.hasOwn(intent ?? {}, 'dbFreeMaintenance')) { exact.push('dbFreeMaintenance'); exact.sort(); assertDbFreeMaintenanceBinding(intent, profile.artifact.releaseBucket) }
  if (Object.hasOwn(intent ?? {}, 'principalOnlyRecovery')) { exact.push('principalOnlyRecovery'); exact.sort(); assertPrincipalOnlyRecoveryBinding(intent, profile.artifact.releaseBucket) }
  if (!intent || JSON.stringify(Object.keys(intent).sort()) !== JSON.stringify(exact) || intent.schemaVersion !== profile.schemas.releaseIntent || intent.ownerApplicationId !== profile.application.id || !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(intent.releaseId ?? '') || !H40.test(intent.sourceRevision ?? '') || !H64.test(intent.sourceSha256 ?? '') || !H64.test(intent.migrationManifestSha256 ?? '') || !intent.previousRevision || intent.previousRevision === 'latest' || !Number.isFinite(Date.parse(intent.deadlineAt)) || Date.parse(intent.deadlineAt) <= Date.now()) fail('RELEASE_INTENT_INVALID')
  if (intentRef.uri.split('/')[2] !== profile.artifact.releaseBucket || intentRef.sha256 !== intentSha256) fail('RELEASE_INTENT_REF_INVALID')
  for (const name of ['sourceLockRef', 'authorizationPolicyRef', 'readinessReceiptRef', 'foundationReceiptRef', 'infraReceiptRef', 'runtimeConfigRef']) {
    const ref = intent[name]
    if (!ref || ref.uri?.split('/')[2] !== profile.artifact.releaseBucket || !ref.uri?.startsWith(`gs://${profile.artifact.releaseBucket}/receipts/`) || !H64.test(ref.sha256 ?? '')) fail('RELEASE_INTENT_REF_INVALID', name)
  }
  return intent
}

import { DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION, assertDev014PrincipalLifecycleV2Append, assertDev014PrincipalLifecycleV2Remediation, assertDev014PrincipalLifecycleEnablement } from './dev014-principal-lifecycle-release.mjs'

function acceptedStatus(value, statuses) {
  return value && statuses.includes(value.status) && value.releaseAuthority === true && value.evidenceScope !== 'LOCAL_SYNTHETIC'
}

function assertControlledEnvironmentAuthority({ intent, profile, values, runtime }) {
  const rules = profile.environment?.controlledValues ?? {}
  const controlledEnvironment = Object.fromEntries(Object.keys(rules).sort().map((name) => [name, runtime.plainEnvironment?.[name]]))
  const isDev013 = values.readiness?.schemaVersion === 'jenfu.dev013.l4-owner-transition-readiness.v2'
  const isDev014 = values.readiness?.devId === 'DEV-014'
  const isDev057 = values.readiness?.devId === 'DEV-057'
  const usesNonDefaultValue = Object.entries(rules).some(([name, rule]) => controlledEnvironment[name] !== rule.defaultValue)
  if (!isDev013) {
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === EMPLOYEE_LINK_SLICE) return assertEmployeeLinkReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-058') return assertDev058RolePolicyAuthority(values.readiness, values.authorization, intent)
    if (values.readiness?.devId === 'DEV-038' && values.readiness.slice === GREASE_ADMIN_SLICE) return assertGreaseAdminReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-074' && values.readiness.slice === AI_CONNECTION_SLICE) return assertAiDeploymentAuthority(values,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === LOGIN_PERFORMANCE_SLICE) {
      const authority = assertLoginPerformanceReleaseAuthority(values.readiness,values.authorization,intent)
      assertAppendMaintenanceAuthority(intent,profile,authority.releaseMode)
      return authority
    }
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === GOVERNANCE_READ_SLICE) return assertGovernanceReadReleaseAuthority(values.readiness,values.authorization,intent)
    if (['DEV-025','DEV-075'].includes(values.readiness?.devId)) return noticeAuthority(values.readiness, values.authorization, intent)
    if (values.readiness?.devId === 'DEV-070' && values.readiness.slice === UNIFIED_ROOT_SLICE) return verifyPairedAuthority(values,intent,assertUnifiedRootReleaseAuthority)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === PROJET_NAME_SLICE) return assertProjetNameDeploymentAuthority(values,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === ERP_EXPENSE_SLICE) return assertErpExpenseReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === EMPLOYEE_DEADLINE_SLICE) return assertEmployeeDeadlineReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === PROJET_SIGNIN_SLICE) return assertProjetSigninReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === UNIFIED_PDM_SLICE) return assertUnifiedPdmReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-057' && values.readiness.slice === CENTRAL_EMPLOYEE_SLICE) return assertCentralEmployeeReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-070' && values.readiness.slice === APP_ADMIN_FULL_SLICE) return assertAppAdminFullReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-070' && values.readiness.slice === GOVERNANCE_UPDATE_SLICE) return assertGovernanceUpdateReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-070' && values.readiness.slice === CANONICAL_WRITE_SLICE) return assertCanonicalWriteReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-070' && values.readiness.slice === FULL_ACCESS_SLICE) return assertFullAccessReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-038' && values.readiness.slice === GREASE_TRAP_SLICE) {
      const authority=assertGreaseTrapReleaseAuthority(values.readiness,values.authorization,intent)
      assertAppendMaintenanceAuthority(intent,profile,authority.releaseMode)
      return authority
    }
    if (values.readiness?.devId === 'DEV-059' && values.readiness.slice === ADMIN_SCOPE_SLICE) return assertAdminScopeReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-059') return assertDev059FmsAuthorityReleaseAuthority(values.readiness, values.authorization, intent)
    if(values.readiness?.devId==='DEV-070'&&values.readiness?.slice==='070-FMS-PROJECTION-CURRENT')return assertFmsProjectionCurrentReleaseAuthority(values.readiness,values.authorization,intent)
    if(values.readiness?.devId==='DEV-070')return assertDev070AdministrationReleaseAuthority(values.readiness,values.authorization,intent)
    if (values.readiness?.devId === 'DEV-060') return assertDev060FmsCatalogActivationReleaseAuthority(values.readiness, values.authorization, intent)
    if (isDev057) {
      if (values.readiness?.slice === '057-PROJED-USERS') return assertDev057UsersReleaseAuthority(values.readiness,values.authorization,intent)
      if (values.readiness?.slice === '057-PROJED-EXTERNAL') return assertDev057ExternalReleaseAuthority(values.readiness, values.authorization, intent)
      if (values.readiness?.slice === '057-PROJED-PRINCIPAL') return assertDev057ProjedReleaseAuthority(values.readiness, values.authorization, intent)
      const principalContract = values.readiness?.slice === '057-PRINCIPAL-CONTRACT'
      const cutoverSource = values.readiness?.slice === '057-CUTOVER-SOURCE'
      const principalGrantsV4 = values.readiness?.slice === '057-PRINCIPAL-GRANTS-V4'
      const employeeNumberCommandReceiptV2 = values.readiness?.slice === '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2'
      const principalGrantsV3 = values.readiness?.slice === '057-PRINCIPAL-GRANTS-V3'
      const expectedSlice = employeeNumberCommandReceiptV2 ? '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2' : principalGrantsV4 ? '057-PRINCIPAL-GRANTS-V4' : principalGrantsV3 ? '057-PRINCIPAL-GRANTS-V3' : cutoverSource ? '057-CUTOVER-SOURCE' : principalContract ? '057-PRINCIPAL-CONTRACT' : '057-WRITER-FENCE'
      const expectedRemediation = employeeNumberCommandReceiptV2 ? DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION : principalGrantsV4 ? DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION : principalGrantsV3 ? DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION : cutoverSource ? DEV057_CUTOVER_SOURCE_REMEDIATION : principalContract ? DEV057_PRINCIPAL_CONTRACT_REMEDIATION : {
        kind: 'IDENTITY_GRANT_WRITER_FENCE',
        migrationVersion: 'dev057-orgmaster-021',
        contractViews: ['orgmaster_contract.v_active_principal_mappings_v1', 'orgmaster_contract.v_portal_app_visibility_v1'],
        serializationRow: 'orgmaster_core.managed_identity_admission_authority.singleton',
        concurrencyCases: ['governance-publication-before-bind', 'bind-before-governance-publication'],
        applicationId: 'ai-pdm',
      }
      if (!intent.baselineIntentRef
        || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
        || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
        || values.authorization.devId !== 'DEV-057' || values.authorization.slice !== expectedSlice
        || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
        || values.readiness.slice !== expectedSlice
        || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
        || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
        || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
        || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
        || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
        || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
        || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
      return { releaseMode: employeeNumberCommandReceiptV2 ? 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION' : principalGrantsV4 ? 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION' : principalGrantsV3 ? 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION' : cutoverSource ? 'DEV057_CUTOVER_SOURCE_REMEDIATION' : principalContract ? 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION' : 'DEV057_WRITER_FENCE_REMEDIATION', remediation: expectedRemediation }
    }
    if (isDev014) {
      if (values.readiness?.slice === '014-PRINCIPAL-LIFECYCLE-ENABLE') {
        return assertDev014PrincipalLifecycleEnablement({profile,intent,readiness:values.readiness,authorization:values.authorization,after:runtime})
      }
      if (values.readiness?.slice === '014-PRINCIPAL-LIFECYCLE-V2') {
        const transition = assertDev014PrincipalLifecycleV2Remediation(values.readiness, values.authorization)
        if (!intent.baselineIntentRef
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || runtime.plainEnvironment?.ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED !== 'false') fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return transition
      }
      if (values.readiness?.slice === '014-PRODUCER-CONTRACT') {
        const expectedRemediation = {
          kind: 'MANAGED_IDENTITY_LIFECYCLE_CONTRACT_COMPLETION',
          migrationVersion: 'dev014-orgmaster-016',
          contractVersion: 'jenfu.orgmaster-contract.managed-identity-lifecycle.v1',
          consumerApplicationId: 'platform',
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-PRODUCER-CONTRACT'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
          || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_PRODUCER_CONTRACT_REMEDIATION', remediation: expectedRemediation }
      }
      if (values.readiness?.slice === '014-APPLICATION-REGISTRATION') {
        const expectedRemediation = {
          kind: 'MANAGED_IDENTITY_INVALIDATION_APPLICATION_REGISTRATION',
          migrationVersion: 'dev014-orgmaster-017',
          requiredApplications: ['ai-pdm', 'orgmaster', 'platform'],
          sourceIdFields: ['applicationId', 'id'],
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-APPLICATION-REGISTRATION'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
          || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_APPLICATION_REGISTRATION_REMEDIATION', remediation: expectedRemediation }
      }
      if (values.readiness?.slice === '014-LOGIN-FIXTURE-CONTRACT') {
        const expectedRemediation = {
          kind: 'LOGIN_FIXTURE_EMPLOYEE_ACTIVATION_CONTRACT',
          migrationVersion: 'dev014-orgmaster-019',
          functionSignature: 'orgmaster_core.assert_employee_activation_v1(text,text)',
          viewSignature: 'orgmaster_core.v_current_workspace_employees_v1',
          employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-LOGIN-FIXTURE-CONTRACT'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
          || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_ACTIVATION_CONTRACT_REMEDIATION', remediation: expectedRemediation }
      }
      if (values.readiness?.slice === '014-PROJECTION-CONTRACT') {
        const expectedRemediation = {
          kind: 'CURRENT_PROJECTION_CONTRACT_CORRECTION',
          migrationVersion: 'dev014-orgmaster-020',
          contractViews: [
            'orgmaster_contract.v_ai_pdm_entitlement_authority_v1',
            'orgmaster_contract.v_ai_pdm_effective_role_assignments_v1',
            'orgmaster_contract.v_portal_app_visibility_v1',
          ],
          applicationId: 'ai-pdm',
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-PROJECTION-CONTRACT'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
          || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_PROJECTION_CONTRACT_REMEDIATION', remediation: expectedRemediation }
      }
      if (values.readiness?.slice === '014-MANAGED-PRINCIPAL-PROJECTION') {
        const expectedRemediation = {
          kind: 'MANAGED_PRINCIPAL_PROJECTION_CONTRACT_CORRECTION',
          migrationVersions: ['dev014-orgmaster-022', 'dev014-orgmaster-023'],
          producerView: 'orgmaster_contract.v_active_principal_mappings_v1',
          adapterViews: ['orgmaster_contract.v_active_principal_accounts_v1'],
          applicationId: 'ai-pdm',
          employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-MANAGED-PRINCIPAL-PROJECTION'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.remediation) !== canonicalize(expectedRemediation)
          || canonicalize(values.readiness.remediation) !== canonicalize(expectedRemediation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_MANAGED_PRINCIPAL_PROJECTION_REMEDIATION', remediation: expectedRemediation }
      }
      if (values.readiness?.slice === '014-LOGIN-FIXTURE-CORRECTION') {
        const expectedCorrection = {
          kind: 'LOGIN_FIXTURE_ACTIVATION_CONTRACT_CORRECTION',
          applicationId: 'ai-pdm',
          employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
          infrastructureBinding: 'EXACT_RECEIPT_SOURCE_FINGERPRINT',
        }
        if (!intent.baselineIntentRef
          || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
          || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
          || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-LOGIN-FIXTURE-CORRECTION'
          || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
          || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
          || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
          || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
          || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
          || canonicalize(values.authorization.correction) !== canonicalize(expectedCorrection)
          || canonicalize(values.readiness.correction) !== canonicalize(expectedCorrection)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
        return { releaseMode: 'DEV014_LOGIN_FIXTURE_CORRECTION', correction: expectedCorrection }
      }
      const expectedActivation = {
        kind: 'MANAGED_DIRECTORY_RUNTIME_ACTIVATION',
        addedPlainEnvironmentNames: DEV014_MANAGED_DIRECTORY_FIELDS,
        directoryScope: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
      }
      if (!intent.baselineIntentRef
        || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
        || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
        || values.authorization.devId !== 'DEV-014' || values.authorization.slice !== '014-LOGIN'
        || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
        || values.readiness.slice !== '014-LOGIN'
        || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
        || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
        || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
        || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
        || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
        || canonicalize(values.authorization.activation) !== canonicalize(expectedActivation)
        || canonicalize(values.readiness.activation) !== canonicalize(expectedActivation)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
      return { releaseMode: 'DEV014_MANAGED_DIRECTORY_ACTIVATION', activation: expectedActivation }
    }
    if (!usesNonDefaultValue) return { releaseMode: 'DEFAULT_CONTROLLED_ENVIRONMENT' }
    if (!intent.baselineIntentRef
      || values.authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
      || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
      || values.readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
      || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
      || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision
      || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
      || canonicalize(values.authorization.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)
      || canonicalize(values.readiness.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
    return { releaseMode: 'ROUTINE_CONTROLLED_ENVIRONMENT_CARRY_FORWARD' }
  }
  const transition = values.readiness?.transition
  const predecessor = transition?.predecessorReceiptRef
  const previousControlledEnvironment = values.readiness?.previousControlledEnvironment
  let expectedSequenceStep = null
  try { expectedSequenceStep = dev013L4SequenceStep(profile.application.id, transition, previousControlledEnvironment, controlledEnvironment) } catch {}
  if (values.authorization?.schemaVersion !== 'jenfu.dev013.l4-owner-transition-authorization.v1' || values.authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEV013_L4'
    || values.readiness?.schemaVersion !== 'jenfu.dev013.l4-owner-transition-readiness.v2' || values.readiness.devId !== 'DEV-013' || values.readiness.slice !== '013-R1'
    || values.authorization.ownerApplicationId !== profile.application.id || values.readiness.ownerApplicationId !== profile.application.id
    || values.authorization.sourceRevision !== intent.sourceRevision || values.readiness.sourceRevision !== intent.sourceRevision || values.authorization.releaseId !== intent.releaseId || values.readiness.releaseId !== intent.releaseId
    || canonicalize(values.readiness.controlledEnvironment) !== canonicalize(controlledEnvironment)
    || canonicalize(values.readiness.sequenceStep) !== canonicalize(expectedSequenceStep)
    || values.readiness.sequenceRoot?.schemaVersion !== 'jenfu.dev013.l4-sequence-root.v2'
    || !Object.hasOwn(rules, transition?.field) || transition.to !== controlledEnvironment[transition.field] || (transition.from !== null && !rules[transition.field].allowedValues.includes(transition.from)) || !rules[transition.field].allowedValues.includes(transition.to) || transition.from === transition.to
    || !['guard', 'activate', 'rollback'].includes(transition.action)
    || transition.from !== previousControlledEnvironment?.[transition.field]
    || (transition.action === 'guard' && (transition.from !== null || transition.to !== rules[transition.field].defaultValue))
    || !predecessor || canonicalize(Object.keys(predecessor).sort()) !== canonicalize(['sha256', 'uri']) || typeof predecessor.uri !== 'string' || predecessor.uri.length < 8 || !H64.test(predecessor.sha256 ?? '')) fail('CONTROLLED_ENVIRONMENT_AUTHORITY_INVALID')
  return { releaseMode: 'DEV013_CONTROLLED_ENVIRONMENT' }
}

export function assertPreparePrerequisites({ intent, profile, values }) {
  const revision = values.sourceLock.sourceRevision ?? values.sourceLock.headRevision ?? values.sourceLock.head
  const clean = values.sourceLock.clean ?? values.sourceLock.workingTree?.isClean
  if (!acceptedStatus(values.sourceLock, ['PASS', 'SOURCE_FROZEN']) || revision !== intent.sourceRevision || clean !== true) fail('SOURCE_LOCK_NOT_RELEASE_AUTHORITY')
  if (values.sourceLock.migrationManifestSha256 != null && values.sourceLock.migrationManifestSha256 !== intent.migrationManifestSha256) fail('SOURCE_LOCK_MIGRATION_MANIFEST_MISMATCH')
  for (const name of ['authorization', 'readiness']) {
    const value = values[name]
    if (!acceptedStatus(value, ['PASS', 'READY']) || value.environment !== 'production' || value.remainingHumanAction !== 0 || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= Date.now()) fail('PREPARE_PREREQUISITE_INVALID', name)
  }
  for (const name of ['foundation', 'infra', 'runtimeConfig']) if (!acceptedStatus(values[name], ['PASS', 'APPLIED', 'VERIFIED'])) fail('PREPARE_PREREQUISITE_INVALID', name)
  const project = (value) => value.projectId ?? value.targetProjectId
  if ([values.readiness, values.foundation, values.infra, values.runtimeConfig].some((value) => project(value) !== profile.target.projectId)) fail('PREPARE_TARGET_MISMATCH')
  const runtime = values.runtimeConfig.runtimeConfig ?? values.runtimeConfig
  if (values.infra.schemaVersion === 'jenfu.dev012.app-infra-reuse-receipt.v1' || values.infra.mutationProfile === 'APP_INFRA_REUSE')
    assertSmokeInfraReuseReceipt({ receipt: values.infra, profile, sourceLock: values.sourceLock, intent })
  assertRuntimeConfig(profile, runtime)
  const controlledEnvironmentAuthority = assertControlledEnvironmentAuthority({ intent, profile, values, runtime })
  const migrationRunnerDigest = values.infra.migrationRunnerDigest ?? values.infra.artifacts?.migrationRunnerDigest
  if (!migrationRunnerDigest?.startsWith(`${profile.artifact.migrationRunnerUri}@sha256:`)) fail('MIGRATION_RUNNER_PROVENANCE_MISSING')
  return { runtimeConfig: runtime, migrationRunnerDigest, controlledEnvironmentAuthority }
}

function assertStage(value, profile, intent, stage) {
  if (value?.schemaVersion !== 'jenfu.dev012.stage-receipt.v1' || value.ownerApplicationId !== profile.application.id || value.sourceRevision !== intent.sourceRevision || value.stage !== stage || value.status !== 'PASS') fail('STAGE_RECEIPT_INVALID', stage)
  const core = { ...value }
  delete core.receiptSha256
  if (value.receiptSha256 !== sha256(canonicalize(core))) fail('STAGE_RECEIPT_HASH_INVALID', stage)
  return value
}

async function readNamedJson(transport, uri, profile, expectedSha256 = null, prefixes = ['receipts']) {
  const readback = await transport.readBytes(uri, { prefixes, expectedSha256 })
  let value
  try { value = JSON.parse(readback.bytes.toString('utf8')) } catch { fail('GCS_JSON_INVALID') }
  if (readback.ref.uri.split('/')[2] !== profile.artifact.releaseBucket) fail('OWNER_BUCKET_MISMATCH')
  return { ...readback, value }
}

async function optionalNamedJson(transport, uri, profile, prefixes = ['receipts']) {
  try { return await readNamedJson(transport, uri, profile, null, prefixes) } catch (error) { if (error?.code === 'MISSING') return null; throw error }
}

async function readStage(transport, paths, profile, intent, stage) {
  const result = await readNamedJson(transport, paths[stage], profile)
  assertStage(result.value, profile, intent, stage)
  return result
}

async function writeStage(transport, paths, profile, intent, stage, previousReceiptRef, facts) {
  const value = stageReceipt({ profile, intent, stage, previousReceiptRef, facts, observedAt: transport.now() })
  const result = await transport.putJson(paths[stage], value, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  return { ...result, value }
}

export function assertMigrationReceipt(value, profile, intent, { historical = false, allowForward = false, forwardPlan = null } = {}) {
  if (value?.schemaVersion === 'jenfu.dev012.stage-receipt.v1') {
    if (allowForward && (forwardPlan?.replayOnly === true || [AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE, DEV058_RELEASE_MODE, DEV059_RELEASE_MODE, DEV060_RELEASE_MODE,DEV070_RELEASE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE,CENTRAL_EMPLOYEE_088_REPLAY_MODE].includes(forwardPlan?.releaseMode))) fail('MIGRATION_RECEIPT_INVALID')
    assertStage(value, profile, intent, 'migrate')
    if (value.facts?.disposition !== 'UNCHANGED_VERIFIED' || value.facts?.manifestSha256 !== intent.migrationManifestSha256 || canonicalize(value.facts?.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)) fail('MIGRATION_RECEIPT_INVALID')
    // Legacy migration receipts remain readable for rollback, never executable.
  } else {
    if ((!historical && !allowForward) || value?.schemaVersion !== 'jenfu.dev012.migration-receipt.v1' || value.ownerApplicationId !== profile.application.id || value.sourceRevision !== intent.sourceRevision || value.manifestSha256 !== intent.migrationManifestSha256 || value.status !== 'PASS' || value.boundaryStatus !== 'PASS') fail('MIGRATION_RECEIPT_INVALID')
    if (allowForward) {
      const { receiptSha256, ...core } = value
      const producerContractRemediation = forwardPlan?.releaseMode === 'DEV014_PRODUCER_CONTRACT_REMEDIATION'
      const applicationRegistrationRemediation = forwardPlan?.releaseMode === 'DEV014_APPLICATION_REGISTRATION_REMEDIATION'
      const activationContractRemediation = forwardPlan?.releaseMode === 'DEV014_ACTIVATION_CONTRACT_REMEDIATION'
      const projectionContractRemediation = forwardPlan?.releaseMode === 'DEV014_PROJECTION_CONTRACT_REMEDIATION'
      const writerFenceRemediation = forwardPlan?.releaseMode === 'DEV057_WRITER_FENCE_REMEDIATION'
      const principalContractRemediation = forwardPlan?.releaseMode === 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION'
      const cutoverSourceRemediation = forwardPlan?.releaseMode === 'DEV057_CUTOVER_SOURCE_REMEDIATION'
      const principalGrantsV4Remediation = forwardPlan?.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION'
      const employeeNumberCommandReceiptV2Remediation = forwardPlan?.releaseMode === 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION'
      const principalGrantsV3Remediation = forwardPlan?.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION'
      const lifecycleV2Remediation = forwardPlan?.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION'
      const rolePolicyAppend = forwardPlan?.releaseMode === DEV058_RELEASE_MODE
      const fmsAuthorityAppend = forwardPlan?.releaseMode === DEV059_RELEASE_MODE
      const aiConnectionAppend = forwardPlan?.releaseMode === AI_CONNECTION_MODE
      const loginPerformanceAppend = forwardPlan?.releaseMode === LOGIN_PERFORMANCE_MODE
      const governanceReadAppend = forwardPlan?.releaseMode === GOVERNANCE_READ_MODE
      const effectiveAppend = forwardPlan?.releaseMode === EFFECTIVE_MODE
      const aiAccessAppend = forwardPlan?.releaseMode === AI_ACCESS_MODE
      const noticeAppend = aiAccessAppend || effectiveAppend || forwardPlan?.releaseMode === NOTICE_MODE
      const unifiedRootAppend = forwardPlan?.releaseMode === UNIFIED_ROOT_MODE
      const projetNameAppend = forwardPlan?.releaseMode === PROJET_NAME_MODE
      const erpExpenseAppend = forwardPlan?.releaseMode === ERP_EXPENSE_MODE
      const employeeDeadlineAppend = forwardPlan?.releaseMode === EMPLOYEE_DEADLINE_MODE
      const projetSigninAppend = forwardPlan?.releaseMode === PROJET_SIGNIN_MODE
      const centralEmployeeAppend = [CENTRAL_EMPLOYEE_MODE,UNIFIED_PDM_MODE].includes(forwardPlan?.releaseMode)
      const unifiedPdmAppend = forwardPlan?.releaseMode === UNIFIED_PDM_MODE
      if (unifiedPdmAppend && ![1, 2].includes(forwardPlan.pendingMigrationCount)) fail('MIGRATION_RECEIPT_INVALID')
      const centralEmployee088Replay = forwardPlan?.releaseMode === CENTRAL_EMPLOYEE_088_REPLAY_MODE
      const appAdminFullAppend = forwardPlan?.releaseMode === APP_ADMIN_FULL_MODE
      const employeeLinkAppend = forwardPlan?.releaseMode === EMPLOYEE_LINK_MODE
      const governanceUpdateAppend = forwardPlan?.releaseMode === GOVERNANCE_UPDATE_MODE
      const greaseAdminAppend = forwardPlan?.releaseMode === GREASE_ADMIN_MODE
      const canonicalWriteAppend = forwardPlan?.releaseMode === CANONICAL_WRITE_MODE
      const fullAccessAppend = forwardPlan?.releaseMode === FULL_ACCESS_MODE
      const greaseTrapAppend = forwardPlan?.releaseMode === GREASE_TRAP_MODE
      const adminScopeAppend = forwardPlan?.releaseMode === ADMIN_SCOPE_MODE
      const fmsProjectionAppend=forwardPlan?.releaseMode===FMS_PROJECTION_CURRENT_RELEASE_MODE
      const projedUsersAppend = forwardPlan?.releaseMode === DEV057_USERS_RELEASE_MODE
      const projedExternalAppend = forwardPlan?.releaseMode === DEV057_EXTERNAL_RELEASE_MODE
      const projedPrincipalAppend = forwardPlan?.releaseMode === DEV057_PROJED_RELEASE_MODE
      const fmsCatalogActivationAppend = forwardPlan?.releaseMode === DEV060_RELEASE_MODE
      const administrationAppend=forwardPlan?.releaseMode===DEV070_RELEASE_MODE
      const expectedLedgerCount = aiConnectionAppend ? AI_CONNECTION_ENTRY.order : loginPerformanceAppend ? LOGIN_PERFORMANCE_ENTRY.order : governanceReadAppend ? GOVERNANCE_READ_ENTRY.order : aiAccessAppend ? AI_ACCESS_ENTRIES.at(-1).order : effectiveAppend ? EFFECTIVE_ENTRY.order : noticeAppend ? RELEASE_NOTICE_ENTRY.order : unifiedRootAppend ? UNIFIED_ROOT_ENTRY.order : projetNameAppend ? PROJET_NAME_ENTRY.order : erpExpenseAppend ? ERP_EXPENSE_ENTRY.order : employeeDeadlineAppend ? EMPLOYEE_DEADLINE_ENTRY.order : projetSigninAppend ? PROJET_SIGNIN_ENTRY.order : centralEmployee088Replay ? 86 : centralEmployeeAppend ? (forwardPlan.releaseMode === UNIFIED_PDM_MODE ? 88 : 87) : appAdminFullAppend ? 85 : employeeLinkAppend ? 79 : governanceUpdateAppend ? 78 : greaseAdminAppend ? 76 : canonicalWriteAppend ? 75 : fullAccessAppend ? 74 : greaseTrapAppend ? 73 : adminScopeAppend ? 72 : fmsProjectionAppend ? 71 : projedUsersAppend ? DEV057_USERS_ENTRY_COUNT : projedExternalAppend ? DEV057_EXTERNAL_ENTRY_COUNT : projedPrincipalAppend ? DEV057_PROJED_MIGRATION_ENTRY_COUNT : administrationAppend?DEV070_MIGRATION_ENTRY_COUNT:fmsCatalogActivationAppend ? DEV060_MIGRATION_ENTRY_COUNT : fmsAuthorityAppend ? DEV059_MIGRATION_ENTRY_COUNT : rolePolicyAppend ? DEV058_MIGRATION_ENTRY_COUNT : lifecycleV2Remediation ? 31 : employeeNumberCommandReceiptV2Remediation ? 30 : principalGrantsV4Remediation ? 29 : principalGrantsV3Remediation ? 28 : cutoverSourceRemediation ? 27 : principalContractRemediation ? 26 : writerFenceRemediation ? 21 : projectionContractRemediation ? 20 : activationContractRemediation ? 19 : applicationRegistrationRemediation ? 17 : producerContractRemediation ? 16 : 15
      if (forwardPlan?.replayOnly === true && !((lifecycleV2Remediation && forwardPlan.pendingMigrationCount === 0)
        || (centralEmployee088Replay && forwardPlan.pendingMigrationCount === 1))) fail('MIGRATION_RECEIPT_INVALID')
      if (forwardPlan?.replayOnly === true && (value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev','jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if (aiConnectionAppend && forwardPlan.smokeRotationContinuation && (value.applied !== 0 || value.replayed !== AI_CONNECTION_ENTRY.order
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev','jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if(aiConnectionAppend && forwardPlan.pendingMigrationCount!==2) fail('MIGRATION_RECEIPT_INVALID')
      if (loginPerformanceAppend && forwardPlan.pendingMigrationCount !== LOGIN_PERFORMANCE_PENDING.length) fail('MIGRATION_RECEIPT_INVALID')
      if (governanceReadAppend && forwardPlan.pendingMigrationCount !== GOVERNANCE_READ_ENTRIES.length) fail('MIGRATION_RECEIPT_INVALID')
      if (noticeAppend && forwardPlan.pendingMigrationCount !== (aiAccessAppend ? AI_ACCESS_PENDING.length : 1)) fail('MIGRATION_RECEIPT_INVALID')
      if (unifiedRootAppend && forwardPlan.pendingMigrationCount !== UNIFIED_ROOT_ENTRIES.length) fail('MIGRATION_RECEIPT_INVALID')
      if (projetNameAppend && forwardPlan.pendingMigrationCount !== 1) fail('MIGRATION_RECEIPT_INVALID')
      if (erpExpenseAppend && forwardPlan.pendingMigrationCount !== 9) fail('MIGRATION_RECEIPT_INVALID')
      const maximumAppliedCount = aiConnectionAppend ? 2 : loginPerformanceAppend ? LOGIN_PERFORMANCE_PENDING.length : governanceReadAppend ? GOVERNANCE_READ_ENTRIES.length : aiAccessAppend ? AI_ACCESS_PENDING.length : noticeAppend ? 1 : unifiedRootAppend ? UNIFIED_ROOT_ENTRIES.length : projetNameAppend ? 1 : erpExpenseAppend ? forwardPlan.pendingMigrationCount : employeeDeadlineAppend || projetSigninAppend ? 1 : centralEmployee088Replay ? 0 : unifiedPdmAppend ? forwardPlan.pendingMigrationCount : centralEmployeeAppend ? 1 : appAdminFullAppend ? 6 : employeeLinkAppend ? 1 : governanceUpdateAppend ? 2 : ( greaseAdminAppend || canonicalWriteAppend || fullAccessAppend || greaseTrapAppend || adminScopeAppend || fmsProjectionAppend) ? 1 : projedUsersAppend ? 2 : projedExternalAppend ? 1 : projedPrincipalAppend ? DEV057_PROJED_MIGRATIONS.length : administrationAppend?forwardPlan.pendingMigrationCount:fmsCatalogActivationAppend ? 1 : fmsAuthorityAppend ? forwardPlan.pendingMigrationCount : rolePolicyAppend ? DEV058_MIGRATION_ENTRIES.length : lifecycleV2Remediation && forwardPlan?.replayOnly === true ? 0 : lifecycleV2Remediation || employeeNumberCommandReceiptV2Remediation || principalGrantsV4Remediation || principalGrantsV3Remediation || cutoverSourceRemediation ? 1 : principalContractRemediation ? 5 : producerContractRemediation || applicationRegistrationRemediation || activationContractRemediation || projectionContractRemediation || writerFenceRemediation ? 1 : 4
      if (centralEmployee088Replay && (forwardPlan.replayOnly !== true || value.applied !== 0 || value.replayed !== 86
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev','jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if (rolePolicyAppend && (forwardPlan.pendingMigrationCount !== DEV058_MIGRATION_ENTRIES.length
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev', 'jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if (fmsAuthorityAppend && (!Number.isInteger(forwardPlan.pendingMigrationCount) || forwardPlan.pendingMigrationCount < 1
        || forwardPlan.pendingMigrationCount > DEV059_MIGRATION_ENTRY_COUNT - 31
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev', 'jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if(administrationAppend&&(!Number.isInteger(forwardPlan.pendingMigrationCount)||forwardPlan.pendingMigrationCount<1||forwardPlan.pendingMigrationCount>DEV070_MIGRATION_ENTRY_COUNT-31||value.database!=='jenfu_prod'||value.ledger!=='orgmaster_core.schema_migrations'||!Array.isArray(value.crossDatabaseDenials)||canonicalize(value.crossDatabaseDenials.map(row=>row.database).sort())!==canonicalize(['jenfu_dev','jenfu_stg'])))fail('MIGRATION_RECEIPT_INVALID')
      if ((projedExternalAppend || projedUsersAppend) && ((!Number.isInteger(forwardPlan.pendingMigrationCount) || forwardPlan.pendingMigrationCount < 1 || forwardPlan.pendingMigrationCount > (projedUsersAppend ? 2 : 1)) || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations' || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev','jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if((governanceUpdateAppend || appAdminFullAppend)&&(forwardPlan.pendingMigrationCount!==(appAdminFullAppend?6:2)||value.database!=='jenfu_prod'||value.ledger!=='orgmaster_core.schema_migrations'||!Array.isArray(value.crossDatabaseDenials)||canonicalize(value.crossDatabaseDenials.map(row=>row.database).sort())!==canonicalize(['jenfu_dev','jenfu_stg'])))fail('MIGRATION_RECEIPT_INVALID')
      if((noticeAppend || loginPerformanceAppend || governanceReadAppend || unifiedRootAppend || projetNameAppend || erpExpenseAppend || employeeDeadlineAppend || projetSigninAppend || centralEmployeeAppend || employeeLinkAppend || greaseAdminAppend || canonicalWriteAppend || fullAccessAppend || greaseTrapAppend || adminScopeAppend || fmsProjectionAppend)&&((!unifiedRootAppend && !unifiedPdmAppend && !erpExpenseAppend && !governanceReadAppend && !loginPerformanceAppend && !aiAccessAppend && forwardPlan.pendingMigrationCount!==1)||value.database!=='jenfu_prod'||value.ledger!=='orgmaster_core.schema_migrations'||!Array.isArray(value.crossDatabaseDenials)||canonicalize(value.crossDatabaseDenials.map(row=>row.database).sort())!==canonicalize(['jenfu_dev','jenfu_stg'])))fail('MIGRATION_RECEIPT_INVALID')
      if (projedPrincipalAppend && (forwardPlan.pendingMigrationCount !== DEV057_PROJED_MIGRATIONS.length
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev', 'jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if (fmsCatalogActivationAppend && (forwardPlan.pendingMigrationCount !== 1
        || value.database !== 'jenfu_prod' || value.ledger !== 'orgmaster_core.schema_migrations'
        || !Array.isArray(value.crossDatabaseDenials) || canonicalize(value.crossDatabaseDenials.map(row => row.database).sort()) !== canonicalize(['jenfu_dev', 'jenfu_stg']))) fail('MIGRATION_RECEIPT_INVALID')
      if (aiAccessAppend && ![0, AI_ACCESS_PENDING.length].includes(value.applied)) fail('MIGRATION_RECEIPT_INVALID')
      const recoveryCountsValid = Number.isInteger(value.applied) && value.applied >= 0 && value.applied <= maximumAppliedCount && value.replayed === expectedLedgerCount - value.applied
      if (receiptSha256 !== sha256(canonicalize(core)) || value.baselineCount !== 10 || value.minimumLedgerCount !== 10 || value.ledgerCount !== expectedLedgerCount || !recoveryCountsValid || value.crossDatabaseDenials?.length !== 2 || value.crossDatabaseDenials.some((row) => !['jenfu_dev', 'jenfu_stg'].includes(row.database) || row.denied !== true)) fail('MIGRATION_RECEIPT_INVALID')
    }
  }
}

function assertDeployment(value, profile, intent, intentRef, intentSha256) {
  if (value?.schemaVersion !== profile.schemas.deploymentCapsule || value.ownerApplicationId !== profile.application.id || value.releaseIntentRef?.uri !== intentRef.uri || value.releaseIntentRef?.sha256 !== intentRef.sha256 || value.releaseIntentSha256 !== intentSha256 || value.sourceRevision !== intent.sourceRevision || value.deadlineAt !== intent.deadlineAt) fail('DEPLOYMENT_CAPSULE_JOIN_INVALID')
  if (!value.artifactDigest?.startsWith(`${profile.artifact.uri}@sha256:`) || !value.migrationRunnerDigest?.startsWith(`${profile.artifact.migrationRunnerUri}@sha256:`)) fail('DEPLOYMENT_ARTIFACT_INVALID')
  if (!H64.test(value.sourceObject?.sha256 ?? '') || !/^[1-9][0-9]*$/u.test(String(value.sourceObject?.generation ?? '')) || typeof value.sourceObject?.crc32c !== 'string') fail('DEPLOYMENT_SOURCE_INVALID')
  for (const name of ['migrationBundleRef', 'buildReceiptRef', 'provenanceReceiptRef', 'sbomReceiptRef', 'scanReceiptRef']) if (!value[name]?.uri || !H64.test(value[name]?.sha256 ?? '')) fail('DEPLOYMENT_EVIDENCE_REF_INVALID', name)
  if (value.appArtifactReuse != null) {
    if (!H40.test(value.artifactSourceRevision ?? '') || value.artifactSourceRevision === value.sourceRevision ||
        !H64.test(value.artifactSourceObject?.sha256 ?? '') || !/^[1-9][0-9]*$/u.test(String(value.artifactSourceObject?.generation ?? '')) ||
        typeof value.artifactSourceObject?.crc32c !== 'string' || value.appArtifactReuse.releaseSourceRevision !== value.sourceRevision ||
        value.appArtifactReuse.artifactSourceRevision !== value.artifactSourceRevision ||
        value.appArtifactReuse.artifactDigest !== value.artifactDigest) fail('DEPLOYMENT_ARTIFACT_REUSE_INVALID')
  } else if (value.artifactSourceRevision != null || value.artifactSourceObject != null) fail('DEPLOYMENT_ARTIFACT_REUSE_INVALID')
  return value
}

async function readDeployment(transport, paths, profile, intent, intentRef, intentSha256) {
  const result = await readNamedJson(transport, paths.deployment, profile)
  assertDeployment(result.value, profile, intent, intentRef, intentSha256)
  return result
}

async function readIntentAndPaths({ transport, profile, capsuleRef, capsuleSha256, validateIntent }) {
  const intentRef = { uri: capsuleRef, sha256: capsuleSha256 }
  const result = await transport.readJson(intentRef, profile.artifact.releaseBucket, ['receipts'])
  if (validateIntent) validateIntent(result.value, profile)
  const intent = assertIntentBase(result.value, profile, intentRef, capsuleSha256)
  return { intent, intentRef, intentReadback: result, paths: releasePaths(profile, intent, capsuleSha256) }
}

export function assertStaleControlSafeToSupersede({ current, profile, intent, ownerRun, service, activeRevision, now, candidate = null, nextState = null }) {
  const expected = ['schemaVersion', 'inputFingerprint', 'ownerApplicationId', 'service', 'controlBucket', 'releaseId', 'sourceRevision', 'sourceLockSha256', 'candidateRevision', 'previousRevision', 'ownerRunRef', 'leaseExpiresAt', 'deadlineAt', 'state', 'result', 'controlSha256'].sort()
  if (!current || JSON.stringify(Object.keys(current).sort()) !== JSON.stringify(expected)) fail('CONTROL_HEAD_INVALID')
  const { controlSha256, ...core } = current
  const runPrefix = `https://api.github.com/repos/${profile.application.repository}/actions/runs/`
  const runId = current.ownerRunRef?.startsWith(runPrefix) ? current.ownerRunRef.slice(runPrefix.length) : ''
  if (controlSha256 !== sha256(canonicalize(core)) || current.schemaVersion !== 'jenfu.dev012.owner-control-head.v1'
    || current.ownerApplicationId !== profile.application.id || current.service !== profile.target.serviceName
    || current.controlBucket !== profile.artifact.releaseBucket || !H64.test(current.inputFingerprint ?? '')
    || !H40.test(current.sourceRevision ?? '') || !H64.test(current.sourceLockSha256 ?? '')
    || !CONTROL_STATES.has(current.state) || !/^[1-9][0-9]*$/u.test(runId)
    || !Number.isFinite(Date.parse(current.leaseExpiresAt)) || !Number.isFinite(Date.parse(now))) fail('CONTROL_HEAD_INVALID')
  if (Date.parse(current.leaseExpiresAt) >= Date.parse(now)
    || ownerRun?.id !== runId || ownerRun.status !== 'completed' || !ownerRun.conclusion
    || ownerRun.event !== 'workflow_dispatch' || ownerRun.headSha !== current.sourceRevision
    || current.previousRevision !== principalOnlyRollbackRevision(intent) || activeRevision !== ownerServingBaseline(intent)) fail('CONTROL_HEAD_TAKEOVER_UNSAFE')
  const configuredTags = (service?.traffic ?? []).filter((row) => row?.tag)
  const observedTags = (service?.trafficStatuses ?? []).filter((row) => row?.tag)
  if (nextState === 'CANDIDATE_CREATED') {
    const matches = (row) => row.tag === candidate?.tag && row.revision === candidate?.candidateRevision && Number(row.percent ?? 0) === 0
    if (!candidate?.tag || !candidate?.candidateRevision || configuredTags.length !== 1 || observedTags.length !== 1
      || !configuredTags.every(matches) || !observedTags.every(matches)) fail('CONTROL_HEAD_TAKEOVER_UNSAFE')
  } else if (configuredTags.length !== 0 || observedTags.length !== 0) fail('CONTROL_HEAD_TAKEOVER_UNSAFE')
  return true
}

async function writeControl({ transport, paths, profile, intent, fingerprint, candidate, state, result = null, environment }) {
  const current = await optionalNamedJson(transport, paths.control, profile, ['control'])
  if (current && current.value.inputFingerprint !== fingerprint && current.value.state !== 'FINALIZED') {
    const [ownerRun, service] = await Promise.all([
      transport.readOwnerRun(profile, current.value.ownerRunRef),
      transport.getService(profile),
    ])
    transport.assertServiceSettled(service, 'CONTROL_HEAD_TAKEOVER_UNSAFE')
    assertStaleControlSafeToSupersede({ current: current.value, profile, intent, ownerRun, service, activeRevision: transport.effectiveRevision(service), now: transport.now(), candidate, nextState: state })
  }
  if (current?.value.inputFingerprint === fingerprint) {
    const transitions = {
      CANDIDATE_CREATED: ['ENTRYPOINT_CONFIGURED', 'FINALIZED'],
      ENTRYPOINT_CONFIGURED: ['CANDIDATE_VERIFIED', 'FINALIZED'],
      CANDIDATE_VERIFIED: ['GO', 'FINALIZED'],
      GO: ['ACTIVE', 'FINALIZED'],
      ACTIVE: ['CANONICAL_VERIFIED', 'FINALIZED'],
      CANONICAL_VERIFIED: ['FINALIZED'],
      ABORT_REQUESTED: ['FINALIZED'],
      FINALIZED: [],
    }
    if (current.value.state === state && current.value.result === result) return current
    if (!(transitions[current.value.state] ?? []).includes(state)) fail('CONTROL_HEAD_TRANSITION_DENIED', `${current.value.state}->${state}`)
  }
  const expires = new Date(Math.min(Date.parse(intent.deadlineAt), Date.now() + 120_000)).toISOString()
  const core = {
    schemaVersion: 'jenfu.dev012.owner-control-head.v1', inputFingerprint: fingerprint, ownerApplicationId: profile.application.id,
    service: profile.target.serviceName, controlBucket: profile.artifact.releaseBucket, releaseId: intent.releaseId,
    sourceRevision: intent.sourceRevision, sourceLockSha256: intent.sourceLockRef.sha256, candidateRevision: candidate?.candidateRevision ?? null,
    previousRevision: principalOnlyRollbackRevision(intent), ownerRunRef: `https://api.github.com/repos/${profile.application.repository}/actions/runs/${environment.GITHUB_RUN_ID}`,
    leaseExpiresAt: expires, deadlineAt: intent.deadlineAt, state, result,
  }
  const value = { ...core, controlSha256: sha256(canonicalize(core)) }
  return transport.putJson(paths.control, value, { bucket: profile.artifact.releaseBucket, prefix: 'control', ifGenerationMatch: current ? String(current.metadata.generation) : '0' })
}

async function writeBuildCheckpoint(transport, uri, profile, value) {
  const existing = await optionalNamedJson(transport, uri, profile)
  if (!existing) return transport.putJson(uri, value, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  // Preserve original provenance/observation times after a partial receipt write.
  for (const key of ['schemaVersion', 'ownerApplicationId', 'sourceRevision', 'artifactDigest', 'sourceObject', 'buildInputSha256', 'cloudBuild', 'resourceUrl']) {
    if (canonicalize(existing.value[key] ?? null) !== canonicalize(value[key] ?? null)) fail('BUILD_EVIDENCE_CHECKPOINT_MISMATCH', key)
  }
  if (existing.value.status !== 'PASS') fail('BUILD_EVIDENCE_CHECKPOINT_MISMATCH', 'status')
  for (const key of ['occurrenceNames', 'buildOccurrenceNames', 'discoveryOccurrenceNames']) {
    if (Array.isArray(value[key]) && (!Array.isArray(existing.value[key]) || existing.value[key].length === 0 || !existing.value[key].every(name => value[key].includes(name)))) fail('BUILD_EVIDENCE_CHECKPOINT_MISMATCH', key)
  }
  return existing
}

function publicBuildReceipt(build) {
  return { name: build.name, id: build.id, projectId: build.projectId, status: build.status, serviceAccount: build.serviceAccount, createTime: build.createTime, startTime: build.startTime, finishTime: build.finishTime, sourceProvenance: build.sourceProvenance, results: build.results, options: build.options }
}

// Read-only normal-CLI continuation admission. It never executes a stage,
// publishes a receipt, extends expiry, or acquires a runtime control lease.
export async function verifyMigrationOnlyContinuation({ capsuleRef, capsuleSha256, profile, transport,
  validateIntent, sourceRevision, expectedSourceSha256, expectedManifestSha256, buildMigrationBundle, baselineIntentRef, previousRevision }) {
  if (profile.application.id !== 'orgmaster' || !H40.test(sourceRevision ?? '') ||
      !H64.test(expectedSourceSha256 ?? '') || (typeof buildMigrationBundle !== 'function' && !H64.test(expectedManifestSha256 ?? ''))) fail('MIGRATION_CONTINUATION_INPUT_INVALID')
  const { intent, intentRef, paths } = await readIntentAndPaths({ transport, profile, capsuleRef, capsuleSha256, validateIntent })
  if (intent.sourceRevision !== sourceRevision || intent.sourceSha256 !== expectedSourceSha256 ||
      (expectedManifestSha256 != null && intent.migrationManifestSha256 !== expectedManifestSha256) ||
      canonicalize(intent.baselineIntentRef) !== canonicalize(baselineIntentRef) || intent.previousRevision !== previousRevision ||
      !Number.isFinite(Date.parse(intent.deadlineAt)) || Date.parse(intent.deadlineAt) <= Date.parse(transport.now())) fail('MIGRATION_CONTINUATION_SOURCE_OR_BASELINE_MISMATCH')
  if (await optionalNamedJson(transport, paths.candidate, profile) ||
      await optionalNamedJson(transport, paths.terminal, profile)) fail('MIGRATION_CONTINUATION_ALREADY_STARTED')
  const prepare = await readStage(transport, paths, profile, intent, 'prepare')
  const build = await readStage(transport, paths, profile, intent, 'build')
  const deployment = await readDeployment(transport, paths, profile, intent, intentRef, capsuleSha256)
  const migration = await readNamedJson(transport, paths.migrate, profile)
  const names = { sourceLock: 'sourceLockRef', authorization: 'authorizationPolicyRef', readiness: 'readinessReceiptRef',
    foundation: 'foundationReceiptRef', infra: 'infraReceiptRef', runtimeConfig: 'runtimeConfigRef' }
  const expectedRefs = Object.fromEntries(Object.entries(names).map(([name, field]) => [name, intent[field]]))
  if (prepare.value.releaseId !== intent.releaseId || build.value.releaseId !== intent.releaseId ||
      prepare.value.previousReceiptRef !== null || canonicalize(prepare.value.facts.prerequisiteRefs) !== canonicalize(expectedRefs) ||
      canonicalize(build.value.previousReceiptRef) !== canonicalize(prepare.ref) ||
      canonicalize(deployment.value.buildReceiptRef) !== canonicalize(build.ref)) fail('MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID')
  for (const field of ['artifactDigest', 'sourceObject', 'migrationBundleRef', 'provenanceReceiptRef', 'sbomReceiptRef', 'scanReceiptRef']) {
    if (canonicalize(build.value.facts[field]) !== canonicalize(deployment.value[field])) fail('MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID', field)
  }
  const values = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([name, field]) =>
    [name, (await transport.readJson(intent[field], profile.artifact.releaseBucket, ['receipts'])).value])))
  const derived = assertPreparePrerequisites({ intent, profile, values })
  if ([AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(derived.controlledEnvironmentAuthority.releaseMode)
    && (prepare.value.facts.routine?.releaseMode !== derived.controlledEnvironmentAuthority.releaseMode
      || prepare.value.facts.routine?.controlledTransition?.releaseMode !== derived.controlledEnvironmentAuthority.releaseMode)) fail('MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID')
  if (typeof buildMigrationBundle === 'function') {
    // Resume selection comes from the immutable authorization/readiness, never
    // from a new CLI flag or the latest profile's entry count.
    const rebuilt = await buildMigrationBundle(sourceRevision, {
      releaseMode: derived.controlledEnvironmentAuthority.releaseMode,
      executionMode: 'full_release',
      expectedManifestSha256: intent.migrationManifestSha256,
    })
    if (rebuilt.bundle?.manifestSha256 !== intent.migrationManifestSha256
      || sha256(rebuilt.bytes) !== rebuilt.bundleSha256
      || deployment.value.migrationBundleRef.sha256 !== rebuilt.bundleSha256) fail('MIGRATION_CONTINUATION_SOURCE_OR_BASELINE_MISMATCH')
  }
  if (prepare.value.facts.migrationRunnerDigest !== deployment.value.migrationRunnerDigest ||
      canonicalize(prepare.value.facts.routine?.baselineIntentRef) !== canonicalize(intent.baselineIntentRef) ||
      !['FORWARD_APPLY', 'UNCHANGED_VERIFIED'].includes(prepare.value.facts.routine?.migrationDisposition)) fail('MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID')
  for (const field of ['migrationBundleRef', 'provenanceReceiptRef', 'sbomReceiptRef', 'scanReceiptRef']) {
    await transport.readJson(deployment.value[field], profile.artifact.releaseBucket, ['source', 'receipts'])
  }
  assertMigrationReceipt(migration.value, profile, intent, {
    allowForward: prepare.value.facts.routine.migrationDisposition === 'FORWARD_APPLY', forwardPlan: prepare.value.facts.routine,
  })
  if (migration.value.schemaVersion === 'jenfu.dev012.stage-receipt.v1' &&
      (migration.value.releaseId !== intent.releaseId || canonicalize(migration.value.previousReceiptRef) !== canonicalize(prepare.ref))) fail('MIGRATION_CONTINUATION_RECEIPT_JOIN_INVALID')
  return { status: 'MIGRATION_APPLIED_CONTINUATION_READY', applicationReleased: false, sourceRevision,
    releaseId: intent.releaseId, releaseCapsuleRef: `${intentRef.uri}#sha256=${intentRef.sha256}`,
    migrationReceiptRef: migration.ref, deploymentCapsuleRef: deployment.ref, artifactDigest: deployment.value.artifactDigest }
}

export async function executeOwnerStage({ stage, capsuleRef, capsuleSha256, profile, profileSha256 = profile?.contractSha256, transport, environment = process.env, validateIntent, createSourceIdentity, createSourceArchive, buildMigrationBundle, verifyRoutineRelease, verifyToolJobReadback, reuseAppArtifact }) {
  if (!STAGES.has(stage)) fail('STAGE_DENIED')
  assertOwnerExecutionMode(profile, environment, stage)
  const { intent, intentRef, paths } = await readIntentAndPaths({ transport, profile, capsuleRef, capsuleSha256, validateIntent })
  const fingerprint = sha256(canonicalize({ ownerApplicationId: profile.application.id, releaseId: intent.releaseId, sourceRevision: intent.sourceRevision, releaseIntentSha256: capsuleSha256 }))
  let operationDeadlineAt = intent.deadlineAt
  if (environment.OWNER_RECOVERY_DEADLINE_AT != null) {
    const bounded = Date.parse(environment.OWNER_RECOVERY_DEADLINE_AT)
    if (stage !== 'rollback' || !Number.isFinite(bounded) || bounded <= Date.now() || bounded > Date.now() + 20 * 60 * 1000) fail('RECOVERY_OPERATION_DEADLINE_INVALID')
    operationDeadlineAt = new Date(bounded).toISOString()
  }

  if (stage !== 'rollback') {
    assertProtectedGitHubContext(profile, intent, environment)
    if (!intent.baselineIntentRef) fail('RELEASE_BASELINE_REQUIRED')
  }

  if (stage === 'prepare') {
    const existing = await optionalNamedJson(transport, paths.prepare, profile)
    if (existing) {
      assertStage(existing.value, profile, intent, 'prepare')
      const infra = (await transport.readJson(intent.infraReceiptRef, profile.artifact.releaseBucket, ['receipts'])).value
      if (infra.schemaVersion !== 'jenfu.dev012.app-infra-reuse-receipt.v1' && infra.mutationProfile !== 'APP_INFRA_REUSE') return existing
    }
    const names = { sourceLock: 'sourceLockRef', authorization: 'authorizationPolicyRef', readiness: 'readinessReceiptRef', foundation: 'foundationReceiptRef', infra: 'infraReceiptRef', runtimeConfig: 'runtimeConfigRef' }
    const entries = await Promise.all(Object.entries(names).map(async ([name, field]) => [name, (await transport.readJson(intent[field], profile.artifact.releaseBucket, ['receipts'])).value]))
    const values = Object.fromEntries(entries)
    const derived = assertPreparePrerequisites({ intent, profile, values })
    const service = await transport.getService(profile)
    transport.assertServiceSettled(service, 'PREPARE_BASELINE_MISMATCH')
    const maintenance=await verifyDbFreeMaintenance({intent,profile,transport,service,allowOriginal:true,
      requireSourceLock:derived.controlledEnvironmentAuthority.releaseMode===LOGIN_PERFORMANCE_MODE,
      verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
    if (!maintenance && transport.effectiveRevision(service) !== intent.previousRevision) fail('PREPARE_BASELINE_MISMATCH')
    const recovery = assertPrincipalOnlyRecoveryBinding(intent, profile.artifact.releaseBucket)
    if (recovery) {
      const [proof, revision] = await Promise.all([
        transport.readJson(recovery.receiptRef, profile.artifact.releaseBucket, ['receipts']),
        transport.getRevision(profile, recovery.revision),
      ])
      assertPrincipalOnlyRecoveryReadback({ intent, profile, proof: proof.value, service, revision })
      if (service.scaling?.scalingMode !== 'MANUAL' || ![0, '0'].includes(service.scaling?.manualInstanceCount)) fail('PRINCIPAL_ONLY_QUIESCENCE_LOST')
    }
    if (!verifyRoutineRelease) fail('ROUTINE_VERIFIER_REQUIRED')
    const routine = await verifyRoutineRelease({ intent, values, service })
    if (routine.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION') assertDev014PrincipalLifecycleContainment(intent, profile, service)
    if (derived.controlledEnvironmentAuthority.releaseMode === 'ROUTINE_CONTROLLED_ENVIRONMENT_CARRY_FORWARD' && routine.releaseMode !== 'ROUTINE_UNCHANGED_RUNTIME') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV058_RELEASE_MODE && routine.releaseMode !== DEV058_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV059_RELEASE_MODE && routine.releaseMode !== DEV059_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if(derived.controlledEnvironmentAuthority.releaseMode===DEV070_RELEASE_MODE&&routine.releaseMode!==DEV070_RELEASE_MODE)fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV060_RELEASE_MODE && routine.releaseMode !== DEV060_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if([AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE,CENTRAL_EMPLOYEE_MODE,APP_ADMIN_FULL_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,GREASE_ADMIN_MODE,CANONICAL_WRITE_MODE,FULL_ACCESS_MODE,GREASE_TRAP_MODE,ADMIN_SCOPE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE].includes(derived.controlledEnvironmentAuthority.releaseMode)&&routine.releaseMode!==derived.controlledEnvironmentAuthority.releaseMode)fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV057_USERS_RELEASE_MODE && routine.releaseMode !== DEV057_USERS_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV057_EXTERNAL_RELEASE_MODE && routine.releaseMode !== DEV057_EXTERNAL_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === DEV057_PROJED_RELEASE_MODE && routine.releaseMode !== DEV057_PROJED_RELEASE_MODE) fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV014_LOGIN_FIXTURE_CORRECTION' && routine.releaseMode !== 'DEV014_LOGIN_FIXTURE_CORRECTION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_WRITER_FENCE_REMEDIATION' && routine.releaseMode !== 'DEV057_WRITER_FENCE_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION' && routine.releaseMode !== 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_CUTOVER_SOURCE_REMEDIATION' && routine.releaseMode !== 'DEV057_CUTOVER_SOURCE_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION' && routine.releaseMode !== 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION' && routine.releaseMode !== 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION' && routine.releaseMode !== 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION' && routine.releaseMode !== 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (derived.controlledEnvironmentAuthority.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_ENABLEMENT' && routine.releaseMode !== 'DEV014_PRINCIPAL_LIFECYCLE_ENABLEMENT') fail('CONTROLLED_ENVIRONMENT_BASELINE_MISMATCH')
    if (existing) {
      if (canonicalize(existing.value.facts.prerequisiteRefs) !== canonicalize(Object.fromEntries(Object.entries(names).map(([name, field]) => [name, intent[field]])))) fail('PREPARE_PREREQUISITE_INVALID')
      return existing
    }
    return writeStage(transport, paths, profile, intent, 'prepare', null, { prerequisiteRefs: Object.fromEntries(Object.entries(names).map(([name, field]) => [name, intent[field]])), previousRevision: intent.previousRevision, ...(recovery ? { principalOnlyRecovery: recovery } : {}), ...(maintenance?{dbFreeMaintenance:maintenance}:{}), runtimeServiceAccount: derived.runtimeConfig.runtimeServiceAccount, migrationRunnerDigest: derived.migrationRunnerDigest, routine, entrypointBaseline: transport.entrypointSnapshot(service), remainingHumanAction: 0 })
  }

  if (stage === 'build') {
    const prepare = await readStage(transport, paths, profile, intent, 'prepare')
    const existing = await optionalNamedJson(transport, paths.deployment, profile)
    if (existing) {
      assertDeployment(existing.value, profile, intent, intentRef, capsuleSha256)
      await readStage(transport, paths, profile, intent, 'build')
      return existing
    }
    const sourceIdentityBytes = await createSourceIdentity(intent.sourceRevision)
    if (!Buffer.isBuffer(sourceIdentityBytes) || sha256(sourceIdentityBytes) !== intent.sourceSha256) fail('SOURCE_IDENTITY_HASH_MISMATCH')
    const sourceBytes = await createSourceArchive(intent.sourceRevision)
    if (!Buffer.isBuffer(sourceBytes) || sourceBytes.length === 0) fail('SOURCE_ARCHIVE_FAILED')
    const sourceArchive = gzipSync(sourceBytes, { level: 9 })
    const sourceUri = `gs://${profile.artifact.releaseBucket}/source/archives/${sha256(sourceArchive)}/source.tar.gz`
    const migration = await buildMigrationBundle(intent.sourceRevision, {
      releaseMode: prepare.value.facts.routine?.releaseMode ?? null,
      executionMode: environment.OWNER_EXECUTION_MODE ?? 'full_release',
      expectedManifestSha256: intent.migrationManifestSha256,
    })
    if (migration.bundle?.manifestSha256 !== intent.migrationManifestSha256 || sha256(migration.bytes) !== migration.bundleSha256) fail('MIGRATION_MANIFEST_MISMATCH')
    const source = await transport.putBytes(sourceUri, sourceArchive, { bucket: profile.artifact.releaseBucket, prefix: 'source', contentType: 'application/gzip' })
    const bundleUri = `gs://${profile.artifact.releaseBucket}/${profile.artifact.migrationBundlePrefix}/${intent.sourceRevision}/${migration.bundle.manifestSha256}.json`
    const bundle = await transport.putBytes(bundleUri, migration.bytes, { bucket: profile.artifact.releaseBucket, prefix: profile.artifact.migrationBundlePrefix, contentType: 'application/json' })
    const appArtifactReuse = prepare.value.facts.routine?.appArtifactReuse ?? null
    if (appArtifactReuse && typeof reuseAppArtifact !== 'function') fail('APP_ARTIFACT_REUSE_EXECUTOR_MISSING')
    const build = appArtifactReuse
      ? await reuseAppArtifact({ profile, transport, intent, association: appArtifactReuse })
      : await transport.createBuild({ profile, intent, sourceObject: source, deadlineAt: intent.deadlineAt })
    const artifactSourceRevision = build.artifactSourceRevision ?? intent.sourceRevision
    const artifact = await transport.readArtifactImage(profile, build.artifactDigest)
    const analysis = await transport.waitArtifactEvidence({ profile, sourceRevision: artifactSourceRevision, artifactDigest: build.artifactDigest, deadlineAt: intent.deadlineAt, requireActiveAnalysis: build.reused === true })
    const artifactReuseFields = appArtifactReuse ? { artifactSourceRevision, artifactSourceObject: build.artifactSourceObject, appArtifactReuse } : {}
    const provenance = await writeBuildCheckpoint(transport, paths.provenance, profile, { schemaVersion: 'jenfu.dev012.build-provenance-receipt.v1', ownerApplicationId: profile.application.id, sourceRevision: intent.sourceRevision, sourceObject: { ...source.ref, generation: String(source.metadata.generation), crc32c: source.metadata.crc32c }, artifactDigest: build.artifactDigest, cloudBuild: publicBuildReceipt(build.build), artifactRegistry: artifact, ...(build.buildInputSha256 ? { buildInputSha256: build.buildInputSha256, buildDisposition: build.disposition, sourceArchiveSha256: build.sourceArchiveSha256, artifactSourceRevision } : {}), ...artifactReuseFields, status: 'PASS' })
    const sbom = await writeBuildCheckpoint(transport, paths.sbom, profile, { schemaVersion: 'jenfu.dev012.sbom-receipt.v1', ownerApplicationId: profile.application.id, sourceRevision: intent.sourceRevision, artifactSourceRevision, artifactDigest: build.artifactDigest, ...analysis.sbomExport, occurrenceNames: analysis.sbomOccurrenceNames, status: 'PASS' })
    const scan = await writeBuildCheckpoint(transport, paths.scan, profile, { schemaVersion: 'jenfu.dev012.scan-receipt.v1', ownerApplicationId: profile.application.id, sourceRevision: intent.sourceRevision, artifactSourceRevision, artifactDigest: build.artifactDigest, buildOccurrenceNames: analysis.buildOccurrenceNames, discoveryOccurrenceNames: analysis.discoveryOccurrenceNames, vulnerabilityCount: analysis.vulnerabilityCount, blockingVulnerabilityCount: analysis.blockingVulnerabilityCount, ...(analysis.rawHighOrCriticalVulnerabilityCount !== undefined ? { rawHighOrCriticalVulnerabilityCount: analysis.rawHighOrCriticalVulnerabilityCount, notAffectedAssessments: analysis.notAffectedAssessments } : {}), maximumAllowedSeverity: profile.build.maximumAllowedSeverity, observedAt: analysis.observedAt, status: 'PASS' })
    const priorBuildStage = await optionalNamedJson(transport, paths.build, profile)
    if (priorBuildStage) {
      assertStage(priorBuildStage.value, profile, intent, 'build')
      const expected = { artifactDigest: build.artifactDigest, ...(build.buildInputSha256 ? { buildInputSha256: build.buildInputSha256 } : {}), ...artifactReuseFields, sourceObject: { ...source.ref, generation: String(source.metadata.generation), crc32c: source.metadata.crc32c }, migrationBundleRef: bundle.ref, provenanceReceiptRef: provenance.ref, sbomReceiptRef: sbom.ref, scanReceiptRef: scan.ref }
      if (canonicalize(priorBuildStage.value.previousReceiptRef) !== canonicalize(prepare.ref)) fail('BUILD_STAGE_CHECKPOINT_MISMATCH')
      for (const [key, value] of Object.entries(expected)) if (canonicalize(priorBuildStage.value.facts[key]) !== canonicalize(value)) fail('BUILD_STAGE_CHECKPOINT_MISMATCH', key)
    }
    const buildStage = priorBuildStage ?? await writeStage(transport, paths, profile, intent, 'build', prepare.ref, { artifactDigest: build.artifactDigest, ...(build.buildInputSha256 ? { buildInputSha256: build.buildInputSha256, buildDisposition: build.disposition } : {}), ...artifactReuseFields, sourceObject: { ...source.ref, generation: String(source.metadata.generation), crc32c: source.metadata.crc32c }, migrationBundleRef: bundle.ref, provenanceReceiptRef: provenance.ref, sbomReceiptRef: sbom.ref, scanReceiptRef: scan.ref })
    const deployment = { schemaVersion: profile.schemas.deploymentCapsule, ownerApplicationId: profile.application.id, releaseIntentRef: intentRef, releaseIntentSha256: capsuleSha256, sourceRevision: intent.sourceRevision, sourceObject: { ...source.ref, generation: String(source.metadata.generation), crc32c: source.metadata.crc32c }, artifactDigest: build.artifactDigest, ...artifactReuseFields, migrationBundleRef: bundle.ref, migrationRunnerDigest: prepare.value.facts.migrationRunnerDigest, buildReceiptRef: buildStage.ref, provenanceReceiptRef: provenance.ref, sbomReceiptRef: sbom.ref, scanReceiptRef: scan.ref, deadlineAt: intent.deadlineAt }
    assertDeployment(deployment, profile, intent, intentRef, capsuleSha256)
    return transport.putJson(paths.deployment, deployment, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  }

  if (stage === 'migrate') {
    const deployment = await readDeployment(transport, paths, profile, intent, intentRef, capsuleSha256)
    const existing = await optionalNamedJson(transport, paths.migrate, profile)
    const prepare = await readStage(transport, paths, profile, intent, 'prepare')
    if (!prepare.value.facts.routine?.baselineMigrationRef || canonicalize(prepare.value.facts.routine.baselineIntentRef) !== canonicalize(intent.baselineIntentRef)) fail('ROUTINE_VERIFICATION_MISSING')
    const allowForward = prepare.value.facts.routine.migrationDisposition === 'FORWARD_APPLY'
    if (!allowForward && prepare.value.facts.routine.migrationDisposition !== 'UNCHANGED_VERIFIED') fail('ROUTINE_MIGRATION_DISPOSITION_INVALID')
    const infra = (await transport.readJson(intent.infraReceiptRef, profile.artifact.releaseBucket, ['receipts'])).value
    let toolImageLiveReadback = null
    const routine = prepare.value.facts.routine
    if (infra.smokeRotation && [UNIFIED_ROOT_MODE, PROJET_NAME_MODE, AI_CONNECTION_MODE].includes(routine.releaseMode)) {
      await verifyPredecessorJob({ profile, transport, intent, infra, routine, verifyToolJobReadback }, routine.releaseMode)
    }
    if (infra.toolRotation) {
      const controlledToolMigrationAppend = [AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE, DEV058_RELEASE_MODE, DEV059_RELEASE_MODE, DEV060_RELEASE_MODE,DEV070_RELEASE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(prepare.value.facts.routine.releaseMode)
        && prepare.value.facts.routine.controlledTransition?.releaseMode === prepare.value.facts.routine.releaseMode
      if ((allowForward && !controlledToolMigrationAppend) || !prepare.value.facts.routine.toolImageRotation || !verifyToolJobReadback
        || prepare.value.facts.routine.toolImageRotation.migrationRunnerDigest !== infra.migrationRunnerDigest) fail('TOOL_JOB_READBACK_REQUIRED')
      toolImageLiveReadback = await verifyToolJobReadback(infra)
      if (toolImageLiveReadback?.migrationRunnerDigest !== infra.migrationRunnerDigest) fail('TOOL_JOB_READBACK_REQUIRED')
    }
    if (prepare.value.facts.routine.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION') {
      const service = await transport.getService(profile)
      const recovery = assertDev014PrincipalLifecycleContainment(intent, profile, service)
      const [proof, revision] = await Promise.all([
        transport.readJson(recovery.receiptRef, profile.artifact.releaseBucket, ['receipts']),
        transport.getRevision(profile, recovery.revision),
      ])
      assertPrincipalOnlyRecoveryReadback({ intent, profile, proof: proof.value, service, revision })
    }
    let receipt = existing
    if (allowForward) {
      if (!receipt) {
        await transport.runMigrationJob({ profile, deployment: deployment.value, outputUri: paths.migrate, deadlineAt: intent.deadlineAt,
          migrationMode: [AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,DEV060_RELEASE_MODE,DEV070_RELEASE_MODE,DEV057_PROJED_RELEASE_MODE,DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(prepare.value.facts.routine.releaseMode)?prepare.value.facts.routine.releaseMode:null })
        receipt = await readNamedJson(transport, paths.migrate, profile)
      }
    } else receipt ??= await writeStage(transport, paths, profile, intent, 'migrate', prepare.ref, { ...prepare.value.facts.routine, ...(toolImageLiveReadback ? { toolImageLiveReadback } : {}), disposition: 'UNCHANGED_VERIFIED', manifestSha256: intent.migrationManifestSha256, migrationsExecuted: 0, dataImportsExecuted: 0 })
    assertMigrationReceipt(receipt.value, profile, intent, { allowForward, forwardPlan: prepare.value.facts.routine })
    return receipt
  }

  if (stage === 'candidate') {
    const deployment = await readDeployment(transport, paths, profile, intent, intentRef, capsuleSha256)
    const migration = await readNamedJson(transport, paths.migrate, profile)
    const prepare = await readStage(transport, paths, profile, intent, 'prepare')
    assertAppendMaintenanceAuthority(intent,profile,prepare.value.facts.routine?.releaseMode)
    assertMigrationReceipt(migration.value, profile, intent, { allowForward: prepare.value.facts.routine?.migrationDisposition === 'FORWARD_APPLY', forwardPlan: prepare.value.facts.routine })
    const runtimeReceipt = await transport.readJson(intent.runtimeConfigRef, profile.artifact.releaseBucket, ['receipts'])
    const runtimeConfig = runtimeReceipt.value.runtimeConfig ?? runtimeReceipt.value
    await verifyDbFreeMaintenance({intent,profile,transport,service:await transport.getService(profile),
      requireSourceLock:prepare.value.facts.routine?.releaseMode===LOGIN_PERFORMANCE_MODE,
      verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
    const candidate = await transport.createCandidate({ profile, artifactDigest: deployment.value.artifactDigest, runtimeConfig, fingerprint, deadlineAt: intent.deadlineAt, principalOnly: Boolean(intent.principalOnlyRecovery) })
    if (candidate.previousRevision !== ownerServingBaseline(intent)) fail('CANDIDATE_BASELINE_MISMATCH')
    const result = await writeStage(transport, paths, profile, intent, 'candidate', migration.ref, { deploymentCapsuleRef: deployment.ref, migrationReceiptRef: migration.ref, ...candidate })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate, state: 'CANDIDATE_CREATED', environment })
    return result
  }

  if (stage === 'entrypoint') {
    if (!H64.test(profileSha256 ?? '')) fail('OWNER_PROFILE_SHA256_INVALID')
    const candidate = await readStage(transport, paths, profile, intent, 'candidate')
    await verifyDbFreeMaintenance({intent,profile,transport,service:await transport.getService(profile),candidate:candidate.value.facts,verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
    const entrypoint = await transport.configureEntrypoint({ profile, candidate: candidate.value.facts, previousRevision: ownerServingBaseline(intent), deadlineAt: intent.deadlineAt })
    const result = await writeStage(transport, paths, profile, intent, 'entrypoint', candidate.ref, { profileSha256, canonicalOrigin: profile.target.canonicalOrigin, ...entrypoint })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate.value.facts, state: 'ENTRYPOINT_CONFIGURED', environment })
    return result
  }

  if (stage === 'verify') {
    const candidate = await readStage(transport, paths, profile, intent, 'candidate')
    const entrypoint = await readStage(transport, paths, profile, intent, 'entrypoint')
    if (entrypoint.value.previousReceiptRef?.uri !== candidate.ref.uri || entrypoint.value.previousReceiptRef?.sha256 !== candidate.ref.sha256 || entrypoint.value.facts.profileSha256 !== profileSha256) fail('ENTRYPOINT_RECEIPT_JOIN_INVALID')
    const service = await transport.getService(profile)
    transport.assertCanonicalEntrypoint(profile, service)
    if (intent.principalOnlyRecovery && (service.scaling?.scalingMode !== 'MANUAL' || ![0, '0'].includes(service.scaling?.manualInstanceCount))) fail('PRINCIPAL_ONLY_QUIESCENCE_LOST')
    await verifyDbFreeMaintenance({intent,profile,transport,service,candidate:candidate.value.facts,verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
    const tag = service.trafficStatuses?.find((row) => row.tag === candidate.value.facts.tag)
    if (tag?.revision !== candidate.value.facts.candidateRevision || Number(tag.percent ?? 0) !== 0 || !candidateTagUriMatches(service, candidate.value.facts, tag.uri) || transport.effectiveRevision(service) !== ownerServingBaseline(intent)) fail('CANDIDATE_TAG_READBACK_MISMATCH')
    const revision = await transport.getRevision(profile, candidate.value.facts.candidateRevision)
    const runtimeReceipt = await transport.readJson(intent.runtimeConfigRef, profile.artifact.releaseBucket, ['receipts'])
    const runtimeConfig = runtimeReceipt.value.runtimeConfig ?? runtimeReceipt.value
    transport.assertRevisionReady(profile, revision, candidate.value.facts.artifactDigest, candidate.value.facts.cloudSqlProxyResolvedImage, { runtimeConfig, origin: candidate.value.facts.tagUri })
    const smoke = await transport.runInternalCandidateSmoke({ profile, origin: candidate.value.facts.tagUri, candidateTag: candidate.value.facts.tag, candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, deadlineAt: intent.deadlineAt, environment })
    const result = await writeStage(transport, paths, profile, intent, 'verify', entrypoint.ref, { candidateReceiptRef: candidate.ref, entrypointReceiptRef: entrypoint.ref, candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, tagUri: candidate.value.facts.tagUri, providerTagUri: tag.uri, smoke, sideEffects: profile.sideEffects })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate.value.facts, state: 'CANDIDATE_VERIFIED', environment })
    return result
  }

  if (stage === 'decision') {
    const verify = await readStage(transport, paths, profile, intent, 'verify')
    if (verify.value.facts.smoke?.status !== 'PASS' || Object.values(profile.sideEffects).some((value) => !String(value).startsWith('DISABLED'))) fail('MACHINE_DECISION_NO_GO')
    const result = await writeStage(transport, paths, profile, intent, 'decision', verify.ref, { decision: 'GO', candidateRevision: verify.value.facts.candidateRevision, artifactDigest: verify.value.facts.artifactDigest, verifyReceiptRef: verify.ref, remainingHumanAction: 0 })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: verify.value.facts, state: 'GO', environment })
    return result
  }

  if (stage === 'activate') {
    const decision = await readStage(transport, paths, profile, intent, 'decision')
    if (decision.value.facts.decision !== 'GO') fail('MACHINE_DECISION_NO_GO')
    const candidate = await readStage(transport, paths, profile, intent, 'candidate')
    await verifyDbFreeMaintenance({intent,profile,transport,service:await transport.getService(profile),candidate:candidate.value.facts,verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
    const service = intent.principalOnlyRecovery
      ? await transport.activatePrincipalOnly({ profile, oldRevision: intent.previousRevision,
        recovery: intent.principalOnlyRecovery, candidateRevision: candidate.value.facts.candidateRevision,
        candidateTag: candidate.value.facts.tag, deadlineAt: intent.deadlineAt })
      : await transport.setTraffic({ profile, revision: candidate.value.facts.candidateRevision, candidateTag: candidate.value.facts.tag, deadlineAt: intent.deadlineAt })
    transport.assertCanonicalEntrypoint(profile, service)
    const result = await writeStage(transport, paths, profile, intent, 'activate', decision.ref, { decisionReceiptRef: decision.ref, candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, effectiveRevision: transport.effectiveRevision(service), serviceEtag: service.etag, canonicalOrigin: profile.target.canonicalOrigin, ingress: service.ingress, defaultUriDisabled: service.defaultUriDisabled === true, invokerIamDisabled: service.invokerIamDisabled === true })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate.value.facts, state: 'ACTIVE', environment })
    return result
  }

  if (stage === 'canonical') {
    const activate = await readStage(transport, paths, profile, intent, 'activate')
    const candidate = await readStage(transport, paths, profile, intent, 'candidate')
    const service = await transport.getService(profile)
    if (transport.effectiveRevision(service) !== candidate.value.facts.candidateRevision) fail('CANONICAL_REVISION_MISMATCH')
    transport.assertCanonicalEntrypoint(profile, service)
    const revision = await transport.getRevision(profile, candidate.value.facts.candidateRevision)
    const runtimeReceipt = await transport.readJson(intent.runtimeConfigRef, profile.artifact.releaseBucket, ['receipts'])
    const runtimeConfig = runtimeReceipt.value.runtimeConfig ?? runtimeReceipt.value
    try { transport.assertRevisionReady(profile, revision, candidate.value.facts.artifactDigest, candidate.value.facts.cloudSqlProxyResolvedImage, { runtimeConfig, origin: candidate.value.facts.tagUri }) } catch { fail('CANONICAL_ARTIFACT_MISMATCH') }
    const smoke = await transport.runAuthenticatedSmoke({ profile, origin: profile.target.canonicalOrigin, environment })
    const result = await writeStage(transport, paths, profile, intent, 'canonical', activate.ref, { activationReceiptRef: activate.ref, origin: profile.target.canonicalOrigin, candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, smoke })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate.value.facts, state: 'CANONICAL_VERIFIED', environment })
    return result
  }

  if (stage === 'finalize') {
    const canonical = await readStage(transport, paths, profile, intent, 'canonical')
    const candidate = await readStage(transport, paths, profile, intent, 'candidate')
    const migration = await readNamedJson(transport, paths.migrate, profile)
    const databaseDisposition = migration.value.schemaVersion === 'jenfu.dev012.migration-receipt.v1' ? 'FORWARD_APPLIED' : 'UNCHANGED_VERIFIED'
    await transport.removeCandidateTag({ profile, tag: candidate.value.facts.tag, candidateRevision: candidate.value.facts.candidateRevision, expectedActiveRevision: candidate.value.facts.candidateRevision, deadlineAt: intent.deadlineAt })
    const finalized = await writeStage(transport, paths, profile, intent, 'finalize', canonical.ref, { canonicalReceiptRef: canonical.ref, candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, temporaryCandidateTags: 0, result: 'RELEASED' })
    const conformance = buildDev014ConsumerConformance({ appId: profile.application.id, sourceRevision: intent.sourceRevision, artifactDigest: candidate.value.facts.artifactDigest.split('@').at(-1), failSeekingEvidenceRef: canonical.ref.uri, verifiedAt: transport.now() })
    const conformanceResult = await transport.putJson(`gs://${profile.artifact.releaseBucket}/${paths.root}/dev014-consumer-conformance.json`, conformance, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
    const readiness = await readNamedJson(transport, intent.readinessReceiptRef.uri, profile, intent.readinessReceiptRef.sha256, ['receipts'])
    const dev013Transition = dev013TerminalTransitionFact(readiness.value, intent)
    const terminal = stageReceipt({ profile, intent, stage: 'terminal', previousReceiptRef: finalized.ref, facts: { result: 'RELEASED', candidateRevision: candidate.value.facts.candidateRevision, artifactDigest: candidate.value.facts.artifactDigest, databaseDisposition, remainingHumanAction: 0, dev014ConsumerConformanceRef: conformanceResult.ref, ...(dev013Transition ? { dev013Transition } : {}) }, observedAt: transport.now() })
    const terminalResult = await transport.putJson(paths.terminal, terminal, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
    await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate.value.facts, state: 'FINALIZED', result: 'RELEASED', environment })
    return terminalResult
  }

  const candidate = await optionalNamedJson(transport, paths.candidate, profile)
  const entrypoint = await optionalNamedJson(transport, paths.entrypoint, profile)
  const prepare = await optionalNamedJson(transport, paths.prepare, profile)
  const migration = await optionalNamedJson(transport, paths.migrate, profile)
  if (migration) assertMigrationReceipt(migration.value, profile, intent, { historical: true })
  // A failed Job or missing receipt does not prove that its transaction never
  // committed. The next lifecycle attempt must inspect/replay the exact ledger.
  const lifecycleV2Remediation = prepare?.value?.facts?.routine?.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION'
  const administrationAppend=prepare?.value?.facts?.routine?.releaseMode===DEV070_RELEASE_MODE
  const databaseDisposition = migration ? (migration.value.facts?.disposition ?? 'FORWARD_APPLIED')
    : lifecycleV2Remediation||administrationAppend ? 'UNKNOWN_REQUIRES_LEDGER_READBACK' : 'NOT_APPLIED'
  let administrationRecovery=null
  if(administrationAppend){
    const deployment=await optionalNamedJson(transport,paths.deployment,profile)
    if(deployment)assertDeployment(deployment.value,profile,intent,intentRef,capsuleSha256)
    administrationRecovery={schemaRollbackAllowed:false,legacyWriterFallbackAllowed:false,legacyRevisionGovernanceWrites:migration?'DENIED_AFTER_045':'UNKNOWN_UNTIL_LEDGER_READBACK',requiredAction:'LEDGER_READBACK_AND_V3_COMPATIBLE_FORWARD_REPAIR',forwardRepairSourceRevision:intent.sourceRevision,forwardRepairDeploymentCapsuleRef:deployment?.ref??null,forwardRepairArtifactDigest:deployment?.value?.artifactDigest??null}
  }
  const rollbackRevision = principalOnlyRollbackRevision(intent)
  let disposition = 'PRE_ACTIVATION_ABORTED'
  let entrypointRecovery = { changed: false, result: 'NOT_REQUIRED' }
  let unsealedCandidateRecovery = null
  if (candidate) {
    assertStage(candidate.value, profile, intent, 'candidate')
    const facts = candidate.value.facts
    let service = await transport.getService(profile)
    if (transport.effectiveRevision(service) === facts.candidateRevision) {
      service = await transport.setTraffic({ profile, revision: rollbackRevision, deadlineAt: operationDeadlineAt })
      disposition = 'ROLLED_BACK'
    }
    const activeRevision = transport.effectiveRevision(service)
    // The abort controller may have restored maintenance before this workflow.
    if (intent.principalOnlyRecovery && activeRevision === rollbackRevision) disposition = 'ROLLED_BACK'
    if (![intent.previousRevision, rollbackRevision].includes(activeRevision)) fail('PRINCIPAL_ONLY_ROLLBACK_BASELINE_INVALID')
    await transport.removeCandidateTag({ profile, tag: facts.tag, candidateRevision: facts.candidateRevision, expectedActiveRevision: activeRevision, deadlineAt: operationDeadlineAt })
    if (!prepare) fail('PREPARE_RECEIPT_MISSING')
    assertStage(prepare.value, profile, intent, 'prepare')
    if (entrypoint) assertStage(entrypoint.value, profile, intent, 'entrypoint')
    const restored = await transport.restoreEntrypoint({ profile, baseline: prepare.value.facts.entrypointBaseline, deadlineAt: operationDeadlineAt })
    entrypointRecovery = { changed: restored.changed, result: restored.changed ? 'BASELINE_RESTORED' : 'BASELINE_ALREADY_ACTIVE', providerOperationRef: restored.providerOperationRef }
  } else {
    const deterministicRevision = `${profile.target.serviceName}-${fingerprint.slice(0, 12)}`
    const deterministicTag = `candidate-${fingerprint.slice(0, 12)}`
    const deployment = await optionalNamedJson(transport, paths.deployment, profile)
    if (deployment) assertDeployment(deployment.value, profile, intent, intentRef, capsuleSha256)
    const cleanup = await cleanupUnsealedCandidateTag({ transport, profile, tag: deterministicTag, candidateRevision: deterministicRevision,
      allowedActiveRevisions: [intent.previousRevision, rollbackRevision], deadlineAt: operationDeadlineAt,
      ...(deployment ? { previousRevision: intent.previousRevision, candidateImage: deployment.value.artifactDigest,
        candidateOrigin: transport.candidateOrigin(profile, deterministicTag),
        recoveryRevision: profile.target.serviceName + '-recover-' + deterministicTag.slice(-10) } : {}) })
    if (cleanup.templateRecovery) {
      const recovery = cleanup.templateRecovery
      unsealedCandidateRecovery = { result: 'FAILED_TEMPLATE_RESTORED', failedRevision: recovery.failedRevision,
        previousRevision: recovery.previousRevision, recoveryRevision: recovery.revision,
        providerOperationRef: recovery.operationRef }
    }
  }
  let maintenanceRecovery = null
  if(intent.dbFreeMaintenance){
    const current=await transport.getService(profile)
    if(transport.effectiveRevision(current)===ownerServingBaseline(intent)){
      let verified
      for(let attempt=0;attempt<60;attempt++){
        try {verified=await verifyDbFreeMaintenance({intent,profile,transport,service:await transport.getService(profile),verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission});break}
        catch(error){if(error.code!=='DEV038_MAINTENANCE_OLD_REVISION_NOT_RETIRED'||attempt===59)throw error;await new Promise(resolve=>setTimeout(resolve,1000))}
      }
      maintenanceRecovery={revision:ownerServingBaseline(intent),status:verified.status,originalRevisionRestarted:false}
    }else if(transport.effectiveRevision(current)!==intent.previousRevision)fail('DEV038_MAINTENANCE_RECOVERY_BASELINE_INVALID')
  }
  // Before a sealed candidate exists, the safe abort stays MANUAL0 and keeps
  // the immutable prior RELEASED baseline for a new bounded forward attempt.
  // Do not label an unprovable/unknown migration outcome as a deployed baseline.
  if (candidate && intent.principalOnlyRecovery && lifecycleV2Remediation) {
    const proof = await transport.readJson(intent.principalOnlyRecovery.receiptRef, profile.artifact.releaseBucket, ['receipts'])
    const restored = await transport.restorePrincipalOnlyMaintenance({ profile, intent, proof: proof.value, deadlineAt: operationDeadlineAt })
    maintenanceRecovery = { revision: rollbackRevision, providerOperationRef: restored.operationRef, status: 'PRINCIPAL_ONLY_MAINTENANCE_READ_BACK' }
    disposition = 'ROLLED_BACK'
  }
  const rollback = await writeStage(transport, paths, profile, intent, 'rollback', entrypoint?.ref ?? candidate?.ref ?? migration?.ref ?? null, { result: disposition, previousRevision: rollbackRevision, recoveryOrder: ['TRAFFIC_ROLLBACK', 'TAG_CLEANUP', 'ENTRYPOINT_BASELINE_RESTORE'], entrypointRecovery, databaseDisposition, ...(unsealedCandidateRecovery ? { unsealedCandidateRecovery } : {}), ...(administrationRecovery?{administrationRecovery}:{}), ...(maintenanceRecovery ? { maintenanceRecovery } : {}) })
  const terminal = stageReceipt({ profile, intent, stage: 'terminal', previousReceiptRef: rollback.ref, facts: { result: disposition, previousRevision: rollbackRevision, entrypointRecovery, databaseDisposition,...(unsealedCandidateRecovery ? { unsealedCandidateRecovery } : {}),...(administrationRecovery?{administrationRecovery}:{}) }, observedAt: transport.now() })
  const terminalResult = await transport.putJson(paths.terminal, terminal, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  await transport.publishIncident(profile, { correlationId: `${intent.releaseId}-${environment.GITHUB_RUN_ATTEMPT ?? '1'}`, ownerApplicationId: profile.application.id, sourceLockSha256: intent.sourceLockRef.sha256, eventRef: terminalResult.ref, occurredAt: transport.now() })
  await writeControl({ transport, paths, profile, intent, fingerprint, candidate: candidate?.value?.facts ?? null, state: 'FINALIZED', result: disposition, environment })
  return terminalResult
}
