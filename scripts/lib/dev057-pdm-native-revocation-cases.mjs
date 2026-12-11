import assert from 'node:assert/strict'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {publishAfterOrgmasterPdmRevocation} from './orgmaster-pdm-publication.mts'
import {manageProjedEmployeeLink} from '../../server/orgmasterProjedEmployeeLinks.ts'

export async function verifyPdmNativeRevocation({admin,runtime,pdm,connect,actor,principal,subject,employeeId,check,agree,restoreForErp=false}) {
  const read=async()=> (await runtime.query('SELECT orgmaster_core.manage_projed_user_v1($1::jsonb,NULL) result',[JSON.stringify(actor)])).rows[0].result
  const command=async action=>{
    const account=(await read()).users.find(u=>u.principalId===principal)
    return {commandId:randomUUID(),action,googleSubject:subject,employeeId,
      expectedRevision:account.revision,linkRevision:account.employeeLink.revision}
  }
  const directory={readByDirectoryKey:async(customerId,userId)=>({ok:true,observedAt:new Date().toISOString(),
    user:{customerId,userId,directoryState:'present',primaryEmail:'synthetic@example.invalid',sourceEtag:null}})}
  await manageProjedEmployeeLink(runtime,actor,await command('link-employee'),directory)
  await agree(true)
  const oldHash=randomBytes(32).toString('hex'),unrelatedHash=randomBytes(32).toString('hex')
  const other='unrelated-pdm-'+randomUUID()
  const seedSession=async(id,hash)=>admin.query(`INSERT INTO ai_pdm_core.principal_session_records
    (principal_id,session_id_hash,principal_auth_epoch,authenticated_at,expires_at)
    VALUES($1,$2,0,clock_timestamp(),clock_timestamp()+interval '1 hour')`,[id,hash])
  await seedSession(principal,oldHash);await seedSession(other,unrelatedHash)
  const sessionValid=async(id,hash)=>(await pdm.query('SELECT ai_pdm_core.lock_principal_session_for_command_v1($1,$2) valid',[id,hash])).rows[0].valid
  await admin.query('UPDATE orgmaster_core.pdm_session_publication_control_v1 SET enabled=true WHERE singleton')
  const receipts=[]
  const client={
    readback:async c=>(await pdm.query('SELECT ai_pdm_core.read_principal_session_revocation_v1($1,$2,$3,$4) receipt',[
      c.eventId,c.operationId,c.phase,c.digest])).rows[0].receipt,
    dispatch:async c=>{
      if(c.phase==='published'){
        const proof=await pdm.query('SELECT * FROM orgmaster_contract.read_ai_pdm_session_publication_v1($1,$2)',[c.operationId,c.publicationVersion])
        assert.equal(proof.rows[0]?.publication_version,c.publicationVersion)
      }
      const operationHash=createHash('sha256').update(JSON.stringify([c.sourceApp,c.baselineVersion,c.publicationVersion,c.principalIds])).digest('hex')
      const receipt=(await pdm.query('SELECT ai_pdm_core.apply_principal_session_revocation_v1($1,$2,$3,$4,$5,$6,NULL,NULL,$7,$8) receipt',[
        c.eventId,c.operationId,c.phase,c.digest,operationHash,c.principalIds,c.baselineVersion,c.publicationVersion])).rows[0].receipt
      receipts.push(c)
      if(c.phase==='prepare'){
        assert.equal(await sessionValid(principal,oldHash),false)
        assert.equal(await sessionValid(other,unrelatedHash),true)
        await assert.rejects(seedSession(principal,randomBytes(32).toString('hex')),/AIPDM_PRINCIPAL_SESSION_ISSUANCE_BLOCKED/)
      }
      return receipt
    },
  }
  const transaction=async run=>{
    await runtime.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    try{const value=await run();await runtime.query('COMMIT');return value}
    catch(error){await runtime.query('ROLLBACK');throw error}
  }
  const publish=async(c,transport=client)=>publishAfterOrgmasterPdmRevocation({
    actor:actor.principalId,commandKey:'employee-relationship:'+c.commandId,request:c,
    enabled:true,advanceLifecycleVersion:true,transaction,database:()=>runtime,deliveryDatabase:()=>runtime,
    client:transport,write:()=>manageProjedEmployeeLink(runtime,actor,c,directory),replay:read,
  })
  await check('direct relationship writes cannot bypass the configured PDM revocation gate',async()=>{
    await assert.rejects(manageProjedEmployeeLink(runtime,actor,await command('unlink-employee'),directory),/PDM_PUBLICATION_COORDINATION_REQUIRED/)
    await agree(true);assert.equal(await sessionValid(principal,oldHash),true)
  })
  let pendingCommand
  await check('missing PDM prepare receipt leaves central employment and login eligibility unchanged',async()=>{
    pendingCommand=await command('unlink-employee')
    await assert.rejects(publish(pendingCommand,{
      readback:async()=>null,dispatch:async()=>{throw new Error('isolated relay unavailable')},
    }))
    await agree(true)
  })
  await check('normal coordinated withdrawal revokes the old PDM session before publishing and is replay-safe',async()=>{
    // Resume the same uncertain operation after the relay recovers.
    const c=pendingCommand
    await publish(c)
    await agree(false)
    assert.equal(await sessionValid(principal,oldHash),false)
    assert.equal(await sessionValid(other,unrelatedHash),true)
    assert.ok(receipts.some(c=>c.phase==='prepare'&&c.principalIds.includes(principal)))
    assert.ok(receipts.some(c=>c.phase==='published'&&c.principalIds.includes(principal)))
    const before=(await admin.query('SELECT revision FROM orgmaster_core.projed_employee_links_v1 WHERE principal_id=$1',[principal])).rows[0].revision
    await publish(c)
    assert.equal((await admin.query('SELECT revision FROM orgmaster_core.projed_employee_links_v1 WHERE principal_id=$1',[principal])).rows[0].revision,before)
    assert.equal(await sessionValid(principal,oldHash),false)
  })
  if(restoreForErp) await check('normal coordinated restoration preserves the native ERP prerequisite without bypassing PDM',async()=>{
    await publish(await command('link-employee'))
    await agree(true)
  })
}
