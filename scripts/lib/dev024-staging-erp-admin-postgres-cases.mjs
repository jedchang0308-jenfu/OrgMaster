import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const OWNER = 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
const MARKER = 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
const sha = value => createHash('sha256').update(value).digest('hex')
const readJson = async path => JSON.parse(await readFile(new URL('../../' + path, import.meta.url), 'utf8'))
const bindingFor = row => ({ catalogVersion: row.definitionVersion, contentSha256: row.definitionSha256,
  stableRoleId: row.profileId, roleDefinitionHash: row.definitionSha256 })
const identifier = name => '"' + name.replaceAll('"', '""') + '"'
const abort = code => { throw Object.assign(new Error(code), { code }) }
const codeFor = error => error?.message?.match(/\b[A-Z][A-Z0-9_]{5,}\b/u)?.[0] ?? error?.code ?? 'SQL_CASE_FAILED'

/** Caller supplies provider-read cloud job/snapshot evidence and already connected
 * clients. This module never creates a connection, launches PostgreSQL, accesses
 * GCS, or downloads a snapshot. Loopback alone is deliberately insufficient.
 * All fixture rows are synthetic and rolled back; humanLoginProven stays false.
 */
export async function runStagingErpAdminPostgresCases({ admin, ownerClient, disposableTarget }) {
  const result = { schemaVersion: 'orgmaster.staging-erp-admin-postgres-cases.v1',
    evidenceClass: 'synthetic-cloud-disposable', humanLoginProven: false, cases: [], firstFailure: null }
  let stage = 'target'
  const record = (id, status, evidence = {}, code) => {
    const entry = { id, status, stage, ...(code ? { code } : {}), evidence }
    result.cases.push(entry)
    if (status === 'FAIL' && !result.firstFailure) result.firstFailure = { id, stage, code }
    return entry
  }
  const run = async (id, callback) => {
    stage = id
    try { return record(id, 'PASS', await callback()) }
    catch (error) { return record(id, 'FAIL', { sqlState: error?.code ?? null }, codeFor(error)) }
  }
  const query = (client, sql, values) => client.query(sql, values)
  const flushDeferred = async client => {
    await query(client, 'SET CONSTRAINTS ALL IMMEDIATE')
    // Each real command starts a new transaction with initially-deferred owner
    // fences. This rollback-only fixture keeps one transaction, so restore that
    // timing after flushing each completed command; do not fire projections
    // halfway through the next writer's active-batch transition.
    await query(client, 'SET CONSTRAINTS ALL DEFERRED')
  }
  const digest = async (client, value) => (await query(client,
    'SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash', [JSON.stringify(value)])).rows[0].hash
  const original = await readJson('contracts/orgmaster-administration/v4/administrative-definitions.json')
  const erp = await readJson('contracts/orgmaster-administration/staging/erp-administrative-definition.json')
  const erpBinding = { catalogVersion: erp.definition.catalogVersion, contentSha256: erp.definitionSha256,
    stableRoleId: erp.definition.stableRoleId, roleDefinitionHash: erp.definitionSha256 }

  const target = await run('cloud_disposable_target', async () => {
    if (disposableTarget?.targetClass !== 'cloud-disposable' || disposableTarget?.projectId !== 'jenfu-platform-nonprod'
      || disposableTarget?.instanceId !== 'cloud-pg17-1210-ec2b' || !disposableTarget?.jobName || !disposableTarget?.execution
      || !/^gs:\/\//u.test(disposableTarget?.sourceSnapshotRef ?? '')) abort('CLOUD_DISPOSABLE_PROVIDER_EVIDENCE_REQUIRED')
    for (const client of [admin, ownerClient]) {
      const cp = client.connectionParameters
      if (cp?.host !== '127.0.0.1' || cp?.database !== 'jenfu_stg') abort('CLOUD_DISPOSABLE_CLIENT_TARGET_INVALID')
    }
    if (Number(admin.connectionParameters.port) !== Number(ownerClient.connectionParameters.port)) abort('CLOUD_DISPOSABLE_CLIENT_PAIR_INVALID')
    const row = (await query(ownerClient, `SELECT current_database() db,SESSION_USER::text login,
      current_setting('server_version_num')::integer version,
      shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') marker`)).rows[0]
    assert.deepEqual(row, { db: 'jenfu_stg', login: OWNER, version: 170010, marker: MARKER })
    return { ...disposableTarget, postgresVersionNum: row.version, database: row.db, ownerSessionUser: row.login }
  })
  if (target.status !== 'PASS') {
    result.summary = { PASS: 0, FAIL: 1, NOT_RUN: 0 }
    return result
  }

  await run('erp_and_existing_definition_sql', async () => {
    assert.equal(await digest(ownerClient, erp.definition), erp.definitionSha256)
    for (const row of [...original.definitions.filter(row => ['orgmaster', 'ai-pdm'].includes(row.applicationId)),
      { applicationId: 'erp-hcm', definitionVersion: erpBinding.catalogVersion, definitionSha256: erp.definitionSha256, profileId: erpBinding.stableRoleId }]) {
      const binding = bindingFor(row)
      const value = (await query(ownerClient, 'SELECT orgmaster_core.effective_app_admin_definition_v1($1,$2::jsonb) binding',
        [row.applicationId, JSON.stringify(binding)])).rows[0].binding
      assert.deepEqual(value, binding)
    }
    for (const [key, value] of Object.entries({ catalogVersion: 'wrong', stableRoleId: 'wrong', contentSha256: '0'.repeat(64), roleDefinitionHash: '0'.repeat(64) })) {
      const returned = (await query(ownerClient, 'SELECT orgmaster_core.effective_app_admin_definition_v1($1,$2::jsonb) binding',
        ['erp-hcm', JSON.stringify({ ...erpBinding, [key]: value })])).rows[0].binding
      assert.equal(returned, null)
    }
    return { existingApplications: ['orgmaster', 'ai-pdm'], erpBinding, mismatchedBindingFieldsDenied: 4 }
  })

  await run('actual_002_function_and_projection_anchors', async () => {
    const signatures = ['orgmaster_core.assert_administration_policy_v1(jsonb)',
      'orgmaster_core.assert_administration_command_v1(jsonb)',
      'orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)',
      'orgmaster_core.enqueue_administration_invalidation_v1(uuid,uuid,text,text,text,jsonb,jsonb,jsonb)',
      'orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text)']
    const definitions = []
    for (const signature of signatures) {
      const body = (await query(ownerClient, 'SELECT pg_get_functiondef($1::regprocedure) body', [signature])).rows[0].body
      assert.ok(body.includes('erp-hcm'), signature)
      definitions.push({ signature, sha256: sha(body) })
    }
    const body = (await query(ownerClient, "SELECT pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true) body")).rows[0].body
    assert.equal(body.match(/'erp-hcm'::text/gu)?.length, 2)
    assert.ok(body.includes('administrative_catalog_current_v1'))
    return { definitions, effectiveViewSha256: sha(body), erpViewOccurrences: 2 }
  })

  const grant = { id: randomUUID(), principalId: 'synthetic-dev024-policy', employeeId: 'synthetic-dev024-employee',
    roleCode: 'application_system_admin', applicationId: 'erp-hcm', subjectKind: 'principal', basis: 'manual',
    scope: { kind: 'global' }, status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null,
    createdBy: { kind: 'owner_workload', id: 'synthetic-dev024-owner' }, reason: '隔離 SQL 契約案例', catalogBinding: erpBinding }
  await run('sql_policy_accepts_exact_erp_grant', async () => {
    await query(ownerClient, 'SELECT orgmaster_core.assert_administration_policy_v1($1::jsonb)',
      [JSON.stringify({ contractVersion: 'orgmaster.administration-policy.v1', version: 1, initializedByCommandId: randomUUID(), grants: [grant] })])
    return { applicationId: 'erp-hcm', roleCode: grant.roleCode, scope: grant.scope }
  })
  for (const [variant, change] of [['wrong_scope', { scope: { kind: 'platform' } }],
    ['employee_subject', { subjectKind: 'employee' }], ['wrong_role', { catalogBinding: { ...erpBinding, stableRoleId: 'role-erp-reviewer' } }]]) {
    await run('sql_policy_denies_' + variant, async () => {
      try {
        await query(ownerClient, 'SELECT orgmaster_core.assert_administration_policy_v1($1::jsonb)',
          [JSON.stringify({ contractVersion: 'orgmaster.administration-policy.v1', version: 1, initializedByCommandId: randomUUID(), grants: [{ ...grant, ...change }] })])
      } catch (error) { assert.equal(codeFor(error), 'ADMIN_TARGET_INVALID'); return { rejectedCode: 'ADMIN_TARGET_INVALID' } }
      abort('EXPECTED_POLICY_REJECTION_MISSING')
    })
  }
  await run('native_090_denies_unknown_identity', async () => {
    const rows = (await query(ownerClient, 'SELECT * FROM orgmaster_contract.read_erp_session_authority_v1($1,$2,$3,$4)',
      ['synthetic-absent-' + randomUUID(), 'synthetic-absent', 'https://securetoken.google.com/isolated-dev024', randomUUID()])).rows
    assert.equal(rows.length, 0)
    return { rows: 0 }
  })

  // Adapted from dev070's canonical owner initialization and human-session
  // fixtures. Unlike that helper, this accepts caller-attested cloud metadata;
  // it neither starts a local cluster nor fabricates a local-only handle.
  const scenario = await run('synthetic_normal_grant_090_and_lifecycle', async () => {
    let begun = false
    const setSession = async login => {
      await query(admin, 'RESET SESSION AUTHORIZATION')
      if (login) await query(admin, 'SET SESSION AUTHORIZATION ' + identifier(login))
    }
    const asSession = async (login, callback) => {
      await setSession(login)
      try { const value = await callback(); await setSession(); return value }
      catch (error) {
        // A SQL exception may leave this transaction aborted. Cleanup must not
        // replace the first valid failure with RESET's secondary 25P02 error.
        await setSession().catch(() => {})
        throw error
      }
    }
    const step = async (name, callback) => { stage = name; return callback() }
    try {
      await query(admin, 'BEGIN'); begun = true
      await query(admin, "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s'")
      const superuser = (await query(admin, 'SELECT rolsuper FROM pg_roles WHERE rolname=SESSION_USER')).rows[0]?.rolsuper
      if (!superuser) abort('SYNTHETIC_FIXTURE_ADMIN_SUPERUSER_REQUIRED')
      const employee = (await query(admin, `SELECT e.employee_id FROM orgmaster_core.v_current_workspace_employees_v1 e
        WHERE e.employee_status='active' AND NOT EXISTS(SELECT FROM orgmaster_core.managed_daily_identities i WHERE i.employee_id=e.employee_id)
        AND NOT EXISTS(SELECT FROM orgmaster_contract.v_principal_alias_history_v1 h WHERE h.employee_id=e.employee_id)
        ORDER BY e.employee_id LIMIT 1`)).rows[0]
      if (!employee) abort('SYNTHETIC_FIXTURE_UNBOUND_EMPLOYEE_REQUIRED')
      const existing = (await query(admin, 'SELECT orgmaster_core.read_administration_publication_v1() value')).rows[0].value
      if (existing?.policy?.administration?.initializedByCommandId) abort('SYNTHETIC_FIXTURE_REQUIRES_UNINITIALIZED_CLONE')
      const principalId = 'principal-managed:' + randomUUID(), employeeId = employee.employee_id
      // Native effective-grant views use the transaction's CURRENT_TIMESTAMP.
      // A wall-clock timestamp obtained later in this same disposable fixture
      // would make the initial grant future-dated until its transaction ends.
      const now = (await query(admin, "SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') now")).rows[0].now
      const facts = { principalId, employeeId, directoryCustomerId: 'synthetic-dev024-cloud-customer', directoryUserId: randomUUID(),
        issuer: 'https://securetoken.google.com/isolated-dev024-cloud', subject: randomUUID(), primaryEmail: 'dev024@example.invalid',
        authenticatedAt: now, assuranceLevel: 'aal1' }
      const expected = async () => ({ governanceRevision: (await query(admin, `SELECT trim(a.canonical_sha256) revision
        FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id
        WHERE a.artifact_key='orgmaster-governance.v3.json'`)).rows[0].revision,
        organizationRevision: (await query(admin, 'SELECT workspace_revision FROM orgmaster_core.v_current_workspace_employees_v1 LIMIT 1')).rows[0].workspace_revision,
        administrationVersion: Number((await query(admin, "SELECT COALESCE((orgmaster_core.read_administration_publication_v1()#>>'{policy,administration,version}')::bigint,0) version")).rows[0].version) })
      const orgBinding = bindingFor(original.definitions.find(row => row.applicationId === 'orgmaster'))
      const immutableFacts = { ...facts }; delete immutableFacts.authenticatedAt; delete immutableFacts.assuranceLevel
      const plan = { contractVersion: 'orgmaster.administration-owner-plan.v1', commandId: randomUUID(), environmentKey: 'jenfu_stg',
        owner: { principalId: 'principal-workload:dev024-synthetic-owner', dbSessionUser: OWNER, providerSubject: '103333333333333333333' },
        target: { principalId, employeeId, directoryKey: { customerId: facts.directoryCustomerId, userId: facts.directoryUserId }, identityFactsHash: await digest(admin, immutableFacts) },
        expected: await expected(), catalogBindings: { orgmaster: orgBinding },
        grants: [{ roleCode: 'platform_super_admin', applicationId: null, validFrom: now, validTo: null },
          { roleCode: 'application_system_admin', applicationId: 'orgmaster', validFrom: now, validTo: null }],
        plannedProtectedOperations: [], reason: '明確 synthetic cloud disposable 初始化' }
      const planHash = await digest(admin, plan)
      const initialization = { contractVersion: 'orgmaster.administration-command.v1', commandId: plan.commandId,
        operation: 'initialize_platform_administrator', environmentKey: plan.environmentKey, target: plan.target,
        expected: plan.expected, catalogBindings: plan.catalogBindings, grants: plan.grants,
        plannedProtectedOperations: [], reason: plan.reason }
      await step('fixture_canonical_admission', async () => {
        for (const app of (await query(admin, "SELECT application_id,support_revision FROM orgmaster_core.managed_identity_invalidation_applications WHERE status='active'")).rows) {
          await query(admin, 'SELECT * FROM orgmaster_core.attest_managed_identity_invalidation_support_v1($1,$2,$3,$4)',
            [app.application_id, app.support_revision, 'SYNTHETIC_CLOUD_DISPOSABLE_DEV024', 'dev024-synthetic-fixture'])
        }
        const admission = (await query(admin, 'SELECT revision,admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton')).rows[0]
        if (!admission.admission_enabled) await query(admin, 'SELECT * FROM orgmaster_core.set_managed_identity_admission_v1($1,true,$2,$3)',
          [admission.revision, 'dev024-synthetic-fixture', 'synthetic-cloud-disposable'])
      })
      const bindOwner = () => asSession(OWNER, () => query(admin,
        'SELECT orgmaster_core.bind_administration_owner_package_v1($1::jsonb)', [JSON.stringify({ ...plan, planHash })]))
      const prepareNative = async () => (await asSession(OWNER, () => query(admin,
        'SELECT orgmaster_core.prepare_administration_identity_owner_v1($1::jsonb) receipt',
        [JSON.stringify({ command: initialization, planHash, verifiedAt: now, nativeFacts: facts, sourceEtag: 'synthetic-cloud-disposable' })]))).rows[0].receipt
      let newIdentityFailure
      for (const variant of ['new_identity', 'existing_pair']) {
        const id = 'native_first_root_' + variant + '_prepare'
        let successfulEvidence
        stage = id
        await query(admin, 'SAVEPOINT native_prepare_case')
        try {
          assert.equal((await query(admin, 'SELECT 1 FROM orgmaster_core.managed_daily_identities WHERE employee_id=$1', [employeeId])).rows.length, 0)
          if (variant === 'existing_pair') {
            // The existing dev070 createAdditionalAdministrationTargetFixture
            // arranges plain synthetic observations and uses the canonical bind
            // command. This is an independent case, never the new-root setup.
            const identityId = principalId.slice('principal-managed:'.length)
            await query(admin, `INSERT INTO orgmaster_core.managed_daily_identities
              (identity_record_id,employee_id,principal_id,directory_customer_id,directory_user_id,last_verified_primary_email,link_state,created_by,updated_by)
              VALUES($1,$2,$3,$4,$5,$6,'directory_linked_pending_auth','dev024-synthetic-fixture','dev024-synthetic-fixture')`,
              [identityId, employeeId, principalId, facts.directoryCustomerId, facts.directoryUserId, facts.primaryEmail])
            await query(admin, `INSERT INTO orgmaster_core.managed_identity_observations
              (identity_record_id,primary_email,directory_state,adapter_outcome,trusted_observed_at,last_attempt_at,freshness)
              VALUES($1,$2,'present','success',clock_timestamp(),clock_timestamp(),'fresh')`, [identityId, facts.primaryEmail])
            await query(admin, 'SELECT * FROM orgmaster_core.bind_managed_identity_auth_v1($1,$2,$3,$4,$5)',
              [employeeId, facts.issuer, facts.subject, facts.primaryEmail, randomUUID()])
          }
          await bindOwner()
          const receipt = await prepareNative()
          assert.equal(receipt.result, variant === 'new_identity' ? 'prepared' : 'reused')
          const accounts = (await query(admin, `SELECT principal_id,employee_id FROM orgmaster_contract.v_active_principal_accounts_v1
            WHERE principal_issuer=$1 AND principal_subject=$2 AND employee_status='active'`, [facts.issuer, facts.subject])).rows
          assert.deepEqual(accounts, [{ principal_id: principalId, employee_id: employeeId }])
          successfulEvidence = { result: receipt.result, humanLoginProven: false, fixtureClass: 'synthetic', rolledBack: true }
        } catch (error) {
          record(id, 'FAIL', { sqlState: error?.code ?? null, humanLoginProven: false }, codeFor(error))
          if (variant === 'new_identity') newIdentityFailure = error
        } finally {
          await query(admin, 'ROLLBACK TO SAVEPOINT native_prepare_case')
          await query(admin, 'RELEASE SAVEPOINT native_prepare_case')
          await query(admin, 'RESET SESSION AUTHORIZATION')
        }
        if (successfulEvidence) record(id, 'PASS', successfulEvidence)
      }
      // Preserve attempt7's original path: no pre-created identity or pair.
      // A failed new-root dependency remains a failure after collecting the
      // independent existing-pair result; never relabel that path as passed.
      if (newIdentityFailure) { stage = 'fixture_native_prepare'; throw newIdentityFailure }
      await step('fixture_owner_bind', bindOwner)
      await step('fixture_native_prepare', async () => {
        assert.equal((await query(admin, 'SELECT 1 FROM orgmaster_core.managed_daily_identities WHERE employee_id=$1', [employeeId])).rows.length, 0)
        assert.equal((await prepareNative()).result, 'prepared')
      })
      const nativeFacts = async target => target ? (await query(admin, `SELECT principal_id AS "principalId",min(employee_id) AS "employeeId",
        min(account_type) AS "accountType",min(mapping_version)::text AS "mappingVersion" FROM orgmaster_contract.v_active_principal_accounts_v1
        WHERE principal_id=$1 AND employee_id=$2 AND employee_status='active' AND account_type IN('human_personal','human_privileged')
        GROUP BY principal_id HAVING count(DISTINCT account_type)=1`, [target.principalId, target.employeeId])).rows[0] : null
      const preview = async (body, actorId, authentication) => {
        const requestHash = await digest(admin, { actorId, environmentKey: 'jenfu_stg', payload: body })
        return { ...body, previewHash: await digest(admin, { requestHash, expected: body.expected,
          catalogBindings: body.catalogBindings, targetFacts: await nativeFacts(body.target), authentication }) }
      }
      const initialCommand = await preview(initialization, plan.owner.principalId, null)
      await step('fixture_normal_initialize', () => asSession(OWNER, () => query(admin,
        'SELECT orgmaster_core.initialize_administration_owner_v1($1::jsonb)', [JSON.stringify({ command: initialCommand, planHash, verifiedAt: now })])))
      await flushDeferred(admin)
      const bindings = (await query(admin, 'SELECT * FROM orgmaster_contract.v_workload_principals_v1 WHERE enabled')).rows
      const worker = bindings.find(row => row.owner === 'orgmaster' && row.purpose === 'managed-identity-lifecycle')
      const platform = bindings.find(row => row.owner === 'platform' && row.purpose === 'principal-lifecycle-invalidation')
      if (!worker || !platform) abort('SYNTHETIC_FIXTURE_TYPED_WORKLOAD_REQUIRED')
      const completeLifecycle = async () => {
        const lease = randomUUID()
        for (let round = 0; round < 4; round++) {
          const claims = (await asSession(worker.db_session_user, () => query(admin,
            'SELECT * FROM orgmaster_core.claim_principal_lifecycle_v2($1,$2::uuid,2)', [worker.principal_id, lease]))).rows
          if (!claims.length) return
          for (const claim of claims) {
            const receipt = (await asSession(platform.db_session_user, () => query(admin,
              'SELECT * FROM platform_core.consume_principal_lifecycle_v2($1::uuid,$2,$3)',
              [claim.event_id, claim.snapshot_hash, worker.principal_id]))).rows[0]
            assert.ok(receipt?.receipt_id)
            await asSession(worker.db_session_user, () => query(admin,
              'SELECT orgmaster_core.complete_principal_lifecycle_v2($1,$2::uuid,$3::uuid,$4,$5::uuid)',
              [worker.principal_id, lease, claim.event_id, claim.lease_generation, receipt.receipt_id]))
          }
        }
        abort('SYNTHETIC_FIXTURE_LIFECYCLE_BOUND_EXCEEDED')
      }
      const assertAcknowledged = async commandId => {
        const rows = (await query(admin, `SELECT delivery.status FROM orgmaster_core.principal_lifecycle_events_v2 event
          JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery USING(event_id)
          WHERE event.operation_id=$1`, [commandId + ':administration'])).rows
        assert.equal(rows.length, 1)
        assert.equal(rows[0].status, 'completed')
      }
      await step('fixture_canonical_lifecycle_completion', completeLifecycle)
      const epoch = await step('fixture_native_principal_epoch', async () => (await query(admin,
        'SELECT * FROM platform_core.initialize_principal_security_state_v1($1)', [principalId])).rows[0])
      const authenticatedAt = new Date().toISOString(), sessionId = randomUUID()
      const actor = { kind: 'principal', sessionId, principalAuthEpoch: Number(epoch.auth_epoch), authenticatedAt, assuranceLevel: 'aal1' }
      await step('fixture_standard_synthetic_session', () => query(admin, `INSERT INTO orgmaster_core.app_sessions
        (id,session_id_hash,identity_issuer,identity_subject,principal_id,employee_id,app_id,auth_epoch,issued_at,expires_at,last_seen_at,
         assurance_level,created_at,updated_at,authenticated_at,session_schema_version,epoch_kind,principal_auth_epoch)
        VALUES($1::uuid,$9,$2,$3,$4,$5,'orgmaster',0,$6,$10::timestamptz,$6,$7,$6,$6,$6,2,'principal',$8)`,
        [sessionId, facts.issuer, facts.subject, principalId, employeeId, authenticatedAt, 'aal1', actor.principalAuthEpoch,
          '0'.repeat(32) + sessionId.replaceAll('-', ''), new Date(Date.now() + 3600000).toISOString()]))
      const command = async (operation, changes = {}) => preview({ contractVersion: 'orgmaster.administration-command.v1',
        commandId: randomUUID(), operation, grantId: null, target: { principalId, employeeId, applicationId: 'erp-hcm', validFrom: now, validTo: null },
        expected: await expected(), catalogBindings: { 'erp-hcm': erpBinding }, reason: 'synthetic cloud disposable ERP normal command', ...changes }, principalId, actor)
      const apply = async body => (await query(admin, 'SELECT orgmaster_core.apply_administration_command_v1($1::jsonb,$2::jsonb) receipt',
        [JSON.stringify(body), JSON.stringify(actor)])).rows[0].receipt
      const denied = async (name, body, expectedCode) => step(name, async () => {
        await query(admin, 'SAVEPOINT expected_denial')
        try { await apply(body) } catch (error) {
          await query(admin, 'ROLLBACK TO SAVEPOINT expected_denial')
          assert.equal(codeFor(error), expectedCode)
          await query(admin, 'RELEASE SAVEPOINT expected_denial')
          record(name, 'PASS', { rejectedCode: expectedCode }); return
        }
        abort('EXPECTED_NORMAL_COMMAND_REJECTION_MISSING')
      })
      await denied('normal_command_wrong_catalog', await command('grant_application_administrator',
        { catalogBindings: { 'erp-hcm': { ...erpBinding, catalogVersion: 'wrong' } } }), 'CATALOG_BINDING_CONFLICT')
      await denied('normal_command_wrong_target', await command('grant_application_administrator',
        { target: { principalId: 'absent-' + randomUUID(), employeeId, applicationId: 'erp-hcm', validFrom: now, validTo: null } }), 'ADMIN_TARGET_INVALID')
      await denied('normal_command_stale_CAS', await command('grant_application_administrator',
        { expected: { ...await expected(), administrationVersion: 0 } }), 'ADMINISTRATION_CONFLICT')
      const receipt = await step('normal_erp_grant', async () => {
        const body = await command('grant_application_administrator')
        await query(admin, 'SAVEPOINT original_erp_grant')
        try { return await apply(body) }
        catch (originalError) {
          await query(admin, 'ROLLBACK TO SAVEPOINT original_erp_grant')
          // Keep the original failure. A rolled-back, disposable-only replay
          // may expose the exception hidden by the native publication reader;
          // its result never contributes a PASS or changes the tested function.
          if (codeFor(originalError) === 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE') {
            await query(admin, 'SAVEPOINT publication_error_diagnostic')
            let diagnostic = { originalCode: codeFor(originalError), status: 'NOT_RUN', acceptanceEvidence: false }
            try {
              const definition = (await query(admin, "SELECT pg_get_functiondef('orgmaster_core.read_administration_publication_v1()'::regprocedure) body")).rows[0].body
              const needle = "EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'ADMINISTRATION_DEPENDENCY_UNAVAILABLE'; END;"
              if (definition.split(needle).length !== 2) abort('PUBLICATION_DIAGNOSTIC_PREDECESSOR_DRIFT')
              await query(admin, definition.replace(needle, 'EXCEPTION WHEN OTHERS THEN RAISE; END;'))
              await apply(body)
              diagnostic = { ...diagnostic, status: 'UNEXPECTED_SUCCESS' }
            } catch (error) {
              diagnostic = { ...diagnostic, status: 'FAILED_AS_EXPECTED', underlyingCode: codeFor(error),
                sqlState: error?.code ?? null, functionContext: String(error?.where ?? '').split('\n')
                  .filter(line => /^PL\/pgSQL function [A-Za-z0-9_().," ]+ line \d+ at [A-Za-z ]+$/u.test(line)).slice(0, 8) }
            } finally {
              await query(admin, 'ROLLBACK TO SAVEPOINT publication_error_diagnostic')
              await query(admin, 'RELEASE SAVEPOINT publication_error_diagnostic')
            }
            result.publicationFailureDiagnostic = diagnostic
          }
          throw originalError
        }
      })
      assert.equal(receipt.result, 'applied')
      record('normal_erp_grant', 'PASS', { result: receipt.result, grantCount: receipt.grantIds.length })
      await flushDeferred(admin)
      const readAuthority = async (principal = principalId, employee = employeeId, subject = facts.subject) =>
        (await query(admin, 'SELECT * FROM orgmaster_contract.read_erp_session_authority_v1($1,$2,$3,$4)',
          [principal, employee, facts.issuer, subject])).rows
      await step('native_090_denies_pending_lifecycle', async () => assert.equal((await readAuthority()).length, 0))
      record('native_090_denies_pending_lifecycle', 'PASS', { rows: 0, acknowledged: false })
      // The normal publication flow acknowledges the frozen event before
      // re-admission. v1 relationship/display projections remain blocked while
      // any delivery is pending; bypassing that barrier would be incorrect.
      await step('erp_grant_lifecycle_acknowledged', async () => {
        await completeLifecycle()
        await assertAcknowledged(receipt.commandId)
      })
      record('erp_grant_lifecycle_acknowledged', 'PASS', { status: 'completed', consumer: 'platform' })
      const authority = await step('native_090_positive', readAuthority)
      assert.equal(authority.length, 1); assert.deepEqual(authority[0].role_codes, ['ERP_ADMINISTRATOR'])
      record('native_090_positive', 'PASS', { rows: 1, roleCodes: authority[0].role_codes })
      for (const [name, args] of [['wrong_principal', ['absent', employeeId, facts.subject]],
        ['wrong_employee', [principalId, 'absent', facts.subject]], ['wrong_subject', [principalId, employeeId, 'absent']]]) {
        await step('native_090_denies_' + name, async () => assert.equal((await readAuthority(...args)).length, 0))
        record('native_090_denies_' + name, 'PASS', { rows: 0 })
      }
      await step('erp_only_lifecycle_scope', async () => {
        const event = (await query(admin, `SELECT event_id,snapshot_text::jsonb snapshot FROM orgmaster_core.principal_lifecycle_events_v2
          WHERE operation_id=$1`, [receipt.commandId + ':administration'])).rows[0]
        assert.ok(event); assert.deepEqual(event.snapshot.principals[0].affectedApplicationIds, ['erp-hcm'])
        for (const app of ['erp-hcm', 'orgmaster', 'ai-pdm', 'financial-management-system', 'projed', null]) {
          const blocked = (await query(admin, 'SELECT orgmaster_core.lifecycle_blocks_application_v1($1::uuid,$2,$3) blocked',
            [event.event_id, principalId, app])).rows[0].blocked
          assert.equal(blocked, app === 'erp-hcm')
        }
      })
      record('erp_only_lifecycle_scope', 'PASS', { affectedApplicationIds: ['erp-hcm'], unrelatedApplicationsBlocked: false })
      const grantId = receipt.grantIds[0]
      const revokeReceipt = await step('normal_erp_revoke', () => command('revoke_application_administrator', { grantId, target: null, catalogBindings: {} }).then(apply))
      record('normal_erp_revoke', 'PASS', { grantCount: 1 })
      await flushDeferred(admin)
      await step('erp_revoke_lifecycle_acknowledged', async () => {
        await completeLifecycle()
        await assertAcknowledged(revokeReceipt.commandId)
      })
      record('erp_revoke_lifecycle_acknowledged', 'PASS', { status: 'completed', consumer: 'platform' })
      assert.equal((await step('native_090_denies_revoked', readAuthority)).length, 0)
      record('native_090_denies_revoked', 'PASS', { rows: 0 })
      stage = 'synthetic_normal_grant_090_and_lifecycle'
      return { fixtureClass: 'synthetic', humanLoginProven: false, normalGrant: 'applied', native090Positive: true,
        native090RevokedDenied: true, lifecycleScope: ['erp-hcm'], allFixtureWrites: 'ROLLED_BACK' }
    } finally {
      if (begun) await query(admin, 'ROLLBACK')
      await query(admin, 'RESET SESSION AUTHORIZATION')
    }
  })
  if (scenario.status !== 'PASS') {
    for (const id of ['normal_erp_grant', 'native_090_positive', 'normal_erp_revoke', 'native_090_denies_revoked', 'erp_only_lifecycle_scope']) {
      if (result.cases.some(row => row.id === id)) continue
      record(id, scenario.stage === id ? 'FAIL' : 'NOT_RUN',
        { dependency: scenario.stage, humanLoginProven: false }, scenario.stage === id ? scenario.code : 'FIXTURE_PREREQUISITE_FAILED')
    }
  }
  result.summary = Object.fromEntries(['PASS', 'FAIL', 'NOT_RUN'].map(status => [status, result.cases.filter(row => row.status === status).length]))
  return result
}
