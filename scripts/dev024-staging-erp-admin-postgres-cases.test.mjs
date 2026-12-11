import assert from 'node:assert/strict'
import test from 'node:test'
import { runStagingErpAdminPostgresCases } from './lib/dev024-staging-erp-admin-postgres-cases.mjs'

const metadata = { targetClass: 'cloud-disposable', projectId: 'jenfu-platform-nonprod', instanceId: 'cloud-pg17-1210-ec2b',
  jobName: 'source-test-job', execution: 'source-test-execution', sourceSnapshotRef: 'gs://disposable-evidence/exact-snapshot.sql.gz' }
const connectionParameters = { host: '127.0.0.1', port: 45432, database: 'jenfu_stg' }

test('cloud harness refuses missing provider evidence without issuing SQL', async () => {
  const client = { connectionParameters, query() { throw new Error('UNEXPECTED_SQL') } }
  const result = await runStagingErpAdminPostgresCases({ admin: client, ownerClient: client })
  assert.deepEqual(result.firstFailure, { id: 'cloud_disposable_target', stage: 'cloud_disposable_target', code: 'CLOUD_DISPOSABLE_PROVIDER_EVIDENCE_REQUIRED' })
  assert.deepEqual(result.summary, { PASS: 0, FAIL: 1, NOT_RUN: 0 })
  assert.equal(result.humanLoginProven, false)
})

test('cloud harness rejects a persistent instance and non-loopback clients before SQL', async () => {
  const client = { connectionParameters, query() { throw new Error('UNEXPECTED_SQL') } }
  const persistent = await runStagingErpAdminPostgresCases({ admin: client, ownerClient: client,
    disposableTarget: { ...metadata, instanceId: 'jenfu-platform-nonprod-pg' } })
  assert.equal(persistent.firstFailure.code, 'CLOUD_DISPOSABLE_PROVIDER_EVIDENCE_REQUIRED')
  const remote = { ...client, connectionParameters: { ...connectionParameters, host: 'database.example.invalid' } }
  const wrongClient = await runStagingErpAdminPostgresCases({ admin: remote, ownerClient: remote, disposableTarget: metadata })
  assert.equal(wrongClient.firstFailure.code, 'CLOUD_DISPOSABLE_CLIENT_TARGET_INVALID')
})

test('cloud harness returns the first database failure with its original SQLSTATE', async () => {
  const client = { connectionParameters, async query() { throw Object.assign(new Error('EXACT_TARGET_PROBE_FAILURE'), { code: '42501' }) } }
  const result = await runStagingErpAdminPostgresCases({ admin: client, ownerClient: client, disposableTarget: metadata })
  assert.equal(result.firstFailure.code, 'EXACT_TARGET_PROBE_FAILURE')
  assert.equal(result.cases[0].evidence.sqlState, '42501')
})
