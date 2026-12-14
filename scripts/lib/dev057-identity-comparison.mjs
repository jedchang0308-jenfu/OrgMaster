import assert from 'node:assert/strict'
import { resolve } from 'node:path'

// Only the caller's checksum-pinned DEV-015 restore. The old Portal function
// is copied into this disposable database before applying the actual append.
export async function compareIdentity(handle, binding, publish, cases, connect, append) {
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
  const target = 'orgmaster_contract.read_portal_orgmaster_visibility_v1'
  const prior = 'orgmaster_core.dev057_before_visibility'
  const fn = 'orgmaster_contract.read_active_principal_mappings_for_identity_v1'
  const source = 'orgmaster_contract.v_active_principal_mappings_v1'
  const old = `SELECT * FROM ${source} WHERE principal_issuer=$1 AND principal_subject=$2`
  const current = `SELECT * FROM ${fn}($1,$2)`
  const pair = [binding.identityIssuer, binding.identitySubject]
  const definition = (await client.query('SELECT pg_get_functiondef($1::regprocedure) AS body',
    [target + '(text,text)'])).rows[0].body
  assert.ok(definition.includes('FUNCTION ' + target + '('))
  await client.query(`BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;
    ${definition.replace('FUNCTION ' + target + '(', 'FUNCTION ' + prior + '(')};
    REVOKE ALL ON FUNCTION ${prior}(text,text) FROM PUBLIC; COMMIT`)
  await append()
  const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
  const org = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  const start = label => {
    const record = { label, status: 'FAILED' }
    cases.push(record)
    return record
  }
  // EXCEPT ALL compares all columns at native precision and keeps duplicate
  // rows. Never log provider values, subjects, Principal IDs or SQL text.
  async function compare(label, params, expected, visible, db = client) {
    const record = start(label)
    const diff = (a,b) => `WITH a AS MATERIALIZED (${a}), b AS MATERIALIZED (${b})
      SELECT (SELECT count(*)::int FROM a) AS n,NOT EXISTS (
        (SELECT * FROM a EXCEPT ALL SELECT * FROM b) UNION ALL
        (SELECT * FROM b EXCEPT ALL SELECT * FROM a)) AS same`
    const [mapping] = (await db.query(diff(old,current),params)).rows
    assert.equal(mapping.same,true,label + ' mappings')
    assert.equal(mapping.n,expected,label)
    const [portal] = (await client.query(diff(`SELECT * FROM ${prior}($1,$2)`,`SELECT * FROM ${target}($1,$2)`),params)).rows
    assert.equal(portal.same,true,label + ' target')
    if (visible !== undefined) assert.equal(portal.n,visible,label + ' visibility')
    Object.assign(record,{ mappings:mapping.n, visible:portal.n, status:'PASS' })
  }
  await compare('platform-managed',pair,1,1,platform)
  await compare('unknown',['dev057-absent','missing'],0,0,platform)
  await compare('empty',['',''],0,0,platform)
  await compare('null',[null,null],0,0,platform)
  for (const [label,db,sql] of [['org-runtime',org,current],['private-helper',platform,
    'SELECT * FROM orgmaster_core.mapping_principals_for_identity_v1($1,$2)'],
    ['private-publication',org,'SELECT orgmaster_core.login_publication_v1()']]) {
    await assert.rejects(db.query(sql,sql.includes('$1')?pair:[]),{code:'42501'})
    cases.push({label,sqlstate:'42501',status:'PASS'})
  }
  await client.query('BEGIN')
  try {
    const denied = async (label,ddl,queries,code) => {
      const record = start(label)
      await client.query('SAVEPOINT source')
      await client.query(ddl)
      await client.query('SET LOCAL ROLE jenfu_platform_runtime')
      for (const [sql,params] of queries) {
        await client.query('SAVEPOINT denied')
        await assert.rejects(client.query(sql,params),{code})
        await client.query('ROLLBACK TO denied')
      }
      await client.query('ROLLBACK TO source')
      Object.assign(record,{sqlstate:code,status:'PASS'})
    }
    const same = [[old,pair],[current,pair]]
    await denied('view-revoked',`REVOKE SELECT ON ${source} FROM jenfu_platform_runtime`,same,'42501')
    await denied('reader-revoked','REVOKE EXECUTE ON FUNCTION orgmaster_contract.read_active_principal_mappings_v2() FROM jenfu_platform_runtime',same,'42501')
    await denied('reader-unavailable','ALTER FUNCTION orgmaster_core.read_employee_mappings_at_v1(text,timestamptz,boolean) RENAME TO dev057_missing_reader',
      [...same,[current,['dev057-absent','missing']],[`SELECT * FROM ${target}($1,$2)`,pair]],'42883')
    await denied('publication-unavailable','ALTER FUNCTION orgmaster_core.read_administration_publication_v1() RENAME TO dev057_missing_publication',
      [[`SELECT * FROM ${target}($1,$2)`,pair]],'42883')
    await denied('admin-dependency-unavailable','ALTER FUNCTION orgmaster_core.read_portal_effective_admin_for_principal_v1(text) RENAME TO dev057_missing_admin',
      [['SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',[binding.principalId,...pair]]],'42883')
    await compare('restored',pair,1,1)
    await client.query('SAVEPOINT admission')
    const control=await client.query(`UPDATE orgmaster_core.managed_identity_admission_authority
      SET admission_enabled=false WHERE singleton AND admission_enabled`)
    assert.equal(control.rowCount,1)
    await compare('managed-admission-withdrawn',pair,0,0)
    await client.query('ROLLBACK TO admission')
    await compare('managed-admission-restored',pair,1,1)
    const where = `artifact_key='orgmaster-governance.v3.json' AND batch_id=(
      SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`
    const {payload} = (await client.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+where)).rows[0]
    const version = payload.publishedVersions.find(v=>v.id===payload.activePolicyVersionId)
    const [a,b] = (await client.query(`SELECT DISTINCT employee_id FROM orgmaster_core.current_employee_status_v1
      WHERE employee_status='active' AND employee_id<>$1 ORDER BY 1 LIMIT 2`,[binding.employeeId])).rows
    const issuer='https://identity.dev057.invalid'
    const make = (subject,principalId,employeeId=a.employee_id,delta={})=>({
      id:subject+'-'+principalId,principalId,employeeId,issuer,subject,status:'active',
      validFrom:'2020-01-01T00:00:00.000Z',validTo:null,...delta,
    })
    const additions = [make('shared','dev057-a'),make('shared','dev057-b',b.employee_id),
      make('conflict','dev057-c'),make('other','dev057-c',b.employee_id),
      make('future','dev057-f',a.employee_id,{validFrom:'2099-01-01T00:00:00.000Z'}),
      make('expired','dev057-e',a.employee_id,{validTo:'2021-01-01T00:00:00.000Z'}),
      make('revoked','dev057-r',a.employee_id,{status:'revoked'}),make('live','dev057-live')]
    const copy=structuredClone(version)
    copy.policy.identityLinks.push(...additions)
    const doc=publish(structuredClone(payload),copy)
    const saved=await client.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1,
      canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE ${where}`,[JSON.stringify(doc)])
    assert.equal(saved.rowCount,1)
    const [projection]=(await client.query(`WITH native AS MATERIALIZED (
      SELECT orgmaster_core.read_administration_publication_v1() doc,orgmaster_core.login_publication_v1() input)
      SELECT input=jsonb_build_object('id',doc->'id','kind',doc->'kind','versionNumber',doc->'versionNumber',
       'publishedAt',doc->'publishedAt','policy',(doc->'policy')-'identityLinks'-'principalAdmissions') AS same,
       input->>'id'=$1 AS switched FROM native`,[doc.activePolicyVersionId])).rows
    assert.ok(projection.same && projection.switched)
    cases.push({label:'native-trigger-publication',status:'PASS'})
    await compare('active-version',pair,1,1)
    for(const [key,n] of [['shared',2],['conflict',0],['future',0],['expired',0],['revoked',0],['live',1]]) {
      await compare('policy-only-'+key,[issuer,key],n,0)
    }
    const [identity]=(await client.query(`SELECT m.identity_record_id,m.directory_user_id,m.employee_id
      FROM orgmaster_core.managed_daily_identities m JOIN orgmaster_core.managed_identity_observations o
        ON o.identity_record_id=m.identity_record_id AND o.directory_state='present'
      WHERE m.link_state='active' AND NOT EXISTS (SELECT FROM orgmaster_core.principal_subjects_v2 p
        WHERE p.principal_issuer='https://accounts.google.com' AND p.principal_subject=m.directory_user_id)
      ORDER BY m.employee_id LIMIT 1`)).rows
    assert.ok(identity,'Unreserved active managed directory subject required')
    const personal='principal-personal:dev057-confirmed'
    await client.query(`INSERT INTO orgmaster_core.principal_owners_v2
      VALUES($1,'personal',NULL,'human_personal',CURRENT_TIMESTAMP,'dev057-confirmed')`,[personal])
    await client.query(`INSERT INTO orgmaster_core.principal_subjects_v2
      VALUES('https://accounts.google.com',$1,$2,'personal',NULL,CURRENT_TIMESTAMP,'dev057-confirmed'),
      ($3,'confirmed-alias',$2,'personal',NULL,CURRENT_TIMESTAMP,'dev057-confirmed')`,
      [identity.directory_user_id,personal,issuer])
    const alias=[issuer,'confirmed-alias']
    await compare('unlinked-alias',alias,0,0)
    await client.query(`INSERT INTO orgmaster_core.projed_employee_links_v1
      VALUES($1,$2,$3,$4,'active',1,CURRENT_TIMESTAMP)`,
      [personal,identity.directory_user_id,identity.employee_id,identity.identity_record_id])
    await compare('confirmed-alias',alias,1)
    await client.query(`UPDATE orgmaster_core.projed_employee_links_v1 SET status='inactive',revision=revision+1
      WHERE principal_id=$1`,[personal])
    await compare('revoked-confirmed-alias',alias,0,0)
  } finally { await client.query('ROLLBACK') }
  await compare('rollback',pair,1,1,platform)
}
