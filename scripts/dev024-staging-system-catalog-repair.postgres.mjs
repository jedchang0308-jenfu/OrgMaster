import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export async function runStagingCatalogRepairCases({admin,connect,migrationSql}) {
 const checks=[]
 const record=(name)=>checks.push({name,status:'PASS'})
 const owner=await connect('dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam')
 const wrongOwner=await connect('orgmaster-owner-fixture')
 const runtime=await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
 const read=async()=> (await admin.query(`SELECT a.payload,trim(a.canonical_sha256) revision FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json'`)).rows[0]
 const before=await read()
 const original=before.payload
 const active=original.publishedVersions.find(v=>v.id===original.activePolicyVersionId)
 const codes=['orgmaster.governance.manage','orgmaster.governance.publish','orgmaster.governance.simulate']
 assert.equal(active.policy.permissions.filter(p=>codes.includes(p.code)&&p.kind==='action').length,3)
 assert.ok(active.policy.administration.initializedByCommandId)
 record('reproduced_initialized_legacy_catalog')
 const rejectMigration=async(client,expression)=>{
  await client.query('BEGIN')
  try {await assert.rejects(client.query(migrationSql),expression)} finally {await client.query('ROLLBACK')}
 }
 await rejectMigration(wrongOwner,/STAGING_CATALOG_TARGET_INVALID/)
 record('wrong_actual_session_user_rejected')
 await admin.query('CREATE DATABASE catalog_repair_wrong_target')
 const wrongDatabase=await connect('dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam','catalog_repair_wrong_target')
 await rejectMigration(wrongDatabase,/STAGING_CATALOG_TARGET_INVALID/)
 record('wrong_database_rejected')
 await owner.query('BEGIN')
 const guard=(await owner.query("SELECT pg_get_functiondef('orgmaster_core.guard_administration_artifact_v1()'::regprocedure) body")).rows[0].body
 await owner.query(guard.replace("OR orgmaster_core.administrative_protected_definition_v1(NEW.payload->'draft') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->'policy') THEN RAISE EXCEPTION 'ADMINISTRATION_CONFLICT'; END IF;","OR orgmaster_core.administrative_protected_definition_v1(NEW.payload->'draft') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->'policy') THEN RAISE EXCEPTION 'ADMINISTRATION_CONFLICT' ; END IF;"))
 try {await assert.rejects(owner.query(migrationSql),/STAGING_CATALOG_GUARD_SOURCE_DRIFT/)} finally {await owner.query('ROLLBACK')}
 record('unexpected_guard_source_rejected')
 const command=randomUUID()
 await owner.query('BEGIN')
 await owner.query(migrationSql)
 const attempt=await owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2) result',[command,before.revision])
 assert.equal(attempt.rows[0].result.permissionKindsChanged,3)
 await owner.query('ROLLBACK')
 assert.deepEqual(await read(),before)
 assert.equal((await admin.query("SELECT to_regclass('orgmaster_core.staging_system_catalog_repair_receipt_v1') value")).rows[0].value,null)
 record('schema_data_receipt_rollback_is_atomic')
 await owner.query('BEGIN')
 await owner.query(migrationSql)
 await owner.query('SAVEPOINT bad_revision')
 await assert.rejects(owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2)',[command,'0'.repeat(64)]),/STAGING_CATALOG_REVISION_CONFLICT/)
 await owner.query('ROLLBACK TO SAVEPOINT bad_revision')
 record('stale_revision_rejected')
 const conflicting=structuredClone(active.policy);conflicting.permissions.find(p=>p.code===codes[0]).risk='normal'
 await owner.query('SAVEPOINT bad_catalog')
 await assert.rejects(owner.query('SELECT orgmaster_core.staging_repaired_system_policy_v1($1)',[JSON.stringify(conflicting)]),/STAGING_CATALOG_SHAPE_INVALID/)
 await owner.query('ROLLBACK TO SAVEPOINT bad_catalog')
 record('unrelated_catalog_drift_rejected')
 const result=(await owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2) result',[command,before.revision])).rows[0].result
 assert.equal(result.replayed,false)
 assert.equal(result.beforeSha256,before.revision)
 await owner.query('COMMIT')
 const after=await read(),document=after.payload
 assert.equal(after.revision,result.afterSha256)
 assert.equal(document.publishedVersions.length,original.publishedVersions.length+1)
 assert.deepEqual(document.publishedVersions.slice(0,-1),original.publishedVersions)
 assert.deepEqual(document.auditEvents.slice(0,-1),original.auditEvents)
 record('historical_publications_and_audit_preserved')
 const latest=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
 const expected=structuredClone(active.policy)
 for(const p of expected.permissions)if(codes.includes(p.code))p.kind='system'
 assert.deepEqual(latest.policy,expected)
 assert.deepEqual(latest.policy.administration,active.policy.administration)
 assert.deepEqual(latest.policy.rolePermissionGrants,active.policy.rolePermissionGrants)
 const expectedDraft=structuredClone(original.draft)
 for(const p of expectedDraft.permissions)if(codes.includes(p.code))p.kind='system'
 expectedDraft.basePolicyVersionId=latest.id;expectedDraft.updatedAt=document.draft.updatedAt
 assert.deepEqual(document.draft,expectedDraft)
 assert.equal(latest.publishedBy.kind,'owner_workload');assert.equal(latest.publishedByPrincipalId,null)
 assert.equal(document.auditEvents.at(-1).actor.kind,'owner_workload')
 record('only_three_kinds_changed_and_unpublished_draft_preserved')
 const committedReplay=(await owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2) result',[command,before.revision])).rows[0].result
 assert.equal(committedReplay.replayed,true)
 assert.deepEqual(await read(),after)
 record('committed_receipt_readback_and_replay_are_noop')
 await assert.rejects(owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2)',[randomUUID(),before.revision]),/STAGING_CATALOG_COMMAND_CONFLICT/)
 await assert.rejects(owner.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2)',[command,'0'.repeat(64)]),/STAGING_CATALOG_COMMAND_CONFLICT/)
 record('receipt_cannot_authorize_another_command_or_request')
 await assert.rejects(runtime.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1,$2)',[command,before.revision]),/permission denied/)
 await assert.rejects(runtime.query('SELECT * FROM orgmaster_core.staging_system_catalog_repair_receipt_v1'),/permission denied/)
 await assert.rejects(runtime.query('SELECT orgmaster_core.is_staging_system_catalog_repair_v1($1)',[JSON.stringify(document)]),/permission denied/)
 record('runtime_cannot_invoke_or_mint_repair_authority')
 const tampered=structuredClone(document);tampered.draft.permissions.find(p=>p.code===codes[0]).kind='action'
 await assert.rejects(owner.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1 WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'`,[JSON.stringify(tampered)]),/ADMINISTRATION_CONFLICT/)
 record('normal_protected_catalog_guard_remains_enforced')
 await assert.rejects(owner.query("UPDATE orgmaster_core.staging_system_catalog_repair_receipt_v1 SET after_sha256=repeat('0',64)"),/ADMINISTRATION_COMMAND_CONFLICT/)
 record('repair_receipt_is_immutable')
 assert.deepEqual(await read(),after)
 return {status:'PASS',checks,persistentDatabaseWrites:0,humanLoginProven:false,serverVersion:(await admin.query('SHOW server_version_num')).rows[0].server_version_num}
}
