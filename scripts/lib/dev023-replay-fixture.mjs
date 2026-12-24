import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createAdministrativeHumanFixture, drainAdministrationFixtureEvents } from './dev070-administration-postgres-fixture.mjs'

// Only a freshly cloned, task-owned DEV-023 database. No mutation of identity records.
async function assertReplayTarget(admin, handle) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.equal(handle.databaseName, 'jenfu_local_dev023')
  assert.match(handle.sourceDatabaseName, /^dev014_[a-f0-9]{20}$/)
  const { rows } = await admin.query(`SELECT host(inet_server_addr()) AS host, inet_server_port() AS port,
    current_database() AS name, shobj_description(oid,'pg_database') AS marker
    FROM pg_database WHERE datname=current_database()`)
  assert.deepEqual(rows, [{host:handle.host,port:handle.port,name:handle.databaseName,
    marker:'jenfu.local-principal-bootstrap.v1:dev023'}])
}

// Disposable clone only. Complete the initial outbox drain before retiring its fixture bindings.
export async function bindLocalFmsWorkloads(admin, handle) {
  await assertReplayTarget(admin, handle)
  await admin.query(await readFile(new URL('../../db/migrations/local/052_dev060_local_lifecycle_workloads.sql',import.meta.url),'utf8'))
  await admin.query('BEGIN')
  try {
    const retired = await admin.query(`UPDATE orgmaster_core.workload_principal_bindings SET enabled=false
      WHERE enabled AND provider_issuer='https://accounts.google.com' AND binding_version=1`)
    assert.equal(retired.rowCount,2)
    await admin.query('GRANT USAGE ON SCHEMA orgmaster_contract TO dev023_jf_fms; GRANT SELECT ON orgmaster_contract.v_workload_principals_v1 TO dev023_jf_fms')
    await admin.query('SET LOCAL SESSION AUTHORIZATION jenfu_orgmaster_migrator')
    const id = randomUUID()
    const apply = async () => (await admin.query(`SELECT orgmaster_core.configure_local_lifecycle_workloads_v1(
      $1,'dev023_orgmaster','dev023_platform') AS bindings`,[id])).rows[0].bindings
    const rows = await apply()
    assert.deepEqual(await apply(),rows)
    assert.equal(rows.length,2)
    for (const row of rows) {
      assert.equal(row.binding_version,2)
      assert.equal(row.enabled,true)
      assert.equal(row.provider_issuer,'urn:jenfu:local-principal-sandbox')
      assert.equal(row.db_session_user,'dev023_'+row.owner)
    }
    await admin.query('COMMIT')
  } catch(error) {
    await admin.query('ROLLBACK')
    throw error
  }
}

export async function issueReplayFixture({ admin, connect, handle }, dispatch) {
  await assertReplayTarget(admin, handle)
  const operation = 'dev023-replay-' + randomUUID()
  // Model a transition from no facts to the fixture's actual reserved identity.
  const result = await admin.query(`SELECT orgmaster_core.enqueue_principal_lifecycle_v2(
    '[]'::jsonb, jsonb_build_array(f), $1, $1, 'principal-legacy', 'principal-legacy', 'identity_changed') AS id
    FROM jsonb_array_elements(orgmaster_core.read_principal_lifecycle_facts_v2()) f
    WHERE f->>'principalId'='principal-legacy'`, [operation])
  assert.equal(result.rowCount,1)
  const id = result.rows[0].id
  assert.ok(id)
  let receipt
  const completed = await drainAdministrationFixtureEvents({connect}, async command => {
    assert.equal(command.eventId,id)
    receipt = await dispatch(command)
    return receipt
  })
  assert.deepEqual(completed,[{eventId:id,status:'completed',receiptId:receipt.receiptId}])
  return receipt
}

