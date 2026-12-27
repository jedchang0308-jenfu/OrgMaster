#!/usr/bin/env node
import { AI_ACCESS_BASE_ENTRIES, AI_ACCESS_MODE, AI_ACCESS_ENTRIES, assertAiAccessEntries, EFFECTIVE_MODE, EFFECTIVE_ENTRY, assertEffectiveEntries, NOTICE_MODE, RELEASE_NOTICE_ENTRY, assertNoticeEntries } from './lib/dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE, AI_CONNECTION_LEDGER_COUNTS, assertAiConnectionEntries } from './lib/dev074-ai-connection-migration.mjs'
import { LOGIN_LEDGER_COUNTS, LOGIN_PERFORMANCE_ENTRY, LOGIN_PERFORMANCE_MODE, assertLoginPerformanceEntries } from './lib/dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_ENTRY, GOVERNANCE_READ_MODE, assertGovernanceReadEntries } from './lib/dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_BASELINE, ERP_EXPENSE_ENTRIES, ERP_EXPENSE_ENTRY, ERP_EXPENSE_MODE, assertErpExpenseEntries } from './lib/dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_MODE, assertUnifiedRootEntries } from './lib/dev070-unified-root-migration.mjs'
import { PROJET_NAME_ENTRY, PROJET_NAME_MODE, assertProjetNameEntries } from './lib/dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_ENTRY, EMPLOYEE_DEADLINE_MODE, assertCurrentOrgmasterMigrationEntries, PROJET_SIGNIN_ENTRY, PROJET_SIGNIN_MODE, assertProjetSigninEntries } from './lib/dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_MODE, assertUnifiedPdmEntries } from './lib/dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_MODE, assertCentralEmployeeEntries } from "./lib/dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './lib/dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_MODE, assertEmployeeLinkEntries } from './lib/dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_SLICE, GOVERNANCE_UPDATE_REMEDIATION, assertGovernanceUpdateEntries, assertGovernanceUpdateAppend, assertGovernanceUpdateReleaseAuthority } from './lib/dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './lib/dev038-grease-admin-migration.mjs'
import {FULL_ACCESS_MODE,assertFullAccessEntries,GREASE_TRAP_MODE,assertGreaseTrapEntries,ADMIN_SCOPE_MODE,assertAdminScopeEntries,FMS_PROJECTION_CURRENT_RELEASE_MODE,assertFmsProjectionCurrentEntries} from './lib/dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_ENTRY, CANONICAL_WRITE_MODE, assertCanonicalWriteEntries } from './lib/dev070-canonical-write-migration.mjs'
import { DEV057_USERS_RELEASE_MODE, DEV057_USERS_ENTRY_COUNT, assertDev057UsersMigrationEntries } from './lib/dev057-projed-users-migration.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE, DEV057_EXTERNAL_ENTRY_COUNT, assertDev057ExternalMigrationEntries } from './lib/dev057-projed-external-migration.mjs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { runMain as runLifecycleReadback } from './dev014-production-lifecycle-readback.mjs'
import { TARGET as PRODUCTION_TARGET, databaseOptions } from './lib/orgmaster-production-database.mjs'
import { DEV059_MIGRATION_ENTRY_COUNT, assertDev059MigrationEntries } from './lib/dev059-fms-authority-migration.mjs'
import {DEV070_RELEASE_MODE,DEV070_MIGRATION_ENTRY_COUNT,DEV070_ACCEPTED_LEDGER_COUNTS,assertDev070MigrationEntries} from './lib/dev070-administration-migration.mjs'
import { DEV060_RELEASE_MODE, assertDev060MigrationEntries } from './lib/dev060-fms-catalog-activation-migration.mjs'
import { DEV057_PROJED_BASELINE_COUNT, DEV057_PROJED_MIGRATION_ENTRY_COUNT, DEV057_PROJED_RELEASE_MODE, assertDev057ProjedMigrationEntries } from './lib/dev057-projed-principal-migration.mjs'
import { publicationControlForMode } from './lib/dev057-pdm-publication-control.mjs'
import {
  ProductionMigrationError,
  assertMigrationBundle,
  assertRunnerTarget,
  executeProductionMigration,
  metadataAccessToken,
  parseGsUri,
  parseRunnerArgs,
  publishGcsJson,
  readGcsObject,
} from './lib/dev012-production-migration-runner.mjs'

