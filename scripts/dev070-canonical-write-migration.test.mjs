import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle, sourceSha256, unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertMigrationReceipt } from './lib/dev012-owner-stage-executor.mjs'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { parseDeployProductionArgs } from './dev040-deploy-production.mjs'
import { CANONICAL_WRITE_ENTRY, CANONICAL_WRITE_MODE, CANONICAL_WRITE_REMEDIATION,
  CANONICAL_WRITE_SLICE, assertCanonicalWriteAppend, assertCanonicalWriteEntries,
  assertCanonicalWriteReleaseAuthority } from './lib/dev070-canonical-write-migration.mjs'

const readJson = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
const profile = readJson('config/release/dev040-orgmaster-independent-production-v3.json')
const files = new Map(profile.migrations.entries.map(entry =>
  [entry.path, readFileSync(new URL(`../${entry.path}`, import.meta.url))]))
const complete = buildDev040MigrationBundle(profile,
  buildOrgmasterPackage(readJson('config/dev-010/n1c-orgmaster.json')),
  files, 'a'.repeat(40),{releaseMode:CANONICAL_WRITE_MODE}).bundle
const previous = { ...complete, sourceRevision:'b'.repeat(40), entries:complete.entries.slice(0,74) }

test('078 is exactly pinned after immutable 077 and admits only a one-row forward', () => {
  const bytes = files.get(CANONICAL_WRITE_ENTRY.path)
  assert.equal(sourceSha256(bytes), CANONICAL_WRITE_ENTRY.sourceSha256)
  assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)), CANONICAL_WRITE_ENTRY.appliedSha256)
  assert.equal(assertCanonicalWriteEntries(complete.entries), complete.entries)
  assert.equal(assertCanonicalWriteAppend(previous, complete).pendingMigrationCount, 1)
  assert.throws(() => assertCanonicalWriteAppend(complete, complete), /MIGRATION_SET_DRIFT/)
  const changed = structuredClone(complete)
  changed.entries.at(-1).appliedSha256 = '0'.repeat(64)
  assert.throws(() => assertCanonicalWriteAppend(previous, changed), /CANONICAL_WRITE_MIGRATION_SET_INVALID/)
  const alteredPrefix = structuredClone(previous)
  alteredPrefix.entries[73].sourceSha256 = '0'.repeat(64)
  assert.throws(() => assertCanonicalWriteAppend(alteredPrefix, complete))
})

test('078 release selection is exclusive and binds exact owner authority', () => {
  const options = parseDeployProductionArgs(['--migration-only','--dev070-administration-canonical-write-append'])
  assert.equal(options.dev070CanonicalWriteAppend, true)
  assert.equal(options.migrationOnly, true)
  for (const other of ['--dev070-full-application-admin-append','--dev070-administration-append',
    '--dev059-fms-authority-append','--reuse-aborted-app-artifact'])
    assert.throws(() => parseDeployProductionArgs(['--dev070-administration-canonical-write-append',other]))
  const intent = {ownerApplicationId:'orgmaster',sourceRevision:'a'.repeat(40),releaseId:'DEV070-CANONICAL-WRITE',
    baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
  const common = {...intent,devId:'DEV-070',slice:CANONICAL_WRITE_SLICE,remediation:CANONICAL_WRITE_REMEDIATION}
  const readiness = {...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
  const authorization = {...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
  assert.equal(assertCanonicalWriteReleaseAuthority(readiness,authorization,intent).releaseMode,CANONICAL_WRITE_MODE)
  assert.throws(() => assertCanonicalWriteReleaseAuthority(readiness,{...authorization,remediation:{}},intent),/CANONICAL_WRITE_AUTHORITY_INVALID/)
})

test('078 migration receipt accepts applied once or exact replay and rejects missing boundary proof', () => {
  const intent = {sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
  const base = {schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',
    sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',
    database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,
    ledgerCount:75,applied:1,replayed:74,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
  const check = core => assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},
    {application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:CANONICAL_WRITE_MODE,pendingMigrationCount:1}})
  assert.doesNotThrow(() => check(base))
  assert.doesNotThrow(() => check({...base,applied:0,replayed:75}))
  for (const changed of [{ledgerCount:74},{applied:2,replayed:73},{crossDatabaseDenials:[]}])
    assert.throws(() => check({...base,...changed}),/MIGRATION_RECEIPT_INVALID/)
})
