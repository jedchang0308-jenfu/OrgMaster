import assert from 'node:assert/strict'
import { realpath } from 'node:fs/promises'
import { basename, isAbsolute, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parsePdmPublicationReceipt, type PdmPublicationCommand } from './orgmaster-pdm-revocation-wire.mts'
import { publishAfterOrgmasterPdmRevocation, type Client, type Database } from './orgmaster-pdm-publication.mts'

type Handle = { targetClass: string; host: string; port: number; databaseName: string; client: Database; dataRoot: string }
type Relay = (path: string, command: PdmPublicationCommand) => Promise<Response>

// Test-only injection. Never resolve a production URL or an ambient credential.
// The caller supplies a v1 termination client and an authenticated local relay.
async function verifyCluster(handle: Handle) {
  assert(!process.env.K_SERVICE && !process.env.K_REVISION && process.env.ORGMASTER_DEPLOYMENT_ENV !== 'production')
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.match(handle.databaseName, /^(?:jenfu_local_)?dev014_[a-f0-9]{20}$/)
  assert.ok(isAbsolute(handle.dataRoot))
  const expected = await realpath(handle.dataRoot)
  assert.equal(basename(expected), 'cluster')
  const assertDatabase = async (database: Database) => {
    const { rows } = await database.query('SELECT current_database() db, inet_server_port() port, host(inet_server_addr()) host')
    assert.deepEqual(rows, [{ db: handle.databaseName, port: handle.port, host: handle.host }])
  }
  await assertDatabase(handle.client)
  // SHOW needs owner rights. Verify the cluster once here, then check the
  // exact live database, host and port on every runtime writer/reconciler.
  const actual = (await handle.client.query('SHOW data_directory')).rows[0].data_directory
  assert.equal(relative(expected, await realpath(actual)), '')
  return assertDatabase
}

// The shared synthetic backup already has an ordinary RD identity. Resolve
// its own provider pair; never reuse the administrator's login or rebind it.
export async function readIsolatedOrdinaryPrincipal(handle: Handle) {
  await verifyCluster(handle)
  const rows = (await handle.client.query(`SELECT a.principal_id, a.employee_id,
      a.principal_issuer, a.principal_subject, a.account_type
    FROM orgmaster_contract.v_active_principal_accounts_v1 a
    JOIN LATERAL platform_contract.read_principal_auth_state_v3(a.principal_id) epoch
      ON epoch.principal_id=a.principal_id AND epoch.auth_epoch IS NOT NULL
    JOIN LATERAL orgmaster_contract.read_portal_target_visibility_v1(a.principal_id,'ai-pdm') t
      ON t.application_id='ai-pdm' AND t.visibility_state='visible'
    WHERE a.principal_id='principal-legacy' AND a.employee_status='active'
      AND a.account_type='human_personal'`)).rows
  assert.equal(rows.length, 1, 'Expected one ordinary native RD identity')
  const a = rows[0]
  const roles = (await handle.client.query(`SELECT DISTINCT stable_role_id
    FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()
    WHERE principal_id=$1 AND employee_id=$2`, [a.principal_id, a.employee_id])).rows
  assert.deepEqual(roles, [{ stable_role_id: 'role-rd' }])
  return { principalId: a.principal_id, employeeId: a.employee_id, identityIssuer: a.principal_issuer,
    identitySubject: a.principal_subject, accountType: a.account_type, roleId: 'role-qa' }
}

export async function isolatedPublicationClient<T extends Client>(
  handle: Handle, v1: T, relay: Relay,
) {
  const assertDatabase = await verifyCluster(handle)
  // Persist the protocol with the intent before the first external send.
  // This column exists only in disposable databases. An unconfigured
  // reconciler must leave v2 pending, even after losing a prepare response.
  await handle.client.query(`ALTER TABLE orgmaster_core.pdm_session_publication_v1
    ADD COLUMN IF NOT EXISTS preserve_sessions boolean NOT NULL DEFAULT false;
    GRANT INSERT (preserve_sessions) ON orgmaster_core.pdm_session_publication_v1 TO jenfu_orgmaster_runtime`)
  const path = '/api/internal/pdm-session-publication/v2'
  async function send(command: PdmPublicationCommand, read: boolean) {
    const response = await relay(path + (read ? '/readback' : ''), command)
    if (read && response.status === 404) return null
    if (response.status !== 200) throw new Error('PDM_PUBLICATION_DISPATCH_UNAVAILABLE')
    return parsePdmPublicationReceipt(await response.json(), command)
  }
  const readback = (command: PdmPublicationCommand) => send(command, true)
  return { ...v1, isolatedPublication: {
    assertDatabase, readback,
    async dispatch(command: PdmPublicationCommand) {
      const prior = await readback(command)
      if (prior) return prior
      try { return (await send(command, false))! }
      catch (error) {
        const saved = await readback(command)
        if (!saved) throw error
        return saved
      }
    },
  } }
}

