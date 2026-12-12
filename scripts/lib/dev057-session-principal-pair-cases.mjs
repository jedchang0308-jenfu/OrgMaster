import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const OLD_SOURCE = 'orgmaster_contract.v_orgmaster_session_principals_v2'
const PAIR_SOURCE = 'orgmaster_contract.read_orgmaster_session_principals_for_identity_v1'
const CALLERS = [
  ['orgmaster_core.admit_session_after_administration_v1()', 'NEW.identity_issuer,NEW.identity_subject'],
  ['orgmaster_core.read_session_admission_snapshot_v1(uuid)', 'session_row.identity_issuer,session_row.identity_subject'],
]
const ORIGINAL_READERS = [
  'orgmaster_contract.read_orgmaster_session_principals_administration_v1()',
  'orgmaster_contract.read_application_administrator_grants_v1()',
  'orgmaster_contract.read_platform_administrator_grants_v1()',
]
const sorted = rows => rows.map(row => JSON.stringify(row.tuple ?? row)).sort()
const pairKey = pair => JSON.stringify([pair.issuer, pair.subject])

async function metadata(client, signature) {
  const { rows } = await client.query(`SELECT p.prosrc, p.proconfig, p.proacl::text AS acl,
    pg_get_userbyid(p.proowner) AS owner, p.provolatile, p.prosecdef, p.proisstrict
    FROM pg_proc p WHERE p.oid=$1::regprocedure`, [signature])
  assert.equal(rows.length, 1, signature)
  return rows[0]
}

// This helper does not apply migrations, seed data, change GUCs or start a
// transaction. The caller owns the isolated fixture and its serial window.
// Capture before 111; compare after on the same unchanged fixture/snapshot.
export async function captureSessionPrincipalBaseline(client) {
  const started = performance.now()
  const { rows } = await client.query(`SELECT to_jsonb(account) AS tuple FROM ${OLD_SOURCE} account`)
  const functions = {}
  for (const signature of [...ORIGINAL_READERS, ...CALLERS.map(([signature]) => signature)]) {
    functions[signature] = await metadata(client, signature)
  }
  return { tuples: rows.map(row => row.tuple), functions, elapsedMs: performance.now() - started }
}

// Reuse this after each owned rollback-only legacy/ambiguity/external-PDM
// mutation. The original v2 remains the independent live qualification oracle.
// With no pairs supplied, cover EVERY provider pair in the literal v2 set.
export async function verifySessionPrincipalPairState(client, { pairs, deniedPairs = [] } = {}) {
  const { rows: original } = await client.query(`SELECT to_jsonb(account) AS tuple FROM ${OLD_SOURCE} account`)
  const selected = pairs ?? [...new Map(original.map(({ tuple }) => {
    const pair = { issuer: tuple.principal_issuer, subject: tuple.principal_subject }
    return [pairKey(pair), pair]
  })).values()]
  const checks = [...new Map([...selected, ...deniedPairs].map(pair => [pairKey(pair), pair])).values()]
  let tupleCount = 0
  const started = performance.now()
  for (const pair of checks) {
    const expected = original.filter(({ tuple }) => tuple.principal_issuer === pair.issuer && tuple.principal_subject === pair.subject)
    const { rows: actual } = await client.query(`SELECT to_jsonb(account) AS tuple FROM ${PAIR_SOURCE}($1,$2) account`, [pair.issuer, pair.subject])
    assert.deepEqual(sorted(actual), sorted(expected), 'canonical v2 full tuple mismatch for a provider pair')
    tupleCount += actual.length
  }
  for (const pair of deniedPairs) {
    assert.equal(original.filter(({ tuple }) => tuple.principal_issuer === pair.issuer && tuple.principal_subject === pair.subject).length, 0,
      'denial fixture unexpectedly has canonical admission')
  }
  return { pairs: checks.length, tupleCount, elapsedMs: performance.now() - started }
}

export async function verifySessionAdministrationProjection(client, principals) {
  const sources = [
    ['orgmaster_contract.v_application_administrator_grants_v1', 'orgmaster_core.read_portal_application_admin_for_principal_v1'],
    ['orgmaster_contract.v_platform_administrator_grants_v1', 'orgmaster_core.read_portal_root_for_principal_v1'],
  ]
  for (const [canonical, scoped] of sources) {
    const { rows: original } = await client.query(`SELECT to_jsonb(grant_row) AS tuple FROM ${canonical} grant_row`)
    for (const principal of principals) {
      const { rows: actual } = await client.query(`SELECT to_jsonb(grant_row) AS tuple FROM ${scoped}($1) grant_row`, [principal])
      assert.deepEqual(sorted(actual), sorted(original.filter(({ tuple }) => tuple.principal_id === principal)),
        'reused 104 helper differs from canonical full administrative tuple')
    }
  }
  return { projections: sources.length, principals: principals.length }
}

