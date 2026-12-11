import { PROJET_SIGNIN_ENTRY, PROJET_SIGNIN_MODE, assertProjetSigninAppend, assertProjetSigninEntries } from './lib/dev057-projet-signin-migration.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle, buildDev040MigrationBundleForIntent, buildDev040OwnerMigrationBundle, sourceSha256, unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { assertMigrationReceipt } from './lib/dev012-owner-stage-executor.mjs'
import { parseDeployProductionArgs } from './dev040-deploy-production.mjs'
import { UNIFIED_PDM_TARGET, parseOrgmasterRunnerArgs } from './dev040-production-migration-runner.mjs'
import { CENTRAL_EMPLOYEE_MODE } from './lib/dev057-central-employee-migration.mjs'
import { UNIFIED_PDM_ENTRY, UNIFIED_PDM_MODE, UNIFIED_PDM_SLICE, UNIFIED_PDM_REMEDIATION,
  assertUnifiedPdmAppend, assertUnifiedPdmEntries, assertUnifiedPdmReleaseAuthority } from './lib/dev057-unified-pdm-migration.mjs'

const read = name => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const profile = read('config/release/dev040-orgmaster-independent-production-v3.json')
const files = new Map(profile.migrations.entries.map(entry => [entry.path, readFileSync(new URL('../' + entry.path, import.meta.url))]))
const source = buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
const complete = buildDev040MigrationBundle(profile, source, files, 'a'.repeat(40), { releaseMode: UNIFIED_PDM_MODE }).bundle
const previous = buildDev040MigrationBundle(profile, source, files, 'b'.repeat(40), { releaseMode: CENTRAL_EMPLOYEE_MODE }).bundle

test('unified PDM append preserves every historical entry and binds the exact 090 bytes', () => {
  assert.equal(sourceSha256(files.get(UNIFIED_PDM_ENTRY.path)), UNIFIED_PDM_ENTRY.sourceSha256)
  assert.equal(sourceSha256(unwrapMigrationTransaction(files.get(UNIFIED_PDM_ENTRY.path))), UNIFIED_PDM_ENTRY.appliedSha256)
  assert.equal(assertUnifiedPdmEntries(complete.entries), complete.entries)
  assert.equal(assertUnifiedPdmAppend(previous, complete).pendingMigrationCount, 1)
  assert.throws(() => assertUnifiedPdmAppend(complete, complete))
  for (const index of [0, 78, 84, 85, 86, 87]) {
    const changed = structuredClone(complete)
    changed.entries[index].appliedSha256 = '0'.repeat(64)
    assert.throws(() => assertUnifiedPdmAppend(previous, changed))
  }
  const production = { ...previous, entries: previous.entries.slice(0, 86) }
  assert.equal(assertUnifiedPdmAppend(production, complete).pendingMigrationCount, 2)
  for (const count of [0, 85, 88]) assert.throws(() => assertUnifiedPdmAppend({ ...previous, entries: complete.entries.slice(0, count) }, complete))
  const drifted = structuredClone(production); drifted.entries[85].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertUnifiedPdmAppend(drifted, complete))
  assert.throws(() => assertUnifiedPdmEntries([...complete.entries, complete.entries.at(-1)]))
})