// Like qc-dev057-pdm-session-publication-postgres, the assignment mutation is
// synthetic. Native impact, locking, intent, prepare, commit, terminal delivery
// and reviewer proof all run on the disposable cluster. No generated receipt.
export async function publishIsolatedRoleChange({ handle, principalId, employeeId, relay,
  commandKey = randomUUID(), roleId = 'role-qa' }: {
  handle: Handle; principalId: string; employeeId: string; relay: Relay; commandKey?: string; roleId?: string
}) {
  const writer = handle.client
  const deny = async (): Promise<never> => { throw new Error('EXPECTED_ORDINARY_PUBLICATION') }
  const client = await isolatedPublicationClient(handle, { dispatch: deny, readback: deny }, relay)
  const readRoles = async () => (await writer.query(`SELECT DISTINCT stable_role_id
    FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()
    WHERE principal_id=$1 AND employee_id=$2 ORDER BY stable_role_id`, [principalId, employeeId])).rows.map(row => row.stable_role_id)
  const before = await readRoles()
  assert.ok(before.length > 0, 'A must already have a valid AI-PDM grant')
  const transaction = async <V,>(run: () => Promise<V>) => {
    await writer.query('BEGIN')
    try { const result = await run(); await writer.query('COMMIT'); return result }
    catch (error) { await writer.query('ROLLBACK'); throw error }
  }
  const write = async () => {
    const { rows } = await writer.query(`SELECT payload, batch_id FROM orgmaster_core.persistence_artifacts a
      JOIN orgmaster_core.persistence_authority o ON o.active_batch_id=a.batch_id
      WHERE a.artifact_key='orgmaster-governance.v3.json' FOR UPDATE OF a`)
    assert.equal(rows.length, 1)
    const document = rows[0].payload
    const active = document.publishedVersions.find((v: any) => v.id === document.activePolicyVersionId)
    const assignments = active.policy.roleAssignments
    assert.ok(!assignments.some((r: any) => r.id === 'dev057-' + commandKey))
    assert.ok(!active.policy.roleDelegations.some((r: any) => r.sourceAssignmentId === 'dev057-' + commandKey))
    const template = assignments.find((r: any) => r.applicationId === 'ai-pdm' && r.roleId === 'role-rd' && r.scope.kind === 'workspace')
    assert.ok(template)
    const catalog = (await writer.query(`SELECT catalog_version,role_code FROM ai_pdm_contract.v_application_role_catalog_v2
      WHERE stable_role_id=$1 AND assignable AND subject_kind='employee' AND allowed_scope_kinds ? 'workspace'`, [roleId])).rows
    assert.equal(catalog.length, 1)
    assert.ok(!before.includes(roleId))
    assignments.push({ ...template, id: 'dev057-' + commandKey, employeeId, roleId, status: 'active',
      roleCodeSnapshot: catalog[0].role_code, catalogVersion: catalog[0].catalog_version,
      subjectKind: 'employee', targetPrincipalId: null, validFrom: '2026-01-01T00:00:00.000Z', validTo: null })
    await writer.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,
      canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
      WHERE batch_id=$2 AND artifact_key='orgmaster-governance.v3.json'`, [JSON.stringify(document), rows[0].batch_id])
    await writer.query('UPDATE orgmaster_core.persistence_authority SET authority_version=authority_version+1 WHERE singleton')
    assert.deepEqual(await readRoles(), [...before, roleId].sort())
  }
  await publishAfterOrgmasterPdmRevocation({ actor: principalId, commandKey, request: { principalId, employeeId, roleId },
    enabled: true, assignmentPublication: true, transaction, database: () => writer, deliveryDatabase: () => writer,
    // A new non-delegated employee assignment can only affect this employee.
    // Refuse an ambiguous fixture before the first relay, not after commit.
    impactPrincipals: async db => {
      const owners = await db.query('SELECT principal_id FROM orgmaster_core.principal_ownership_reservations WHERE employee_id=$1', [employeeId])
      assert.deepEqual(owners.rows.map(row => row.principal_id), [principalId])
      return [principalId]
    },
    write, replay: async () => {}, client })
  const result = (await writer.query(`SELECT operation_id,decision,principal_ids,prepare_receipt,terminal_receipt
    FROM orgmaster_core.pdm_session_publication_v1 WHERE actor_principal_id=$1 AND command_key=$2 AND preserve_sessions`,
  [principalId, commandKey])).rows[0]
  assert.deepEqual(result.principal_ids, [principalId])
  assert.equal(result.decision, 'published')
  assert.equal(result.prepare_receipt?.sessionsPreserved, true)
  assert.equal(result.terminal_receipt?.sessionsPreserved, true)
  return { operationId: result.operation_id, commandKey, before, after: await readRoles() }
}
