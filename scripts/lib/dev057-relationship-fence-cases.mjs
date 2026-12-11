import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'

export async function verifyManagedRefreshRelationshipFence({admin,handle,check}) {
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  let state=(await admin.query('SELECT * FROM orgmaster_core.managed_identity_observations LIMIT 1')).rows[0]
  if(!state) {
    const id=randomUUID()
    await admin.query(`INSERT INTO orgmaster_core.managed_daily_identities(identity_record_id,employee_id,principal_id,
      directory_customer_id,directory_user_id,last_verified_primary_email,link_state,created_by,updated_by)
      VALUES($1,'employee-two',$2,'fence-regression-customer','fence-regression-user','fixture@example.invalid','directory_linked_pending_auth','isolated-fence-fixture','isolated-fence-fixture')`,[id,'principal-managed:'+id])
    await admin.query(`INSERT INTO orgmaster_core.managed_identity_observations(identity_record_id,primary_email,directory_state,adapter_outcome,trusted_observed_at,last_attempt_at,freshness)
      VALUES($1,'fixture@example.invalid','present','success',clock_timestamp(),clock_timestamp(),'fresh')`,[id])
    state=(await admin.query('SELECT * FROM orgmaster_core.managed_identity_observations WHERE identity_record_id=$1',[id])).rows[0]
  }
  assert.ok(state,'A native observation is required for the original refresh upsert')
  const upsert=`INSERT INTO orgmaster_core.managed_identity_observations
    SELECT * FROM orgmaster_core.managed_identity_observations WHERE identity_record_id=$1
    ON CONFLICT(identity_record_id) DO UPDATE SET last_attempt_at=clock_timestamp()`
  const before=(await admin.query(`SELECT pg_get_functiondef(oid) definition,proowner,proacl,prosecdef,proconfig FROM pg_proc
    WHERE oid='orgmaster_core.fence_projed_employee_relationships_v1()'::regprocedure`)).rows[0]
  await check('DEV-057 preserves the original native observation upsert failure before 103',async()=>{
    await assert.rejects(admin.query(upsert,[state.identity_record_id]),/PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING/u)
  })
  await check('DEV-057 103 changes only the relation/operation/depth key and preserves owner, ACL and all fence behavior',async()=>{
    await admin.query(await readFile(new URL('../../db/migrations/103_dev057_managed_refresh_relationship_fence.sql',import.meta.url),'utf8'))
    const after=(await admin.query(`SELECT pg_get_functiondef(oid) definition,proowner,proacl,prosecdef,proconfig FROM pg_proc
      WHERE oid='orgmaster_core.fence_projed_employee_relationships_v1()'::regprocedure`)).rows[0]
    const oldKey="snapshot_key text:='orgmaster.employee_relationship_before_'||pg_trigger_depth()::text;"
    const newKey="snapshot_key text:='orgmaster.employee_relationship_before_'||TG_RELID::text||'_'||TG_OP||'_'||pg_trigger_depth()::text;"
    assert.ok(after.definition.includes(newKey))
    assert.deepEqual({...after,definition:after.definition.replace(newKey,oldKey)},before)
  })
  await check('DEV-057 the same native INSERT ON CONFLICT UPDATE succeeds after 103',async()=>{
    await admin.query(upsert,[state.identity_record_id])
    const row=(await admin.query('SELECT last_attempt_at FROM orgmaster_core.managed_identity_observations WHERE identity_record_id=$1',[state.identity_record_id])).rows[0]
    assert.ok(row.last_attempt_at>=state.last_attempt_at)
    const oid=(await admin.query("SELECT 'orgmaster_core.managed_identity_observations'::regclass::oid oid")).rows[0].oid
    for(const operation of ['INSERT','UPDATE'])assert.equal((await admin.query('SELECT current_setting($1,true) value',[
      'orgmaster.employee_relationship_before_'+oid+'_'+operation+'_1'])).rows[0].value,'')
  })
  await admin.query(`CREATE TABLE orgmaster_core.relationship_fence_a_v1(id int PRIMARY KEY,value int);
    CREATE TABLE orgmaster_core.relationship_fence_b_v1(id int PRIMARY KEY,value int)`)
  for(const relation of ['relationship_fence_a_v1','relationship_fence_b_v1']) {
    await admin.query(`CREATE TRIGGER test_relationship_before BEFORE INSERT OR UPDATE OR DELETE ON orgmaster_core.${relation}
      FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1();
      CREATE TRIGGER test_relationship_after AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.${relation}
      FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()`)
  }
  await check('DEV-057 empty and mixed insert/update branches keep independent snapshots',async()=>{
    await admin.query('INSERT INTO orgmaster_core.relationship_fence_a_v1 VALUES(1,1),(2,2) ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value')
    await admin.query('INSERT INTO orgmaster_core.relationship_fence_a_v1 VALUES(1,3),(3,3) ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value')
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.relationship_fence_a_v1 ORDER BY id')).rows,[{id:1,value:3},{id:2,value:2},{id:3,value:3}])
  })
  await admin.query(`CREATE FUNCTION orgmaster_core.relationship_fence_nested_fixture_v1() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $nested$
    BEGIN
      IF NEW.id=1 AND NEW.value=10 THEN UPDATE orgmaster_core.relationship_fence_a_v1 SET value=11 WHERE id=2; END IF;
      IF NEW.id=1 AND NEW.value=20 THEN
        INSERT INTO orgmaster_core.relationship_fence_b_v1 VALUES(1,20) ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value;
      END IF;
      RETURN NEW;
    END; $nested$;
    CREATE TRIGGER test_nested BEFORE UPDATE ON orgmaster_core.relationship_fence_a_v1 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.relationship_fence_nested_fixture_v1()`)
  await check('DEV-057 nested updates of the same relation/operation preserve the outer snapshot',async()=>{
    await admin.query('UPDATE orgmaster_core.relationship_fence_a_v1 SET value=10 WHERE id=1')
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.relationship_fence_a_v1 WHERE id IN(1,2) ORDER BY id')).rows,[{id:1,value:10},{id:2,value:11}])
  })
  await check('DEV-057 nested upserts of another relation preserve both statement fences',async()=>{
    await admin.query('UPDATE orgmaster_core.relationship_fence_a_v1 SET value=20 WHERE id=1')
    await admin.query('UPDATE orgmaster_core.relationship_fence_a_v1 SET value=20 WHERE id=1')
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.relationship_fence_b_v1')).rows,[{id:1,value:20}])
  })
  await check('DEV-057 an actually missing before-fence is still rejected after 103',async()=>{
    await admin.query('ALTER TABLE orgmaster_core.relationship_fence_a_v1 DISABLE TRIGGER test_relationship_before')
    await assert.rejects(admin.query('UPDATE orgmaster_core.relationship_fence_a_v1 SET value=99 WHERE id=3'),/PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING/u)
    await admin.query('ALTER TABLE orgmaster_core.relationship_fence_a_v1 ENABLE TRIGGER test_relationship_before')
    assert.equal((await admin.query('SELECT value FROM orgmaster_core.relationship_fence_a_v1 WHERE id=3')).rows[0].value,3)
    await admin.query('UPDATE orgmaster_core.relationship_fence_a_v1 SET value=4 WHERE id=3')
  })
}
