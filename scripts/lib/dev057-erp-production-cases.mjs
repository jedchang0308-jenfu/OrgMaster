import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { createAdditionalAdministrationTargetFixture, createAdministrativeHumanFixture, drainAdministrationFixtureEvents } from './dev070-administration-postgres-fixture.mjs'
import { publishAfterOrgmasterPdmRevocation } from './orgmaster-pdm-publication.mts'
import { issuerFingerprintSha256, principalFingerprintSha256 } from '../../src/governance/identityAdmission.ts'

// Source roots are read-only inputs. The caller already owns an empty disposable
// cluster and synthetic actors; no snapshot, cloud connection or real identity.
export async function prepareErpManagedTargetFixture({admin,handle},{templateEmployeeId}) {
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const employeeId='employee-erp-native-'+randomUUID()
  await admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=jsonb_set(payload,'{state,employees}',
    (payload#>'{state,employees}') || jsonb_build_array((SELECT person || jsonb_build_object('id',$1::text,'name','Synthetic ERP Native Employee')
      FROM jsonb_array_elements(payload#>'{state,employees}') person WHERE person->>'id'=$2)))
    WHERE artifact.batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
      AND artifact.artifact_key='orgmaster-versions/current.json'`,[employeeId,templateEmployeeId])
  const target=await createAdditionalAdministrationTargetFixture({admin,handle},{employeeId})
  const identity=(await admin.query('SELECT directory_user_id FROM orgmaster_core.managed_daily_identities WHERE principal_id=$1',[target.principalId])).rows[0]
  const issuer='https://accounts.google.com',subject=identity.directory_user_id,linkId=randomUUID()
  const row=(await admin.query("SELECT payload FROM orgmaster_core.persistence_artifacts WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'")).rows[0]
  const document=row.payload,publication=document.publishedVersions.find(value=>value.id===document.activePolicyVersionId)
  const link={id:linkId,principalId:target.principalId,employeeId,issuer,subject,status:'active',validFrom:'2020-01-01T00:00:00.000Z',validTo:null}
  const admission={id:randomUUID(),identityLinkId:linkId,accountType:'human_personal',status:'active',sharedRetirementState:'not_applicable',
    principalFingerprintSha256:principalFingerprintSha256(issuer,subject),issuerFingerprintSha256:issuerFingerprintSha256(issuer),
    evidenceRefSha256:'a'.repeat(64),recordedAt:new Date().toISOString()}
  // Independent synthetic provider proof only, never an administration grant.
  // The owner's ordinary publication triggers reserve and validate both aliases.
  for(const policy of [document.draft,publication.policy]){policy.identityLinks.push(link);policy.principalAdmissions.push(admission)}
  await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'",[JSON.stringify(document)])
  return target
}

export async function verifyErpExpenseProduction({ admin, connect, handle, actor, principal, subject, employeeId, check, platformRoot, erpRoot, erpTarget }) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  await check('ERP owner replay executes actual SQL on disposable PostgreSQL 17.10', async () => {
    assert.equal(Number((await admin.query("SELECT current_setting('server_version_num') version")).rows[0].version), 170010)
  })
  const { version } = JSON.parse(await readFile(resolve(erpRoot, 'package.json'), 'utf8'))
  const pilot = version === '0.121.3'
  const inputs = new Map()
  const manifest = await readFile(resolve(erpRoot, pilot ? 'integration/pilot/source-manifest.json' : 'integration/production/manifest.json'))
  const source = JSON.parse(manifest)
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  if (pilot) assert.equal(source.sourceVersion, version)
  else {
    assert.equal(source.release, '0.121.4-rc.1')
    assert.equal(hash(manifest), '533539104725f5a04e000a4a2cb4df94af727972c6f81cfb4db79006562f2f9e')
    const authority = new Map([
      ['0.121.4-rc.1','3808d6bd7974a9d23c440c3479fdcb2d3451dffbba46e2a756e4a11d1f69cbdf'],
      ['0.121.4-rc.1.pool6.1','27766c999b0e4da6bf0fb8b567233d95198d35a23e54a320f50fb69392aab19b'],
    ])
    assert.equal(hash(await readFile(resolve(erpRoot,'src/authority.ts'))),authority.get(version))
  }
  for (const [name,id] of [['erp_schema','erp-hcm-prod-001'], ['erp_lifecycle','erp-hcm-prod-002']]) {
    const entry = pilot ? source.entries.find(value => value.name === name) : source.migrations.find(value => value.id === id)
    assert.ok(entry)
    const bytes = await readFile(resolve(erpRoot, entry.path))
    assert.equal(hash(bytes), entry.sha256)
    inputs.set(name, bytes.toString('utf8'))
  }
  const runtime = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  const adapter = await import(pathToFileURL(resolve(platformRoot, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
  const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
  const drain = () => drainAdministrationFixtureEvents({ admin, connect, handle }, adapter.createAdministrationLifecycleFixtureDispatch({ database: platform, handle }))
  await drain()
  await check('ERP late admission preserves the complete reviewed login predecessor', async () => {
    const { assertAiConnectionEntries } = await import('./dev074-ai-connection-migration.mjs')
    const profile = JSON.parse(await readFile('config/release/dev040-orgmaster-independent-production-v3.json','utf8'))
    const prefix = assertAiConnectionEntries(profile.migrations.entries)
    assert.equal(prefix.length,118)
    for (const entry of prefix.slice(90)) {
      const sql = (await readFile(entry.path,'utf8')).replace(/\r\n/gu,'\n')
      assert.equal(createHash('sha256').update(sql).digest('hex'),entry.sourceSha256,entry.path)
      try { await admin.query(sql) }
      catch (error) { throw new Error('ERP_PREDECESSOR_FAILED:' + entry.path, { cause: error }) }
    }
  })
  await check('ERP formal 094 rejects missing owner lifecycle prerequisites atomically', async () => {
    await assert.rejects(admin.query(await readFile('db/migrations/094_dev057_erp_expense_authority.sql', 'utf8')), /ERP runtime database role is not provisioned/)
    await admin.query('ROLLBACK')
    assert.equal((await admin.query("SELECT to_regclass('orgmaster_core.erp_assignment_versions_v1') object")).rows[0].object, null)
  })
  await check('ERP source-bound native owner contracts precede Platform 029 and OrgMaster 094/095', async () => {
    await admin.query('CREATE ROLE jenfu_erp_runtime NOLOGIN; CREATE ROLE jenfu_erp_authority_reader NOLOGIN; CREATE ROLE erp_test_business LOGIN IN ROLE jenfu_erp_runtime; CREATE ROLE erp_test_reader LOGIN IN ROLE jenfu_erp_authority_reader; ALTER ROLE erp_test_reader SET default_transaction_read_only=on; CREATE ROLE erp_fixture_owner NOLOGIN')
    await admin.query(`GRANT CREATE ON DATABASE "${handle.databaseName}" TO erp_fixture_owner; SET ROLE erp_fixture_owner`)
    try { for (const sql of inputs.values()) await admin.query(sql) }
    finally { await admin.query('RESET ROLE') }
    // The earlier ProJED-only fixture supplies one synthetic upstream reader.
    // Replace that boundary with the real Platform 020 implementation before
    // installing the full producer sequence; retain its existing live client.
    await admin.query('DROP FUNCTION IF EXISTS platform_contract.read_projed_principal_state_v1(text,text,text); ALTER ROLE projed_runtime_disposable NOLOGIN')
    for (const name of (await readdir(resolve(platformRoot, 'db/migrations'))).filter(name => /^\d{3}_.*\.sql$/u.test(name) && Number(name.slice(0, 3)) >= 12 && Number(name.slice(0, 3)) <= 28).sort()) {
      await admin.query(await readFile(resolve(platformRoot, 'db/migrations', name), 'utf8'))
    }
    await admin.query(await readFile(resolve(platformRoot, 'db/migrations/029_erp_hcm_handoff_and_epoch.sql'), 'utf8'))
    const { ERP_EXPENSE_ENTRIES } = await import('./dev057-erp-expense-migration.mjs')
    const alias = (await admin.query('SELECT principal_issuer,principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 LIMIT 1',[actor.principalId])).rows[0]
    const visible = async () => (await platform.query('SELECT application_id FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3) ORDER BY 1',[actor.principalId,alias.principal_issuer,alias.principal_subject])).rows
    const before = await visible()
    assert.ok(before.length > 0)
    for (const entry of ERP_EXPENSE_ENTRIES) {
      const sql = (await readFile(entry.path,'utf8')).replace(/\r\n/gu,'\n')
      assert.equal(hash(sql),entry.sourceSha256)
      await admin.query(sql)
      assert.deepEqual(await visible(),before,entry.path)
    }
    await assert.rejects(platform.query("SELECT * FROM orgmaster_core.read_portal_erp_authority_for_principal_v1('a','b','c','d')"), /permission denied/)

  })
  await check('ERP target is a synthetic native managed Employee with the normal provider-pair binding', async () => {
    assert.match(erpTarget?.principalId??'',/^principal-managed:/)
    principal=erpTarget.principalId;employeeId=erpTarget.employeeId
    await drain()
  })
  const aliases = (await admin.query('SELECT principal_issuer,principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1', [principal])).rows
  assert.ok(aliases.length >= 2, 'The fixture must include two native aliases of one Principal')
  const erp = await connect('erp_test_business')
  const readerClient = await connect('erp_test_reader')
  await check('Separate IAM-style logins cannot cross the business and authority boundary', async () => {
    assert.equal((await readerClient.query('SHOW transaction_read_only')).rows[0].transaction_read_only,'on')
    await assert.rejects(erp.query("SELECT * FROM orgmaster_contract.read_erp_session_authority_v1('a','b','c','d')"), /permission denied/)
    await assert.rejects(readerClient.query('SELECT 1 FROM erp_hcm_core.erp_auth_sessions'), /permission denied/)
    await assert.rejects(readerClient.query('SET ROLE jenfu_erp_runtime'), /permission denied/)
    await assert.rejects(erp.query('SET ROLE jenfu_erp_authority_reader'), /permission denied/)
  })
  const authority = async (alias = aliases[0], who = principal, employee = employeeId) =>
    (await readerClient.query('SELECT * FROM orgmaster_contract.read_erp_session_authority_v1($1,$2,$3,$4)', [who, employee, alias.principal_issuer, alias.principal_subject])).rows
  const visibility = async () => (await platform.query('SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 ORDER BY application_id,principal_issuer,principal_subject')).rows
  const existing = (await visibility()).filter(value => value.application_id !== 'erp-hcm')
  // Use the same principal-scoped query as the deployed Portal, not just the legacy view.
  const { createPortalAppVisibilityRepository } = await import(pathToFileURL(resolve(platformRoot,'src/lib/portal/app-visibility-repository.ts')).href)
  const portal = createPortalAppVisibilityRepository(platform)
  const portalErp = async alias => (await portal.listVisibleApps(alias.principal_issuer,alias.principal_subject,principal)).filter(row=>row.applicationId==='erp-hcm')
  const rightsOnly=rows=>rows.map(({assignment_version,...row})=>row)
  const bindingSource = JSON.parse(await readFile('contracts/orgmaster-administration/v5/erp-administrative-definition.json', 'utf8'))
  const binding = { catalogVersion: bindingSource.definition.catalogVersion, contentSha256: bindingSource.definitionSha256,
    stableRoleId: bindingSource.definition.stableRoleId, roleDefinitionHash: bindingSource.definitionSha256 }
  const human = await createAdministrativeHumanFixture({ admin, connect, handle })
  const pdm = await connect('unified_pdm_runtime')
  const pdmClient = {
    readback: async command => (await pdm.query('SELECT ai_pdm_core.read_principal_session_revocation_v1($1,$2,$3,$4) receipt',
      [command.eventId,command.operationId,command.phase,command.digest])).rows[0].receipt,
    dispatch: async command => (await pdm.query('SELECT ai_pdm_core.apply_principal_session_revocation_v1($1,$2,$3,$4,$5,$6,NULL,NULL,$7,$8) receipt',
      [command.eventId,command.operationId,command.phase,command.digest,
        createHash('sha256').update(JSON.stringify([command.sourceApp,command.baselineVersion,command.publicationVersion,command.principalIds])).digest('hex'),
        command.principalIds,command.baselineVersion,command.publicationVersion])).rows[0].receipt,
  }
  const commit = command => publishAfterOrgmasterPdmRevocation({actor:human.principalId,commandKey:command.commandId,request:command,
    enabled:true,database:()=>human.runtime,deliveryDatabase:()=>human.runtime,client:pdmClient,
    transaction:async run=>{
      await human.runtime.query('BEGIN ISOLATION LEVEL READ COMMITTED')
      try{const value=await run();await human.runtime.query('COMMIT');return value}
      catch(error){await human.runtime.query('ROLLBACK');throw error}
    },write:()=>human.commit(command),replay:()=>human.status(command.commandId)})
  const grant = async (changes = {}) => human.command('grant_application_administrator', { target: { principalId: principal, employeeId,
    applicationId: 'erp-hcm', validFrom: new Date().toISOString(), validTo: null }, catalogBindings: { 'erp-hcm': binding }, ...changes })
  await check('ERP normal native administration rejects foreign catalog, target and stale CAS', async () => {
    await assert.rejects(commit(await grant({ catalogBindings: { 'erp-hcm': { ...binding, contentSha256: '0'.repeat(64) } } })), /CATALOG_BINDING_CONFLICT/)
    await assert.rejects(commit(await grant({ target: { principalId: 'absent', employeeId, applicationId: 'erp-hcm', validFrom: new Date().toISOString(), validTo: null } })), /ADMIN_TARGET_INVALID/)
    const stale = await grant(); stale.expected.administrationVersion = 0
    await assert.rejects(commit(stale), /ADMINISTRATION_CONFLICT|CATALOG_BINDING_CONFLICT/)
    assert.equal((await authority()).length, 0)
  })
  let receipt
  await check('ERP normal native grant publishes once and preserves unrelated application visibility', async () => {
    receipt = await commit(await grant())
    assert.equal(receipt.result, 'applied')
    assert.equal((await authority()).length, 0, 'Pending native lifecycle is still a refusal')
    await drain()
    for (const alias of aliases) {
      const rows = await authority(alias)
      assert.equal(rows.length, 1)
      assert.deepEqual(rows[0].role_codes, ['ERP_ADMINISTRATOR'])
      assert.equal(rows[0].principal_id, principal)
      assert.equal((await visibility()).filter(value => value.application_id === 'erp-hcm' && value.principal_issuer === alias.principal_issuer && value.principal_subject === alias.principal_subject).length, 1)
    }
    const otherApplications=(await visibility()).filter(value => value.application_id !== 'erp-hcm')
    assert.deepEqual(rightsOnly(otherApplications), rightsOnly(existing))
    // A normal administration publication advances the shared source version.
    // Preserve each predecessor row at that same version, not the old version.
    const predecessor=(await admin.query("SELECT * FROM orgmaster_contract.read_portal_app_visibility_before_erp_v1() WHERE application_id<>'erp-hcm' ORDER BY application_id,principal_issuer,principal_subject")).rows
    assert.deepEqual(otherApplications,predecessor)
    assert.equal((await authority(aliases[0], 'wrong')).length, 0)
    assert.equal((await authority(aliases[0], principal, 'wrong')).length, 0)
  })
  await check('ERP Portal principal reader returns the native assignment once per alias and denies a mismatched identity', async () => {
    for (const alias of aliases) {
      const rights = await authority(alias)
      assert.deepEqual(await portalErp(alias),[{applicationId:'erp-hcm',assignmentVersion:Number(rights[0].assignment_version),visibilityState:'visible'}])
      assert.deepEqual(await portalErp({...alias,principal_subject:'unbound-test-account'}),[])
    }
  })
  const {createAuthorityReader}=await import(pathToFileURL(resolve(erpRoot,'src/authority.ts')).href)
  const withReader=async run=>{
    const reader=createAuthorityReader({ORGMASTER_AUTHORITY_DATABASE_URL:`postgres://erp_test_reader@${handle.host}:${handle.port}/${handle.databaseName}`})
    try{return await run(reader)}finally{await reader.close()}
  }
  await check(`ERP actual ${version} consumer parses both native aliases and the exact administrator permissions`,()=>withReader(async reader=>{
    for(const alias of aliases){
      const row=(await authority(alias))[0]
      const identity={principalId:principal,employeeId,identityIssuer:alias.principal_issuer,identitySubject:alias.principal_subject,assignmentVersion:Number(row.assignment_version)}
      const actor=await reader.readAuthority(identity)
      assert.equal(actor.id,principal);assert.equal(actor.employeeId,employeeId)
      assert.deepEqual(actor.permissions,['claim:submit','claim:review','claim:finance'])
      await assert.rejects(reader.readAuthority({...identity,assignmentVersion:identity.assignmentVersion+1}),error=>error.status===403)
    }
  }))
  const seedSession = async () => {
    const version = (await authority())[0].assignment_version
    const token = randomUUID()
    await erp.query('INSERT INTO erp_hcm_core.erp_auth_sessions(token_hash,principal_id,actor,expires_at,auth_epoch,assignment_version) VALUES($1,$2,$3,$4,0,$5)', [token, principal, 'synthetic-fixture', Date.now() + 60000, version])
    return token
  }
  await check('ERP native revoke invalidates stored sessions before new authority is visible and preserves aliases', async () => {
    const token = await seedSession()
    const result = await commit(await human.command('revoke_application_administrator', { grantId: receipt.grantIds[0] }))
    assert.equal(result.result, 'applied')
    assert.equal((await erp.query('SELECT 1 FROM erp_hcm_core.erp_auth_sessions WHERE token_hash=$1', [token])).rowCount, 0)
    await drain()
    for (const alias of aliases) {
      assert.equal((await authority(alias)).length, 0)
      assert.deepEqual(await portalErp(alias),[])
    }
    assert.equal((await visibility()).filter(value => value.application_id === 'erp-hcm' && aliases.some(alias => alias.principal_issuer === value.principal_issuer && alias.principal_subject === value.principal_subject)).length, 0)
    assert.deepEqual((await admin.query('SELECT principal_issuer,principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1', [principal])).rows, aliases)
    await withReader(async reader=>{
      for(const alias of aliases) await assert.rejects(reader.readAuthority({principalId:principal,employeeId,identityIssuer:alias.principal_issuer,identitySubject:alias.principal_subject,assignmentVersion:1}),error=>error.status===403)
    })
  })
  await check('ERP privileged employee needs explicit applicant and cannot inherit employee review or finance', async () => {
    assert.equal(handle.targetClass,'task-owned-local')
    const sql = "SELECT payload FROM orgmaster_core.persistence_artifacts WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'"
    const original = (await admin.query(sql)).rows[0].payload
    const doc = structuredClone(original)
    const policy = doc.publishedVersions.find(v=>v.id===doc.activePolicyVersionId).policy
    const principal='principal-erp-privileged', employeeId='employee-legacy'
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=jsonb_set(artifact.payload,'{state,employees}',
      (SELECT jsonb_agg(person||CASE WHEN person->>'id'=$1 THEN jsonb_build_object('name','ERP Portal Employee') ELSE '{}'::jsonb END)
        FROM jsonb_array_elements(artifact.payload#>'{state,employees}') person))
      WHERE artifact.batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact.artifact_key='orgmaster-versions/current.json'`,[employeeId])
    const link={id:randomUUID(),principalId:principal,employeeId,issuer:'issuer-erp-special',subject:'subject-erp-special',status:'active',validFrom:'2020-01-01T00:00:00.000Z'}
    // Independent privileged principal. Keep the personal account's immutable ownership.
    await admin.query(`INSERT INTO orgmaster_core.principal_ownership_reservations
      (principal_id,employee_id,account_type,first_seen_at,source_revision)
      VALUES($1,$2,'human_privileged',now(),'erp-127-fixture')`,[principal,employeeId])
    await admin.query(`INSERT INTO orgmaster_core.principal_identity_reservations
      (principal_issuer,principal_subject,employee_id,first_seen_at,source_kind,source_revision,principal_id)
      VALUES($1,$2,$3,now(),'legacy','erp-127-fixture',$4)`,[link.issuer,link.subject,employeeId,principal])
    policy.identityLinks.push(link)
    policy.principalAdmissions.push({identityLinkId:link.id,status:'active',accountType:'human_privileged'})
    const alias = {principal_subject:link.subject,principal_issuer:link.issuer}
    const readRoles=()=>authority(alias,principal,employeeId)
    const visible=async()=> (await portal.listVisibleApps(link.issuer,link.subject,principal)).filter(r=>r.applicationId==='erp-hcm')
    const publish = value => admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'",[JSON.stringify(value)])
    const roles = ['applicant','reviewer','finance'].map(kind=>({id:randomUUID(),employeeId,applicationId:'erp-hcm',roleId:'role-erp-'+kind,roleCodeSnapshot:'ERP_'+kind.toUpperCase(),catalogVersion:'erp-hcm.expenses.v1',status:'active',validFrom:'2020-01-01T00:00:00.000Z',validTo:null,basis:'manual',sources:[],scope:{kind:'global'},subjectKind:'employee',targetPrincipalId:null}))
    try {
      policy.roleAssignments.push(...roles)
      await publish(doc)
      const legacy = await authority({principal_issuer:'issuer-legacy',principal_subject:'subject-legacy'},'principal-legacy',employeeId)
      assert.deepEqual(legacy[0]?.role_codes,['ERP_APPLICANT','ERP_FINANCE','ERP_REVIEWER'])
      const account = await admin.query('SELECT account_type FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 AND principal_issuer=$2 AND principal_subject=$3',[principal,link.issuer,link.subject])
      assert.deepEqual(account.rows,[{account_type:'human_privileged'}])
      const row=(await readRoles())[0]
      assert.deepEqual(row?.role_codes,['ERP_APPLICANT'])
      assert.equal((await visible()).length,1)
      const identity={principalId:principal,employeeId,identityIssuer:link.issuer,identitySubject:link.subject,assignmentVersion:Number(row.assignment_version)}
      await withReader(async reader=>assert.deepEqual((await reader.readAuthority(identity)).permissions,['claim:submit']))
      roles[0].validTo='2021-01-01T00:00:00.000Z'
      await publish(doc)
      assert.deepEqual(await readRoles(),[])
      assert.deepEqual(await visible(),[])
      await withReader(reader=>assert.rejects(reader.readAuthority(identity),error=>error.status===403))
    } finally { await publish(original) }
  })
  await check('Platform 029 real epoch hook revokes ERP sessions of every alias of the Principal', async () => {
    await commit(await grant()); await drain()
    await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:principal})
    const token = await seedSession()
    await platform.query('SELECT * FROM platform_core.bump_principal_security_state_v1($1,$2,$3)', [principal, 'isolated-erp-owner', 'isolated-erp-epoch'])
    assert.equal((await erp.query('SELECT 1 FROM erp_hcm_core.erp_auth_sessions WHERE token_hash=$1', [token])).rowCount, 0)
  })
  await check('ERP and OrgMaster runtimes retain no DDL or sibling core authority', async () => {
    await assert.rejects(erp.query('SELECT * FROM orgmaster_core.erp_assignment_versions_v1'), /permission denied/)
    await assert.rejects(runtime.query('SELECT * FROM erp_hcm_core.erp_auth_sessions'), /permission denied/)
    for (const client of [erp, runtime]) await assert.rejects(client.query('CREATE TABLE orgmaster_core.forbidden_erp_test(id int)'), /permission denied/)
  })
}
