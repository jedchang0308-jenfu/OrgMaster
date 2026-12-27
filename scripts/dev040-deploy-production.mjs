#!/usr/bin/env node
import { AI_ACCESS_BASE_MODE, AI_ACCESS_BASE_ENTRIES, AI_ACCESS_MODE, AI_ACCESS_ENTRIES, AI_ACCESS_SLICE, AI_ACCESS_REMEDIATION, EFFECTIVE_MODE, EFFECTIVE_ENTRY, EFFECTIVE_SLICE, EFFECTIVE_REMEDIATION, NOTICE_MODE, NOTICE_SLICE, NOTICE_REMEDIATION, RELEASE_NOTICE_ENTRY } from './lib/dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE, AI_CONNECTION_SLICE, AI_CONNECTION_REMEDIATION, AI_CONNECTION_ENTRY, AI_PRODUCTION_ENV } from './lib/dev074-ai-connection-migration.mjs'
import { LOGIN_PERFORMANCE_ENTRIES, LOGIN_PERFORMANCE_MODE, LOGIN_PERFORMANCE_SLICE, LOGIN_PERFORMANCE_REMEDIATION, assertLoginPerformanceAppend } from './lib/dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_ENTRIES, GOVERNANCE_READ_MODE, GOVERNANCE_READ_SLICE, GOVERNANCE_READ_REMEDIATION } from './lib/dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_ENTRIES, ERP_EXPENSE_MODE } from './lib/dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_ENTRIES, UNIFIED_ROOT_MODE } from './lib/dev070-unified-root-migration.mjs'
import { PROJET_NAME_ENTRY, PROJET_NAME_MODE } from './lib/dev057-projet-name-migration.mjs'
import { ERP_EXPENSE_SLICE, ERP_EXPENSE_REMEDIATION } from './lib/dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_SLICE, UNIFIED_ROOT_REMEDIATION } from './lib/dev070-unified-root-migration.mjs'
import { PROJET_NAME_SLICE, PROJET_NAME_REMEDIATION } from './lib/dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_SLICE, EMPLOYEE_DEADLINE_REMEDIATION, PROJET_SIGNIN_MODE, PROJET_SIGNIN_SLICE, PROJET_SIGNIN_REMEDIATION } from './lib/dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_SLICE, UNIFIED_PDM_REMEDIATION } from './lib/dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_SLICE, CENTRAL_EMPLOYEE_REMEDIATION } from "./lib/dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './lib/dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_SLICE, EMPLOYEE_LINK_REMEDIATION } from './lib/dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_SLICE, GOVERNANCE_UPDATE_REMEDIATION, assertGovernanceUpdateEntries, assertGovernanceUpdateAppend, assertGovernanceUpdateReleaseAuthority } from './lib/dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './lib/dev038-grease-admin-migration.mjs'
import { assertDbFreeMaintenanceBinding, verifyDbFreeMaintenance } from './lib/dev038-db-free-release.mjs'
import {FULL_ACCESS_REMEDIATION,FULL_ACCESS_SLICE,GREASE_TRAP_REMEDIATION,GREASE_TRAP_SLICE,ADMIN_SCOPE_REMEDIATION,ADMIN_SCOPE_SLICE,FMS_PROJECTION_CURRENT_REMEDIATION} from './lib/dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_REMEDIATION, CANONICAL_WRITE_SLICE } from './lib/dev070-canonical-write-migration.mjs'
import { DEV057_USERS_REMEDIATION } from './lib/dev057-projed-users-migration.mjs'
import { planDev057CallerEnvironment } from './lib/dev057-projed-caller-profile.mjs'
import { DEV057_EXTERNAL_REMEDIATION, assertDev057SchemaPredecessorRef } from './lib/dev057-projed-external-migration.mjs'
import { DEV058_ROLE_POLICY_REMEDIATION } from './lib/dev058-role-policy-migration.mjs'
import { DEV059_FMS_AUTHORITY_REMEDIATION } from './lib/dev059-fms-authority-migration.mjs'
import { DEV057_PROJED_REMEDIATION, DEV057_PROJED_RELEASE_MODE } from './lib/dev057-projed-principal-migration.mjs'
import {DEV070_ADMINISTRATION_REMEDIATION,ORGMASTER_FMS_DELIVERY_FLAG,isFmsDeliveryAppend} from './lib/dev070-administration-migration.mjs'
import { DEV060_FMS_CATALOG_ACTIVATION_REMEDIATION } from './lib/dev060-fms-catalog-activation-migration.mjs'
import { assertPrincipalOnlyRecoveryReadback } from './lib/dev057-principal-only-release.mjs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { assertDev040ReleaseIntent, assertDev040V3Profile, buildDev040OwnerMigrationBundle } from './lib/dev040-orgmaster-independent-release.mjs'
import { buildReleaseIntent, buildRuntimeConfigReceipt, buildSourceFreeze, readGitAuthority } from './lib/dev012-owner-prerequisite-producer.mjs'
import { createGitSourceIdentity, readGitBlob, verifyMigrationOnlyContinuation } from './lib/dev012-owner-stage-executor.mjs'
import { readSmokeRotationProvider, readSmokeReuseProviderState } from './lib/dev057-smoke-rotation-continuation.mjs'
import { assertOwnerExecutionMode, canonicalize, createOwnerTransport, resolvePlainEnvironment, sha256 } from './lib/dev012-owner-release-runtime.mjs'
import { assertDev013PredecessorReceipt, readRoutineBaseline, resolveRoutineControlBaseline, verifyRoutineRelease } from './lib/dev040-routine-release.mjs'
import { dev013L4SequenceStep } from './lib/dev013-l4-transition-sequence.mjs'
import { DEV057_CUTOVER_SOURCE_REMEDIATION, DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION, DEV057_PRINCIPAL_CONTRACT_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION } from './lib/dev057-principal-contract-release.mjs'

import { DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION } from './lib/dev014-principal-lifecycle-release.mjs'
import { executePrincipalLifecycleQuiescence } from './lib/dev014-principal-lifecycle-quiescence.mjs'
import { readLifecycleActivationPrerequisites } from './lib/dev014-lifecycle-activation-prerequisites.mjs'
import { verifyOfficialMergedSource } from './lib/dev012-official-source-review.mjs'
import { buildAbortedAppArtifactReuse } from './lib/dev040-app-artifact-reuse.mjs'
import { assertRequiredToolSourceQc } from './dev040-tool-image-rotation.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
function command(name, args) {
  const result = spawnSync(name, args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(`COMMAND_FAILED:${name}`)
  return result.stdout.trim()
}

async function verifyDev013Predecessor(transport, predecessorReceiptRef, profile, observedAt, currentStep) {
  const result = await transport.readBytes(predecessorReceiptRef.uri, { prefixes: ['receipts'], expectedSha256: predecessorReceiptRef.sha256 })
  let value
  try { value = JSON.parse(result.bytes.toString('utf8')) } catch { throw new Error('DEV013_PREDECESSOR_RECEIPT_INVALID') }
  return assertDev013PredecessorReceipt(value, predecessorReceiptRef, profile, observedAt, currentStep)
}

export function parseDeployProductionArgs(argv) {
  const options = { check: false, prepareOnly: false, reuseAbortedAppArtifact: false, dev014Activate: false, dev014PrincipalLifecycleV2Remediation: false, dev014ContractRemediation: false, dev014ApplicationRegistrationRemediation: false, dev014ActivationContractRemediation: false, dev014ProjectionContractRemediation: false, dev014ManagedPrincipalProjectionRemediation: false, dev014LoginFixtureCorrection: false, dev057WriterFenceRemediation: false, dev057PrincipalContractRemediation: false, dev057CutoverSourceRemediation: false, dev057PrincipalGrantsV3Remediation: false, dev057PrincipalGrantsV4Remediation: false, dev057EmployeeNumberCommandReceiptV2Remediation: false, handoffMode: null, action: null, predecessorReceiptRef: null, infraReceiptRef: null, infraOption: null, smokeRotationRef: null, infraReuseRef: null, principalOnlyRecoveryRef: null }
  options.dev014PrincipalLifecycleEnable = false
  options.dev058RolePolicyAppend = false
  options.schemaPredecessorRef = null
  options.dev059FmsAuthorityAppend = false
  options.dev057ProjedUsersAppend = false
  options.dev057ProjedExternalAppend = false
  options.dev057ProjedPrincipalAppend = false
  options.dev060FmsCatalogActivationAppend = false
  options.dev070AdministrationAppend = false
  options.dev070FullAccessAppend = false
  options.dev038GreaseAdminAppend = false
  options.dev074AiConnectionAppend = false
  options.dev057LoginPerformanceAppend = false
  options.freezeMaintenanceSource = false
  options.dev057GovernanceReadAppend = false
  options.dev070UnifiedRootAppend = false
  options.dev057ProjetNameAppend = false
  options.dev057ErpExpenseAppend = false
  options.dev057ProjetSigninAppend = false
  options.dev057EmployeeDeadlineAppend = false
  options.dev057UnifiedPdmAppend = false
  options.dev057CentralEmployeeAppend = false
  options.dev070AppAdminFullAppend = false
  options.dev057ProjedEmployeeLinkAppend = false
  options.dev070GovernanceUpdateAppend = false
  options.dev070CanonicalWriteAppend = false
  options.dev070FmsProjectionCurrentAppend = false
  options.dev059AdminScopeAppend = false
  options.dev038GreaseTrapAppend = false
  options.dbFreeMaintenanceRef = null
  options.toolRotationRef = null
  options.migrationOnly = false
  options.resumeCapsuleRef = null
  for (const arg of argv) {
    if(arg.startsWith('--db-free-maintenance-ref=')&&options.dbFreeMaintenanceRef===null){
      const match=/^(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/db-free-maintenance\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--db-free-maintenance-ref='.length))
      if(!match)throw new Error('DEV038_MAINTENANCE_REF_INVALID')
      options.dbFreeMaintenanceRef={...match.groups}
    } else if (arg.startsWith('--tool-image-rotation-ref=') && options.toolRotationRef === null) {
      const match = /^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--tool-image-rotation-ref='.length))
      if (!match) throw new Error('TOOL_ROTATION_REF_INVALID')
      options.toolRotationRef = { uri: arg.slice('--tool-image-rotation-ref='.length).split('#')[0], sha256: match.groups.sha256 }
    } else if (arg.startsWith('--principal-only-recovery-ref=') && options.principalOnlyRecoveryRef === null) {
      const match = /^(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/DEV057-PRINCIPAL-ONLY-RECOVERY\/[a-f0-9]{40}(?:-[a-f0-9]{12})?\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--principal-only-recovery-ref='.length))
      if (!match) throw new Error('DEV057_RECOVERY_REF_INVALID')
      options.principalOnlyRecoveryRef = { ...match.groups }
    } else if (arg.startsWith('--resume-capsule-ref=') && options.resumeCapsuleRef === null) {
      const match = /^(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/release-intent\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--resume-capsule-ref='.length))
      if (!match) throw new Error('MIGRATION_CONTINUATION_REF_INVALID')
      options.resumeCapsuleRef = { ...match.groups }
    } else if (arg.startsWith('--dev057-schema-predecessor-ref=') && options.schemaPredecessorRef === null) {
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--dev057-schema-predecessor-ref='.length))
      if (!match) throw new Error('DEV057_SCHEMA_PREDECESSOR_REF_INVALID')
      options.schemaPredecessorRef = assertDev057SchemaPredecessorRef({ ...match.groups })
    } else if (arg === '--migration-only' && !options.migrationOnly) options.migrationOnly = true
    else if (arg === '--check' && !options.check) options.check = true
    else if (arg === '--prepare-only' && !options.prepareOnly) options.prepareOnly = true
    else if (arg === '--freeze-maintenance-source' && !options.freezeMaintenanceSource) options.freezeMaintenanceSource = true
    else if (arg === '--reuse-aborted-app-artifact' && !options.reuseAbortedAppArtifact) options.reuseAbortedAppArtifact = true
    else if (arg === '--dev057-projed-users-append' && !options.dev057ProjedUsersAppend) options.dev057ProjedUsersAppend = true
    else if (arg === '--dev057-projed-external-append' && !options.dev057ProjedExternalAppend) options.dev057ProjedExternalAppend = true
    else if (arg === '--dev057-projed-principal-append' && !options.dev057ProjedPrincipalAppend) options.dev057ProjedPrincipalAppend = true
    else if (arg === '--dev058-role-policy-append' && !options.dev058RolePolicyAppend) options.dev058RolePolicyAppend = true
    else if (arg === '--dev059-fms-authority-append' && !options.dev059FmsAuthorityAppend) options.dev059FmsAuthorityAppend = true
    else if (arg === '--dev038-grease-trap-qualification-append' && !options.dev038GreaseTrapAppend) options.dev038GreaseTrapAppend = true
    else if (arg === '--dev059-administration-scope-append' && !options.dev059AdminScopeAppend) options.dev059AdminScopeAppend = true
    else if(arg==='--dev070-full-application-admin-append'&&!options.dev070FullAccessAppend)options.dev070FullAccessAppend=true
    else if(arg==='--dev038-grease-trap-administrator-append'&&!options.dev038GreaseAdminAppend)options.dev038GreaseAdminAppend=true
    else if(arg==='--dev074-ai-connection-append'&&!options.dev074AiConnectionAppend)options.dev074AiConnectionAppend=true
    else if(arg==='--dev057-login-performance-append'&&!options.dev057LoginPerformanceAppend)options.dev057LoginPerformanceAppend=true
    else if(arg==='--dev057-governance-read-append'&&!options.dev057GovernanceReadAppend)options.dev057GovernanceReadAppend=true
    else if (arg === '--dev075-ai-access-append' && !options.aiAccessAppend) options.aiAccessAppend = true
    else if (arg === '--dev025-effective-append' && !options.effectiveAppend) options.effectiveAppend = true
    else if (arg === '--dev025-notice-append' && !options.noticeAppend) options.noticeAppend = true
    else if(arg==='--dev070-unified-root-append'&&!options.dev070UnifiedRootAppend)options.dev070UnifiedRootAppend=true
    else if(arg==='--dev057-projet-name-append'&&!options.dev057ProjetNameAppend)options.dev057ProjetNameAppend=true
    else if(arg==='--dev057-erp-expense-append'&&!options.dev057ErpExpenseAppend)options.dev057ErpExpenseAppend=true
    else if(arg==='--dev057-employee-deadline-append'&&!options.dev057EmployeeDeadlineAppend)options.dev057EmployeeDeadlineAppend=true
    else if(arg==='--dev057-projet-signin-append'&&!options.dev057ProjetSigninAppend)options.dev057ProjetSigninAppend=true
    else if(arg==='--dev057-unified-pdm-append'&&!options.dev057UnifiedPdmAppend)options.dev057UnifiedPdmAppend=true
    else if(arg==='--dev057-central-employee-append'&&!options.dev057CentralEmployeeAppend)options.dev057CentralEmployeeAppend=true
    else if(arg==='--dev070-app-admin-full-append'&&!options.dev070AppAdminFullAppend)options.dev070AppAdminFullAppend=true
    else if(arg==='--dev057-projed-employee-link-append'&&!options.dev057ProjedEmployeeLinkAppend)options.dev057ProjedEmployeeLinkAppend=true
    else if(arg==='--dev070-governance-update-append'&&!options.dev070GovernanceUpdateAppend)options.dev070GovernanceUpdateAppend=true
    else if(arg==='--dev070-administration-canonical-write-append'&&!options.dev070CanonicalWriteAppend)options.dev070CanonicalWriteAppend=true
    else if(arg==='--dev070-fms-projection-current-append'&&!options.dev070FmsProjectionCurrentAppend)options.dev070FmsProjectionCurrentAppend=true
    else if(arg==='--dev070-administration-append'&&!options.dev070AdministrationAppend)options.dev070AdministrationAppend=true
    else if (arg === '--dev060-fms-catalog-activation-append' && !options.dev060FmsCatalogActivationAppend) options.dev060FmsCatalogActivationAppend = true
    else if (arg === '--dev014-principal-lifecycle-v2-remediation' && !options.dev014PrincipalLifecycleV2Remediation) options.dev014PrincipalLifecycleV2Remediation = true
    else if (arg === '--dev014-principal-lifecycle-enable' && !options.dev014PrincipalLifecycleEnable) options.dev014PrincipalLifecycleEnable = true
    else if (arg === '--dev014-activate' && !options.dev014Activate) options.dev014Activate = true
    else if (arg === '--dev014-contract-remediation' && !options.dev014ContractRemediation) options.dev014ContractRemediation = true
    else if (arg === '--dev014-application-registration-remediation' && !options.dev014ApplicationRegistrationRemediation) options.dev014ApplicationRegistrationRemediation = true
    else if (arg === '--dev014-activation-contract-remediation' && !options.dev014ActivationContractRemediation) options.dev014ActivationContractRemediation = true
    else if (arg === '--dev014-projection-contract-remediation' && !options.dev014ProjectionContractRemediation) options.dev014ProjectionContractRemediation = true
    else if (arg === '--dev014-managed-principal-projection-remediation' && !options.dev014ManagedPrincipalProjectionRemediation) options.dev014ManagedPrincipalProjectionRemediation = true
    else if (arg === '--dev014-login-fixture-correction' && !options.dev014LoginFixtureCorrection) options.dev014LoginFixtureCorrection = true
    else if (arg === '--dev057-writer-fence-remediation' && !options.dev057WriterFenceRemediation) options.dev057WriterFenceRemediation = true
    else if (arg === '--dev057-principal-contract-remediation' && !options.dev057PrincipalContractRemediation) options.dev057PrincipalContractRemediation = true
    else if (arg === '--dev057-cutover-source-remediation' && !options.dev057CutoverSourceRemediation) options.dev057CutoverSourceRemediation = true
    else if (arg === '--dev057-principal-grants-v3-remediation' && !options.dev057PrincipalGrantsV3Remediation) options.dev057PrincipalGrantsV3Remediation = true
    else if (arg === '--dev057-principal-grants-v4-remediation' && !options.dev057PrincipalGrantsV4Remediation) options.dev057PrincipalGrantsV4Remediation = true
    else if (arg === '--dev057-employee-number-command-receipt-v2-remediation' && !options.dev057EmployeeNumberCommandReceiptV2Remediation) options.dev057EmployeeNumberCommandReceiptV2Remediation = true
    else if (arg.startsWith('--dev013-handoff-mode=') && options.handoffMode === null) options.handoffMode = arg.slice('--dev013-handoff-mode='.length)
    else if (arg.startsWith('--dev013-action=') && options.action === null) options.action = arg.slice('--dev013-action='.length)
    else if (arg.startsWith('--dev013-predecessor-ref=') && options.predecessorReceiptRef === null) {
      const value = arg.slice('--dev013-predecessor-ref='.length)
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(value)
      if (!match) throw new Error('DEV013_PREDECESSOR_REF_INVALID')
      options.predecessorReceiptRef = match.groups
    } else if (arg.startsWith('--infra-reuse-ref=') && options.infraReuseRef === null) {
      const match = /^--infra-reuse-ref=(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/app-infra-reuse\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg)
      if (!match) throw new Error('SMOKE_REUSE_REF_INVALID')
      options.infraReuseRef = match.groups
    } else if (arg.startsWith('--smoke-rotation-ref=') && options.smokeRotationRef === null) {
      const match = /^--smoke-rotation-ref=(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/app-infra\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg)
      if (!match) throw new Error('SMOKE_ROTATION_REF_INVALID')
      options.smokeRotationRef = match.groups
    } else if (arg.startsWith('--dev013-infra-ref=') && options.infraReceiptRef === null) {
      const value = arg.slice('--dev013-infra-ref='.length)
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(value)
      if (!match) throw new Error('DEV013_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev013'
    } else if (arg.startsWith('--dev014-infra-ref=') && options.infraReceiptRef === null) {
      const value = arg.slice('--dev014-infra-ref='.length)
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(value)
      if (!match) throw new Error('DEV014_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev014'
    } else if (arg.startsWith('--dev058-infra-ref=') && options.infraReceiptRef === null) {
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--dev058-infra-ref='.length))
      if (!match) throw new Error('DEV058_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev058'
    } else if (arg.startsWith('--dev059-infra-ref=') && options.infraReceiptRef === null) {
      const match = /^(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--dev059-infra-ref='.length))
      if (!match) throw new Error('DEV059_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev059'
    } else if (arg.startsWith('--dev060-infra-ref=') && options.infraReceiptRef === null) {
      const match = /^(?<uri>gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(arg.slice('--dev060-infra-ref='.length))
      if (!match) throw new Error('DEV060_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev060'
    } else if (arg.startsWith('--dev057-infra-ref=') && options.infraReceiptRef === null) {
      const value = arg.slice('--dev057-infra-ref='.length)
      const match = /^(?<uri>\S+)#sha256=(?<sha256>[a-f0-9]{64})$/u.exec(value)
      if (!match) throw new Error('DEV057_INFRA_REF_INVALID')
      options.infraReceiptRef = match.groups
      options.infraOption = 'dev057'
    } else throw new Error('USAGE:npm run deploy:production [-- --check|--prepare-only] [--tool-image-rotation-ref=URI#sha256=HASH --smoke-rotation-ref=URI#sha256=HASH --reuse-aborted-app-artifact] [--dev014-principal-lifecycle-v2-remediation|--dev014-activate|--dev014-contract-remediation|--dev014-application-registration-remediation|--dev014-activation-contract-remediation|--dev014-projection-contract-remediation|--dev014-managed-principal-projection-remediation|--dev014-login-fixture-correction --dev014-infra-ref=URI#sha256=HASH] [--dev057-login-performance-append|--dev057-governance-read-append|--dev057-erp-expense-append] [--dev057-projed-employee-link-append|--dev057-projed-users-append|--dev057-projed-external-append|--dev057-projed-principal-append|--dev057-writer-fence-remediation|--dev057-principal-contract-remediation|--dev057-cutover-source-remediation|--dev057-principal-grants-v3-remediation|--dev057-principal-grants-v4-remediation|--dev057-employee-number-command-receipt-v2-remediation --dev057-infra-ref=URI#sha256=HASH] [--dev058-role-policy-append --dev058-infra-ref=URI#sha256=HASH] [--dev059-fms-authority-append --dev059-infra-ref=URI#sha256=HASH] [--dev060-fms-catalog-activation-append --dev060-infra-ref=URI#sha256=HASH] [--dev013-handoff-mode=off|on --dev013-action=guard|activate|rollback --dev013-predecessor-ref=URI#sha256=HASH --dev013-infra-ref=URI#sha256=HASH]')
  }
  if(options.dbFreeMaintenanceRef&&(options.principalOnlyRecoveryRef||options.handoffMode||options.action||options.dev014PrincipalLifecycleV2Remediation||options.infraReceiptRef||options.infraReuseRef))throw new Error('DEV038_MAINTENANCE_OPTIONS_INVALID')
  if (options.resumeCapsuleRef && Object.entries(options).some(([key, value]) =>
    !['check', 'resumeCapsuleRef'].includes(key) && value !== false && value !== null)) throw new Error('MIGRATION_CONTINUATION_OPTIONS_INVALID')
  if (options.dev057ProjetSigninAppend && !options.migrationOnly) throw new Error('PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED')
  if (options.migrationOnly && options.dev014PrincipalLifecycleV2Remediation) throw new Error('MIGRATION_ONLY_RUNTIME_ACTION_DENIED')
  if (options.dev057EmployeeDeadlineAppend && (!options.migrationOnly || !options.schemaPredecessorRef)) throw new Error('EMPLOYEE_DEADLINE_MIGRATION_ONLY_REQUIRED')
  if (options.schemaPredecessorRef && (!options.migrationOnly || !(options.dev057ProjedExternalAppend || options.dev057EmployeeDeadlineAppend))) throw new Error('DEV057_SCHEMA_PREDECESSOR_MODE_INVALID')
  const controlled = [options.handoffMode, options.action, options.predecessorReceiptRef].filter((value) => value !== null).length
  const dev014Mode = Number(options.dev014PrincipalLifecycleEnable) + Number(options.dev014PrincipalLifecycleV2Remediation) + Number(options.dev014Activate) + Number(options.dev014ContractRemediation) + Number(options.dev014ApplicationRegistrationRemediation) + Number(options.dev014ActivationContractRemediation) + Number(options.dev014ProjectionContractRemediation) + Number(options.dev014ManagedPrincipalProjectionRemediation) + Number(options.dev014LoginFixtureCorrection)
  const dev057Mode = Number(options.dev057ProjedUsersAppend) + Number(options.dev057ProjedExternalAppend) + Number(options.dev057ProjedPrincipalAppend) + Number(options.dev057WriterFenceRemediation) + Number(options.dev057PrincipalContractRemediation) + Number(options.dev057CutoverSourceRemediation) + Number(options.dev057PrincipalGrantsV3Remediation) + Number(options.dev057PrincipalGrantsV4Remediation) + Number(options.dev057EmployeeNumberCommandReceiptV2Remediation)
  const dev058Mode = Number(options.dev058RolePolicyAppend)
  const dev059Mode = Number(options.dev059FmsAuthorityAppend)
  const dev060Mode = Number(options.dev060FmsCatalogActivationAppend)
  const dev070Mode=Number(Boolean(options.aiAccessAppend))+Number(Boolean(options.effectiveAppend))+Number(Boolean(options.noticeAppend))+Number(options.dev074AiConnectionAppend)+Number(options.dev057LoginPerformanceAppend)+Number(options.dev057GovernanceReadAppend)+Number(options.dev070UnifiedRootAppend)+Number(options.dev057ProjetNameAppend)+Number(options.dev057ErpExpenseAppend)+Number(options.dev057EmployeeDeadlineAppend)+Number(options.dev057ProjetSigninAppend)+Number(options.dev057UnifiedPdmAppend)+Number(options.dev057CentralEmployeeAppend)+Number(options.dev070AppAdminFullAppend)+Number(options.dev057ProjedEmployeeLinkAppend)+Number(options.dev070GovernanceUpdateAppend)+Number(options.dev038GreaseAdminAppend)+Number(options.dev070CanonicalWriteAppend)+Number(options.dev070FullAccessAppend)+Number(options.dev070AdministrationAppend)+Number(options.dev070FmsProjectionCurrentAppend)
  if (options.dev038GreaseTrapAppend && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode || dev060Mode || dev070Mode || options.dev059AdminScopeAppend || options.smokeRotationRef || options.infraReceiptRef || options.infraReuseRef || options.principalOnlyRecoveryRef || options.reuseAbortedAppArtifact)) throw new Error('DEV038_CONTROLLED_TRANSITION_INPUT_INVALID')
  if(options.dev038GreaseTrapAppend&&!options.dbFreeMaintenanceRef)throw new Error('DEV038_MAINTENANCE_BINDING_REQUIRED')
  if (options.dev059AdminScopeAppend && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode || dev060Mode || dev070Mode || options.smokeRotationRef || options.infraReceiptRef || options.infraReuseRef || options.principalOnlyRecoveryRef || options.reuseAbortedAppArtifact)) throw new Error('DEV059_CONTROLLED_TRANSITION_INPUT_INVALID')
  if (options.freezeMaintenanceSource && (!options.dev057LoginPerformanceAppend || Object.entries(options).some(
    ([key, value]) => !['check', 'freezeMaintenanceSource', 'dev057LoginPerformanceAppend'].includes(key) && value !== false && value !== null
  ))) throw new Error('LOGIN_PERFORMANCE_FREEZE_OPTIONS_INVALID')
  if (options.dev057LoginPerformanceAppend && !options.freezeMaintenanceSource && !options.dbFreeMaintenanceRef)
    throw new Error('DEV038_MAINTENANCE_BINDING_REQUIRED')
  if (options.dev057GovernanceReadAppend && options.dbFreeMaintenanceRef) throw new Error('GOVERNANCE_READ_MAINTENANCE_INVALID')
  if ((options.aiAccessAppend || options.noticeAppend || options.effectiveAppend) && (!options.toolRotationRef || options.smokeRotationRef || options.migrationOnly ||
      options.dbFreeMaintenanceRef || options.schemaPredecessorRef || options.reuseAbortedAppArtifact)) throw Error('NOTICE_FULL_RELEASE_REQUIRED')
  if (options.dev070UnifiedRootAppend && (options.migrationOnly || options.dbFreeMaintenanceRef)) throw new Error('UNIFIED_ROOT_FULL_RELEASE_REQUIRED')
  if (options.dev057ProjetNameAppend && (options.migrationOnly || options.dbFreeMaintenanceRef)) throw new Error('PROJET_NAME_FULL_RELEASE_REQUIRED')
  if (options.dev057ErpExpenseAppend && (options.migrationOnly || options.dbFreeMaintenanceRef)) throw new Error('ERP_EXPENSE_FULL_RELEASE_REQUIRED')
  if(dev070Mode>1)throw new Error('DEV070_CONTROLLED_TRANSITION_INPUT_INVALID')
  const pairedSmoke = (options.dev074AiConnectionAppend || options.dev057ProjetNameAppend || options.dev070UnifiedRootAppend) && options.toolRotationRef && options.smokeRotationRef
  if(dev070Mode&&(controlled||dev014Mode||dev057Mode||dev058Mode||dev059Mode||dev060Mode||(options.smokeRotationRef&&!pairedSmoke)||options.infraReceiptRef||options.infraReuseRef||options.principalOnlyRecoveryRef||options.reuseAbortedAppArtifact))throw new Error('DEV070_CONTROLLED_TRANSITION_INPUT_INVALID')
  const dev060SmokeRotationContinuation = dev060Mode === 1 && options.toolRotationRef !== null && options.smokeRotationRef !== null && options.infraOption === null
  if (dev058Mode && (controlled || dev014Mode || dev057Mode || dev059Mode || dev060Mode)) throw new Error('DEV058_CONTROLLED_TRANSITION_INPUT_INVALID')
  if ((dev058Mode === 1) !== (options.infraOption === 'dev058')) throw new Error('DEV058_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (dev059Mode && (controlled || dev014Mode || dev057Mode || dev058Mode || dev060Mode)) throw new Error('DEV059_CONTROLLED_TRANSITION_INPUT_INVALID')
  if ((dev059Mode === 1) !== (options.infraOption === 'dev059')) throw new Error('DEV059_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (dev060Mode && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode
    || (options.toolRotationRef && !dev060SmokeRotationContinuation)
    || (options.smokeRotationRef && !dev060SmokeRotationContinuation)
    || options.infraReuseRef || options.principalOnlyRecoveryRef
    || (options.reuseAbortedAppArtifact && !dev060SmokeRotationContinuation))) throw new Error('DEV060_CONTROLLED_TRANSITION_INPUT_INVALID')
  if ((dev060Mode === 1) !== (options.infraOption === 'dev060' || dev060SmokeRotationContinuation)) throw new Error('DEV060_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (options.check && options.prepareOnly) throw new Error('INVALID_ARGUMENTS')
  if (options.toolRotationRef && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode || (dev060Mode && !dev060SmokeRotationContinuation) || options.infraReceiptRef || options.infraReuseRef || options.principalOnlyRecoveryRef)) throw new Error('TOOL_ROTATION_ORDINARY_ONLY')
  if (controlled !== 0 && controlled !== 3) throw new Error('DEV013_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (controlled === 3 && (!['off', 'on'].includes(options.handoffMode) || !['guard', 'activate', 'rollback'].includes(options.action))) throw new Error('DEV013_CONTROLLED_TRANSITION_INPUT_INVALID')
  if (dev014Mode > 1 || (dev014Mode === 1 && controlled !== 0)) throw new Error('DEV014_CONTROLLED_TRANSITION_INPUT_INVALID')
  if (dev057Mode > 1 || (dev057Mode === 1 && controlled !== 0) || (dev014Mode === 1 && dev057Mode === 1)) throw new Error('DEV057_CONTROLLED_TRANSITION_INPUT_INVALID')
  if (options.dev014PrincipalLifecycleEnable) {
    // Runtime-only enablement reuses the exact active 031 source/infra. It cannot
    // combine an infrastructure rotation, another remediation or maintenance.
    if (options.infraReceiptRef || options.principalOnlyRecoveryRef) throw new Error('DEV014_LIFECYCLE_ENABLEMENT_ORDINARY_INFRA_REQUIRED')
  } else if ((dev014Mode === 1) !== (options.infraOption === 'dev014') && controlled === 0) throw new Error('DEV014_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if ((dev057Mode === 1) !== (options.infraOption === 'dev057') && controlled === 0) throw new Error('DEV057_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (controlled === 3 && options.infraReceiptRef && options.infraOption !== 'dev013') throw new Error('DEV013_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (options.infraReceiptRef && controlled !== 3 && dev014Mode !== 1 && dev057Mode !== 1 && dev058Mode !== 1 && dev059Mode !== 1 && dev060Mode !== 1) throw new Error('DEV013_CONTROLLED_TRANSITION_INPUT_INCOMPLETE')
  if (options.smokeRotationRef && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode || (dev060Mode && !dev060SmokeRotationContinuation) || options.infraReceiptRef || options.principalOnlyRecoveryRef)) throw new Error('SMOKE_ROTATION_ORDINARY_ONLY')
  if (options.infraReuseRef && (controlled || (dev014Mode && !options.dev014PrincipalLifecycleEnable) || dev057Mode || dev058Mode || dev059Mode || dev060Mode || options.infraReceiptRef || options.smokeRotationRef)) throw new Error('SMOKE_REUSE_ORDINARY_ONLY')
  if (options.reuseAbortedAppArtifact && (controlled || dev014Mode || dev057Mode || dev058Mode || dev059Mode || (dev060Mode && !dev060SmokeRotationContinuation) || options.infraReceiptRef || options.infraReuseRef || options.principalOnlyRecoveryRef)) throw new Error('APP_ARTIFACT_REUSE_ORDINARY_ONLY')
  return options
}

export const parseArgs = parseDeployProductionArgs

// Capacity admission needs a verified source before a maintenance receipt exists.
// This stage cannot create an intent, dispatch an owner workflow or change traffic.
export async function freezeLoginMaintenanceSource({ profile, sourceLock, baselineBundle, bundle, verifySource, transport, check }) {
  const { pendingMigrationCount } = assertLoginPerformanceAppend(baselineBundle, bundle)
  if (bundle.sourceRevision !== sourceLock.sourceRevision || bundle.manifestSha256 !== sourceLock.migrationManifestSha256)
    throw new Error('LOGIN_PERFORMANCE_SOURCE_MISMATCH')
  await verifySource()
  const bucket = profile.artifact.releaseBucket
  const uri = `gs://${bucket}/receipts/releases/${sourceLock.releaseId}/source-lock.json`
  const sourceLockRef = check ? null : (await transport.putJson(uri, sourceLock, { bucket, prefix: 'receipts' })).ref
  return { status: check ? 'SOURCE_READY' : 'SOURCE_FROZEN', releaseAuthority: false, releaseId: sourceLock.releaseId,
    sourceRevision: sourceLock.sourceRevision, sourceLockRef, pendingMigrationCount }
}

export function assertLoginMaintenanceSource(expected, frozen, ref, bucket) {
  if (ref?.uri !== `gs://${bucket}/receipts/releases/${expected.releaseId}/source-lock.json`
    || !Number.isFinite(Date.parse(frozen?.observedAt)) || Date.parse(frozen.observedAt) > Date.parse(expected.observedAt)
    || canonicalize(frozen) !== canonicalize({ ...expected, observedAt: frozen.observedAt })
    || ref.sha256 !== sha256(Buffer.from(`${canonicalize(frozen)}\n`))) throw new Error('LOGIN_PERFORMANCE_SOURCE_MISMATCH')
  return frozen
}

export function selectDeployMigrationMode(options, profile, baselineBundle) {
  const baselineTail=baselineBundle?.entries?.at(-1)?.version
  const currentTail=profile.migrations.entries.at(-1)?.version
  const adopted=baselineTail===currentTail ? baselineTail : null
  // The ERP suffix is optional and is not in the ordinary login profile.
  // Explicit append must win even when the current login tail is already deployed.
  if (options.aiAccessAppend && baselineTail !== AI_ACCESS_BASE_ENTRIES.at(-1).version) throw Error('AI_ACCESS_BASELINE_INVALID')
  if (options.aiAccessAppend || baselineTail === AI_ACCESS_ENTRIES.at(-1).version) return AI_ACCESS_MODE
  if (baselineTail === AI_ACCESS_BASE_ENTRIES.at(-1).version) return AI_ACCESS_BASE_MODE
  if (options.effectiveAppend || baselineTail === EFFECTIVE_ENTRY.version) return EFFECTIVE_MODE
  if (options.noticeAppend || baselineTail === RELEASE_NOTICE_ENTRY.version) return NOTICE_MODE
  if(options.dev070UnifiedRootAppend || baselineTail===UNIFIED_ROOT_ENTRY.version) return UNIFIED_ROOT_MODE
  if(options.dev057ProjetNameAppend || baselineTail===PROJET_NAME_ENTRY.version) return PROJET_NAME_MODE
  if(options.dev057ErpExpenseAppend || baselineTail===ERP_EXPENSE_ENTRIES.at(-1).version && !options.dev057LoginPerformanceAppend && !options.dev057GovernanceReadAppend) return ERP_EXPENSE_MODE
  if(options.dev074AiConnectionAppend || adopted===AI_CONNECTION_ENTRY.version) return AI_CONNECTION_MODE
  if(options.dev057LoginPerformanceAppend || adopted===LOGIN_PERFORMANCE_ENTRIES.at(-1).version) return LOGIN_PERFORMANCE_MODE
  if(options.dev057GovernanceReadAppend || adopted===GOVERNANCE_READ_ENTRIES.at(-1).version) return GOVERNANCE_READ_MODE
  if(options.dev057ProjetSigninAppend) return PROJET_SIGNIN_MODE
  if(options.dev057ProjedPrincipalAppend) return DEV057_PROJED_RELEASE_MODE
  // A new source/profile must not silently select an older adopted suffix.
  // Build the current generation and let the existing routine append gate
  // reject missing explicit authority before any owner/provider mutation.
  return null
}

export function selectDeployInfrastructureRef(options, baseline) {
  return options.smokeRotationRef ?? options.toolRotationRef ?? options.infraReuseRef ?? options.infraReceiptRef ?? baseline.intent.infraReceiptRef
}

export function assertDeployToolRotationSelection(options, intent, infra) {
  if (!options.toolRotationRef) return true
  const selectedDirectly = canonicalize(options.toolRotationRef) === canonicalize(intent.infraReceiptRef)
  if ((selectedDirectly && infra?.toolRotation?.schemaVersion !== 'orgmaster.ordinary-tool-image-rotation.v1') ||
      (!selectedDirectly && !options.smokeRotationRef)) throw new Error('TOOL_ROTATION_REF_INVALID')
  return true
}

export function bindDeployToolRotationAuthority(options, value) {
  return options.toolRotationRef ? { ...value, toolRotationRef: options.toolRotationRef } : value
}

export async function verifyDeployProductionRelease({ options, ...input }) {
  assertDeployToolRotationSelection(options, input.intent, input.values.infra)
  if (options.smokeRotationRef && canonicalize(options.smokeRotationRef) !== canonicalize(input.intent.infraReceiptRef)) throw new Error('SMOKE_ROTATION_REF_MISMATCH')
  if (options.infraReuseRef && canonicalize(options.infraReuseRef) !== canonicalize(input.intent.infraReceiptRef)) throw new Error('SMOKE_REUSE_REF_MISMATCH')
  if (input.values.infra?.mutationProfile === 'APP_INFRA_REUSE' && !options.infraReuseRef) throw new Error('SMOKE_REUSE_REF_REQUIRED')
  const verification = await verifyRoutineRelease({ ...input, toolRotationRef: options.toolRotationRef,
    executionMode: options.migrationOnly ? 'migration_only' : 'full_release' })
  if (options.smokeRotationRef || options.infraReuseRef) {
    if (!verification.smokeRotationContinuation) throw new Error('SMOKE_ROTATION_CONTINUATION_MISSING')
    verification.operatorSmokeRotationReadback = await readSmokeRotationProvider({ ...input, continuation: verification.smokeRotationContinuation })
    const expectedWorkflowRevision = verification.smokeRotationContinuation.workflowRevisionId
    if (expectedWorkflowRevision && verification.operatorSmokeRotationReadback.workflowRevisionId !== expectedWorkflowRevision) {
      throw new Error('SMOKE_WORKFLOW_CORRECTION_WORKFLOW_DRIFT')
    }
  }
  if (options.infraReuseRef) {
    if (verification.smokeRotationContinuation.evidenceScope !== 'OWNER_SEALED_APPLIED_ROTATION_REUSE') throw new Error('SMOKE_REUSE_RECEIPT_INVALID')
    const receipt = input.values.infra
    const rotation = (await input.transport.readJson(receipt.reusedInfraReceiptRef, input.profile.artifact.releaseBucket)).value
    verification.operatorInfraReuseStateReadback = await readSmokeReuseProviderState({ ...input, rotation, sourceRevision: input.intent.sourceRevision })
    if (canonicalize(verification.operatorInfraReuseStateReadback.liveTemplates) !== canonicalize(receipt.liveTemplates)) throw new Error('SMOKE_REUSE_PROVIDER_CAS_CHANGED')
    const current = verification.operatorSmokeRotationReadback
    const recorded = receipt.providerReadback
    if (['workflowName', 'workflowRevisionId', 'workflowSourceSha256', 'secretId', 'exactNumericVersion', 'secretState']
      .some((field) => canonicalize(current[field]) !== canonicalize(recorded[field]))) throw new Error('SMOKE_REUSE_PROVIDER_CAS_CHANGED')
  }
  return verification
}

export function ownerWorkflowDispatchArgs(profile, releaseCapsuleRef, executionMode) {
  assertOwnerExecutionMode(profile, { OWNER_EXECUTION_MODE: executionMode })
  return ['workflow', 'run', profile.workflow.path, '--repo', profile.application.repository, '--ref', profile.application.branch,
    '-f', `releaseCapsuleRef=${releaseCapsuleRef}`, '-f', `executionMode=${executionMode}`]
}

export async function resumeDeployProductionRelease({ options, git, profile, transport, service, baselineIntentRef,
  previousRevision, sourceIdentitySha256, buildMigrationBundle, verifySource, dispatch }) {
  if (!options.resumeCapsuleRef || options.migrationOnly || options.prepareOnly) throw new Error('MIGRATION_CONTINUATION_OPTIONS_INVALID')
  await verifySource()
  transport.assertServiceSettled(service, 'MIGRATION_CONTINUATION_BASELINE_MISMATCH')
  const continuation = await verifyMigrationOnlyContinuation({ profile, transport, validateIntent: assertDev040ReleaseIntent,
    capsuleRef: options.resumeCapsuleRef.uri, capsuleSha256: options.resumeCapsuleRef.sha256,
    sourceRevision: git.sourceRevision, expectedSourceSha256: sourceIdentitySha256, buildMigrationBundle,
    baselineIntentRef, previousRevision })
  const sealedIntent=(await transport.readJson(options.resumeCapsuleRef,profile.artifact.releaseBucket,['receipts'])).value
  const maintenance=await verifyDbFreeMaintenance({intent:sealedIntent,profile,transport,service,verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
  if (!maintenance && transport.effectiveRevision(service) !== previousRevision) throw new Error('MIGRATION_CONTINUATION_BASELINE_MISMATCH')
  if (!options.check) await dispatch(ownerWorkflowDispatchArgs(profile, continuation.releaseCapsuleRef, 'full_release'))
  return { ...continuation, status: options.check ? 'CONTINUATION_READY' : 'DISPATCHED', executionMode: 'full_release', releaseAuthority: false }
}

async function main() {
  const options = parseDeployProductionArgs(process.argv.slice(2))
  const profile = JSON.parse(readGitBlob(root, 'config/release/dev040-orgmaster-independent-production-v3.json'))
  const n1c = JSON.parse(readGitBlob(root, 'config/dev-010/n1c-orgmaster.json'))
  assertDev040V3Profile(profile, n1c)
  if (options.dev057ProjedPrincipalAppend && !options.migrationOnly) throw new Error('DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED')
  const git = readGitAuthority(root, profile)
  // Capture credentials in memory only. No runtime secrets or refresh tokens are read locally.
  const token = process.env.GOOGLE_OAUTH_ACCESS_TOKEN || (process.platform === 'win32'
    ? command('pwsh', ['-NoProfile', '-Command', 'gcloud auth print-access-token'])
    : command('gcloud', ['auth', 'print-access-token']))
  const transport = createOwnerTransport({ token })
  const head = await transport.readBytes(`gs://${profile.artifact.releaseBucket}/control/active.json`, { prefixes: ['control'] })
  const control = JSON.parse(head.bytes)
  const { controlSha256, ...core } = control
  if (controlSha256 !== sha256(canonicalize(core)) || control.state !== 'FINALIZED' || control.ownerApplicationId !== 'orgmaster' || control.service !== profile.target.serviceName || !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(control.releaseId)) throw new Error('ROUTINE_CONTROL_NOT_FINALIZED')
  const previousIntent = await transport.readBytes(`gs://${profile.artifact.releaseBucket}/receipts/releases/${control.releaseId}/release-intent.json`, { prefixes: ['receipts'] })
  const baselineIntentRef = await resolveRoutineControlBaseline({ profile, transport, control, attempt: { ...previousIntent, value: JSON.parse(previousIntent.bytes) } })
  const baseline = await readRoutineBaseline({ profile, transport, baselineIntentRef })
  const previousRevision = baseline.activeRevision
  if (control.result === 'RELEASED' && (baseline.intent.sourceRevision !== control.sourceRevision || previousRevision !== control.candidateRevision)) throw new Error('ROUTINE_CONTROL_JOIN_INVALID')
  const maintenancePreActivation=['PRE_ACTIVATION_ABORTED','ROLLED_BACK'].includes(control.result)&&JSON.parse(previousIntent.bytes).dbFreeMaintenance
  if(maintenancePreActivation&&!options.dbFreeMaintenanceRef&&!options.resumeCapsuleRef)throw new Error('DEV038_MAINTENANCE_BINDING_REQUIRED')
  const principalPreActivation = control.result === 'PRE_ACTIVATION_ABORTED'
    && previousIntent && JSON.parse(previousIntent.bytes).principalOnlyRecovery
  if (control.result !== 'RELEASED' && previousRevision !== (principalPreActivation||maintenancePreActivation
    ? JSON.parse(previousIntent.bytes).previousRevision : control.previousRevision)) throw new Error('ROUTINE_CONTROL_JOIN_INVALID')
  if ((baseline.repair || principalPreActivation || options.dev014PrincipalLifecycleV2Remediation) && !options.principalOnlyRecoveryRef) throw new Error('PRINCIPAL_ONLY_RECOVERY_REQUIRED')
  const service = await transport.getService(profile)
  const buildMigrationBundle = async (revision, context = {}) => buildDev040OwnerMigrationBundle(profile, buildOrgmasterPackage(n1c),
    new Map([...profile.migrations.entries,...ERP_EXPENSE_ENTRIES,...(revisionHasNameReader(root,revision)?[PROJET_NAME_ENTRY]:[]),...(revisionHasNameReader(root,revision,UNIFIED_ROOT_ENTRY)?UNIFIED_ROOT_ENTRIES:[]),...(revisionHasNameReader(root,revision,RELEASE_NOTICE_ENTRY)?[RELEASE_NOTICE_ENTRY]:[]),...(revisionHasNameReader(root,revision,EFFECTIVE_ENTRY)?[EFFECTIVE_ENTRY]:[]),...AI_ACCESS_ENTRIES.filter(entry=>revisionHasNameReader(root,revision,entry)),...GOVERNANCE_READ_ENTRIES,...LOGIN_PERFORMANCE_ENTRIES].map((entry) => [entry.path, readGitBlob(root, entry.path, revision)])), revision, context)
  if (options.resumeCapsuleRef) {
    const result = await resumeDeployProductionRelease({ options, git, profile, transport, service, baselineIntentRef,
      previousRevision, sourceIdentitySha256: sha256(createGitSourceIdentity(root, git.sourceRevision)), buildMigrationBundle,
      verifySource: async () => {
        const proof = await verifyOfficialMergedSource({ repository: profile.application.repository, branch: profile.application.branch,
          revision: git.sourceRevision, sourceTree: git.sourceTree, token: process.env.GITHUB_TOKEN || command('gh', ['auth', 'token']), rulesetId: 24077876 })
        const checks = JSON.parse(command('gh', ['api', `repos/${profile.application.repository}/commits/${git.sourceRevision}/check-runs?per_page=100`]))
        assertRequiredToolSourceQc(checks, git.sourceRevision)
        return proof
      },
      dispatch: args => command('gh', args) })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return
  }
  const observedAt = new Date().toISOString()
  const releaseId = options.dbFreeMaintenanceRef ? options.dbFreeMaintenanceRef.uri.split('/').at(-2) : `ORGMASTER-REL-${observedAt.replace(/[^0-9]/gu, '')}-${git.sourceRevision.slice(0, 7).toUpperCase()}`
  const deadlineAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()
  const migrationBundle = await buildMigrationBundle(git.sourceRevision, {
      releaseMode: selectDeployMigrationMode(options,profile,baseline.bundle?.value),
      ...(!options.dev057ErpExpenseAppend&&baseline.bundle?.value?.entries?.at(-1)?.version==='dev057-orgmaster-127'
        ? {expectedManifestSha256:baseline.bundle.value.manifestSha256} : {}),
      executionMode: options.migrationOnly ? 'migration_only' : 'full_release',
    })
  let sourceLock = buildSourceFreeze({ profile, releaseId, observedAt, git, sourceIdentityBytes: createGitSourceIdentity(root, git.sourceRevision), migrationBundle })
  if (options.freezeMaintenanceSource) {
    const result = await freezeLoginMaintenanceSource({ profile, sourceLock, baselineBundle: baseline.bundle.value,
      bundle: migrationBundle.bundle, check: options.check, transport, verifySource: async () => {
        await verifyOfficialMergedSource({ repository: profile.application.repository, branch: profile.application.branch,
          revision: git.sourceRevision, sourceTree: git.sourceTree, token: process.env.GITHUB_TOKEN || command('gh', ['auth', 'token']), rulesetId: 24077876 })
        assertRequiredToolSourceQc(JSON.parse(command('gh', ['api', `repos/${profile.application.repository}/commits/${git.sourceRevision}/check-runs?per_page=100`])), git.sourceRevision)
      } })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return
  }
  const maintenanceProof = options.dbFreeMaintenanceRef
    ? (await transport.readJson(options.dbFreeMaintenanceRef, profile.artifact.releaseBucket, ['receipts'])).value : null
  if (options.dev057LoginPerformanceAppend) {
    const frozen = await transport.readJson(maintenanceProof.sourceLockRef, profile.artifact.releaseBucket, ['receipts'])
    sourceLock = assertLoginMaintenanceSource(sourceLock, frozen.value, maintenanceProof.sourceLockRef, profile.artifact.releaseBucket)
  }
  let appArtifactReuse = null
  if (options.reuseAbortedAppArtifact) {
    if (control.result !== 'PRE_ACTIVATION_ABORTED') throw new Error('APP_ARTIFACT_REUSE_ABORT_REQUIRED')
    const attemptedIntent = JSON.parse(previousIntent.bytes)
    const sourceProof = await verifyOfficialMergedSource({ repository: profile.application.repository,
      branch: profile.application.branch, revision: git.sourceRevision, sourceTree: git.sourceTree,
      token: process.env.GITHUB_TOKEN || command('gh', ['auth', 'token']), rulesetId: 24077876 })
    const checks = JSON.parse(command('gh', ['api', `repos/${profile.application.repository}/commits/${git.sourceRevision}/check-runs?per_page=100`]))
    assertRequiredToolSourceQc(checks, git.sourceRevision)
    sourceProof.requiredSourceQc = 'SUCCESS'
    appArtifactReuse = await buildAbortedAppArtifactReuse({ root, profile, transport,
      releaseSourceRevision: git.sourceRevision, attemptedIntent, attemptedIntentRef: previousIntent.ref, sourceProof })
  }
  const previousRuntime = baseline.runtime.value.runtimeConfig ?? baseline.runtime.value
  const previousMode = previousRuntime.plainEnvironment?.ORGMASTER_JENFU_SSO_HANDOFF_MODE ?? null
  let plainEnvironment = options.dev014Activate || options.dev014PrincipalLifecycleV2Remediation ? resolvePlainEnvironment(profile, previousRuntime.plainEnvironment, {}) : previousRuntime.plainEnvironment
  if (options.dev074AiConnectionAppend) plainEnvironment = { ...plainEnvironment, ...AI_PRODUCTION_ENV }
  if ((options.migrationOnly && options.dev057ProjedExternalAppend && options.schemaPredecessorRef)
    || appArtifactReuse?.appliedSchema) {
    // The capsule freezes the future candidate target. Provider readback still
    // verifies the unchanged RELEASED runtime, including its missing caller pins.
    plainEnvironment = planDev057CallerEnvironment(profile, plainEnvironment)
  }
  if (options.dev070AdministrationAppend && isFmsDeliveryAppend(baseline.bundle.value.entries, profile)) {
    plainEnvironment = { ...plainEnvironment, [ORGMASTER_FMS_DELIVERY_FLAG]: 'true' }
  }
  let lifecycleEnablement = null
  if (options.dev014PrincipalLifecycleEnable) {
    const sourceProof = await verifyOfficialMergedSource({repository:profile.application.repository,
      branch:profile.application.branch,revision:git.sourceRevision,sourceTree:git.sourceTree,
      token:process.env.GITHUB_TOKEN || command('gh',['auth','token']),rulesetId:24077876})
    lifecycleEnablement = await readLifecycleActivationPrerequisites({sourceProof,transport})
    plainEnvironment = resolvePlainEnvironment(profile,previousRuntime.plainEnvironment,{ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED:'true'})
  }
  let transition = null
  if (options.handoffMode !== null) {
    const expectedAction = previousMode === null && options.handoffMode === 'off' ? 'guard' : previousMode === 'off' && options.handoffMode === 'on' ? 'activate' : previousMode === 'on' && options.handoffMode === 'off' ? 'rollback' : null
    if (!expectedAction || options.action !== expectedAction) throw new Error('DEV013_CONTROLLED_TRANSITION_INPUT_INVALID')
    plainEnvironment = resolvePlainEnvironment(profile, previousRuntime.plainEnvironment, { ORGMASTER_JENFU_SSO_HANDOFF_MODE: options.handoffMode })
    transition = { field: 'ORGMASTER_JENFU_SSO_HANDOFF_MODE', from: previousMode, to: options.handoffMode, action: options.action, predecessorReceiptRef: options.predecessorReceiptRef }
  }
  const previousControlledEnvironment = { ORGMASTER_JENFU_SSO_HANDOFF_MODE: previousMode }
  const controlledEnvironment = { ORGMASTER_JENFU_SSO_HANDOFF_MODE: options.handoffMode }
  const sequenceStep = transition ? dev013L4SequenceStep(profile.application.id, transition, previousControlledEnvironment, controlledEnvironment) : null
  const predecessorEvidence = transition ? await verifyDev013Predecessor(transport, transition.predecessorReceiptRef, profile, observedAt, sequenceStep) : null
  if (transition && Date.parse(deadlineAt) > Date.parse(predecessorEvidence.sequenceRoot.expiresAt)) throw new Error('DEV013_TRANSITION_AUTHORIZATION_WINDOW_INVALID')
  const runtimeConfig = buildRuntimeConfigReceipt({ profile, releaseId, sourceLock, plainEnvironment, secretVersions: previousRuntime.secretVersions, observedAt })
  const authority = { ownerApplicationId: 'orgmaster', projectId: profile.target.projectId, sourceRevision: git.sourceRevision, releaseId, environment: 'production', baselineIntentRef, expiresAt: deadlineAt, observedAt, status: 'PASS', releaseAuthority: true, evidenceScope: 'PRODUCTION_BOUND', remainingHumanAction: 0, ...(predecessorEvidence ? { predecessorEvidence } : {}) }
  const dev014Activation = options.dev014Activate ? {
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
  } : null
  const dev014Remediation = options.dev014ContractRemediation ? {
    kind: 'MANAGED_IDENTITY_LIFECYCLE_CONTRACT_COMPLETION',
    migrationVersion: 'dev014-orgmaster-016',
    contractVersion: 'jenfu.orgmaster-contract.managed-identity-lifecycle.v1',
    consumerApplicationId: 'platform',
  } : null
  const dev014ApplicationRegistrationRemediation = options.dev014ApplicationRegistrationRemediation ? {
    kind: 'MANAGED_IDENTITY_INVALIDATION_APPLICATION_REGISTRATION',
    migrationVersion: 'dev014-orgmaster-017',
    requiredApplications: ['ai-pdm', 'orgmaster', 'platform'],
    sourceIdFields: ['applicationId', 'id'],
  } : null
  const dev014ActivationContractRemediation = options.dev014ActivationContractRemediation ? {
    kind: 'LOGIN_FIXTURE_EMPLOYEE_ACTIVATION_CONTRACT',
    migrationVersion: 'dev014-orgmaster-019',
    functionSignature: 'orgmaster_core.assert_employee_activation_v1(text,text)',
    viewSignature: 'orgmaster_core.v_current_workspace_employees_v1',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
  } : null
  const dev014ProjectionContractRemediation = options.dev014ProjectionContractRemediation ? {
    kind: 'CURRENT_PROJECTION_CONTRACT_CORRECTION',
    migrationVersion: 'dev014-orgmaster-020',
    contractViews: [
      'orgmaster_contract.v_ai_pdm_entitlement_authority_v1',
      'orgmaster_contract.v_ai_pdm_effective_role_assignments_v1',
      'orgmaster_contract.v_portal_app_visibility_v1',
    ],
    applicationId: 'ai-pdm',
  } : null
  const dev014ManagedPrincipalProjectionRemediation = options.dev014ManagedPrincipalProjectionRemediation ? {
    kind: 'MANAGED_PRINCIPAL_PROJECTION_CONTRACT_CORRECTION',
    migrationVersions: ['dev014-orgmaster-022', 'dev014-orgmaster-023'],
    producerView: 'orgmaster_contract.v_active_principal_mappings_v1',
    adapterViews: ['orgmaster_contract.v_active_principal_accounts_v1'],
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
  } : null
  const dev057WriterFenceRemediation = options.dev057WriterFenceRemediation ? {
    kind: 'IDENTITY_GRANT_WRITER_FENCE',
    migrationVersion: 'dev057-orgmaster-021',
    contractViews: ['orgmaster_contract.v_active_principal_mappings_v1', 'orgmaster_contract.v_portal_app_visibility_v1'],
    serializationRow: 'orgmaster_core.managed_identity_admission_authority.singleton',
    concurrencyCases: ['governance-publication-before-bind', 'bind-before-governance-publication'],
    applicationId: 'ai-pdm',
  } : null
  const dev057PrincipalContractRemediation = options.dev057PrincipalContractRemediation ? DEV057_PRINCIPAL_CONTRACT_REMEDIATION : null
  const dev057CutoverSourceRemediation = options.dev057CutoverSourceRemediation ? DEV057_CUTOVER_SOURCE_REMEDIATION : null
  const dev057PrincipalGrantsV3Remediation = options.dev057PrincipalGrantsV3Remediation ? DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION : null
  const dev057PrincipalGrantsV4Remediation = options.dev057PrincipalGrantsV4Remediation ? DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION : null
  const dev014PrincipalLifecycleV2Remediation = options.dev014PrincipalLifecycleV2Remediation ? DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION : null
  const dev057EmployeeNumberCommandReceiptV2Remediation = options.dev057EmployeeNumberCommandReceiptV2Remediation ? DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION : null
  const dev014LoginFixtureCorrection = options.dev014LoginFixtureCorrection ? {
    kind: 'LOGIN_FIXTURE_ACTIVATION_CONTRACT_CORRECTION',
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
    infrastructureBinding: 'EXACT_RECEIPT_SOURCE_FINGERPRINT',
  } : null
  // Freeze the exact finalized abort in the two immutable prerequisite receipts.
  // The existing quiescence CAS checks the unchanged active head before dispatch;
  // later owner stages use these refs after active control belongs to this run.
  const appliedAbortInfraBaseline = options.dev014PrincipalLifecycleV2Remediation && control.result === 'PRE_ACTIVATION_ABORTED'
    && canonicalize(JSON.parse(previousIntent.bytes).infraReceiptRef) !== canonicalize(baseline.intent.infraReceiptRef)
    ? {attemptIntentRef:previousIntent.ref,infraReceiptRef:JSON.parse(previousIntent.bytes).infraReceiptRef,controlSnapshot:structuredClone(control)} : null
  const lifecycleV2Authority = lifecycleEnablement
    ? {devId:'DEV-014',slice:'014-PRINCIPAL-LIFECYCLE-ENABLE',enablement:lifecycleEnablement}
    : dev014PrincipalLifecycleV2Remediation ? { devId: 'DEV-014', slice: '014-PRINCIPAL-LIFECYCLE-V2', remediation: dev014PrincipalLifecycleV2Remediation, ...(appliedAbortInfraBaseline ? {appliedAbortInfraBaseline} : {}) } : {}
  const dev058Authority = options.dev058RolePolicyAppend ? { devId: 'DEV-058', slice: '058-ROLE-POLICY', remediation: DEV058_ROLE_POLICY_REMEDIATION } : {}
  const dev059Authority = options.dev038GreaseTrapAppend ? {devId:'DEV-038',slice:GREASE_TRAP_SLICE,remediation:GREASE_TRAP_REMEDIATION} : options.dev059AdminScopeAppend ? { devId:'DEV-059', slice:ADMIN_SCOPE_SLICE, remediation:ADMIN_SCOPE_REMEDIATION } : options.dev059FmsAuthorityAppend ? { devId: 'DEV-059', slice: '059-FMS-AUTHORITY', remediation: DEV059_FMS_AUTHORITY_REMEDIATION } : {}
  const dev057ProjedAuthority = options.dev057ProjedUsersAppend ? {devId:'DEV-057',slice:'057-PROJED-USERS',remediation:DEV057_USERS_REMEDIATION} : options.dev057ProjedExternalAppend ? { devId: 'DEV-057', slice: '057-PROJED-EXTERNAL', remediation: DEV057_EXTERNAL_REMEDIATION,
    ...(options.schemaPredecessorRef ? { schemaPredecessorRef: options.schemaPredecessorRef } : {}) } : options.dev057ProjedPrincipalAppend ? { devId: 'DEV-057', slice: '057-PROJED-PRINCIPAL', remediation: DEV057_PROJED_REMEDIATION } : {}
  const dev070Authority=options.aiAccessAppend ? {devId:"DEV-075",slice:AI_ACCESS_SLICE,remediation:AI_ACCESS_REMEDIATION} : options.effectiveAppend ? {devId:'DEV-025',slice:EFFECTIVE_SLICE,remediation:EFFECTIVE_REMEDIATION} : options.noticeAppend ? {devId:'DEV-025',slice:NOTICE_SLICE,remediation:NOTICE_REMEDIATION} : options.dev074AiConnectionAppend ? {devId:'DEV-074',slice:AI_CONNECTION_SLICE,remediation:AI_CONNECTION_REMEDIATION} : options.dev057LoginPerformanceAppend ? {devId:'DEV-057',slice:LOGIN_PERFORMANCE_SLICE,remediation:LOGIN_PERFORMANCE_REMEDIATION} : options.dev057GovernanceReadAppend ? {devId:"DEV-057",slice:GOVERNANCE_READ_SLICE,remediation:GOVERNANCE_READ_REMEDIATION} : options.dev070UnifiedRootAppend ? {devId:"DEV-070",slice:UNIFIED_ROOT_SLICE,remediation:UNIFIED_ROOT_REMEDIATION} : options.dev057ProjetNameAppend ? {devId:"DEV-057",slice:PROJET_NAME_SLICE,remediation:PROJET_NAME_REMEDIATION} : options.dev057ErpExpenseAppend ? {devId:"DEV-057",slice:ERP_EXPENSE_SLICE,remediation:ERP_EXPENSE_REMEDIATION} : options.dev057EmployeeDeadlineAppend ? {
    devId:'DEV-057',slice:EMPLOYEE_DEADLINE_SLICE,remediation:EMPLOYEE_DEADLINE_REMEDIATION,schemaPredecessorRef:options.schemaPredecessorRef,
  } : options.dev057ProjetSigninAppend?{devId:'DEV-057',slice:PROJET_SIGNIN_SLICE,remediation:PROJET_SIGNIN_REMEDIATION}:options.dev057UnifiedPdmAppend?{devId:'DEV-057',slice:UNIFIED_PDM_SLICE,remediation:UNIFIED_PDM_REMEDIATION}:options.dev057CentralEmployeeAppend?{devId:'DEV-057',slice:CENTRAL_EMPLOYEE_SLICE,remediation:CENTRAL_EMPLOYEE_REMEDIATION}:options.dev057ProjedEmployeeLinkAppend?{devId:'DEV-057',slice:EMPLOYEE_LINK_SLICE,remediation:EMPLOYEE_LINK_REMEDIATION}:options.dev070AppAdminFullAppend?{devId:'DEV-070',slice:APP_ADMIN_FULL_SLICE,remediation:APP_ADMIN_FULL_REMEDIATION}:options.dev070GovernanceUpdateAppend?{devId:'DEV-070',slice:GOVERNANCE_UPDATE_SLICE,remediation:GOVERNANCE_UPDATE_REMEDIATION}:options.dev038GreaseAdminAppend?{devId:'DEV-038',slice:GREASE_ADMIN_SLICE,remediation:GREASE_ADMIN_REMEDIATION}:options.dev070CanonicalWriteAppend?{devId:'DEV-070',slice:CANONICAL_WRITE_SLICE,remediation:CANONICAL_WRITE_REMEDIATION}:options.dev070FullAccessAppend?{devId:'DEV-070',slice:FULL_ACCESS_SLICE,remediation:FULL_ACCESS_REMEDIATION}:options.dev070FmsProjectionCurrentAppend?{devId:'DEV-070',slice:'070-FMS-PROJECTION-CURRENT',remediation:FMS_PROJECTION_CURRENT_REMEDIATION}:options.dev070AdministrationAppend?{devId:'DEV-070',slice:'070-ADMINISTRATION',remediation:DEV070_ADMINISTRATION_REMEDIATION}:{}
  const dev060Authority = options.dev060FmsCatalogActivationAppend ? { devId: 'DEV-060', slice: '060-FMS-CATALOG-ACTIVATION', remediation: DEV060_FMS_CATALOG_ACTIVATION_REMEDIATION } : {}
  const authorization = bindDeployToolRotationAuthority(options, { ...authority, ...lifecycleV2Authority, ...dev058Authority, ...dev059Authority, ...dev060Authority, ...dev070Authority, ...dev057ProjedAuthority, schemaVersion: transition ? 'jenfu.dev013.l4-owner-transition-authorization.v1' : 'orgmaster.routine-release-authorization.v1', authorizationBasis: transition ? 'OPERATOR_INVOKED_DEV013_L4' : 'OPERATOR_INVOKED_DEPLOY_PRODUCTION', ...(appArtifactReuse ? { appArtifactReuse } : {}), ...(dev014Activation ? { devId: 'DEV-014', slice: '014-LOGIN', activation: dev014Activation } : {}), ...(dev014Remediation ? { devId: 'DEV-014', slice: '014-PRODUCER-CONTRACT', remediation: dev014Remediation } : {}), ...(dev014ApplicationRegistrationRemediation ? { devId: 'DEV-014', slice: '014-APPLICATION-REGISTRATION', remediation: dev014ApplicationRegistrationRemediation } : {}), ...(dev014ActivationContractRemediation ? { devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CONTRACT', remediation: dev014ActivationContractRemediation } : {}), ...(dev014ProjectionContractRemediation ? { devId: 'DEV-014', slice: '014-PROJECTION-CONTRACT', remediation: dev014ProjectionContractRemediation } : {}), ...(dev014ManagedPrincipalProjectionRemediation ? { devId: 'DEV-014', slice: '014-MANAGED-PRINCIPAL-PROJECTION', remediation: dev014ManagedPrincipalProjectionRemediation } : {}), ...(dev014LoginFixtureCorrection ? { devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CORRECTION', correction: dev014LoginFixtureCorrection } : {}), ...(dev057WriterFenceRemediation ? { devId: 'DEV-057', slice: '057-WRITER-FENCE', remediation: dev057WriterFenceRemediation } : {}), ...(dev057PrincipalContractRemediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-CONTRACT', remediation: dev057PrincipalContractRemediation } : {}), ...(dev057CutoverSourceRemediation ? { devId: 'DEV-057', slice: '057-CUTOVER-SOURCE', remediation: dev057CutoverSourceRemediation } : {}), ...(dev057PrincipalGrantsV3Remediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V3', remediation: dev057PrincipalGrantsV3Remediation } : {}), ...(dev057PrincipalGrantsV4Remediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V4', remediation: dev057PrincipalGrantsV4Remediation } : {}), ...(dev057EmployeeNumberCommandReceiptV2Remediation ? { devId: 'DEV-057', slice: '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2', remediation: dev057EmployeeNumberCommandReceiptV2Remediation } : {}) })
  const readiness = bindDeployToolRotationAuthority(options, transition
    ? { ...authority, schemaVersion: 'jenfu.dev013.l4-owner-transition-readiness.v2', devId: 'DEV-013', slice: '013-R1', sequenceRoot: predecessorEvidence.sequenceRoot, sequenceStep, previousControlledEnvironment, controlledEnvironment, transition }
    : { ...authority, ...lifecycleV2Authority, ...dev058Authority, ...dev059Authority, ...dev060Authority, ...dev070Authority, ...dev057ProjedAuthority, schemaVersion: 'orgmaster.routine-release-readiness.v1', ...(appArtifactReuse ? { appArtifactReuse } : {}), ...(dev014Activation ? { devId: 'DEV-014', slice: '014-LOGIN', activation: dev014Activation } : {}), ...(dev014Remediation ? { devId: 'DEV-014', slice: '014-PRODUCER-CONTRACT', remediation: dev014Remediation } : {}), ...(dev014ApplicationRegistrationRemediation ? { devId: 'DEV-014', slice: '014-APPLICATION-REGISTRATION', remediation: dev014ApplicationRegistrationRemediation } : {}), ...(dev014ActivationContractRemediation ? { devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CONTRACT', remediation: dev014ActivationContractRemediation } : {}), ...(dev014ProjectionContractRemediation ? { devId: 'DEV-014', slice: '014-PROJECTION-CONTRACT', remediation: dev014ProjectionContractRemediation } : {}), ...(dev014ManagedPrincipalProjectionRemediation ? { devId: 'DEV-014', slice: '014-MANAGED-PRINCIPAL-PROJECTION', remediation: dev014ManagedPrincipalProjectionRemediation } : {}), ...(dev014LoginFixtureCorrection ? { devId: 'DEV-014', slice: '014-LOGIN-FIXTURE-CORRECTION', correction: dev014LoginFixtureCorrection } : {}), ...(dev057WriterFenceRemediation ? { devId: 'DEV-057', slice: '057-WRITER-FENCE', remediation: dev057WriterFenceRemediation } : {}), ...(dev057PrincipalContractRemediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-CONTRACT', remediation: dev057PrincipalContractRemediation } : {}), ...(dev057CutoverSourceRemediation ? { devId: 'DEV-057', slice: '057-CUTOVER-SOURCE', remediation: dev057CutoverSourceRemediation } : {}), ...(dev057PrincipalGrantsV3Remediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V3', remediation: dev057PrincipalGrantsV3Remediation } : {}), ...(dev057PrincipalGrantsV4Remediation ? { devId: 'DEV-057', slice: '057-PRINCIPAL-GRANTS-V4', remediation: dev057PrincipalGrantsV4Remediation } : {}), ...(dev057EmployeeNumberCommandReceiptV2Remediation ? { devId: 'DEV-057', slice: '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2', remediation: dev057EmployeeNumberCommandReceiptV2Remediation } : {}) })
  const infraReceiptRef = selectDeployInfrastructureRef(options, baseline)
  const values = { sourceLock, runtimeConfig, authorization, readiness,
    foundation: (await transport.readJson(baseline.intent.foundationReceiptRef, profile.artifact.releaseBucket)).value,
    infra: (await transport.readJson(infraReceiptRef, profile.artifact.releaseBucket)).value }
  const uri = (name) => `gs://${profile.artifact.releaseBucket}/receipts/releases/${releaseId}/${name}.json`
  const ref = (name, value) => ({ uri: uri(name), sha256: sha256(Buffer.from(`${canonicalize(value)}\n`)) })
  let principalOnlyRecovery = null
  if (options.principalOnlyRecoveryRef) {
    const proof = await transport.readJson(options.principalOnlyRecoveryRef, profile.artifact.releaseBucket, ['receipts'])
    principalOnlyRecovery = { revision: proof.value.recoveryRevision, imageDigest: proof.value.imageDigest,
      serviceUid: proof.value.serviceUid, receiptRef: options.principalOnlyRecoveryRef }
    const recoveryRevision = await transport.getRevision(profile, principalOnlyRecovery.revision)
    assertPrincipalOnlyRecoveryReadback({ intent: { sourceRevision: git.sourceRevision, previousRevision, principalOnlyRecovery },
      profile, proof: proof.value, service, revision: recoveryRevision })
  }
  let dbFreeMaintenance=null
  if(options.dbFreeMaintenanceRef){
    const proof=maintenanceProof
    dbFreeMaintenance={receiptRef:options.dbFreeMaintenanceRef,holdingRevision:proof.holdingRevision,holdingImageDigest:proof.holdingImageDigest,serviceUid:proof.serviceUid}
    const preparedIntent={releaseId,ownerApplicationId:profile.application.id,sourceRevision:git.sourceRevision,previousRevision,baselineIntentRef,dbFreeMaintenance}
    assertDbFreeMaintenanceBinding(preparedIntent,profile.artifact.releaseBucket)
    await verifyDbFreeMaintenance({intent:preparedIntent,profile,transport,service,
      allowOriginal:!options.dev057LoginPerformanceAppend || options.migrationOnly || options.prepareOnly || options.check,
      verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
  }
  const input = { ...(dbFreeMaintenance?{dbFreeMaintenance}:{}), ...(principalOnlyRecovery ? { principalOnlyRecovery } : {}), baselineIntentRef, previousRevision, deadlineAt, sourceLockRef: ref('source-lock', sourceLock), runtimeConfigRef: ref('runtime-config', runtimeConfig), authorizationPolicyRef: ref('owner-authorization', authorization), readinessReceiptRef: ref('owner-readiness', readiness), foundationReceiptRef: baseline.intent.foundationReceiptRef, infraReceiptRef }
  const intent = buildReleaseIntent({ profile, releaseId, input, sourceLock, prerequisiteValues: values, validateIntent: assertDev040ReleaseIntent })
  const verification = await verifyDeployProductionRelease({ options, root, profile, transport, intent, values, service, buildMigrationBundle })
  if (options.check) {
    process.stdout.write(`${JSON.stringify({ status: 'READY', releaseAuthority: false, executionMode: options.migrationOnly ? 'migration_only' : 'full_release', sourceRevision: git.sourceRevision, previousRevision: intent.previousRevision, verification })}\n`)
    return
  }
  for (const [name, value] of [['source-lock', sourceLock], ['runtime-config', runtimeConfig], ['owner-authorization', authorization], ['owner-readiness', readiness]]) await transport.putJson(uri(name), value, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  const result = await transport.putJson(uri('release-intent'), intent, { bucket: profile.artifact.releaseBucket, prefix: 'receipts' })
  const releaseCapsuleRef = `${result.ref.uri}#sha256=${result.ref.sha256}`
  if (options.dev014PrincipalLifecycleV2Remediation && !options.prepareOnly) {
    const sourceProof = await verifyOfficialMergedSource({ repository: profile.application.repository,
      branch: profile.application.branch, revision: git.sourceRevision, sourceTree: git.sourceTree,
      token: process.env.GITHUB_TOKEN || command('gh', ['auth', 'token']), rulesetId: 24077876 })
    await executePrincipalLifecycleQuiescence({ profile, intent, values, sourceProof,
      controlReadback: head, transport })
  }
  const executionMode = options.migrationOnly ? 'migration_only' : 'full_release'
  if (!options.prepareOnly) command('gh', ownerWorkflowDispatchArgs(profile, releaseCapsuleRef, executionMode))
  process.stdout.write(`${JSON.stringify({ status: options.prepareOnly ? 'PREPARED' : 'DISPATCHED', executionMode, releaseId, sourceRevision: git.sourceRevision, releaseCapsuleRef, databaseAction: verification.migrationDisposition, controlledTransition: (options.dev074AiConnectionAppend ? AI_CONNECTION_REMEDIATION : null) ?? (options.dev057LoginPerformanceAppend ? LOGIN_PERFORMANCE_REMEDIATION : null) ?? (options.dev057GovernanceReadAppend ? GOVERNANCE_READ_REMEDIATION : null) ?? (options.aiAccessAppend ? AI_ACCESS_REMEDIATION : null) ?? (options.effectiveAppend ? EFFECTIVE_REMEDIATION : null) ?? (options.noticeAppend ? NOTICE_REMEDIATION : null) ?? (options.dev070UnifiedRootAppend ? UNIFIED_ROOT_REMEDIATION : null) ?? (options.dev057ProjetNameAppend ? PROJET_NAME_REMEDIATION : null) ?? (options.dev057ErpExpenseAppend ? ERP_EXPENSE_REMEDIATION : null) ?? (options.dev057EmployeeDeadlineAppend ? EMPLOYEE_DEADLINE_REMEDIATION : null) ?? (options.dev057ProjetSigninAppend?PROJET_SIGNIN_REMEDIATION:null) ?? (options.dev057UnifiedPdmAppend?UNIFIED_PDM_REMEDIATION:null) ?? (options.dev057CentralEmployeeAppend?CENTRAL_EMPLOYEE_REMEDIATION:null) ?? (options.dev057ProjedEmployeeLinkAppend?EMPLOYEE_LINK_REMEDIATION:null) ?? (options.dev070AppAdminFullAppend?APP_ADMIN_FULL_REMEDIATION:null) ?? (options.dev070GovernanceUpdateAppend?GOVERNANCE_UPDATE_REMEDIATION:null) ?? (options.dev038GreaseTrapAppend ? GREASE_TRAP_REMEDIATION : null) ?? (options.dev059AdminScopeAppend ? ADMIN_SCOPE_REMEDIATION : null) ?? (options.dev057ProjedUsersAppend ? DEV057_USERS_REMEDIATION : null) ?? (options.dev057ProjedExternalAppend ? DEV057_EXTERNAL_REMEDIATION : null) ?? (options.dev057ProjedPrincipalAppend ? DEV057_PROJED_REMEDIATION : null) ?? (options.dev058RolePolicyAppend ? DEV058_ROLE_POLICY_REMEDIATION : null) ?? (options.dev059FmsAuthorityAppend ? DEV059_FMS_AUTHORITY_REMEDIATION : null) ?? (options.dev060FmsCatalogActivationAppend ? DEV060_FMS_CATALOG_ACTIVATION_REMEDIATION : null) ?? (options.dev038GreaseAdminAppend?GREASE_ADMIN_REMEDIATION:null) ?? (options.dev070CanonicalWriteAppend?CANONICAL_WRITE_REMEDIATION:null) ?? (options.dev070FullAccessAppend?FULL_ACCESS_REMEDIATION:null) ?? (options.dev070FmsProjectionCurrentAppend?FMS_PROJECTION_CURRENT_REMEDIATION:null) ?? (options.dev070AdministrationAppend?DEV070_ADMINISTRATION_REMEDIATION:null) ?? transition ?? dev014PrincipalLifecycleV2Remediation ?? dev014Activation ?? dev014Remediation ?? dev014ApplicationRegistrationRemediation ?? dev014ActivationContractRemediation ?? dev014ProjectionContractRemediation ?? dev014ManagedPrincipalProjectionRemediation ?? dev014LoginFixtureCorrection ?? dev057WriterFenceRemediation ?? dev057PrincipalContractRemediation ?? dev057CutoverSourceRemediation ?? dev057PrincipalGrantsV3Remediation ?? dev057PrincipalGrantsV4Remediation ?? dev057EmployeeNumberCommandReceiptV2Remediation })}\n`)
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((error) => { process.stderr.write(`${error.code ?? error.message}\n`); process.exitCode = 1 })

import { execFileSync as inspectSource } from 'node:child_process'
function revisionHasNameReader(root,revision,entry=PROJET_NAME_ENTRY) {
  return inspectSource('git',['ls-tree','--name-only',revision,'--',entry.path],{cwd:root,encoding:'utf8'}).trim() === entry.path
}
