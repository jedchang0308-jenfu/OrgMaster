import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {performance} from 'node:perf_hooks'
import {createHash} from 'node:crypto'

export async function installSessionAdmissionAiTables(admin,handle) {
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const ai=await readFile(new URL('../../db/migrations/122_dev074_ai_native_sessions.sql',import.meta.url),'utf8')
  await admin.query('SET ROLE jenfu_orgmaster_migrator;'+ai.slice(ai.indexOf('CREATE TABLE orgmaster_core.ai_connection_barriers_v1'),ai.indexOf('CREATE OR REPLACE FUNCTION orgmaster_core.assert_administration_session_v1'))+'RESET ROLE;')
}

export async function verifySessionAdmissionSnapshots({admin,runtime,connect,handle,actor,check,adapter,platform}) {
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  await admin.query(await readFile(new URL('../../db/migrations/101_dev057_session_admission_snapshot.sql',import.meta.url),'utf8'))
  await installSessionAdmissionAiTables(admin,handle)
  const {createOrgmasterSessionRepository,readSessionAdmissionState}=await import('../../server/orgmasterSessionRepository.ts')
  const {createOrgmasterAuthMiddleware}=await import('../../server/orgmasterAuthApi.ts')
  const {createPrincipalAdmissionRepository}=await import('../../server/orgmasterPrincipalAdmissionRepository.ts')
  const {createAuthEpochRepository}=await import('../../server/orgmasterAuthEpochRepository.ts')
  const {assertCurrentGovernanceWriteActor}=await import('../../server/orgmasterGovernanceWriteActor.ts')
  const {hashSessionToken}=await import('../../server/orgmasterAuthCookies.ts')
  const session=(await runtime.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1',[actor.sessionId])).rows[0]
  const duringLogout=await adapter.installPortalLoginFixture({handle,platform,session})
  const token='isolated-session-snapshot-token',pepper='isolated-session-snapshot-pepper'
  let apiQueries=[]
  const counted={query(sql,args){apiQueries.push(sql);return runtime.query(sql,args)}}
  const repository=createOrgmasterSessionRepository(counted)
  const created=await repository.create({sessionIdHash:hashSessionToken(pepper,token),identityIssuer:session.identity_issuer,
    identitySubject:session.identity_subject,principalId:session.principal_id,employeeId:session.employee_id,authEpoch:0,
    sessionSchemaVersion:2,epochKind:'principal',principalAuthEpoch:Number(session.principal_auth_epoch),issuedAt:new Date().toISOString(),
    authenticatedAt:session.authenticated_at.toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString(),assuranceLevel:session.assurance_level})
  const writerActor={principalId:created.principalId,employeeId:created.employeeId,issuer:created.identityIssuer,subject:created.identitySubject,
    sessionId:created.id,principalAuthEpoch:created.principalAuthEpoch,authenticatedAt:created.authenticatedAt,assuranceLevel:created.assuranceLevel,bootstrap:false}
  const generation=async()=>String((await admin.query('SELECT generation FROM orgmaster_core.session_admission_generation_v1')).rows[0].generation)
  await check('DEV-057 session snapshot establishes the same canonical admission without local-only columns',async()=>{
    const state=await readSessionAdmissionState(runtime,created.id)
    assert.equal(state.admissionValid,true);assert.equal(state.principalId,created.principalId)
    assert.equal(state.authEpoch,created.principalAuthEpoch)
    assert.equal((await admin.query('SELECT * FROM orgmaster_core.session_admission_snapshots_v1 WHERE session_id=$1',[created.id])).rows.length,1)
    await assert.rejects(runtime.query('UPDATE orgmaster_core.session_admission_snapshots_v1 SET generation=0'),{code:'42501'})
  })
  await check('DEV-075 only the guarded transaction may use the original AI login source',async()=>{
    const hash=hashSessionToken(pepper,token),connection='00000000-0000-4000-a000-000000000002'
    for(const source of ['portal','projed','legacy']) {
      await runtime.query('BEGIN')
      try {
        await runtime.query("INSERT INTO orgmaster_core.ai_app_sessions_v1(token_hash,native_session_id,connection_id,generation,environment,authorization_version) VALUES($1,$2,$3,1,'test',$4)",[hash,created.id,connection,source+':v1'])
        const admitted=async()=>(await readSessionAdmissionState(runtime,created.id)).admissionValid
        assert.equal(await admitted(),false)
        await runtime.query("SELECT orgmaster_core.begin_ai_connection_guard_v1($1,$2,1,'test')",[hash,connection])
        assert.equal(await admitted(),source==='portal')
        if(source==='portal')await duringLogout(async()=>assert.equal(await admitted(),false))
      } finally {await runtime.query('ROLLBACK')}
    }
  })
  // Probe only the existing canonical projection. Functions are restored by the
  // outer task-owned cluster cleanup, and the probe table is not an auth source.
  const name='orgmaster_contract.read_orgmaster_session_principals_administration_v1'
  const meta=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition,pg_get_function_result($1::regprocedure) result',[name+'()'])).rows[0]
  const backup=name+'_snapshot_original'
  await admin.query('CREATE TABLE orgmaster_core.session_canonical_probe_v1(at timestamptz); GRANT INSERT,SELECT ON orgmaster_core.session_canonical_probe_v1 TO jenfu_orgmaster_migrator')
  await admin.query(meta.definition.replace(name+'()',backup+'()'))
  await admin.query(`CREATE OR REPLACE FUNCTION ${name}() RETURNS ${meta.result} LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $probe$
    BEGIN INSERT INTO orgmaster_core.session_canonical_probe_v1 VALUES(clock_timestamp()); RETURN QUERY SELECT * FROM ${backup}(); END; $probe$`)
  const probe=async()=>Number((await admin.query('SELECT count(*) count FROM orgmaster_core.session_canonical_probe_v1')).rows[0].count)
  await check('DEV-057 cached normal API reads do not re-expand canonical identity and still perform live session/epoch checks',async()=>{
    const config={publicBaseUrl:new URL('http://127.0.0.1'),postgresUrl:'postgres://isolated',sessionHashPepper:pepper,
      firebaseProjectId:'isolated',identityIssuer:'https://securetoken.google.com/isolated',identityAudience:'isolated',secureCookie:false,
      firebasePublicConfig:{apiKey:'isolated',authDomain:'isolated.invalid',projectId:'isolated',appId:'isolated'}}
    const auth=createOrgmasterAuthMiddleware(()=>({configResult:{configured:true,config},firebase:{verifyIdToken(){throw Error('not used')}},
      principals:createPrincipalAdmissionRepository(counted),epochs:createAuthEpochRepository(counted),sessions:repository}),false)
    let businessReads=0
    const server=createServer((request,response)=>auth(request,response,()=>{businessReads++;response.end('protected')}))
    try {
      await new Promise(done=>server.listen(0,'127.0.0.1',done));const base='http://127.0.0.1:'+server.address().port
      config.publicBaseUrl=new URL(base)
      apiQueries=[];const started=performance.now()
      for(let index=0;index<5;index++)assert.equal((await fetch(base+'/api/protected',{headers:{cookie:'orgmaster_session='+token}})).status,200)
      assert.equal(businessReads,5);assert.equal(await probe(),0)
      assert.equal(apiQueries.filter(sql=>sql.includes('read_session_admission_snapshot_v1')).length,5)
      assert.equal(apiQueries.filter(sql=>sql.includes('v_orgmaster_session_principals_v2')).length,0)
      console.log(JSON.stringify({check:'DEV057-normal-api',samples:5,elapsedMs:performance.now()-started,queryCount:apiQueries.length,canonicalExpansions:await probe(),expected:'two reads per request; heartbeat UPDATE may add one per minute'}))
      await duringLogout(async()=>{
        assert.equal((await fetch(base+'/api/protected',{headers:{cookie:'orgmaster_session='+token}})).status,401)
        assert.equal(businessReads,5)
        await runtime.query('BEGIN')
        try {
          await assert.rejects(assertCurrentGovernanceWriteActor(counted,writerActor,true),{code:'IDENTITY_CONTEXT_REQUIRED'})
        } finally {await runtime.query('ROLLBACK')}
      })
    } finally {server.closeAllConnections();await new Promise(done=>server.close(done))}
  })
  await check('DEV-057 writer helper retains exact session locking and reuses the same transaction snapshot/epoch',async()=>{
    await runtime.query('BEGIN')
    try {
      apiQueries=[];await assertCurrentGovernanceWriteActor(counted,writerActor,true)
      assert.ok(apiQueries[0].includes('FOR SHARE'));assert.equal(apiQueries.length,2);assert.equal(await probe(),0)
      console.log(JSON.stringify({check:'DEV057-writer-helper',queryCount:apiQueries.length,canonicalExpansions:await probe(),sqlCommitFence:'unchanged'}))
    } finally {await runtime.query('ROLLBACK')}
  })
  await check('DEV-057 local identity source change invalidates once; unchanged reads reuse the refreshed proof',async()=>{
    const prior=await generation()
    await admin.query('UPDATE orgmaster_core.managed_identity_admission_authority SET revision=revision+1 WHERE singleton')
    assert.notEqual(await generation(),prior)
    assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,true)
    const calls=await probe();assert.ok(calls>0)
    assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,true);assert.equal(await probe(),calls)
  })
  await check('DEV-057 draft and current-document nonidentity edits do not invalidate session admission',async()=>{
    const prior=await generation()
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=jsonb_set(artifact.payload,'{draft,snapshotFixtureNote}','"draft-only"')
      FROM orgmaster_core.persistence_authority authority WHERE authority.singleton AND artifact.batch_id=authority.active_batch_id AND artifact.artifact_key='orgmaster-governance.v3.json'`)
    assert.equal(await generation(),prior)
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=jsonb_set(artifact.payload,'{state,snapshotFixtureNote}','"ordinary-document-content"')
      FROM orgmaster_core.persistence_authority authority,orgmaster_core.persistence_artifacts manifest WHERE authority.singleton AND manifest.batch_id=authority.active_batch_id
        AND manifest.artifact_key='orgmaster-workspace.v1.json' AND artifact.batch_id=authority.active_batch_id
        AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'`)
    assert.equal(await generation(),prior)
    assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,true)
  })
  await check('DEV-057 an elapsed snapshot boundary revalidates instead of extending the old admission',async()=>{
    const prior=await probe()
    await admin.query("UPDATE orgmaster_core.session_admission_snapshots_v1 SET valid_until=clock_timestamp()-interval '1 millisecond' WHERE session_id=$1",[created.id])
    assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,true)
    assert.ok(await probe()>prior)
  })
  await check('DEV-057 real copy-batch ordinary document save preserves equivalent admission sources',async()=>{
    const prior=await generation()
    const artifact=(await admin.query(`SELECT artifact.* FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=authority.active_batch_id AND manifest.artifact_key='orgmaster-workspace.v1.json'
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
        AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json' WHERE authority.singleton`)).rows[0]
    const payload={...artifact.payload,state:{...artifact.payload.state,snapshotFixtureNote:'copy-batch ordinary content'}}
    const raw=JSON.stringify(payload),hash=(await admin.query('SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash',[raw])).rows[0].hash
    const change={artifactKey:artifact.artifact_key,artifactKind:artifact.artifact_kind,payload,expectedCanonicalSha256:artifact.canonical_sha256.trim(),
      nextCanonicalSha256:hash,sourceSha256:createHash('sha256').update(raw).digest('hex'),sourceBytes:Buffer.byteLength(raw)}
    await admin.query('SELECT * FROM orgmaster_core.write_active_persistence_artifacts_v1($1::jsonb,$2,$3,$4)',
      [JSON.stringify([change]),createHash('sha256').update('session-snapshot-copy-batch-'+Date.now()).digest('hex'),'isolated-session-owner','isolated-ordinary-content-save'])
    assert.equal(await generation(),prior)
    const calls=await probe();assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,true);assert.equal(await probe(),calls)
  })
  await check('DEV-057 committed logout and expiry reject snapshot reads and existing writer fence',async()=>{
    await repository.revokeByHash(hashSessionToken(pepper,token),'isolated-logout')
    assert.equal((await readSessionAdmissionState(runtime,created.id)).admissionValid,false)
    await assert.rejects(assertCurrentGovernanceWriteActor(runtime,writerActor,true),{code:'IDENTITY_CONTEXT_REQUIRED'})
    const expired=await repository.create({sessionIdHash:'d'.repeat(64),identityIssuer:session.identity_issuer,identitySubject:session.identity_subject,
      principalId:session.principal_id,employeeId:session.employee_id,authEpoch:0,sessionSchemaVersion:2,epochKind:'principal',principalAuthEpoch:Number(session.principal_auth_epoch),
      issuedAt:'2020-01-01T00:00:00.000Z',authenticatedAt:session.authenticated_at.toISOString(),expiresAt:'2020-01-01T01:00:00.000Z',assuranceLevel:session.assurance_level})
    assert.equal((await readSessionAdmissionState(runtime,expired.id)).admissionValid,false)
  })
}