export const TARGET = Object.freeze({
  ...PRODUCTION_TARGET,
  ledger: 'orgmaster_core.schema_migrations',
  baselineCount: 10,
  entryCount: DEV059_MIGRATION_ENTRY_COUNT,
  allowedExistingLedgerCounts: Object.freeze(Array.from({ length: DEV059_MIGRATION_ENTRY_COUNT - 30 }, (_, index) => index + 31)),
  migratorRole: 'jenfu_orgmaster_migrator',
  runtimeRole: 'jenfu_orgmaster_runtime',
  coreSchema: 'orgmaster_core',
  siblingCoreSchemas: ['ai_pdm_core', 'platform_core'],
})

export const DEV060_TARGET = Object.freeze({
  ...TARGET,
  allowedExistingLedgerCounts: Object.freeze([DEV059_MIGRATION_ENTRY_COUNT - 1, DEV059_MIGRATION_ENTRY_COUNT]),
})

export const DEV070_TARGET=Object.freeze({...TARGET,entryCount:DEV070_MIGRATION_ENTRY_COUNT,allowedExistingLedgerCounts:DEV070_ACCEPTED_LEDGER_COUNTS})

export const DEV057_PROJED_TARGET = Object.freeze({
  ...TARGET,
  entryCount: DEV057_PROJED_MIGRATION_ENTRY_COUNT,
  allowedExistingLedgerCounts: Object.freeze(Array.from({ length: DEV057_PROJED_MIGRATION_ENTRY_COUNT - DEV057_PROJED_BASELINE_COUNT + 1 }, (_, index) => DEV057_PROJED_BASELINE_COUNT + index)),
})

