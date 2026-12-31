import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import net from 'node:net'
import pg from 'pg'
import { createPostgresManagedIdentityLifecycleRepository } from '../server/orgmasterManagedIdentityLifecycleRepository'
import { readManagedRefreshImpactPrincipals } from '../server/orgmasterManagedRefreshImpact'
import { withOrgmasterPdmRevocationClient, reconcileOrgmasterPdmPublications } from '../server/orgmasterPdmPublication'

const root = process.cwd()
const platform = resolve(process.env.DEV057_LOGIN_PLATFORM_ROOT ?? resolve(root, '../Jenfu-Platform'))
const settings = JSON.parse(await readFile(resolve(platform, 'output/dev-015/target-login/settings.json'), 'utf8'))
if (resolve(settings.roots.platform) !== platform) throw new Error('DEV057_PLATFORM_SOURCE_MISMATCH')
const roots = { ...settings.roots, orgmaster: root }
const { withTargetLoginFixture } = await import(pathToFileURL(resolve(roots.platform, 'scripts/lib/dev015-target-login-fixture.mjs')).href)
const { createAdditionalAdministrationTargetFixture, drainAdministrationFixtureEvents } = await import(pathToFileURL(resolve(root, 'scripts/lib/dev070-administration-postgres-fixture.mjs')).href)
const adapter = await import(pathToFileURL(resolve(roots.platform, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
const output = resolve(root, 'output/dev057-managed-refresh')
await mkdir(output, { recursive: true })
const report: any = { scope: 'TASK_OWNED_FULL_POSTGRES_FIXTURE', relay: 'synthetic receipt transport; native OrgMaster publication/queue transactions', phases: [] }
let target: any
try {
  await withTargetLoginFixture(roots, async (fixture: any) => {
    const { admin, handle, connect, platform, principalId, employeeId } = fixture
    target = { port: handle.port, taskRoot: handle.taskRoot }
    assert.equal(handle.host, '127.0.0.1')
    assert.match(handle.databaseName, /^dev014_[a-f0-9]{20}$/)
    const bytes = await readFile(resolve(root, 'db/migrations/099_dev057_managed_refresh_impact.sql'))
    await admin.query(bytes.toString('utf8'))
    report.readerSourceSha256 = createHash('sha256').update(bytes).digest('hex')
    const fence = await readFile(resolve(root, 'db/migrations/103_dev057_managed_refresh_relationship_fence.sql'))
    assert.equal(createHash('sha256').update(fence).digest('hex'), 'd55d94ac529bf672634a4e994d252cde794f59f94b5dae474d61e64fd679451d')
    await admin.query(fence.toString('utf8'))
    report.fenceSourceSha256 = createHash('sha256').update(fence).digest('hex')
    const row = (await admin.query(`SELECT identity_record_id,employee_id,directory_customer_id,directory_user_id
      FROM orgmaster_core.managed_daily_identities WHERE principal_id=$1`, [principalId])).rows[0]
    assert.ok(row, 'Native fixture identity required')
    const delegated = await createAdditionalAdministrationTargetFixture(fixture, { employeeId: 'employee-three' })
    const dispatch = adapter.createAdministrationLifecycleFixtureDispatch({ database: platform, handle })
    await drainAdministrationFixtureEvents(fixture, dispatch)
    await admin.query(`INSERT INTO orgmaster_core.employee_number_assignments
      (employee_id,employee_number,revision,assigned_at,assigned_by,updated_at,updated_by)
      VALUES($1,'JFS9014',1,clock_timestamp(),'isolated-refresh-fixture',clock_timestamp(),'isolated-refresh-fixture')
      ON CONFLICT(employee_id) DO NOTHING`, [employeeId])
    // Arrange future transitive delegation and a cycle in this disposable
    // publication. The reader must include these candidates conservatively,
    // including the now-inactive historical alias; no production data is used.
    const stored = (await admin.query("SELECT payload FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')")).rows[0].payload
    const publication = stored.publishedVersions.find((value: any) => value.id === stored.activePolicyVersionId)
    publication.policy.identityLinks = publication.policy.identityLinks.filter((value: any) => value.principalId !== 'principal-legacy')
    publication.policy.roleDelegations.push(...[[employeeId, 'employee-legacy'], ['employee-legacy', delegated.employeeId], [delegated.employeeId, employeeId]].map(([fromEmployeeId, toEmployeeId], index) => ({
      id: 'dev057-complete-delegation-' + index, applicationId: 'ai-pdm', fromEmployeeId, toEmployeeId,
      status: 'active', validFrom: '2099-01-01T00:00:00.000Z',
    })))
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,
      canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
      WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`, [JSON.stringify(stored)])
    const workload = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
    const expected = [...new Set([principalId, 'principal-legacy', delegated.principalId])].sort()
    const key = { directoryCustomerId: row.directory_customer_id, directoryUserId: row.directory_user_id }
    assert.deepEqual(await readManagedRefreshImpactPrincipals(workload, key), expected)
    assert.equal((await admin.query("SELECT active FROM orgmaster_contract.v_principal_alias_history_v1 WHERE principal_id='principal-legacy'")).rows[0].active, false)
    report.scope = { expectedPrincipals: expected, delegation: 'future/transitive/cycle', inactiveAliasIncluded: true }
    // Clear only this newly-created fixture's queue and make exactly the target
    // due. The repository must use native enqueue/claim, not a manufactured lease.
    await admin.query('DELETE FROM orgmaster_core.managed_identity_refresh_outbox')
    await admin.query('UPDATE orgmaster_core.managed_identity_observations SET trusted_observed_at=clock_timestamp(),last_attempt_at=clock_timestamp()')
    await admin.query("UPDATE orgmaster_core.managed_identity_observations SET trusted_observed_at=clock_timestamp()-interval '20 minutes' WHERE identity_record_id=$1", [row.identity_record_id])
    const impact: any[] = []
    const pool = new pg.Pool({ host: handle.host, port: handle.port, database: handle.databaseName,
      user: 'orgmaster-prod-runtime@jenfu-platform-prod.iam', max: 4, options: '-c jit=off', application_name: 'dev057-refresh-complete-workload' })
    const recordedPool: any = { async connect() {
      const client = await pool.connect()
      return { query: async (sql: string, values?: any[]) => {
        if (sql.includes('read_pdm_session_impact_v1')) impact.push({ scoped: sql.includes('$2::text[]'), principals: values?.[1] })
        return client.query(sql, values)
      }, release: () => client.release() }
    } }
    const receipts = new Map()
    const receiver: any = {
      readback: async (command: any) => receipts.get(command.eventId) ?? null,
      dispatch: async (command: any) => {
        report.phases.push({ phase: command.phase, principals: command.principalIds })
        const previous = receipts.get(command.eventId)
        if (previous) return previous
        const receipt = { contractVersion: 'ai-pdm.session-revocation-receipt.v1', eventId: command.eventId,
          operationId: command.operationId, phase: command.phase, digest: command.digest, receiptId: randomUUID(), appliedAt: new Date().toISOString() }
        receipts.set(command.eventId, receipt); return receipt
      },
    }
    try {
      const repository = createPostgresManagedIdentityLifecycleRepository({ pool: recordedPool, pdmPublicationDatabase: pool })
      const control = { signal: new AbortController().signal, deadlineAt: performance.now() + 120000 }
      const executor = await repository.resolveExecutor(control)
      await repository.enqueueDue(executor, control)
      const lease = randomUUID()
      const batch = await repository.claimRefresh(executor, lease, 2, control)
      assert.equal(batch.claims.length, 1)
      const claim = batch.claims[0]
      assert.equal(claim.directoryCustomerId, key.directoryCustomerId)
      assert.equal(claim.directoryUserId, key.directoryUserId)
      const before = (await admin.query('SELECT authority_version::text FROM orgmaster_core.persistence_authority')).rows[0].authority_version
      const complete = () => withOrgmasterPdmRevocationClient(receiver, () => repository.completeRefresh(executor, lease, claim,
        { directoryState: 'suspended', primaryEmail: 'fixture@example.invalid', sourceEtag: null }, control))
      assert.equal(await complete(), 'applied')
      const committed = (await admin.query(`SELECT queue.state,queue.completion_disposition,identity.link_state,observation.directory_state,
        queue.lease_version,queue.attempt_count FROM orgmaster_core.managed_identity_refresh_outbox queue
        JOIN orgmaster_core.managed_daily_identities identity USING(identity_record_id)
        JOIN orgmaster_core.managed_identity_observations observation USING(identity_record_id)
        WHERE queue.request_id=$1`, [claim.requestId])).rows[0]
      assert.equal(committed.state, 'completed')
      assert.equal(committed.directory_state, 'suspended')
      assert.equal(committed.link_state, 'conflict')
      const after = (await admin.query('SELECT authority_version::text FROM orgmaster_core.persistence_authority')).rows[0].authority_version
      assert.equal(after, (BigInt(before) + 1n).toString())
      assert.ok(impact.length >= 4)
      assert.ok(impact.every(value => value.scoped && JSON.stringify([...value.principals].sort()) === JSON.stringify(expected)))
      assert.equal(await complete(), 'applied')
      assert.equal((await admin.query('SELECT authority_version::text FROM orgmaster_core.persistence_authority')).rows[0].authority_version, after)
      report.nativeExecutor = executor
      report.claim = { nativeLease: true, count: batch.claims.length, generation: claim.leaseGeneration, attemptCount: claim.attemptCount }
      report.committed = committed
      report.impactPasses = impact.length
      report.sameScopedCandidatesEveryPass = true
      report.completionReplay = 'idempotent'
      await drainAdministrationFixtureEvents(fixture, dispatch)
      const terminal = await reconcileOrgmasterPdmPublications(pool, receiver)
      assert.deepEqual(terminal, { selected: 1, completed: 1 })
      report.publicationTerminal = terminal
      await admin.query('CREATE ROLE dev057_refresh_unbound LOGIN; GRANT jenfu_orgmaster_runtime TO dev057_refresh_unbound')
      const denied = await connect('dev057_refresh_unbound')
      await assert.rejects(readManagedRefreshImpactPrincipals(denied, key), /MANAGED_LIFECYCLE_EXECUTOR|WORKLOAD|PERMISSION|permission|EXECUTOR/)
      report.unboundRuntimeDenied = true
    } finally { await pool.end() }
  })
  const released = await new Promise<boolean>(done => {
    const socket = net.createConnection({ host: '127.0.0.1', port: target.port })
    socket.once('connect', () => { socket.destroy(); done(false) }); socket.once('error', () => done(true))
  })
  report.cleanup = { portReleased: released, tempRemoved: await stat(target.taskRoot).then(() => false, () => true) }
  assert.equal(report.cleanup.portReleased, true); assert.equal(report.cleanup.tempRemoved, true)
  await writeFile(resolve(output, 'result.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} catch (error: any) {
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ ...report, message: String(error.message).split('\n')[0] }, null, 2), { flag: 'wx' }).catch(async (writeError: any) => {
    if (writeError.code !== 'EEXIST') throw writeError
    await writeFile(resolve(output, 'failure-' + Date.now() + '.json'), JSON.stringify({ ...report, message: String(error.message).split('\n')[0] }, null, 2))
  })
  throw error
}
