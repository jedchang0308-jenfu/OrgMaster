import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withAdministrationPostgresFixture, prepareAdministrationInitializationFixture,
  drainAdministrationFixtureEvents, createAdministrativeHumanFixture } from './dev070-administration-postgres-fixture.mjs'
import { createProjedExternalService, parseProjedExternalDecision } from '../../server/orgmasterProjedExternal.ts'

// Only offer test actions and the consumer projection. No cross-site DB credentials.
export async function withExternalDecision(platformRoot, run) {
  const orgmasterRoot = fileURLToPath(new URL('../../', import.meta.url))
  const adapter = await import(pathToFileURL(resolve(platformRoot, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
  await withAdministrationPostgresFixture(async fixture => {
    const { admin, connect, handle } = fixture
    await admin.query('CREATE ROLE projed_runtime_disposable LOGIN')
    const dir = resolve(orgmasterRoot, 'db/migrations')
    for (const name of (await readdir(dir)).filter(n => /^0(5[1-9]|6\d)_.*\.sql$/.test(n)).sort())
      await admin.query(await readFile(resolve(dir, name), 'utf8'))
    const runtime = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
    const consumer = await connect('projed_runtime_disposable')
    const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
    await (await prepareAdministrationInitializationFixture(fixture)).initialize()
    await drainAdministrationFixtureEvents(fixture, adapter.createAdministrationLifecycleFixtureDispatch({ database: platform, handle }))
    await adapter.initializePrincipalForAdministrationFixture({ database: platform, handle, principalId: 'principal-legacy' })
    const human = await createAdministrativeHumanFixture(fixture)
    const actor = { ...human.actor, principalId: human.principalId }
    const googleSubject = 'synthetic-google-a'
    const { principalId } = (await runtime.query('SELECT orgmaster_core.enroll_projed_principal_v1($1,$2,$3,$4,$5) result',
      [randomUUID(), 'https://securetoken.google.com/local-test', 'firebase-a', googleSubject, new Date().toISOString()])).rows[0].result
    assert.ok(principalId && principalId !== human.principalId)
    const service = createProjedExternalService(runtime)
    await run({
      principalId, googleSubject,
      notify: value => service.notify(value),
      async approve(id, revision) {
        const command = parseProjedExternalDecision({ commandId: randomUUID(), requestId: id,
          expectedRevision: revision, action: 'approve', note: 'isolated native invite' })
        const result = await runtime.query('SELECT orgmaster_core.manage_projed_external_request_v1($1,$2) result',
          [JSON.stringify(actor), JSON.stringify(command)])
        assert.equal(result.rows[0].result.status, 'ACTIVE')
      },
      async read(id) {
        const result = await consumer.query('SELECT * FROM orgmaster_contract.read_projed_external_qualification_v1($1,$2)', [id, principalId])
        assert.equal(result.rowCount, 1)
        return result.rows[0]
      },
    })
  }, { orgmasterRoot, platformRoot })
}
