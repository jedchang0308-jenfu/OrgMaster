import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { drainAdministrationFixtureEvents } from './dev070-administration-postgres-fixture.mjs'

// Only a freshly cloned, task-owned DEV-023 database. No mutation of identity records.
export async function issueReplayFixture({ admin, connect, handle }, dispatch) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.equal(handle.databaseName, 'jenfu_local_dev023')
  assert.match(handle.sourceDatabaseName, /^dev014_[a-f0-9]{20}$/)
  const { rows } = await admin.query(`SELECT host(inet_server_addr()) AS host, inet_server_port() AS port,
    current_database() AS name, shobj_description(oid,'pg_database') AS marker
    FROM pg_database WHERE datname=current_database()`)
  assert.deepEqual(rows, [{host:handle.host,port:handle.port,name:handle.databaseName,
    marker:'jenfu.local-principal-bootstrap.v1:dev023'}])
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
