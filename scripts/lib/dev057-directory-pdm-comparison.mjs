import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

// Only the restored synthetic DEV-015 database is accepted. Never replace the
// V6 evaluator, its role catalog, or administration grants to fabricate a case.
export async function comparePdmDirectory(handle, publish, cases) {
  const { client } = handle
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.match(handle.databaseName, /^dev014_[a-f0-9]{20}$/)
  const [actual] = (await client.query(`SELECT current_database() db, inet_server_port() port,
    current_setting('data_directory') root`)).rows
  assert.equal(actual.db, handle.databaseName)
  assert.equal(actual.port, handle.port)
  assert.equal(resolve(actual.root), resolve(handle.taskRoot, 'cluster'))
  assert.equal(resolve(actual.root), resolve(handle.dataRoot))
  const active = 'batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)'
  const save = async (key, payload) => {
    const written = await client.query(`UPDATE orgmaster_core.persistence_artifacts
      SET payload=$1, canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
      WHERE artifact_key=$2 AND ${active}`, [JSON.stringify(payload), key])
    assert.equal(written.rowCount, 1)
  }
  const v6 = 'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()'
  const directory = 'orgmaster_core.read_directory_pdm_principals_v1()'
  await client.query('BEGIN')
  try {
    const [doc] = (await client.query(`SELECT payload,artifact_key FROM orgmaster_core.persistence_artifacts
      WHERE artifact_key='orgmaster-governance.v3.json' AND ${active}`)).rows
    const original = doc.payload.publishedVersions.find(row => row.id === doc.payload.activePolicyVersionId)
    const role = original.policy.roleAssignments.find(row => row.applicationId === 'ai-pdm' && row.roleId === 'role-rd'
      && row.scope.kind === 'workspace' && row.status === 'active')
    assert.ok(role, 'Missing native PDM appointment template')
    const [catalog] = (await client.query(`SELECT stable_role_id,role_code FROM ai_pdm_contract.v_application_role_catalog_v1
      WHERE application_id='ai-pdm' AND assignable AND delegation_allowed AND subject_kind='employee'
        AND stable_role_id<>'role-external-specialist' AND allowed_scope_kinds ? 'workspace'
      ORDER BY (stable_role_id='role-rd') DESC, stable_role_id LIMIT 1`)).rows
    assert.ok(catalog, 'Missing delegable employee role')
    // Prevent already-mapped administrators from contributing to 0/1/4/5.
    // Use the normal workspace status trigger, leaving protected grants intact.
    const owners = new Set(original.policy.administration.grants.filter(g => g.applicationId === 'ai-pdm').map(g => g.employeeId))
    const [workspace] = (await client.query(`SELECT payload,artifact_key FROM orgmaster_core.persistence_artifacts
      WHERE ${active} AND artifact_kind='workspace-version' AND artifact_key='orgmaster-versions/' ||
      (SELECT payload->>'currentVersionId' FROM orgmaster_core.persistence_artifacts WHERE ${active} AND artifact_kind='workspace-manifest') || '.json'`)).rows
    for (const employee of workspace.payload.state.employees) if (owners.has(employee.id)) employee.status = 'inactive'
    await save(workspace.artifact_key, workspace.payload)
    const people = (await client.query(`SELECT m.employee_id, min(m.principal_id) AS principal
      FROM orgmaster_core.read_employee_mappings_at_v1(NULL,CURRENT_TIMESTAMP,false) m
      JOIN orgmaster_core.principal_owners_v2 o ON o.principal_id=m.principal_id
      WHERE m.employee_status='active' AND NOT (m.employee_id=ANY($1::text[]))
      GROUP BY m.employee_id HAVING count(DISTINCT m.principal_id)=1 AND count(*)=2 AND bool_and(o.account_type='human_personal')
      ORDER BY m.employee_id LIMIT 5`, [[...owners]])).rows
    assert.equal(people.length, 5)
    const grants = people.map(({employee_id}, index) => ({...role, id: 'dev057-rd-' + index, employeeId: employee_id,
      roleId: catalog.stable_role_id, roleCodeSnapshot: catalog.role_code, subjectKind: 'employee', targetPrincipalId: null,
      status: 'active', basis: 'manual', sources: [], validFrom: '2026-01-01T00:00:00.000Z', validTo: null}))
    const delegated = {id: 'dev057-delegation', sourceAssignmentId: grants[0].id, fromEmployeeId: grants[0].employeeId,
      toEmployeeId: grants[1].employeeId, roleId: grants[0].roleId, scope: grants[0].scope, catalogVersion: grants[0].catalogVersion,
      status: 'active', validFrom: grants[0].validFrom, validTo: '2099-01-01T00:00:00.000Z'}
    const expired = '2026-01-02T00:00:00.000Z'
    const check = async (label, assignments, delegations, count, eligible, viaDelegate = 0) => {
      const record = {label, status: 'FAILED'}
      cases.push(record)
      const publication = structuredClone(original)
      publication.policy.roleAssignments = publication.policy.roleAssignments.filter(a => a.applicationId !== 'ai-pdm').concat(assignments)
      publication.policy.roleDelegations = delegations
      await save(doc.artifact_key, publish(structuredClone(doc.payload), publication))
      // Measure cardinality independently from the procedure's choice of plan.
      const recipients = [...owners, ...assignments.map(a => a.employeeId), ...delegations.map(d => d.toEmployeeId)]
      const [row] = (await client.query(`SELECT count(DISTINCT (principal_id,employee_id))::int AS candidates
        FROM orgmaster_core.read_employee_mappings_at_v1(NULL,CURRENT_TIMESTAMP,false) WHERE employee_id=ANY($1::text[])`,
        [recipients])).rows
      record.candidates = row.candidates
      assert.equal(row.candidates, count, label)
      const full = (await client.query(`SELECT DISTINCT principal_id,grant_kind FROM ${v6}`)).rows
      const ids = [...new Set(full.map(g => g.principal_id))].sort()
      const selected = ((await client.query(`SELECT ${directory} AS ids`)).rows[0].ids ?? []).sort()
      const hash = list => createHash('sha256').update(JSON.stringify(list)).digest('hex')
      Object.assign(record, {full: ids.length, selected: selected.length, hash: hash(ids), selectedHash: hash(selected),
        delegated: full.filter(g => g.grant_kind === 'delegated').length})
      assert.equal(record.delegated, viaDelegate, label)
      assert.equal(record.hash, hash(eligible.map(i => people[i].principal).sort()), label + ' canonical grants')
      assert.equal(record.selectedHash, record.hash, label + ' directory drift')
      record.status = 'PASS'
    }
    for (const n of [0, 1, 4, 5]) await check('direct-' + n, grants.slice(0, n), [], n, grants.slice(0, n).map((_, i) => i))
    await check('delegate', [grants[0]], [delegated], 2, [0, 1], 1)
    await check('expired-delegate', [grants[0]], [{...delegated, validTo: expired}], 2, [0])
    await check('revoked-delegate', [grants[0]], [{...delegated, status: 'revoked'}], 2, [0])
    await check('expired-source', [{...grants[0], validTo: expired}], [delegated], 2, [])
    await check('revoked-source', [{...grants[0], status: 'revoked'}], [delegated], 2, [])
    await check('absent-source', [], [delegated], 1, [])
    // Losing the unscoped dependency must still fail closed on the sparse
    // branch, even though the scoped overload is still installed.
    await client.query(`ALTER FUNCTION ${v6} RENAME TO dev057_unavailable_v6`)
    for (const [label, sql] of [['v6', 'SELECT * FROM ' + v6], ['directory', 'SELECT ' + directory]]) {
      await client.query('SAVEPOINT missing')
      await assert.rejects(client.query(sql), {code: '42883'})
      await client.query('ROLLBACK TO missing')
      cases.push({label: 'missing-' + label, status: 'PASS', sqlState: '42883'})
    }
  } finally {
    await client.query('ROLLBACK')
  }
}