export async function verifySessionPrincipalMigrationBoundary(client, baseline) {
  const { rows } = await client.query(`SELECT to_jsonb(account) AS tuple FROM ${OLD_SOURCE} account`)
  assert.deepEqual(sorted(rows), sorted(baseline.tuples), '111 must not change the original v2 tuple set')
  for (const signature of ORIGINAL_READERS) {
    assert.deepEqual(await metadata(client, signature), baseline.functions[signature], 'canonical reader body/owner/ACL/config changed')
  }
  for (const [signature, argumentsSql] of CALLERS) {
    const before = baseline.functions[signature]
    assert.equal(before.prosrc.split(OLD_SOURCE).length, 2, 'caller predecessor drift')
    const expected = { ...before, prosrc: before.prosrc.replace(OLD_SOURCE, `${PAIR_SOURCE}(${argumentsSql})`) }
    assert.deepEqual(await metadata(client, signature), expected, 'caller changed beyond the exact canonical source replacement')
  }
  const { rows: [boundary] } = await client.query(`SELECT
    has_function_privilege('jenfu_orgmaster_runtime',$1,'EXECUTE') AS runtime,
    has_function_privilege('jenfu_platform_runtime',$1,'EXECUTE') AS platform,
    has_function_privilege('jenfu_ai_pdm_runtime',$1,'EXECUTE') AS pdm,
    p.prosecdef, p.proisstrict, pg_get_userbyid(p.proowner) AS owner, p.proconfig,
    EXISTS(SELECT FROM aclexplode(p.proacl) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_execute
    FROM pg_proc p WHERE p.oid=$1::regprocedure`, [`${PAIR_SOURCE}(text,text)`])
  assert.deepEqual(boundary, { runtime: true, platform: false, pdm: false, prosecdef: true, proisstrict: true,
    owner: 'jenfu_orgmaster_migrator', proconfig: ['search_path=pg_catalog'], public_execute: false })
  const { rows: privateHelpers } = await client.query(`SELECT p.proname, EXISTS(
    SELECT FROM aclexplode(p.proacl) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_execute,
    has_function_privilege('jenfu_orgmaster_runtime',p.oid,'EXECUTE') AS runtime
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='orgmaster_core' AND p.proname=ANY($1::text[])`, [[
    'read_session_principals_for_principal_v1',
  ]])
  assert.equal(privateHelpers.length, 1)
  assert(privateHelpers.every(helper => !helper.public_execute && !helper.runtime), 'private helpers must not expand runtime ACL')
  return { originalTupleCount: rows.length, unchangedReaders: ORIGINAL_READERS.length, exactCallerReplacements: CALLERS.length, privateHelpers: privateHelpers.length }
}

export async function observeSessionPrincipalPair(client, pair, scoped, {inTransaction=false} = {}) {
  if(inTransaction) await client.query('SAVEPOINT pair_outcome_observation')
  try {
    const from = scoped ? `${PAIR_SOURCE}($1,$2)` : OLD_SOURCE
    const { rows } = await client.query(`SELECT to_jsonb(account) AS tuple FROM ${from} account
      WHERE account.principal_issuer=$1 AND account.principal_subject=$2`, [pair.issuer, pair.subject])
    return { tuples: sorted(rows) }
  } catch (error) {
    if(inTransaction) await client.query('ROLLBACK TO SAVEPOINT pair_outcome_observation')
    return { error: { code: error.code, message: error.message } }
  } finally {
    if(inTransaction) await client.query('RELEASE SAVEPOINT pair_outcome_observation')
  }
}

export async function verifySessionPrincipalPairOutcomes(client, pairs, options = {}) {
  for (const pair of pairs) {
    assert.deepEqual(await observeSessionPrincipalPair(client, pair, true, options), await observeSessionPrincipalPair(client, pair, false, options),
      'session pair reader rows or SQLSTATE/fixed error differ from canonical v2')
  }
  return { pairs: pairs.length }
}

// Full-foundation focused entry. The dispatcher owns the native disposable
// fixture; no workspace HTTP runner or shared/restored binding is accessed.
export async function verifyScopedSessionPrincipalPairs({ admin, handle, check }) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  const { readFile } = await import('node:fs/promises')
  for (const file of ['101_dev057_session_admission_snapshot.sql','104_dev057_principal_portal_visibility.sql']) {
    await admin.query(await readFile(new URL('../../db/migrations/'+file,import.meta.url),'utf8'))
  }
  const baseline = await captureSessionPrincipalBaseline(admin)
  await admin.query(await readFile(new URL('../../db/migrations/111_dev057_scoped_session_principal.sql',import.meta.url),'utf8'))
  await check('DEV-057 pair reader changes only intended callers; canonical tuples/owner/ACL remain',()=>verifySessionPrincipalMigrationBoundary(admin,baseline))
  await check('DEV-057 pair reader returns literal current v2 complete tuples for every admitted provider pair',()=>verifySessionPrincipalPairState(admin))
  await check('DEV-057 reused 104 admin/root projections retain canonical complete tuples',()=>verifySessionAdministrationProjection(admin,[...new Set(baseline.tuples.map(row=>row.principal_id))]))
  await check('DEV-057 unknown/null/empty exact pair keeps canonical rows or dependency errors',()=>verifySessionPrincipalPairOutcomes(admin,[
    {issuer:'unknown',subject:'unknown'},{issuer:'',subject:''},{issuer:null,subject:null},
  ]))
}
