import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import {
  withAdministrationPostgresFixture,
  prepareAdministrationInitializationFixture,
  drainAdministrationFixtureEvents,
  createAdministrativeHumanFixture,
  createAdditionalAdministrationTargetFixture,
} from './lib/dev070-administration-postgres-fixture.mjs'
const platformRoot =
  process.env.ORGMASTER_DEV038_PLATFORM_ROOT ?? 'C:/VIBE CODING/Jenfu-Platform'
const greaseRoot =
  process.env.ORGMASTER_DEV038_GREASE_ROOT ??
  'C:/VIBE CODING/Grease-Trap-Design-System'
const adapter = await import(
  pathToFileURL(
    resolve(
      platformRoot,
      'scripts/lib/dev022-administration-lifecycle-fixture.mjs',
    ),
  ).href
)
let passed = 0
await withAdministrationPostgresFixture(
  async (fixture) => {
    const { admin, connect } = fixture
    await admin.query(
      'CREATE ROLE jenfu_grease_trap_runtime LOGIN; CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract',
    )
    for (const name of ['001_cases.sql', '002_platform_sessions.sql'])
      await admin.query(
        await readFile(resolve(greaseRoot, 'db/migrations', name), 'utf8'),
      )
    await admin.query(
      'GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator',
    )
    await admin.query(
      await readFile(
        'db/migrations/076_dev038_grease_trap_qualification.sql',
        'utf8',
      ),
    )
    const initialization =
      await prepareAdministrationInitializationFixture(fixture)
    await initialization.initialize()
    await drainAdministrationFixtureEvents(
      fixture,
      adapter.createAdministrationLifecycleFixtureDispatch({
        database: await connect(
          'platform-prod-runtime@jenfu-platform-prod.iam',
        ),
        handle: fixture.handle,
      }),
    )
    const platform = await connect(
      'platform-prod-runtime@jenfu-platform-prod.iam',
    )
    await adapter.initializePrincipalForAdministrationFixture({
      database: platform,
      handle: fixture.handle,
      principalId: 'principal-legacy',
    })
    const human = await createAdministrativeHumanFixture(fixture)
    const actor = { ...human.actor, principalId: human.principalId }
    const runtime = await connect(
      'orgmaster-prod-runtime@jenfu-platform-prod.iam',
    )
    const application = await connect('jenfu_grease_trap_runtime')
    const other = await createAdditionalAdministrationTargetFixture(fixture)
    const dispatch = adapter.createAdministrationLifecycleFixtureDispatch({
      database: platform,
      handle: fixture.handle,
    })
    await drainAdministrationFixtureEvents(fixture, dispatch)
    const target = human.principalId,
      employee = human.employeeId
    const manage = async (command, db = runtime) =>
      (
        await db.query(
          'SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,$2) result',
          [JSON.stringify(actor), command ? JSON.stringify(command) : null],
        )
      ).rows[0].result
    const get = async (principal = target, employeeId = employee) =>
      (
        await application.query(
          'SELECT * FROM orgmaster_contract.read_grease_trap_grant_v1($1,$2)',
          [principal, employeeId],
        )
      ).rows
    const current = async (principal = target) =>
      (await manage()).users.find((row) => row.principalId === principal)
    const command = async (status = 'active', overrides = {}) => {
      const row = await current(overrides.principalId ?? target)
      return {
        contractVersion: 'orgmaster.grease-trap-command.v1',
        commandId: randomUUID(),
        principalId: row.principalId,
        employeeId: row.employeeId,
        expectedRevision: row.revision,
        status,
        validFrom: row.validFrom ?? '2026-01-01T00:00:00.000Z',
        validUntil: row.validUntil,
        reason: '隔離資格驗證',
        ...overrides,
      }
    }
    const session = async (principal = target, employeeId = employee) => {
      const token = randomUUID()
      await application.query(
        "INSERT INTO grease_trap_core.sessions(token_hash,principal_id,employee_id,assignment_version,expires_at) VALUES($1,$2,$3,1,clock_timestamp()+interval '1 hour')",
        [token, principal, employeeId],
      )
      return token
    }
    const sessions = async (principal = target) =>
      (
        await application.query(
          'SELECT token_hash FROM grease_trap_core.sessions WHERE principal_id=$1',
          [principal],
        )
      ).rows
    const check = async (name, run) => {
      await run()
      passed++
      console.log('PASS ' + name)
    }
    await check(
      'explicit appointment only; administrators and existing employees start without app access',
      async () => {
        assert.deepEqual(await get(), [])
        assert.equal((await current()).status, 'unassigned')
        assert.equal(
          (
            await platform.query(
              "SELECT count(*) FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id='grease-trap'",
            )
          ).rows[0].count,
          '0',
        )
        await assert.rejects(
          application.query(
            'SELECT * FROM orgmaster_core.grease_trap_qualifications_v1',
          ),
          /permission denied/,
        )
        await assert.rejects(
          application.query(
            'SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)',
            [JSON.stringify(actor)],
          ),
          /permission denied/,
        )
      },
    )
    let first
    await check(
      'normal identity-bound administrative command publishes matching grant and portal versions',
      async () => {
        first = await command()
        await manage(first)
        const grant = (await get())[0]
        assert.equal(grant.principal_id, target)
        assert.equal(grant.assignment_version, '1')
        const portal = (
          await platform.query(
            "SELECT assignment_version FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id='grease-trap' AND principal_subject=(SELECT principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 LIMIT 1)",
            [target],
          )
        ).rows
        assert.equal(portal[0].assignment_version, grant.assignment_version)
        assert.deepEqual(await get(target, 'different-employee'), [])
        await assert.rejects(
          runtime.query(
            'SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,$2)',
            [
              JSON.stringify({ ...actor, sessionId: randomUUID() }),
              JSON.stringify(first),
            ],
          ),
        )
      },
    )
    await check(
      'no-change and duplicate commands preserve sessions; changed deadlines revoke them',
      async () => {
        await session()
        await manage(first)
        assert.equal((await sessions()).length, 1)
        const unchanged = await command()
        await manage(unchanged)
        assert.equal((await sessions()).length, 1)
        assert.equal((await current()).revision, '1')
        const changed = await command('active', {
          validUntil: '2099-01-01T00:00:00.000Z',
        })
        await manage(changed)
        assert.equal((await sessions()).length, 0)
        assert.equal((await current()).revision, '2')
        await assert.rejects(
          manage({ ...changed, reason: 'different command bytes' }),
          /GREASE_TRAP_CONFLICT/,
        )
        await assert.rejects(
          manage({ ...unchanged, commandId: randomUUID() }),
          /GREASE_TRAP_CONFLICT/,
        )
      },
    )
    await check(
      'retirement is atomic with revocation; rollback and unrelated principals remain intact',
      async () => {
        await manage(
          await command('active', { principalId: other.principalId }),
        )
        await session()
        await session(other.principalId, other.employeeId)
        await runtime.query('BEGIN')
        try {
          await manage(await command('retired'), runtime)
          assert.equal((await current()).status, 'retired')
          await runtime.query('ROLLBACK')
        } finally {
          await runtime.query('ROLLBACK')
        }
        assert.equal((await sessions()).length, 1)
        assert.equal((await get()).length, 1)
        await manage(await command('retired'))
        assert.equal((await sessions()).length, 0)
        assert.deepEqual(await get(), [])
        assert.equal((await sessions(other.principalId)).length, 1)
        assert.equal((await get(other.principalId, other.employeeId)).length, 1)
      },
    )
    await check(
      'expired appointments disappear from both contract and portal',
      async () => {
        await manage(
          await command('active', {
            validUntil: new Date(Date.now() + 1200).toISOString(),
          }),
        )
        assert.ok((await get())[0].valid_until)
        await admin.query('SELECT pg_sleep(1.4)')
        assert.deepEqual(await get(), [])
        assert.equal(
          (
            await platform.query(
              "SELECT count(*) FROM orgmaster_contract.v_portal_app_visibility_v1 visible JOIN orgmaster_contract.v_active_principal_accounts_v1 account USING(principal_issuer,principal_subject) WHERE visible.application_id='grease-trap' AND account.principal_id=$1",
              [target],
            )
          ).rows[0].count,
          '0',
        )
      },
    )
    await check(
      'published employee retirement revokes consumer sessions in the source transaction',
      async () => {
        await manage(await command('active', { validUntil: null }))
        await session()
        await admin.query('BEGIN')
        try {
          const source = (
            await admin.query(
              "SELECT artifact.batch_id,artifact.artifact_key,artifact.payload FROM orgmaster_core.persistence_authority authority JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=authority.active_batch_id AND manifest.artifact_key='orgmaster-workspace.v1.json' JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json' WHERE authority.singleton",
            )
          ).rows[0]
          const employeeRow = source.payload.state.employees.find(
            (value) => value.id === other.employeeId,
          )
          assert.ok(employeeRow)
          employeeRow.status = 'inactive'
          await admin.query(
            'UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE batch_id=$2 AND artifact_key=$3',
            [
              JSON.stringify(source.payload),
              source.batch_id,
              source.artifact_key,
            ],
          )
          await admin.query('SET CONSTRAINTS ALL IMMEDIATE')
          assert.equal(
            (
              await admin.query(
                'SELECT count(*) FROM grease_trap_core.sessions WHERE principal_id=$1',
                [other.principalId],
              )
            ).rows[0].count,
            '0',
          )
          assert.equal(
            (
              await admin.query(
                'SELECT count(*) FROM grease_trap_core.sessions WHERE principal_id=$1',
                [target],
              )
            ).rows[0].count,
            '1',
          )
        } finally {
          await admin.query('ROLLBACK')
        }
        assert.equal((await sessions(other.principalId)).length, 1)
        assert.equal((await get(other.principalId, other.employeeId)).length, 1)
      },
    )
    await check(
      'unchanged final source publication does not revoke existing sessions',
      async () => {
        await admin.query('BEGIN')
        try {
          await admin.query(
            "UPDATE orgmaster_core.persistence_batches SET status='retired' WHERE id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)",
          )
          await admin.query(
            "UPDATE orgmaster_core.persistence_batches SET status='active' WHERE id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)",
          )
          await admin.query('COMMIT')
        } catch (error) {
          await admin.query('ROLLBACK')
          throw error
        }
        assert.equal((await sessions()).length, 1)
        assert.equal((await sessions(other.principalId)).length, 1)
      },
    )
    await check(
      'publisher waits for in-flight consumer lock then revokes its committed session',
      async () => {
        const retirement = await command('retired')
        await application.query('BEGIN')
        await application.query(
          "SELECT pg_advisory_xact_lock_shared(hashtextextended('grease-trap:principal:'||$1,0))",
          [target],
        )
        await session()
        let finished = false
        const publication = manage(retirement).finally(() => {
          finished = true
        })
        await new Promise((resolve) => setTimeout(resolve, 80))
        assert.equal(finished, false)
        await application.query('COMMIT')
        await publication
        assert.deepEqual(await get(), [])
        assert.equal((await sessions()).length, 0)
      },
    )
    console.log(
      JSON.stringify({
        passed,
        source:
          'isolated PG18 owner/runtime identities; synthetic appointments; no production writes',
      }),
    )
  },
  { platformRoot },
)
