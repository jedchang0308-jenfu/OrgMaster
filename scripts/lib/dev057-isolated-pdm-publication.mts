import assert from 'node:assert/strict'
import { realpath } from 'node:fs/promises'
import { basename, isAbsolute, relative } from 'node:path'
import pg from 'pg'
import { createAdministrativeHumanFixture, drainAdministrationFixtureEvents } from './dev070-administration-postgres-fixture.mjs'
import { randomUUID } from 'node:crypto'
import { parsePdmRevocationReceipt, parsePdmPublicationReceipt, type PdmPublicationCommand } from './orgmaster-pdm-revocation-wire.mts'
import { reconcileOrgmasterPdmPublications, publishAfterOrgmasterPdmRevocation, type Client, type Database } from './orgmaster-pdm-publication.mts'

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
export async function publishIsolatedRoleChange({ handle, principalId, employeeId, relay, productionClient,
  commandKey = randomUUID(), roleId = 'role-qa' }: {
  handle: Handle; principalId: string; employeeId: string; relay: Relay; commandKey?: string; roleId?: string; productionClient?: Client
}) {
  const writer = handle.client
  const deny = async (): Promise<never> => { throw new Error('EXPECTED_ORDINARY_PUBLICATION') }
  let client: Client
  if (productionClient) {
    await verifyCluster(handle)
    // The fixture-only ALTER also creates a column. Require the protocol
    // constraint from 116 to distinguish a migrated database from that setup.
    const protocol = await writer.query(`SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid='orgmaster_core.pdm_session_publication_v1'::regclass
        AND conname='pdm_preserving_publication_scope' AND contype='c' AND convalidated`)
    assert.equal(protocol.rows.length, 1, 'Migration 116 required')
    assert.ok(productionClient.isolatedPublication, 'Runtime v2 transport required')
    client = productionClient
  } else {
    client = await isolatedPublicationClient(handle, { dispatch: deny, readback: deny }, relay)
  }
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

// Before measuring A, use the original Firebase identity and the real owner
// command to remove only its PDM administrative grant. Keep platform roots,
// provider pairs, PDM records and all other principals intact.
export async function prepareIsolatedOrdinaryPrincipal({ handle, principalId, employeeId, relay, consumePlatformEvent }: {
  handle: Handle; principalId: string; employeeId: string
  relay: (path: string, value: PdmPublicationCommand | Parameters<Client['dispatch']>[0]) => Promise<Response>
  consumePlatformEvent: (event: { eventId: string; snapshotHash: string; deliveryPrincipalId: string }) => Promise<{ receiptId: string }>
}) {
  const verify = await verifyCluster(handle)
  const admin = handle.client
  const issuer = 'https://securetoken.google.com/isolated-native-project'
  const account = async () => (await admin.query(`SELECT principal_issuer, principal_subject, employee_id
    FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 AND employee_id=$2
    AND principal_issuer=$3 AND employee_status='active'`, [principalId, employeeId, issuer])).rows
  const original = await account()
  assert.equal(original.length, 1)
  const roles = async () => (await admin.query(`SELECT DISTINCT stable_role_id
    FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()
    WHERE principal_id=$1 AND employee_id=$2 ORDER BY stable_role_id`, [principalId, employeeId])).rows.map(r => r.stable_role_id)
  const roots = async () => (await admin.query('SELECT DISTINCT principal_id FROM orgmaster_contract.v_platform_administrator_grants_v1 ORDER BY principal_id')).rows
  const previousRoots = await roots()
  // The 57bd snapshot has a single platform root. Revoke only its application
  // grant, and compare the entire effective platform root set after delivery.
  assert.ok(previousRoots.some(row => row.principal_id === principalId))
  const clients = new Set<pg.Client>()
  async function connect(user: string) {
    const c = new pg.Client({ host: handle.host, port: handle.port, database: handle.databaseName, user, ssl: false })
    await c.connect()
    clients.add(c)
    c.once('end', () => clients.delete(c))
    await verify(c)
    return c
  }
  const fixture = { handle, admin, connect }
  const path = '/api/internal/pdm-session-revocation/v1'
  const readback: Client['readback'] = async command => {
    const response = await relay(path + '/readback', command)
    if (response.status === 404) return null
    assert.equal(response.status, 200)
    return parsePdmRevocationReceipt(await response.json(), command)
  }
  const v1: Client = {
    readback,
    async dispatch(command) {
      const prior = await readback(command)
      if (prior) return prior
      try {
        const response = await relay(path, command)
        assert.equal(response.status, 200)
        return parsePdmRevocationReceipt(await response.json(), command)
      } catch (error) {
        const saved = await readback(command)
        if (!saved) throw error
        return saved
      }
    },
  }
  try {
    assert.equal(typeof consumePlatformEvent, 'function')
    await drainAdministrationFixtureEvents(fixture, consumePlatformEvent)
    if (!(await roles()).includes('role-rd')) {
      await publishIsolatedRoleChange({ handle, principalId, employeeId, relay, roleId: 'role-rd' })
    }
    const actor = await createAdministrativeHumanFixture(fixture, { principalId })
    Object.assign(actor.actor, { principalId })
    const policy = (await admin.query('SELECT orgmaster_core.read_administration_publication_v1() AS doc')).rows[0].doc.policy
    const grants = policy.administration.grants.filter((g: any) => g.principalId === principalId && g.employeeId === employeeId
      && g.applicationId === 'ai-pdm' && g.roleCode === 'application_system_admin' && g.status === 'active'
      && Date.parse(g.validFrom) <= Date.now() && (!g.validTo || Date.parse(g.validTo) > Date.now()))
    assert.equal(grants.length, 1)
    const command = await actor.command('revoke_application_administrator', {
      grantId: grants[0].id, catalogBindings: { 'ai-pdm': grants[0].catalogBinding },
    })
    const delivery = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
    await publishAfterOrgmasterPdmRevocation({
      actor: principalId, commandKey: command.commandId, request: command, enabled: true, client: v1,
      fms: { enabled: async db => (await db.query('SELECT orgmaster_core.fms_session_publication_enabled_v1() enabled')).rows[0].enabled },
      database: () => actor.runtime, deliveryDatabase: () => delivery,
      transaction: async run => {
        await actor.runtime.query('BEGIN')
        try { const result = await run(); await actor.runtime.query('COMMIT'); return result }
        catch (error) { await actor.runtime.query('ROLLBACK'); throw error }
      },
      impactPrincipals: async () => [principalId],
      write: () => actor.commit(command), replay: () => actor.status(command.commandId),
    })
    await drainAdministrationFixtureEvents(fixture, consumePlatformEvent)
    await reconcileOrgmasterPdmPublications(delivery, v1)
    const receipt = (await admin.query(`SELECT decision,terminal_receipt FROM orgmaster_core.pdm_session_publication_v1
      WHERE actor_principal_id=$1 AND command_key=$2`, [principalId, command.commandId])).rows[0]
    assert.equal(receipt?.decision, 'published')
    assert.equal(receipt.terminal_receipt?.contractVersion, 'ai-pdm.session-revocation-receipt.v1')
    assert.deepEqual(await roots(), previousRoots)
    assert.deepEqual(await account(), original)
    assert.deepEqual(await roles(), ['role-rd'])
    const visible = await admin.query("SELECT 1 FROM orgmaster_contract.read_portal_target_visibility_v1($1,'ai-pdm') WHERE visibility_state='visible'", [principalId])
    assert.equal(visible.rows.length, 1)
    return { principalId, employeeId, identityIssuer: issuer, identitySubject: original[0].principal_subject, roleId: 'role-qa' }
  } finally { await Promise.allSettled([...clients].map(c => c.end())) }
}