test('unified PDM authority binds the exact ordered owner suffix, prerequisite and mutually exclusive CLI mode', () => {
  const flag = '--dev057-unified-pdm-append'
  assert.equal(parseDeployProductionArgs([flag]).dev057UnifiedPdmAppend, true)
  for (const other of ['--dev057-central-employee-append', '--dev070-app-admin-full-append', '--reuse-aborted-app-artifact']) {
    assert.throws(() => parseDeployProductionArgs([flag, other]))
  }
  const intent = { sourceRevision: 'a'.repeat(40), releaseId: 'ORGMASTER-UNIFIED-PDM', baselineIntentRef: { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json', sha256: 'b'.repeat(64) } }
  const common = { ...intent, ownerApplicationId: 'orgmaster', devId: 'DEV-057', slice: UNIFIED_PDM_SLICE, remediation: UNIFIED_PDM_REMEDIATION }
  const readiness = { ...common, schemaVersion: 'orgmaster.routine-release-readiness.v1' }
  const authorization = { ...common, schemaVersion: 'orgmaster.routine-release-authorization.v1', authorizationBasis: 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' }
  assert.equal(assertUnifiedPdmReleaseAuthority(readiness, authorization, intent).releaseMode, UNIFIED_PDM_MODE)
  for (const change of [{ ownerApplicationId: 'ai-pdm' }, { sourceRevision: 'c'.repeat(40) }, { remediation: {} }, { slice: '057-CENTRAL-EMPLOYEE' }]) {
    assert.throws(() => assertUnifiedPdmReleaseAuthority(readiness, { ...authorization, ...change }, intent))
  }
  assert.equal(UNIFIED_PDM_TARGET.entryCount, 88)
  assert.deepEqual(UNIFIED_PDM_TARGET.allowedExistingLedgerCounts, [86, 87, 88])
  assert.throws(() => parseOrgmasterRunnerArgs(['--migration-mode', 'ARBITRARY_SQL']))
})

test('unified PDM receipt binds one or two planned appends and requires the complete owner ledger', () => {
  const intent = { sourceRevision: 'a'.repeat(40), migrationManifestSha256: complete.manifestSha256 }
  const base = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster', sourceRevision: intent.sourceRevision, manifestSha256: complete.manifestSha256, status: 'PASS', boundaryStatus: 'PASS', database: 'jenfu_prod', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10, minimumLedgerCount: 10, ledgerCount: 88, applied: 1, replayed: 87, crossDatabaseDenials: [{ database: 'jenfu_dev', denied: true }, { database: 'jenfu_stg', denied: true }] }
  const check = (core, pendingMigrationCount = 1) => assertMigrationReceipt({ ...core, receiptSha256: sha256(canonicalize(core)) }, { application: { id: 'orgmaster' } }, intent, { allowForward: true, forwardPlan: { releaseMode: UNIFIED_PDM_MODE, pendingMigrationCount } })
  for (const applied of [0, 1, 2]) assert.doesNotThrow(() => check({ ...base, applied, replayed: 88 - applied }, 2))
  for (const pending of [0, 3, '2', null]) assert.throws(() => check(base, pending), /MIGRATION_RECEIPT_INVALID/)
  assert.throws(() => check({ ...base, applied: 3, replayed: 85 }, 2), /MIGRATION_RECEIPT_INVALID/)
  for (const applied of [0, 1]) assert.doesNotThrow(() => check({ ...base, applied, replayed: 88 - applied }))
  for (const change of [{ ledgerCount: 87 }, { applied: 2, replayed: 86 }, { crossDatabaseDenials: [] }, { database: 'jenfu_dev' }]) {
    assert.throws(() => check({ ...base, ...change }), /MIGRATION_RECEIPT_INVALID/)
  }
})

test('ProJet recovery appends only the scoped query to the exact 090 production ledger', () => {
  const context = { releaseMode: PROJET_SIGNIN_MODE, executionMode: 'migration_only' }
  const revision = 'c'.repeat(40)
  const built = buildDev040OwnerMigrationBundle(profile, source, files, revision, context)
  const fix = built.bundle
  const intent = { sourceRevision: revision, migrationManifestSha256: fix.manifestSha256 }
  assert.equal(buildDev040OwnerMigrationBundle(profile, source, files, revision, { ...context, expectedManifestSha256: intent.migrationManifestSha256 }).bundleSha256, built.bundleSha256)
  assert.equal(buildDev040MigrationBundleForIntent(profile, source, files, intent, 'migration_only').bundleSha256, built.bundleSha256)
  assert.throws(() => buildDev040MigrationBundleForIntent(profile, source, files, intent, 'full_release'), /PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED/)
  assert.throws(() => buildDev040OwnerMigrationBundle(profile, source, files, revision, { ...context, executionMode: 'full_release' }), /PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED/)
  assert.equal(assertProjetSigninAppend(complete,fix).pendingMigrationCount,1)
  assert.deepEqual(fix.entries.slice(0,-1), complete.entries)
  const ordinary = buildDev040OwnerMigrationBundle(profile, source, files, revision).bundle
  assert.deepEqual(ordinary.entries.slice(0,fix.entries.length),fix.entries)
  assert.deepEqual(ordinary.entries.slice(88,90).map(({order,version})=>[order,version]),[
    [89,'dev057-orgmaster-092'],[90,'dev057-orgmaster-093'],
  ])
  for (const field of ['order','sourceSha256','appliedSha256']) {
    const changed = structuredClone(profile)
    changed.migrations.entries[88][field] = field === 'order' ? 90 : '0'.repeat(64)
    assert.throws(()=>buildDev040OwnerMigrationBundle(changed,source,files,revision),/PROJET_SIGNIN_MIGRATION_SET_INVALID/)
  }
  assert.equal(fix.entries.at(-1).version,PROJET_SIGNIN_ENTRY.version)
  assert.equal(fix.entries.some(entry=>entry.version==='dev060-orgmaster-091'),false)
  assert.throws(()=>assertProjetSigninEntries([...fix.entries.slice(0,-1),{...fix.entries.at(-1),appliedSha256:'0'.repeat(64)}]))
  assert.throws(()=>assertProjetSigninAppend(previous,fix))
  const flag='--dev057-projet-signin-append'
  assert.equal(parseDeployProductionArgs([flag,'--migration-only']).dev057ProjetSigninAppend,true)
  assert.throws(()=>parseDeployProductionArgs([flag]), /PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED/)
})
