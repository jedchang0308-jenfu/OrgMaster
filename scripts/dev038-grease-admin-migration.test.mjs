import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle, sourceSha256, unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertMigrationReceipt } from './lib/dev012-owner-stage-executor.mjs'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { parseDeployProductionArgs } from './dev040-deploy-production.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_REMEDIATION,
  GREASE_ADMIN_SLICE, assertGreaseAdminAppend, assertGreaseAdminEntries,
  assertGreaseAdminReleaseAuthority } from './lib/dev038-grease-admin-migration.mjs'

const readJson = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
const profile = readJson('config/release/dev040-orgmaster-independent-production-v3.json')
const files = new Map(profile.migrations.entries.map(entry =>
  [entry.path, readFileSync(new URL(`../${entry.path}`, import.meta.url))]))
const complete = buildDev040MigrationBundle(profile,
  buildOrgmasterPackage(readJson('config/dev-010/n1c-orgmaster.json')),
  files, 'a'.repeat(40),{releaseMode:GREASE_ADMIN_MODE}).bundle
const previous = { ...complete, sourceRevision:'b'.repeat(40), entries:complete.entries.slice(0,75) }

test('079 is exactly pinned after immutable 078 and admits only a one-row forward', () => {
  const bytes = files.get(GREASE_ADMIN_ENTRY.path)
  assert.equal(sourceSha256(bytes), GREASE_ADMIN_ENTRY.sourceSha256)
  assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)), GREASE_ADMIN_ENTRY.appliedSha256)
  assert.equal(assertGreaseAdminEntries(complete.entries), complete.entries)
  assert.equal(assertGreaseAdminAppend(previous, complete).pendingMigrationCount, 1)
  assert.throws(() => assertGreaseAdminAppend(complete, complete), /MIGRATION_SET_DRIFT/)
  const changed = structuredClone(complete)
  changed.entries.at(-1).appliedSha256 = '0'.repeat(64)
  assert.throws(() => assertGreaseAdminAppend(previous, changed), /GREASE_ADMIN_MIGRATION_SET_INVALID/)
  const alteredPrefix = structuredClone(previous)
  alteredPrefix.entries[73].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertGreaseAdminAppend(alteredPrefix, complete))
})

test('079 release selection is exclusive and binds exact owner authority', () => {
  const options = parseDeployProductionArgs(['--migration-only','--dev038-grease-trap-administrator-append'])
  assert.equal(options.dev038GreaseAdminAppend, true)
  assert.equal(options.migrationOnly, true)
  for (const other of ['--dev070-full-application-admin-append','--dev070-administration-append',
    '--dev059-fms-authority-append','--reuse-aborted-app-artifact'])
    assert.throws(() => parseDeployProductionArgs(['--dev038-grease-trap-administrator-append',other]))
  const intent = {ownerApplicationId:'orgmaster',sourceRevision:'a'.repeat(40),releaseId:'DEV070-CANONICAL-WRITE',
    baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
  const common = {...intent,devId:'DEV-038',slice:GREASE_ADMIN_SLICE,remediation:GREASE_ADMIN_REMEDIATION}
  const readiness = {...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
  const authorization = {...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
  assert.equal(assertGreaseAdminReleaseAuthority(readiness,authorization,intent).releaseMode,GREASE_ADMIN_MODE)
  assert.throws(() => assertGreaseAdminReleaseAuthority(readiness,{...authorization,remediation:{}},intent),/GREASE_ADMIN_AUTHORITY_INVALID/)
})

test('079 migration receipt accepts applied once or exact replay and rejects missing boundary proof', () => {
  const intent = {sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
  const base = {schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',
    sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',
    database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,
    ledgerCount:76,applied:1,replayed:75,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
  const check = core => assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},
    {application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:GREASE_ADMIN_MODE,pendingMigrationCount:1}})
  assert.doesNotThrow(() => check(base))
  assert.doesNotThrow(() => check({...base,applied:0,replayed:76}))
  for (const changed of [{ledgerCount:75},{applied:2,replayed:74},{crossDatabaseDenials:[]}])
    assert.throws(() => check({...base,...changed}),/MIGRATION_RECEIPT_INVALID/)
})