export const FULL_ACCESS_TARGET = Object.freeze({...TARGET,entryCount:74,allowedExistingLedgerCounts:Object.freeze([73,74])})
export const AI_CONNECTION_TARGET=Object.freeze({...TARGET,entryCount:118,allowedExistingLedgerCounts:AI_CONNECTION_LEDGER_COUNTS})
export const LOGIN_PERFORMANCE_TARGET = Object.freeze({...TARGET,entryCount:LOGIN_PERFORMANCE_ENTRY.order,allowedExistingLedgerCounts:LOGIN_LEDGER_COUNTS})
export const GOVERNANCE_READ_TARGET = Object.freeze({...TARGET,entryCount:GOVERNANCE_READ_ENTRY.order,allowedExistingLedgerCounts:Object.freeze(Array.from({length:GOVERNANCE_READ_ENTRY.order-90+1},(_,index)=>90+index))})
export const AI_ACCESS_TARGET = Object.freeze({ ...TARGET, entryCount: AI_ACCESS_ENTRIES.at(-1).order, allowedExistingLedgerCounts: Object.freeze([AI_ACCESS_BASE_ENTRIES.at(-1).order,AI_ACCESS_ENTRIES.at(-1).order]), atomicAppend: true })
export const EFFECTIVE_TARGET = Object.freeze({ ...TARGET, entryCount: EFFECTIVE_ENTRY.order, allowedExistingLedgerCounts: Object.freeze([139,140]), atomicAppend: true })
export const NOTICE_TARGET = Object.freeze({ ...TARGET, entryCount: RELEASE_NOTICE_ENTRY.order, allowedExistingLedgerCounts: Object.freeze([138,139]), atomicAppend: true })
export const UNIFIED_ROOT_TARGET = Object.freeze({ ...TARGET, entryCount: UNIFIED_ROOT_ENTRY.order, allowedExistingLedgerCounts: Object.freeze([134,138]), atomicAppend: true })
export const PROJET_NAME_TARGET = Object.freeze({ ...TARGET, entryCount: PROJET_NAME_ENTRY.order, allowedExistingLedgerCounts: Object.freeze([133,134]) })
export const ERP_EXPENSE_TARGET = Object.freeze({ ...TARGET, entryCount: ERP_EXPENSE_ENTRY.order, allowedExistingLedgerCounts: Object.freeze([124, ...ERP_EXPENSE_ENTRIES.filter(entry=>entry.order>124).map(entry => entry.order)]) })
export const EMPLOYEE_DEADLINE_TARGET = Object.freeze({...TARGET,entryCount:EMPLOYEE_DEADLINE_ENTRY.order,allowedExistingLedgerCounts:Object.freeze([89,90])})
export const PROJET_SIGNIN_TARGET = Object.freeze({...TARGET,entryCount:PROJET_SIGNIN_ENTRY.order,allowedExistingLedgerCounts:Object.freeze([88,89])})
export const UNIFIED_PDM_TARGET = Object.freeze({...TARGET,entryCount:88,allowedExistingLedgerCounts:Object.freeze([86,87,88])})
export const CENTRAL_EMPLOYEE_TARGET = Object.freeze({...TARGET,entryCount:87,allowedExistingLedgerCounts:Object.freeze([86,87])})
export const APP_ADMIN_FULL_TARGET = Object.freeze({...TARGET,entryCount:85,allowedExistingLedgerCounts:Object.freeze([79,80,81,82,83,84,85])})
export const EMPLOYEE_LINK_TARGET = Object.freeze({...TARGET,entryCount:79,allowedExistingLedgerCounts:Object.freeze([78,79])})
export const GOVERNANCE_UPDATE_TARGET = Object.freeze({...TARGET,entryCount:78,allowedExistingLedgerCounts:Object.freeze([76,77,78])})
export const GREASE_ADMIN_TARGET = Object.freeze({...TARGET,entryCount:76,allowedExistingLedgerCounts:Object.freeze([75,76])})
export const CANONICAL_WRITE_TARGET = Object.freeze({...TARGET,entryCount:CANONICAL_WRITE_ENTRY.order,allowedExistingLedgerCounts:Object.freeze([74,75])})
export const GREASE_TRAP_TARGET = Object.freeze({...TARGET,entryCount:73,allowedExistingLedgerCounts:Object.freeze([72,73])})
export const ADMIN_SCOPE_TARGET = Object.freeze({...TARGET,entryCount:72,allowedExistingLedgerCounts:Object.freeze([71,72])})
export const FMS_PROJECTION_CURRENT_TARGET=Object.freeze({...TARGET,entryCount:71,allowedExistingLedgerCounts:Object.freeze([70,71])})
export const DEV057_USERS_TARGET = Object.freeze({...TARGET,entryCount:DEV057_USERS_ENTRY_COUNT,allowedExistingLedgerCounts:Object.freeze([65,66,67,68,69,DEV057_USERS_ENTRY_COUNT])})

export const DEV057_EXTERNAL_TARGET = Object.freeze({ ...TARGET, entryCount: DEV057_EXTERNAL_ENTRY_COUNT, allowedExistingLedgerCounts: Object.freeze([64, 65]) })

export function parseOrgmasterRunnerArgs(argv) {
  const baseArgs = []
  let migrationMode = null
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]
    const value = argv[index + 1]
    if (key === '--migration-mode') {
      if (migrationMode !== null || ![AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,DEV060_RELEASE_MODE,DEV070_RELEASE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE].includes(value)) throw new ProductionMigrationError('MIGRATION_ARGUMENT_INVALID', key)
      migrationMode = value
    } else {
      baseArgs.push(key, value)
    }
  }
  const parsed = parseRunnerArgs(baseArgs)
  return migrationMode === null ? parsed : { ...parsed, migrationMode }
}