export async function pendingDev023Events(admin) {
  const { rows } = await admin.query(`SELECT current_database() AS db, host(inet_server_addr()) AS addr,
    shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)
  assert.deepEqual(rows, [{db:'jenfu_local_dev023', addr:'127.0.0.1', marker:'jenfu.local-principal-bootstrap.v1:dev023'}])
  return (await admin.query(`SELECT e.event_id,e.snapshot_hash,e.reason_code
    FROM orgmaster_contract.v_principal_lifecycle_events_v2 e
    JOIN orgmaster_core.principal_lifecycle_delivery_v2 d ON d.event_id=e.event_id::uuid
    WHERE d.status<>'completed'`)).rows
}

// Issue a real administrative command only inside the DEV-023 disposable pair.
// Leave completion to the Platform consumer. No direct delivery or receipt writes.
export async function issuePdmScopeFixture({admin, connect, handle, nativePdm=false, revokeGrant, restore=false}) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.equal(handle.databaseName, 'jenfu_local_dev023')
  assert.match(handle.sourceDatabaseName, /^dev014_[a-f0-9]{20}$/)
  assert.equal((await admin.query('SELECT inet_server_port() AS port')).rows[0].port, handle.port)
  assert.deepEqual(await pendingDev023Events(admin), [])
  const {installPdmNativeFixture} = await import('./dev057-pdm-native-fixture.mjs')
  const pdmRoot = process.env.ORGMASTER_DEV057_PDM_ROOT
  assert.ok(pdmRoot && (await import('node:path')).isAbsolute(pdmRoot))
  if (!nativePdm) await installPdmNativeFixture({admin,handle,pdmRoot})
  // Same isolated publication control as DEV-057 native revocation fixtures.
  const control = await admin.query('UPDATE orgmaster_core.pdm_session_publication_control_v1 SET enabled=true WHERE singleton AND NOT enabled AND revision=0')
  assert.equal(control.rowCount,revokeGrant || restore ? 0 : 1)
  assert.equal((await admin.query('SELECT orgmaster_core.pdm_session_publication_enabled_v1() AS enabled')).rows[0].enabled,true)
  const human = await createAdministrativeHumanFixture({admin,connect,handle}, {assuranceLevel:'aal2'})
  assert.equal(human.principalId,'principal-legacy')
  const source = new URL('../../contracts/orgmaster-administration/v4/administrative-definitions.json',import.meta.url)
  const d = JSON.parse(await readFile(source,'utf8')).definitions.find(v=>v.applicationId==='ai-pdm')
  const binding = {catalogVersion:d.definitionVersion,contentSha256:d.definitionSha256,
    stableRoleId:d.profileId,roleDefinitionHash:d.definitionSha256}
  const command = revokeGrant
    ? await human.command('revoke_application_administrator',{grantId:revokeGrant})
    : await human.command('grant_application_administrator',{
    target:{principalId:human.principalId,employeeId:human.employeeId,applicationId:'ai-pdm',
      validFrom:new Date().toISOString(),validTo:null},catalogBindings:{'ai-pdm':binding}})
  const {publishAfterOrgmasterPdmRevocation} = await import('./orgmaster-pdm-publication.mts')
  const pdm = await connect(nativePdm ? 'dev023_ai_pdm' : 'unified_pdm_runtime')
  const {createHash} = await import('node:crypto')
  const phases = []
  let deliveryError
  const client = {
    readback:async c=>(await pdm.query('SELECT ai_pdm_core.read_principal_session_revocation_v1($1,$2,$3,$4) receipt',[
      c.eventId,c.operationId,c.phase,c.digest])).rows[0].receipt,
    dispatch:async c=>{ try {
      assert.deepEqual(c.principalIds,[human.principalId])
      if(c.phase==='published'){
        const proof=await pdm.query('SELECT * FROM orgmaster_contract.read_ai_pdm_session_publication_v1($1,$2)',[c.operationId,c.publicationVersion])
        assert.equal(proof.rows[0]?.publication_version,c.publicationVersion)
      }
      const hash=createHash('sha256').update(JSON.stringify([c.sourceApp,c.baselineVersion,c.publicationVersion,c.principalIds])).digest('hex')
      const result=await pdm.query('SELECT ai_pdm_core.apply_principal_session_revocation_v1($1,$2,$3,$4,$5,$6,NULL,NULL,$7,$8) receipt',[
        c.eventId,c.operationId,c.phase,c.digest,hash,c.principalIds,c.baselineVersion,c.publicationVersion])
      phases.push(c.phase)
      return result.rows[0].receipt
    } catch(error) { deliveryError=error; throw error }
    }
  }
  const receipt = await publishAfterOrgmasterPdmRevocation({
    actor:human.principalId,commandKey:command.commandId,request:command,client,
    enabled:async db=>(await db.query('SELECT orgmaster_core.pdm_session_publication_enabled_v1() AS enabled')).rows[0].enabled,
    database:()=>human.runtime,deliveryDatabase:()=>human.runtime,
    transaction:async run=>{
      await human.runtime.query('BEGIN')
      try {
        const result=await run()
        await human.runtime.query('COMMIT')
        return result
      } catch(error) {
        await human.runtime.query('ROLLBACK')
        throw error
      }
    },
    write:()=>human.commit(command)
  })
  if(deliveryError) throw deliveryError
  assert.deepEqual(phases,['prepare'])
  assert.equal(receipt.result,'applied')
  assert.equal(receipt.activation,'pending')
  const stored = await admin.query('SELECT result FROM orgmaster_core.administrative_command_receipts_v1 WHERE command_id=$1',[command.commandId])
  assert.deepEqual({...stored.rows[0].result,activation:'pending'},receipt)
  const events = await pendingDev023Events(admin)
  assert.equal(events.length,1)
  assert.equal(events[0].reason_code,'administration_changed')
  assert.equal(receipt.outboxIds.length,2)
  assert.equal(receipt.outboxIds[0],events[0].event_id)
  assert.match(receipt.outboxIds[1],/^security-alert:[a-f0-9-]{36}$/)
  async function complete(dispatch) {
    const completed = await drainAdministrationFixtureEvents({connect}, dispatch)
    assert.equal(completed.length,1)
    assert.equal(completed[0].eventId,events[0].event_id)
    await reconcile()
  }
  async function reconcile() {
    assert.deepEqual(await pendingDev023Events(admin),[])
    const {reconcileOrgmasterPdmPublications} = await import('./orgmaster-pdm-publication.mts')
    await reconcileOrgmasterPdmPublications(human.runtime,client)
    if(deliveryError) throw deliveryError
    assert.deepEqual(phases,['prepare','published'])
    const stored = await human.runtime.query('SELECT terminal_receipt IS NOT NULL AS done FROM orgmaster_core.pdm_session_publication_v1 WHERE command_key=$1',[command.commandId])
    assert.deepEqual(stored.rows,[{done:true}])
    assert.equal((await human.status(command.commandId)).activation,'acknowledged')
  }
  return {event:events[0],complete,reconcile,grantId:receipt.grantIds[0]}
}

// Fresh owner fixture only, before Platform clones the source database.
export async function initializeFmsEpoch(handle,operation) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  assert.equal((await handle.client.query('SELECT current_database() AS db')).rows[0].db,handle.databaseName)
  await handle.client.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
  const {rows}=await handle.client.query(
    "SELECT orgmaster_core.transition_fms_session_publication_v1(0,true,$1,clock_timestamp()+interval '1 minute') AS state",[operation])
  assert.equal(rows[0].state.enabled,true)
  assert.equal(rows[0].state.revision,'1')
  assert.equal(rows[0].state.operationSha256,operation)
}
