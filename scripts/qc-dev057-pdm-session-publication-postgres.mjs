import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createServer as createHttpServer } from 'node:http'
import { performance } from 'node:perf_hooks'
import pg from 'pg'
import { executeOrgMasterAdmission, executeOrgMasterQuarantine } from './lib/dev049-production-admission.mjs'
import { randomUUID } from 'node:crypto'
import {
  withAdministrationPostgresFixture, prepareAdministrationInitializationFixture,
  createAdministrativeHumanFixture, createAdditionalAdministrationTargetFixture,
  drainAdministrationFixtureEvents,
} from './lib/dev070-administration-postgres-fixture.mjs'

// Node's test CLI loads compiled TypeScript via this repository's Vite.
import { createServer } from 'vite'
const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
try {
const { publishAfterOrgmasterPdmRevocation, reconcileOrgmasterPdmPublications } =
  await vite.ssrLoadModule('/server/orgmasterPdmPublication.ts')
const { withOrgmasterPdmRevocationClient } = await vite.ssrLoadModule('/server/orgmasterPdmPublication.ts')
const { createAdministrationRequestHandler } = await vite.ssrLoadModule('/server/orgmasterAdministrationApi.ts')
const { setVerifiedRequestIdentity } = await vite.ssrLoadModule('/server/orgmasterRequestIdentity.ts')
const { createPostgresManagedIdentityLifecycleRepository } = await vite.ssrLoadModule('/server/orgmasterManagedIdentityLifecycleRepository.ts')
const { readManagedRefreshImpactPrincipals } = await vite.ssrLoadModule('/server/orgmasterManagedRefreshImpact.ts')
const { closeOrgmasterPersistencePool } = await vite.ssrLoadModule('/server/orgmasterPersistenceRepository.ts')
const { administrativeDefinitionBindings } = await vite.ssrLoadModule('/src/governance/administrativeDefinitions.ts')
const platformRoot = process.env.DEV070_PLATFORM_FIXTURE_ROOT ?? 'C:/VIBE CODING/Jenfu-Platform'
const platformFixture = await import(pathToFileURL(resolve(platformRoot, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
await withAdministrationPostgresFixture(async fixture => {
  const { admin, connect, handle } = fixture
  // This component has no ProJED database. Install only the native table
  // and policy selector consumed by the complete managed-refresh reader.
  const migration = file => readFile(new URL('../db/migrations/' + file, import.meta.url), 'utf8')
  await admin.query(await migration('143_dev025_effective_governance.sql'))
  await admin.query(await migration('065_dev057_projed_principal_publication.sql'))
  const links = await migration('082_dev057_projed_employee_links.sql')
  const policyReader = await migration('092_dev057_projet_scoped_principal_admission.sql')
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator; ' +
    links.slice(links.indexOf('CREATE TABLE orgmaster_core.projed_employee_links_v1'), links.indexOf('CREATE TABLE orgmaster_core.projed_employee_link_commands_v1')) +
    policyReader.slice(policyReader.indexOf('CREATE FUNCTION orgmaster_core.governance_versions_for_id_v1'), policyReader.indexOf('-- Reuse the same native source')) + 'COMMIT;')
  await admin.query(await migration('099_dev057_managed_refresh_impact.sql'))
  const version = async () => (await admin.query(
    'SELECT authority_version::text AS version FROM orgmaster_core.persistence_authority',
  )).rows[0].version
  const definition = (await admin.query(`
    SELECT payload FROM orgmaster_core.persistence_artifacts artifact
    JOIN orgmaster_core.persistence_authority owner ON owner.active_batch_id = artifact.batch_id
    WHERE artifact.artifact_key='orgmaster-governance.v3.json'
  `)).rows[0].payload
  const policy = definition.publishedVersions.find(row => row.id === definition.activePolicyVersionId)
  const grant = policy.policy.roleAssignments.find(row => row.applicationId === 'ai-pdm')
  const org = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  await admin.query('CREATE ROLE pdm_reviewer_qc LOGIN; GRANT jenfu_ai_pdm_runtime TO pdm_reviewer_qc')
  const pdmReviewer = await connect('pdm_reviewer_qc')
  const terminalSql = `SELECT contract_version,operation_id,source_version,as_of::text,principals
    FROM orgmaster_contract.read_ai_pdm_reviewer_publication_v1($1,$2)`
  const reviewerPublication = command => pdmReviewer.query(terminalSql, [command.operationId, command.publicationVersion])
  const writer = await connect('postgres')
  await writer.query('SET jit=off')
  await org.query('SET jit=off')
  // The callback is synthetic. Use PostgreSQL for MVCC, savepoints, outbox and locking,
  // and the actual v6 impact reader against the modified publication in each pass.
  const apply = async () => {
    const affected = (await writer.query(`
      SELECT payload, batch_id FROM orgmaster_core.persistence_artifacts artifact
      JOIN orgmaster_core.persistence_authority owner ON owner.active_batch_id=artifact.batch_id
      WHERE artifact.artifact_key='orgmaster-governance.v3.json'
    `)).rows[0]
    const document = affected.payload
    const current = document.publishedVersions.find(row => row.id === document.activePolicyVersionId)
    current.policy.roleAssignments = current.policy.roleAssignments.filter(row => row.id !== grant.id)
    await writer.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb
      WHERE batch_id=$2 AND artifact_key='orgmaster-governance.v3.json'`, [JSON.stringify(document), affected.batch_id])
    await writer.query('UPDATE orgmaster_core.persistence_authority SET authority_version = authority_version + 1')
    return { published: true }
  }
  const transaction = async fn => {
    await writer.query('BEGIN')
    try { const result = await fn(); await writer.query('COMMIT'); return result }
    catch (error) { await writer.query('ROLLBACK'); throw error }
  }
  const receipts = new Map()
  let failure = 'prepare'
  const calls = []
  let phaseHook
  const client = {
    async readback(command) { return receipts.get(command.eventId) ?? null },
    async dispatch(command) {
      calls.push(command)
      const known = receipts.get(command.eventId)
      if (known) return known
      if (command.phase === failure) throw Error('TEST_RELAY_UNAVAILABLE')
      await phaseHook?.(command)
      const result = {
        contractVersion: 'ai-pdm.session-revocation-receipt.v1',
        eventId: command.eventId,
        operationId: command.operationId, phase: command.phase,
        digest: command.digest, receiptId: randomUUID(), appliedAt: new Date().toISOString(),
      }
      receipts.set(command.eventId, result)
      return result
    },
  }
  const base = await version()
  const options = {
    actor:'principal-legacy', commandKey:'scope-change', request: { action:'remove', id:grant.id },
    enabled:true, transaction, database:()=>writer, deliveryDatabase:()=>org, write:apply, client,
  }
  await assert.rejects(publishAfterOrgmasterPdmRevocation(options), /PDM_PUBLICATION_PENDING/)
  assert.equal(await version(), base, 'Failed dispatch leaves existing publication in effect')
  assert.equal((await org.query('SELECT * FROM orgmaster_core.pdm_session_publication_v1')).rowCount, 1)
  // Install while a v1 intent is unresolved. Its original prepare and
  // completion must stay v1, including after retrying the owner command.
  await admin.query(await readFile(new URL('../db/migrations/116_dev057_pdm_publication_protocol.sql', import.meta.url), 'utf8'))
  assert.deepEqual((await org.query(`SELECT preserve_sessions,
    has_column_privilege(current_user,'orgmaster_core.pdm_session_publication_v1','preserve_sessions','INSERT') AS can_insert,
    has_column_privilege(current_user,'orgmaster_core.pdm_session_publication_v1','preserve_sessions','UPDATE') AS can_update
    FROM orgmaster_core.pdm_session_publication_v1`)).rows, [{ preserve_sessions: false, can_insert: true, can_update: false }])
  assert.deepEqual(calls[0].principalIds, ['principal-legacy'])
  assert.equal((await reviewerPublication(calls[0])).rowCount, 0, 'Prepared operation has no published reviewer data')
  await assert.rejects(publishAfterOrgmasterPdmRevocation({ ...options, commandKey:'overlap' }), /PDM_PUBLICATION_PENDING/)
  assert.equal(calls.length, 1, 'Overlapping operation never dispatches a second prepare')
  failure = 'published'
  phaseHook = async command => {
    if (command.phase === 'prepare') assert.equal(await version(), base)
  }
  assert.deepEqual(await publishAfterOrgmasterPdmRevocation(options), { published:true })
  assert.equal(await version(), (BigInt(base)+1n).toString())
  assert.equal(calls[1].eventId, calls[0].eventId)
  const proof = (await admin.query(
    'SELECT * FROM orgmaster_contract.read_ai_pdm_session_publication_v1($1,$2)',
    [calls[0].operationId, calls[0].publicationVersion],
  )).rows[0]
  assert.equal(proof.publication_version, calls[0].publicationVersion)
  const sealedTimeline = async () => (await admin.query(
    'SELECT authority_timeline FROM orgmaster_core.pdm_session_publication_v1 WHERE operation_id=$1',
    [calls[0].operationId],
  )).rows[0].authority_timeline
  const firstTimeline = await sealedTimeline()
  assert.deepEqual(firstTimeline.map(([principal]) => principal), calls[0].principalIds)
  assert.deepEqual(firstTimeline[0][1][0][3], [], 'Removal seals the empty replacement grant set')
  const readback = (await reviewerPublication(calls[0])).rows[0]
  assert.equal(readback.contract_version, 'orgmaster.ai-pdm-reviewer-authority.v1')
  assert.equal(readback.operation_id, calls[0].operationId)
  assert.equal(readback.source_version, calls[0].publicationVersion)
  assert.deepEqual(readback.principals.map(row => row.principal_id), calls[0].principalIds)
  assert.deepEqual(readback.principals[0].intervals[0].grants, [])
  assert.equal(Date.parse(readback.principals[0].intervals[0].valid_from), Date.parse(readback.as_of))
  assert.equal((await reviewerPublication({ ...calls[0], publicationVersion:base })).rowCount, 0)
  assert.equal((await reviewerPublication({ ...calls[0], publicationVersion:'0'+readback.source_version })).rowCount, 0)
  failure = null
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  assert.equal(calls[3].eventId, calls[2].eventId, 'Terminal retry keeps the sealed event ID')
  assert.deepEqual(await sealedTimeline(), firstTimeline)
  assert.deepEqual((await reviewerPublication(calls[0])).rows[0], readback)
  await assert.rejects(org.query(`UPDATE orgmaster_core.pdm_session_publication_v1
    SET authority_timeline='[]'::jsonb WHERE operation_id=$1`, [calls[0].operationId]), /PDM_REVIEWER_TIMELINE_IMMUTABLE/)
  const beforeNoop = calls.length
  await publishAfterOrgmasterPdmRevocation({ ...options, commandKey:'already-removed' })
  assert.equal(calls.length, beforeNoop, 'Effective no-op does not dispatch')
  assert.equal((await org.query('SELECT * FROM orgmaster_core.pdm_session_publication_v1')).rowCount, 1)
  const cancelPolicy = async () => {
    const document = structuredClone(definition)
    const affected = (await writer.query('SELECT active_batch_id AS id FROM orgmaster_core.persistence_authority')).rows[0]
    await writer.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb
      WHERE batch_id=$2 AND artifact_key='orgmaster-governance.v3.json'`, [JSON.stringify(document), affected.id])
    await writer.query('UPDATE orgmaster_core.persistence_authority SET authority_version = authority_version + 1')
  }
  phaseHook = async command => {
    if (command.phase === 'prepare') await admin.query(
      'UPDATE orgmaster_core.persistence_authority SET authority_version = authority_version + 1',
    )
  }
  await assert.rejects(publishAfterOrgmasterPdmRevocation({
    ...options, commandKey:'cancel-on-baseline-drift', request:{ action:'restore' }, write:cancelPolicy,
  }), /PDM_PUBLICATION_CONFLICT/)
  const cancelled = (await org.query(`SELECT operation_id, publication_version, decision, terminal_receipt
    FROM orgmaster_core.pdm_session_publication_v1 WHERE command_key='cancel-on-baseline-drift'`)).rows[0]
  assert.equal(cancelled.decision, 'cancelled')
  assert.equal(cancelled.terminal_receipt.phase, 'cancelled')
  assert.equal((await reviewerPublication({ operationId:cancelled.operation_id,
    publicationVersion:cancelled.publication_version })).rowCount, 0)
  assert.deepEqual((await reviewerPublication(calls[0])).rows[0], readback, 'Later source version preserves original ABI payload')
  assert.deepEqual(await sealedTimeline(), firstTimeline, 'A later operation with a different source version cannot change the original evidence')
  assert.equal((await admin.query('SELECT * FROM orgmaster_contract.read_ai_pdm_session_publication_v1($1,$2)',
    [cancelled.operation_id, cancelled.publication_version])).rowCount, 0)
  assert.equal((await admin.query(`SELECT * FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()
    WHERE assignment_id=$1`, [grant.id])).rowCount, 0)
  const { installSessionAdminReaders } = await import('./lib/dev057-session-principal-pair-postgres-qc.mjs')
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator')
  const mappings = await migration('090_dev057_unified_pdm_qualification.sql')
  const readers = mappings.match(/DO \$native\$[\s\S]+?\$mappings\$;/)
  assert.ok(readers)

  const scoped = await migration('083_dev070_scoped_administration_admission.sql')
  const guard = scoped.match(/CREATE FUNCTION orgmaster_core\.lifecycle_blocks_application_v1[\s\S]+?\$scope\$;/)
  assert.ok(guard)
  await admin.query(guard[0])
  await admin.query(readers[0])
  await installSessionAdminReaders(admin,{
    '082':await migration('082_dev070_application_admin_full_compatibility.sql'),
    '083':scoped,
    '092':policyReader.replaceAll('\r\n','\n'), '095':await migration('095_dev057_erp_administration_catalog.sql'),
    '104':await migration('104_dev057_principal_portal_visibility.sql'),
  })
  await admin.query('COMMIT')
  const transitions = (await migration('082_dev070_application_admin_full_compatibility.sql')).match(/CREATE TABLE orgmaster_core\.application_admin_definition_transitions_v1[\s\S]+?FROM PUBLIC;/)
  assert.ok(transitions)
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator; '+transitions[0]+' COMMIT;')
  await admin.query(await migration('101_dev057_session_admission_snapshot.sql'))
  await admin.query(await migration('111_dev057_scoped_session_principal.sql'))
  const initialization = await prepareAdministrationInitializationFixture(fixture)
  await initialization.initialize()
  const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
  const dispatchLifecycle = platformFixture.createAdministrationLifecycleFixtureDispatch({ database: platform, handle })
  await drainAdministrationFixtureEvents(fixture, dispatchLifecycle)
  await platformFixture.initializePrincipalForAdministrationFixture({ database: platform, handle, principalId: 'principal-legacy' })
  // Corrupt a draft-only collection in this disposable database. The active
  // administration path must still use its own policy and leave edits intact.
  const damagedDraft = (await admin.query(`UPDATE orgmaster_core.persistence_artifacts
    SET payload=jsonb_set(payload,'{draft,identityLinks}','null'::jsonb),
      canonical_sha256=orgmaster_core.administration_sha256_v1(jsonb_set(payload,'{draft,identityLinks}','null'::jsonb))
    WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority)
    RETURNING payload->'draft' AS draft`)).rows[0].draft
  assert.equal(damagedDraft.identityLinks, null)
  const human = await createAdministrativeHumanFixture(fixture)
  const target = await createAdditionalAdministrationTargetFixture(fixture)
  const administrativeGrant = await human.command('grant_application_administrator', {
    target: { principalId:target.principalId, employeeId:target.employeeId,
      applicationId:'ai-pdm', validFrom:'2026-01-01T00:00:00.000Z', validTo:null },
    catalogBindings: { 'ai-pdm': administrativeDefinitionBindings['ai-pdm'] },
  })
  const session = (await admin.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1', [human.sessionId])).rows[0]
  const { installSessionAdmissionAiTables } = await import('./lib/dev057-session-snapshot-cases.mjs')
  await installSessionAdmissionAiTables(admin,handle)
  await platformFixture.installPortalLoginFixture({handle,platform,session})
  const handler = createAdministrationRequestHandler(undefined, { lifecycle: { async runOnce() {} } })
  const server = createHttpServer(async (request, response) => {
    setVerifiedRequestIdentity(request, {
      id:human.sessionId, principalId:human.principalId, employeeId:human.employeeId,
      identityIssuer:session.identity_issuer, identitySubject:session.identity_subject,
      authenticatedAt:session.authenticated_at.toISOString(), assuranceLevel:session.assurance_level,
      principalAuthEpoch:Number(session.principal_auth_epoch), sessionSchemaVersion:2, epochKind:'principal',
    })
    const readBody = async () => {
      let body = ''
      for await (const chunk of request) body += chunk
      return JSON.parse(body)
    }
    await withOrgmasterPdmRevocationClient(client, () =>
      handler(request, response, process.cwd(), '/administrators/commands', readBody))
  })
  const settings = {
    ORGMASTER_PERSISTENCE_MODE:'cloud-sql',
    ORGMASTER_POSTGRES_URL:`postgresql://${encodeURIComponent('orgmaster-prod-runtime@jenfu-platform-prod.iam')}@127.0.0.1:${handle.port}/${handle.databaseName}?sslmode=disable`,
    ORGMASTER_PDM_SESSION_REVOCATION_ENABLED:'true',
  }
  const priorEnv = Object.fromEntries([...Object.keys(settings),'ORGMASTER_DEPLOYMENT_ENV'].map(key => [key, process.env[key]]))
  Object.assign(process.env, settings, { ORGMASTER_DEPLOYMENT_ENV:'staging' })
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${server.address().port}`
    const httpCommit = () => fetch(origin + '/api/orgmaster/governance/administrators/commands', {
      method:'POST', headers:{ origin, 'content-type':'application/json' }, body:JSON.stringify(administrativeGrant),
    })
    const countCommands = async () => (await admin.query(
      'SELECT 1 FROM orgmaster_core.administrative_command_receipts_v1 WHERE command_id=$1', [administrativeGrant.commandId],
    )).rowCount
    failure = 'prepare'
    phaseHook = null
    const denied = await httpCommit()
    assert.equal(denied.status, 503, JSON.stringify(await denied.json()))
    assert.equal(await countCommands(), 0)
    failure = null
    phaseHook = async command => {
      if (command.phase === 'prepare') {
        assert.deepEqual(command.principalIds, [target.principalId])
        assert.equal(await countCommands(), 0)
      } else if (command.phase === 'published') {
        assert.equal(await countCommands(), 1)
        const projected = (await reviewerPublication(command)).rows[0]
        assert.ok(projected.principals[0].intervals[0]?.grants.some(grant =>
          grant.role_code === 'application_system_admin'), 'Committed administrative grant reaches reviewer projection')
      }
    }
    const applied = await httpCommit()
    const receipt = await applied.json()
    assert.equal(applied.status, 200, JSON.stringify(receipt))
    assert.equal(receipt.result, 'applied')
    assert.deepEqual((await admin.query(`SELECT payload->'draft' AS draft FROM orgmaster_core.persistence_artifacts
      WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority)`)).rows[0].draft, damagedDraft)
    assert.equal(await countCommands(), 1)
    assert.equal(calls.at(-1).phase, 'prepare', 'Native lifecycle acknowledgement gates terminal delivery')
    assert.equal((await pdmReviewer.query(`SELECT * FROM orgmaster_contract.read_ai_pdm_reviewer_snapshot_v1(NULL,NULL,NULL,128)`)).rowCount, 0)
    assert.equal((await httpCommit()).status, 200)
    assert.equal(await countCommands(), 1)
    // Once the lifecycle receipt arrives, a retry must finish on the request's own client.
    await drainAdministrationFixtureEvents(fixture, dispatchLifecycle)
    const beforeTerminal = calls.length
    assert.equal((await httpCommit()).status, 200)
    assert.equal(calls.length, beforeTerminal + 1)
    assert.equal(calls.at(-1).phase, 'published')
    assert.equal((await httpCommit()).status, 200)
    assert.equal(calls.length, beforeTerminal + 1)
    assert.equal(await countCommands(), 1)
  } finally {
    await new Promise(resolve => server.close(resolve))
    await closeOrgmasterPersistencePool()
    for (const [key, value] of Object.entries(priorEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:0, completed:0 })
  assert.equal(calls.at(-1).phase, 'published')
  assert.ok((await reviewerPublication(calls.at(-1))).rows[0].principals[0].intervals[0].grants.some(grant =>
    grant.role_code === 'application_system_admin'))
  const scope = (await admin.query(
    'SELECT role_code FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6($1,$2)',
    [target.principalId, target.employeeId],
  )).rows
  assert.ok(scope.some(grant => grant.role_code === 'application_system_admin'))
  const pool = new pg.Pool({
    connectionString: settings.ORGMASTER_POSTGRES_URL, max: 4, ssl: false,
    options: '-c jit=off',
  })
  try {
    const lease = randomUUID()
    const queued = (await admin.query(`INSERT INTO orgmaster_core.managed_identity_refresh_outbox (
        identity_record_id, trigger, state, request_sequence, attempt_count, available_at,
        lease_version, lease_worker_id, lease_until
      ) VALUES ($1,'periodic','leased',nextval('orgmaster_core.managed_identity_refresh_request_seq'),
        1,clock_timestamp(),1,$2,clock_timestamp()+interval '60 seconds')
      ON CONFLICT (identity_record_id) WHERE state IN ('queued','leased','retry') DO UPDATE
      SET state='leased', lease_worker_id=$2, lease_until=clock_timestamp()+interval '60 seconds',
          lease_version=orgmaster_core.managed_identity_refresh_outbox.lease_version+1,
          rerun_requested=false
      RETURNING request_id, lease_version`, [target.identityId, lease])).rows[0]
    const impactQueries = []
    const publishingPool = { async connect() {
      const client = await pool.connect()
      return { query: async (sql, values) => {
        if (sql.includes('read_pdm_session_impact_v1')) impactQueries.push({ sql, values })
        return client.query(sql, values)
      }, release: (...args) => client.release(...args) }
    } }
    const repository = createPostgresManagedIdentityLifecycleRepository({ pool:publishingPool, pdmPublicationDatabase:pool })
    const control = { signal:new AbortController().signal, deadlineAt:performance.now()+30_000 }
    const executor = await repository.resolveExecutor(control)
    const directory = (await admin.query('SELECT directory_customer_id,directory_user_id FROM orgmaster_core.managed_daily_identities WHERE identity_record_id=$1', [target.identityId])).rows[0]
    const claim = { requestId:queued.request_id, leaseGeneration:Number(queued.lease_version),
      directoryCustomerId:directory.directory_customer_id, directoryUserId:directory.directory_user_id }
    // Administration targets do not require an employee number. Retain the
    // conservative fallback for that legacy fixture, then model a normal
    // Directory-linked employee (as in the production failing workflow).
    assert.equal(await readManagedRefreshImpactPrincipals(org, claim), null)
    await admin.query(`INSERT INTO orgmaster_core.employee_number_assignments
      (employee_id,employee_number,revision,assigned_at,assigned_by,updated_at,updated_by)
      VALUES($1,'JFS9014',1,clock_timestamp(),'isolated-scope-fixture',clock_timestamp(),'isolated-scope-fixture')`,[target.employeeId])
    assert.deepEqual(await readManagedRefreshImpactPrincipals(org, claim), [target.principalId])
    const original = (await admin.query(`SELECT payload,canonical_sha256 FROM orgmaster_core.persistence_artifacts
      WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`)).rows[0]
    try {
      const document = structuredClone(original.payload)
      const publication = document.publishedVersions.find(row => row.id === document.activePolicyVersionId)
      publication.policy.identityLinks = publication.policy.identityLinks.filter(row => row.principalId !== 'principal-legacy')
      publication.policy.roleDelegations.push(...[
        [target.employeeId, 'employee-legacy'], ['employee-legacy', human.employeeId], [human.employeeId, target.employeeId],
      ].map(([fromEmployeeId, toEmployeeId], index) => ({ id:'scope-only-future-'+index, applicationId:'ai-pdm',
        fromEmployeeId, toEmployeeId, status:'active', validFrom:'2099-01-01T00:00:00.000Z' })))
      await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,
        canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
        WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`,[JSON.stringify(document)])
      assert.equal((await admin.query(`SELECT active FROM orgmaster_contract.v_principal_alias_history_v1 WHERE principal_id='principal-legacy'`)).rows[0].active, false)
      await assert.rejects(readManagedRefreshImpactPrincipals(admin, claim), /MANAGED_LIFECYCLE_EXECUTOR_INVALID/)
      assert.deepEqual(await readManagedRefreshImpactPrincipals(org, claim),
        [...new Set([target.principalId, 'principal-legacy', human.principalId])].sort(),
        'Future transitive delegation, cycles, inactive aliases and native managed Principals remain in scope')
    } finally {
      await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,canonical_sha256=$2
        WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`,
      [JSON.stringify(original.payload),original.canonical_sha256])
    }
    const state = () => admin.query(`SELECT link_state FROM orgmaster_core.managed_daily_identities
      WHERE identity_record_id=$1`, [target.identityId]).then(result => result.rows[0].link_state)
    const complete = () => withOrgmasterPdmRevocationClient(client, () => repository.completeRefresh(
      executor, lease, claim, { directoryState:'suspended', primaryEmail:'second@example.invalid', sourceEtag:null },
      control,
    ))
    failure = 'prepare'
    phaseHook = null
    const prior = await version()
    await assert.rejects(complete(), /PDM_PUBLICATION_PENDING/)
    assert.equal(await state(), 'active')
    assert.equal(await version(), prior)
    failure = null
    phaseHook = async command => {
      if (command.phase === 'prepare') {
        assert.deepEqual(command.principalIds, [target.principalId])
        assert.equal(await state(), 'active')
      } else if (command.phase === 'published') {
        assert.equal(await state(), 'conflict')
      }
    }
    assert.equal(await complete(), 'applied')
    assert.ok(impactQueries.length >= 4)
    assert.ok(impactQueries.every(query => query.sql.includes('$2::text[]') && JSON.stringify(query.values[1])===JSON.stringify([target.principalId])),
      'Directory suspension evaluates every dry-run/apply pass against the same owner-resolved Principal scope')
    assert.equal(await state(), 'conflict')
    assert.equal(await version(), (BigInt(prior)+1n).toString())
    assert.equal(await complete(), 'applied')
    assert.equal(await version(), (BigInt(prior)+1n).toString())
    await drainAdministrationFixtureEvents(fixture, dispatchLifecycle)
    assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  } finally {
    await pool.end()
  }
  const managed = await createAdditionalAdministrationTargetFixture(fixture, { employeeId:'employee-three' })
  const identity = async () => (await admin.query(
    'SELECT revision::text, link_state FROM orgmaster_core.managed_daily_identities WHERE identity_record_id=$1',
    [managed.identityId],
  )).rows[0]
  const quarantine = {
    operationId:'DEV049-ISOLATED-QUARANTINE', identityRecordId:managed.identityId,
    expectedRevision:(await identity()).revision, incidentRef:'isolated/incident', reasonCode:'fixture',
  }
  const quarantineCommand = () => executeOrgMasterQuarantine({
    operation:quarantine, database:writer, pdmPublicationEnabled:true,
  })
  assert.equal((await admin.query('SELECT orgmaster_core.pdm_session_publication_enabled_v1() AS enabled')).rows[0].enabled, false)
  const changeControl = (expected, enabled, digest) => admin.query(
    "SELECT orgmaster_core.transition_pdm_session_publication_v1($1,$2,$3,clock_timestamp()+interval '1 minute') AS state",
    [expected, enabled, digest],
  ).then(result => result.rows[0].state)
  const enableHash = 'a'.repeat(64)
  await assert.rejects(org.query(
    "SELECT orgmaster_core.transition_pdm_session_publication_v1(0,true,$1,clock_timestamp()+interval '1 minute')",
    [enableHash],
  ), { code: '42501' })
  const activated = await changeControl(0, true, enableHash)
  assert.deepEqual(await changeControl(0, true, enableHash), activated)
  Object.assign(process.env, settings)
  try {
    // A first financial catalog receipt is already issued before this boundary.
    // Verify the actual PG writer context and roll back before modifying the policy.
    const store = await vite.ssrLoadModule('/server/orgmasterGovernanceStore.ts')
    const db = await vite.ssrLoadModule('/server/orgmasterPersistenceRepository.ts')
    const root = process.cwd()
    const actor = { ...human.actor, principalId: human.principalId, employeeId: human.employeeId,
      issuer: session.identity_issuer, subject: session.identity_subject }
    const identityRows = await org.query('SELECT principal_id FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)',[actor.issuer,actor.subject])
    assert.deepEqual(identityRows.rows,[{principal_id:actor.principalId}])
    const before = await db.withPersistenceTransaction(()=>store.readStoredGovernanceDocument(root,false))
    const operationId = randomUUID()
    const proof = { commandId: operationId, request: { operationId } }
    const writer = async () => {
      const result = await db.currentPersistenceTransactionDatabase().query(
        "SELECT current_setting('orgmaster.pdm_publication_writer',true)='coordinated' AS pdm, current_setting('orgmaster.fms_publication_writer',true)='coordinated' AS fms")
      return result.rows[0]
    }
    // This fixture has a deliberately mutated publication. Its catalog must not be adopted.
    const coordinate = run => withOrgmasterPdmRevocationClient(client, run)
    await assert.rejects(coordinate(() => store.commitGovernanceMutation(root,before.revision,
      () => assert.fail('mutated governance accepted'),actor,()=>{},proof)), { code:'GOVERNANCE_READ_FAILED' })
    const document = structuredClone(before.document)
    const active = document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
    const version = {...active,id:'assignment-policy-'+operationId,versionNumber:document.publishedVersions.length+1,
      publishedAt:new Date().toISOString(),publishedByPrincipalId:human.principalId}
    document.publishedVersions.push(version)
    document.activePolicyVersionId=version.id
    document.draft={...structuredClone(active.policy),basePolicyVersionId:version.id,updatedAt:version.publishedAt}
    const hash = (await admin.query('SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash',[JSON.stringify(document)])).rows[0].hash
    const change = {artifactKey:'orgmaster-governance.v3.json',artifactKind:'governance',payload:document,
      expectedCanonicalSha256:before.revision,nextCanonicalSha256:hash,sourceSha256:hash,sourceBytes:Buffer.byteLength(JSON.stringify(document))}
    const writeVersion = () => db.currentPersistenceTransactionDatabase().query(
      'SELECT * FROM orgmaster_core.write_active_persistence_artifacts_with_identity_fence_v3($1::jsonb,$2,$3,$4,$5,$6::jsonb,$7::jsonb)',
      [JSON.stringify([change]),hash,human.principalId,'financial_catalog_staging_first',operationId,'[]',JSON.stringify(human.actor)])
    await assert.rejects(db.withPersistenceTransaction(async()=>{
      await writeVersion()
      assert.fail('unexpected unfenced write')
    }),/PDM_PUBLICATION_WRITER_REQUIRED/)
    const probe = (coordinated,stop) => {
      const write = () => store.withActorWrite(root,actor,async register=>{
        const mode = await writer()
        assert.equal(mode.pdm===true,coordinated)
        assert.notEqual(mode.fms,true)
        register(()=>assert.ok(coordinated))
        if (stop && coordinated) {
          await writeVersion()
          const staged = await store.readStoredGovernanceDocument(root,false)
          assert.equal(staged.document.activePolicyVersionId,version.id)
          assert.equal(staged.revision,hash)
        }
        if (stop) throw stop
        return 'verified'
      })
      return coordinated ? coordinate(()=>store.withGovernancePdmPublication(root,actor.principalId,
        operationId,proof.request,write)) : write()
    }
    const stop = new Error('DEV075_ROLLBACK_POLICY_CHANGE')
    for (const coordinated of [false,true,true]) {
      await assert.rejects(probe(coordinated,stop),error=>error===stop)
      assert.equal((await db.withPersistenceTransaction(()=>store.readStoredGovernanceDocument(root,false))).revision,before.revision)
    }
    assert.equal(await probe(true,null),'verified')
    assert.equal((await db.withPersistenceTransaction(()=>store.readStoredGovernanceDocument(root,false))).revision,before.revision)
    console.log('DEV075 PDM writer isolated rollback and same command retry PASS')
  } finally {
    await closeOrgmasterPersistencePool()
    for (const [key,value] of Object.entries(priorEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  assert.equal(activated.revision, '1')
  await assert.rejects(changeControl(0, false, 'b'.repeat(64)), /PDM_PUBLICATION_CONTROL_CONFLICT/)
  await assert.rejects(org.query("SELECT orgmaster_core.apply_administration_command_v1('{}','{}')"),
    /PDM_PUBLICATION_WRITER_REQUIRED/)
  await assert.rejects(writer.query(
    'SELECT orgmaster_core.quarantine_managed_identity_v1($1,$2,$3,$4,$5)',
    [managed.identityId, quarantine.expectedRevision, quarantine.incidentRef, quarantine.operationId, quarantine.reasonCode],
  ), /PDM_OWNER_PUBLICATION_REQUIRED/)
  phaseHook = null
  const baseOwner = await version()
  await assert.rejects(quarantineCommand(), /PDM_PUBLICATION_PENDING/)
  await assert.rejects(changeControl(1, false, 'b'.repeat(64)), /PDM_PUBLICATION_CONTROL_PENDING_DELIVERY/)
  assert.equal((await identity()).link_state, 'active')
  assert.equal(await version(), baseOwner)
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  assert.equal(calls.at(-1).phase, 'prepare')
  assert.deepEqual(calls.at(-1).principalIds, [managed.principalId])
  assert.equal((await identity()).link_state, 'active')
  assert.equal((await quarantineCommand()).disposition, 'APPLIED')
  assert.equal((await identity()).link_state, 'conflict')
  assert.equal(await version(), (BigInt(baseOwner)+1n).toString())
  assert.equal((await quarantineCommand()).disposition, 'REPLAY')
  const quarantineTerminal = (await reviewerPublication(calls.at(-1))).rows[0]
  assert.deepEqual(quarantineTerminal.principals, [{ principal_id:managed.principalId, intervals:[] }])
  await drainAdministrationFixtureEvents(fixture, dispatchLifecycle)
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  assert.equal(calls.at(-1).phase, 'published')

  const remaining = await createAdditionalAdministrationTargetFixture(fixture, { employeeId:'employee-four' })
  const readAdmission = async () => (await admin.query(
    'SELECT revision::text, admission_enabled FROM orgmaster_core.managed_identity_admission_authority',
  )).rows[0]
  const activeConsumers = (await admin.query(
    "SELECT application_id FROM orgmaster_core.managed_identity_invalidation_applications WHERE status='active'",
  )).rows.map(row => row.application_id)
  const admission = {
    operationId:'DEV049-ISOLATED-ADMISSION', action:'deactivate',
    expected:{ enabled:true, admissionRevision:(await readAdmission()).revision },
    consumers:[...new Set(['platform','orgmaster', ...activeConsumers])].sort().map(applicationId => ({ applicationId })),
  }
  const admissionCommand = () => executeOrgMasterAdmission({
    operation:admission, database:writer, pdmPublicationEnabled:true,
  })
  await assert.rejects(admissionCommand(), /PDM_PUBLICATION_PENDING/)
  assert.equal((await readAdmission()).admission_enabled, true)
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  assert.deepEqual(calls.at(-1).principalIds, [remaining.principalId])
  assert.equal((await admissionCommand()).disposition, 'APPLIED')
  assert.equal((await readAdmission()).admission_enabled, false)
  assert.equal((await admissionCommand()).disposition, 'REPLAY')
  await drainAdministrationFixtureEvents(fixture, dispatchLifecycle)
  assert.deepEqual(await reconcileOrgmasterPdmPublications(org, client), { selected:1, completed:1 })
  const deactivated = await changeControl(1, false, 'b'.repeat(64))
  assert.equal(deactivated.revision, '2')
  assert.equal(deactivated.enabled, false)
  await assert.rejects(changeControl(0, true, enableHash), /PDM_PUBLICATION_CONTROL_CONFLICT/)
  console.log('DEV-057 PDM publication: administrative HTTP, Directory suspension, owner maintenance and activation/drain/recovery PASS')
}, { platformRoot, includeFullAccess: true })
} finally { await vite.close() }