export async function runMain({ argv = process.argv.slice(2), environment = process.env, fetchImpl = fetch, Client = pg.Client } = {}) {
  // One closed read-only diagnostic on the existing owner Job. No command,
  // database, SQL or migration override is accepted by the delegated parser.
  if (argv[0] === '--managed-refresh-readback') {
    return runLifecycleReadback({ argv: ['--mode=refresh-window', ...argv.slice(1)], environment, fetchImpl, Client })
  }
  if (argv[0] === '--operation-mode' && publicationControlForMode(argv[1])) {
    return (await import('./dev057-production-pdm-publication-runner.mjs')).runPdmPublicationControlJob({ argv, environment, fetchImpl, Client })
  }
  if (argv[0] === '--operation-mode' && ['DEV025_NOTICE','DEV025_FMS_READBACK'].includes(argv[1])) {
    return (await import('./lib/dev025-release-notice-job.mjs')).runNoticeJob({ argv, environment, fetchImpl, Client, target: NOTICE_TARGET })
  }
  if(argv.includes('--operation-mode'))return (await import('./dev070-production-enrollment-intent-runner.mjs')).runEnrollmentIntentJob({argv,environment,fetchImpl,Client})
  const args = parseOrgmasterRunnerArgs(argv)
  const target = args.migrationMode === AI_CONNECTION_MODE ? AI_CONNECTION_TARGET : args.migrationMode === LOGIN_PERFORMANCE_MODE ? LOGIN_PERFORMANCE_TARGET : args.migrationMode === GOVERNANCE_READ_MODE ? GOVERNANCE_READ_TARGET : args.migrationMode === AI_ACCESS_MODE ? AI_ACCESS_TARGET : args.migrationMode === EFFECTIVE_MODE ? EFFECTIVE_TARGET : args.migrationMode === NOTICE_MODE ? NOTICE_TARGET : args.migrationMode === UNIFIED_ROOT_MODE ? UNIFIED_ROOT_TARGET : args.migrationMode === PROJET_NAME_MODE ? PROJET_NAME_TARGET : args.migrationMode === ERP_EXPENSE_MODE ? ERP_EXPENSE_TARGET : args.migrationMode === EMPLOYEE_DEADLINE_MODE ? EMPLOYEE_DEADLINE_TARGET : args.migrationMode === PROJET_SIGNIN_MODE ? PROJET_SIGNIN_TARGET : args.migrationMode === UNIFIED_PDM_MODE ? UNIFIED_PDM_TARGET : args.migrationMode === CENTRAL_EMPLOYEE_MODE ? CENTRAL_EMPLOYEE_TARGET : args.migrationMode === EMPLOYEE_LINK_MODE ? EMPLOYEE_LINK_TARGET : args.migrationMode === APP_ADMIN_FULL_MODE ? APP_ADMIN_FULL_TARGET : args.migrationMode === GOVERNANCE_UPDATE_MODE ? GOVERNANCE_UPDATE_TARGET : args.migrationMode === GREASE_ADMIN_MODE ? GREASE_ADMIN_TARGET : args.migrationMode === CANONICAL_WRITE_MODE ? CANONICAL_WRITE_TARGET : args.migrationMode === FULL_ACCESS_MODE ? FULL_ACCESS_TARGET : args.migrationMode === GREASE_TRAP_MODE ? GREASE_TRAP_TARGET : args.migrationMode === ADMIN_SCOPE_MODE ? ADMIN_SCOPE_TARGET : args.migrationMode === FMS_PROJECTION_CURRENT_RELEASE_MODE ? FMS_PROJECTION_CURRENT_TARGET : args.migrationMode === DEV057_USERS_RELEASE_MODE ? DEV057_USERS_TARGET : args.migrationMode === DEV057_EXTERNAL_RELEASE_MODE ? DEV057_EXTERNAL_TARGET : args.migrationMode === DEV057_PROJED_RELEASE_MODE ? DEV057_PROJED_TARGET : args.migrationMode === DEV070_RELEASE_MODE ? DEV070_TARGET : args.migrationMode === DEV060_RELEASE_MODE ? DEV060_TARGET : TARGET
  assertRunnerTarget(environment, target)
  parseGsUri(args.bundleRef, target.releaseBucket, 'source/migration-bundles')
  parseGsUri(args.outputRef, target.releaseBucket, 'receipts')
  const token = await metadataAccessToken(fetchImpl)
  const object = await readGcsObject({ uri: args.bundleRef, expectedBucket: target.releaseBucket, expectedPrefix: 'source/migration-bundles', token, fetchImpl })
  let value
  try {
    value = JSON.parse(object.bytes.toString('utf8'))
  } catch { throw new Error('MIGRATION_INPUT_JSON_INVALID') }
  const bundle = assertMigrationBundle(value, { target, sourceRevision: args.sourceRevision, bundleSha256: args.bundleSha256, bytes: object.bytes })
  if (args.migrationMode === AI_CONNECTION_MODE) assertAiConnectionEntries(bundle.entries)
  else if (args.migrationMode === LOGIN_PERFORMANCE_MODE) assertLoginPerformanceEntries(bundle.entries)
  else if (args.migrationMode === GOVERNANCE_READ_MODE) assertGovernanceReadEntries(bundle.entries)
  else if (args.migrationMode === AI_ACCESS_MODE) assertAiAccessEntries(bundle.entries)
  else if (args.migrationMode === EFFECTIVE_MODE) assertEffectiveEntries(bundle.entries)
  else if (args.migrationMode === NOTICE_MODE) assertNoticeEntries(bundle.entries)
  else if (args.migrationMode === UNIFIED_ROOT_MODE) assertUnifiedRootEntries(bundle.entries)
  else if (args.migrationMode === PROJET_NAME_MODE) assertProjetNameEntries(bundle.entries)
  else if (args.migrationMode === ERP_EXPENSE_MODE) assertErpExpenseEntries(bundle.entries)
  else if (args.migrationMode === EMPLOYEE_DEADLINE_MODE) assertCurrentOrgmasterMigrationEntries(bundle.entries)
  else if (args.migrationMode === PROJET_SIGNIN_MODE) assertProjetSigninEntries(bundle.entries)
  else if (args.migrationMode === UNIFIED_PDM_MODE) assertUnifiedPdmEntries(bundle.entries)
  else if (args.migrationMode === CENTRAL_EMPLOYEE_MODE) assertCentralEmployeeEntries(bundle.entries)
  else if (args.migrationMode === APP_ADMIN_FULL_MODE) assertAppAdminFullEntries(bundle.entries)
  else if (args.migrationMode === EMPLOYEE_LINK_MODE) assertEmployeeLinkEntries(bundle.entries)
  else if (args.migrationMode === GOVERNANCE_UPDATE_MODE) assertGovernanceUpdateEntries(bundle.entries)
  else if (args.migrationMode === GREASE_ADMIN_MODE) assertGreaseAdminEntries(bundle.entries)
  else if (args.migrationMode === CANONICAL_WRITE_MODE) assertCanonicalWriteEntries(bundle.entries)
  else if (args.migrationMode === FULL_ACCESS_MODE) assertFullAccessEntries(bundle.entries)
  else if (args.migrationMode === GREASE_TRAP_MODE) assertGreaseTrapEntries(bundle.entries)
  else if (args.migrationMode === ADMIN_SCOPE_MODE) assertAdminScopeEntries(bundle.entries)
  else if(args.migrationMode===FMS_PROJECTION_CURRENT_RELEASE_MODE)assertFmsProjectionCurrentEntries(bundle.entries)
  else if (args.migrationMode === DEV057_USERS_RELEASE_MODE) assertDev057UsersMigrationEntries(bundle.entries)
  else if (args.migrationMode === DEV057_EXTERNAL_RELEASE_MODE) assertDev057ExternalMigrationEntries(bundle.entries)
  else if (args.migrationMode === DEV057_PROJED_RELEASE_MODE) assertDev057ProjedMigrationEntries(bundle.entries)
  else if(args.migrationMode===DEV070_RELEASE_MODE)assertDev070MigrationEntries(bundle.entries)
  else if (args.migrationMode === DEV060_RELEASE_MODE) assertDev060MigrationEntries(bundle.entries)
  else assertDev059MigrationEntries(bundle.entries)
  const database = new Client(databaseOptions(environment, token))
  await database.connect()
  try {
    const receipt = await executeProductionMigration({
      bundle,
      database,
      target,
      sourceRevision: args.sourceRevision,
      denyDatabaseConnect: async (databaseName) => {
        const denied = new Client(databaseOptions(environment, token, databaseName))
        try {
          await denied.connect()
          return false
        } catch {
          return true
        } finally {
          await denied.end().catch(() => undefined)
        }
      },
    })
    const publication = await publishGcsJson({ uri: args.outputRef, expectedBucket: target.releaseBucket, expectedPrefix: 'receipts', value: receipt, token, fetchImpl })
    return { ...receipt, outputRef: args.outputRef, outputGeneration: publication.generation, outputSha256: publication.sha256 }
  } finally {
    await database.end()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMain().then((value) => process.stdout.write(`${JSON.stringify(value)}\n`)).catch((error) => {
    process.stderr.write(`${error.code || error.message}\n`)
    process.exitCode = 1
  })
}
