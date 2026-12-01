import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  GREASE_TRAP_ENTRY,
  GREASE_TRAP_MODE,
  assertGreaseTrapEntries,
  assertGreaseTrapAppend,
} from './lib/dev070-fms-projection-current-migration.mjs'
import { parseDeployProductionArgs } from './dev040-deploy-production.mjs'
import {
  GREASE_TRAP_TARGET,
  parseOrgmasterRunnerArgs,
} from './dev040-production-migration-runner.mjs'
const maintenanceFlag='--db-free-maintenance-ref=gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-APPEND/db-free-maintenance.json#sha256='+ 'a'.repeat(64)
const profile = JSON.parse(
  fs.readFileSync(
    'config/release/dev040-orgmaster-independent-production-v3.json',
  ),
)
test('Grease-Trap owner append binds exactly one reviewed migration and its complete predecessor', () => {
  const entries = profile.migrations.entries.slice(0,GREASE_TRAP_ENTRY.order)
  assertGreaseTrapEntries(entries)
  assert.equal(entries.length, 73)
  assert.deepEqual(entries.at(-1), GREASE_TRAP_ENTRY)
  const before = { baselineCount: 10, entries: entries.slice(0, -1) },
    after = { baselineCount: 10, entries }
  assert.equal(assertGreaseTrapAppend(before, after).pendingMigrationCount, 1)
  assert.throws(() =>
    assertGreaseTrapAppend({ ...before, entries: entries.slice(0, -2) }, after),
  )
  const drift = structuredClone(entries)
  drift.at(-1).sourceSha256 = '0'.repeat(64)
  assert.throws(
    () => assertGreaseTrapEntries(drift),
    /GREASE_TRAP_MIGRATION_SET_INVALID/,
  )
  assert.throws(() =>
    assertGreaseTrapEntries([...entries, { ...entries.at(-1), order: 74 }]),
  )
  assert.deepEqual(GREASE_TRAP_TARGET.allowedExistingLedgerCounts, [72, 73])
})
test('Grease-Trap normal CLI is explicit and cannot mix another controlled transition', () => {
  assert.equal(
    parseDeployProductionArgs([
      '--check',
      '--dev038-grease-trap-qualification-append',maintenanceFlag,
    ]).dev038GreaseTrapAppend,
    true,
  )
  for (const flag of [
    '--dev059-administration-scope-append',
    '--dev057-projed-users-append',
    '--dev070-administration-append',
  ])
    assert.throws(
      () =>
        parseDeployProductionArgs([
          '--check',
          '--dev038-grease-trap-qualification-append',
          flag,
        ]),
      /CONTROLLED_TRANSITION/,
    )
  assert.throws(() =>
    parseDeployProductionArgs([
      '--dev038-grease-trap-qualification-append',
      '--dev038-grease-trap-qualification-append',
    ]),
  )
  assert.throws(() =>
    parseOrgmasterRunnerArgs([
      '--migration-mode',
      GREASE_TRAP_MODE,
      '--override-sql',
      'arbitrary',
    ]),
  )
})

test('append CLI cannot omit its qualified maintenance binding, including migration-only preparation',()=>{
 for(const flags of [[],['--migration-only'],['--check']])assert.throws(()=>parseDeployProductionArgs(['--dev038-grease-trap-qualification-append',...flags]),/MAINTENANCE_BINDING_REQUIRED/)
 assert.equal(parseDeployProductionArgs(['--dev038-grease-trap-qualification-append','--migration-only',maintenanceFlag]).migrationOnly,true)
 assert.equal(parseDeployProductionArgs(['--check']).dbFreeMaintenanceRef,null)
})
