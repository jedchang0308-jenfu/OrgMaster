import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import {
  withAdministrationPostgresFixture,
  prepareAdministrationInitializationFixture,
  drainAdministrationFixtureEvents,
  createAdministrativeHumanFixture,
  createAdditionalAdministrationTargetFixture,
} from "./lib/dev070-administration-postgres-fixture.mjs";
const platformRoot =
  process.env.ORGMASTER_DEV038_PLATFORM_ROOT ?? "C:/VIBE CODING/Jenfu-Platform";
const greaseRoot =
  process.env.ORGMASTER_DEV038_GREASE_ROOT ??
  "C:/VIBE CODING/Grease-Trap-Design-System";
const adapter = await import(
  pathToFileURL(
    resolve(
      platformRoot,
      "scripts/lib/dev022-administration-lifecycle-fixture.mjs",
    ),
  ).href
);
let passed = 0;
await withAdministrationPostgresFixture(
  async (fixture) => {
    const { admin, connect } = fixture;
    await admin.query(
      "CREATE ROLE jenfu_grease_trap_runtime LOGIN; CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract",
    );
    for (const name of ["001_cases.sql", "002_platform_sessions.sql"])
      await admin.query(
        await readFile(resolve(greaseRoot, "db/migrations", name), "utf8"),
      );
    await admin.query(
      "GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator",
    );
    await admin.query(
      await readFile(
        "db/migrations/076_dev038_grease_trap_qualification.sql",
        "utf8",
      ),
    );
    await admin.query(await readFile("db/migrations/079_dev038_grease_trap_administrator.sql","utf8"));
    await admin.query(await readFile("db/migrations/081_dev070_grease_trap_change_log.sql","utf8"));
    const initialization =
      await prepareAdministrationInitializationFixture(fixture);
    await initialization.initialize();
    await drainAdministrationFixtureEvents(
      fixture,
      adapter.createAdministrationLifecycleFixtureDispatch({
        database: await connect(
          "platform-prod-runtime@jenfu-platform-prod.iam",
        ),
        handle: fixture.handle,
      }),
    );
    const platform = await connect(
      "platform-prod-runtime@jenfu-platform-prod.iam",
    );
    await adapter.initializePrincipalForAdministrationFixture({
      database: platform,
      handle: fixture.handle,
      principalId: "principal-legacy",
    });
    const human = await createAdministrativeHumanFixture(fixture,{authenticatedAt:new Date(Date.now()-20*60*1000).toISOString()});
    const actor = { ...human.actor, principalId: human.principalId };
    const runtime = await connect(
      "orgmaster-prod-runtime@jenfu-platform-prod.iam",
    );
    const application = await connect("jenfu_grease_trap_runtime");
    const other = await createAdditionalAdministrationTargetFixture(fixture);
    const dispatch = adapter.createAdministrationLifecycleFixtureDispatch({
      database: platform,
      handle: fixture.handle,
    });
    await drainAdministrationFixtureEvents(fixture, dispatch);
    const target = human.principalId,
      employee = human.employeeId;
    const manage = async (command, db = runtime) =>
      (
        await db.query(
          "SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,$2) result",
          [JSON.stringify(actor), command ? JSON.stringify(command) : null],
        )
      ).rows[0].result;
    const get = async (principal = target, employeeId = employee) =>
      (
        await application.query(
          "SELECT * FROM orgmaster_contract.read_grease_trap_grant_v1($1,$2)",
          [principal, employeeId],
        )
      ).rows;
    const current = async (principal = target) =>
      (await manage()).users.find((row) => row.principalId === principal);
    const command = async (status = "active", overrides = {}) => {
      const row = await current(overrides.principalId ?? target);
      return {
        contractVersion: "orgmaster.grease-trap-command.v1",
        commandId: randomUUID(),
        principalId: row.principalId,
        employeeId: row.employeeId,
        expectedRevision: row.revision,
        status,
        validFrom: row.validFrom ?? "2026-01-01T00:00:00.000Z",
        validUntil: row.validUntil,
        reason: "隔離資格驗證",
        ...overrides,
      };
    };
    const session = async (principal = target, employeeId = employee) => {
      const token = randomUUID();
      await application.query(
        "INSERT INTO grease_trap_core.sessions(token_hash,principal_id,employee_id,assignment_version,expires_at) VALUES($1,$2,$3,1,clock_timestamp()+interval '1 hour')",
        [token, principal, employeeId],
      );
      return token;
    };
    const sessions = async (principal = target) =>
      (
        await application.query(
          "SELECT token_hash FROM grease_trap_core.sessions WHERE principal_id=$1",
          [principal],
        )
      ).rows;
    const check = async (name, run) => {
      await run();
      passed++;
      console.log("PASS " + name);
    };
    await check(
      "explicit appointment only; administrators and existing employees start without app access",
      async () => {
        assert.deepEqual(await get(), []);
        assert.equal((await current()).status, "unassigned");
        assert.equal(
          (
            await platform.query(
              "SELECT count(*) FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id='grease-trap'",
            )
          ).rows[0].count,
          "0",
        );
        await assert.rejects(
          application.query(
            "SELECT * FROM orgmaster_core.grease_trap_qualifications_v1",
          ),
          /permission denied/,
        );
        await assert.rejects(
          application.query(
            "SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)",
            [JSON.stringify(actor)],
          ),
          /permission denied/,
        );
      },
    );
    await check("administrator appointments follow the active session lifetime instead of a five-minute authentication window", async () => {
      const appointment = await command("active",{assignmentRole:"administrator"});
      await assert.rejects(manage(appointment),/AUTH_RECENT_REQUIRED/);
      await admin.query(await readFile("db/migrations/080_dev070_administration_session_lifetime.sql","utf8"));
      await manage(appointment);
      assert.equal((await manage()).administrators.find(row => row.principalId===target).eligible,true);
      await manage({...appointment,commandId:randomUUID(),status:"retired",expectedRevision:"1"});
      const noChange = await human.command("grant_application_administrator",{
        target:{principalId:human.principalId,employeeId:human.employeeId,applicationId:"orgmaster",validFrom:"2026-01-01T00:00:00.000Z",validTo:null},
        catalogBindings:initialization.plan.catalogBindings,
      });
      assert.ok(await human.commit(noChange));
      for (const defect of ["expired","revoked","epoch","principal"]) {
        await admin.query("BEGIN");
        try {
          let invalidActor = actor;
          if(defect==="expired") {
            const expired = await createAdministrativeHumanFixture(fixture,{authenticatedAt:actor.authenticatedAt,expiresAt:new Date(Date.now()-1000).toISOString()});
            invalidActor={...actor,...expired.actor};
          }
          if(defect==="revoked") await admin.query("UPDATE orgmaster_core.app_sessions SET revoked_at=clock_timestamp() WHERE id=$1::uuid",[human.sessionId]);
          if(defect==="epoch") invalidActor={...actor,principalAuthEpoch:actor.principalAuthEpoch+1};
          if(defect==="principal") invalidActor={...actor,principalId:other.principalId};
          await assert.rejects(admin.query("SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)",[invalidActor]),/IDENTITY_CONTEXT_REQUIRED/);
        } finally {await admin.query("ROLLBACK");}
      }
    });
    await check("platform administrator appoints an independent grease-trap administrator", async () => {
      const directory = await manage();
      assert.equal(directory.canAppointAdministrators,true);
      const grant = await command("active", {assignmentRole:"administrator",principalId:other.principalId});
      await manage(grant);
      assert.equal((await get(other.principalId,other.employeeId)).length,1);
      assert.equal((await current(other.principalId)).status,"unassigned");
      await adapter.initializePrincipalForAdministrationFixture({database:platform, handle:fixture.handle, principalId:other.principalId});
      const manager = await createAdministrativeHumanFixture(fixture,{principalId:other.principalId});
      const manageAsAppAdmin = async input => (await runtime.query(
        "SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,$2) result",
        [{...manager.actor,principalId:other.principalId},input])).rows[0].result;
      assert.equal((await manageAsAppAdmin(null)).canAppointAdministrators,false);
      await assert.rejects(manageAsAppAdmin({...grant,commandId:randomUUID()}),/GREASE_TRAP_ADMIN_REQUIRED/);
      const userGrant = await command("active",{principalId:other.principalId});
      await manageAsAppAdmin(userGrant);
      await manage({...grant,commandId:randomUUID(),expectedRevision:"1",status:"retired"});
      await assert.rejects(manageAsAppAdmin(null),/GREASE_TRAP_ADMIN_REQUIRED/);
      assert.equal((await get(other.principalId,other.employeeId)).length,1);
      await manage(await command("retired",{principalId:other.principalId}));
      assert.equal((await get(other.principalId,other.employeeId)).length,0);
    });
    await check("appointment history is identity-fenced, role-aware and paginated", async () => {
      const readHistory = async (context = actor, cursor = 0, db = runtime) =>
        (await db.query("SELECT orgmaster_core.read_grease_trap_changes_v1($1::jsonb,$2::integer) result",[context,cursor])).rows[0].result;
      const history = await readHistory();
      assert.equal(history.contractVersion,"orgmaster.grease-trap-changes.v1");
      assert.ok(history.items.some(item => item.roleName === "管理員" && item.action === "撤銷"));
      assert.ok(history.items.every(item => item.applicationId === "grease-trap" && !Object.hasOwn(item,"sessionId")));
      assert.deepEqual((await readHistory(actor,10000)).items,[]);
      await assert.rejects(readHistory({...actor,principalAuthEpoch:actor.principalAuthEpoch+1}),/IDENTITY_CONTEXT_REQUIRED/);
      await assert.rejects(readHistory(actor,0,application),/permission denied/);
    });
    let first;
    await check(
      "normal identity-bound administrative command publishes matching grant and portal versions",
      async () => {
        first = await command();
        await manage(first);
        const grant = (await get())[0];
        assert.equal(grant.principal_id, target);
        assert.equal(grant.assignment_version, "1");
        const portal = (
          await platform.query(
            "SELECT assignment_version FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id='grease-trap' AND principal_subject=(SELECT principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 LIMIT 1)",
            [target],
          )
        ).rows;
        assert.equal(portal[0].assignment_version, grant.assignment_version);
        assert.deepEqual(await get(target, "different-employee"), []);
        await assert.rejects(
          runtime.query(
            "SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,$2)",
            [
              JSON.stringify({ ...actor, sessionId: randomUUID() }),
              JSON.stringify(first),
            ],
          ),
        );
      },
    );
    await check(
      "no-change and duplicate commands preserve sessions; changed deadlines revoke them",
      async () => {
        await session();
        await manage(first);
        assert.equal((await sessions()).length, 1);
        const unchanged = await command();
        await manage(unchanged);
        assert.equal((await sessions()).length, 1);
        assert.equal((await current()).revision, "1");
        const changed = await command("active", {
          validUntil: "2099-01-01T00:00:00.000Z",
        });
        await manage(changed);
        assert.equal((await sessions()).length, 0);
        assert.equal((await current()).revision, "2");
        await assert.rejects(
          manage({ ...changed, reason: "different command bytes" }),
          /GREASE_TRAP_CONFLICT/,
        );
        await assert.rejects(
          manage({ ...unchanged, commandId: randomUUID() }),
          /GREASE_TRAP_CONFLICT/,
        );
      },
    );
    await check(
      "retirement is atomic with revocation; rollback and unrelated principals remain intact",
      async () => {
        await manage(
          await command("active", { principalId: other.principalId }),
        );
        await session();
        await session(other.principalId, other.employeeId);
        await runtime.query("BEGIN");
        try {
          await manage(await command("retired"), runtime);
          assert.equal((await current()).status, "retired");
          await runtime.query("ROLLBACK");
        } finally {
          await runtime.query("ROLLBACK");
        }
        assert.equal((await sessions()).length, 1);
        assert.equal((await get()).length, 1);
        await manage(await command("retired"));
        assert.equal((await sessions()).length, 0);
        assert.deepEqual(await get(), []);
        assert.equal((await sessions(other.principalId)).length, 1);
        assert.equal(
          (await get(other.principalId, other.employeeId)).length,
          1,
        );
      },
    );
    await check(
      "expired appointments disappear from both contract and portal",
      async () => {
        await manage(
          await command("active", {
            validUntil: new Date(Date.now() + 1200).toISOString(),
          }),
        );
        assert.ok((await get())[0].valid_until);
        await admin.query("SELECT pg_sleep(1.4)");
        assert.deepEqual(await get(), []);
        assert.equal(
          (
            await platform.query(
              "SELECT count(*) FROM orgmaster_contract.v_portal_app_visibility_v1 visible JOIN orgmaster_contract.v_active_principal_accounts_v1 account USING(principal_issuer,principal_subject) WHERE visible.application_id='grease-trap' AND account.principal_id=$1",
              [target],
            )
          ).rows[0].count,
          "0",
        );
      },
    );
    // Test-only physical event counters: one final callback, no unchanged writes.
    await admin.query(`CREATE SCHEMA dev038_test;
      CREATE TABLE dev038_test.events(kind text NOT NULL);
      CREATE FUNCTION dev038_test.count_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN INSERT INTO dev038_test.events VALUES(TG_ARGV[0]); RETURN NULL; END $$;
      CREATE TRIGGER count_reconcile AFTER DELETE ON orgmaster_core.grease_trap_reconcile_queue_v1 FOR EACH ROW EXECUTE FUNCTION dev038_test.count_event('reconcile');
      CREATE TRIGGER count_fence AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.grease_trap_effective_fences_v1 FOR EACH ROW EXECUTE FUNCTION dev038_test.count_event('fence')`);
    const eventCount = async (kind) =>
      Number(
        (
          await admin.query(
            "SELECT count(*) FROM dev038_test.events WHERE kind=$1",
            [kind],
          )
        ).rows[0].count,
      );
    const changeFor = async (
      artifactKey,
      artifactKind,
      payload,
      expectedCanonicalSha256 = null,
    ) => {
      const hash = (
        await admin.query(
          "SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash",
          [JSON.stringify(payload)],
        )
      ).rows[0].hash;
      return {
        artifactKey,
        artifactKind,
        payload,
        expectedCanonicalSha256,
        nextCanonicalSha256: hash,
        sourceSha256: hash,
        sourceBytes: Buffer.byteLength(JSON.stringify(payload)),
      };
    };
    const publish = async (changes, db = runtime) =>
      db.query(
        "SELECT * FROM orgmaster_core.write_active_persistence_artifacts_with_identity_fence_v3($1,$2,$3,$4,$5,$6,$7)",
        [
          JSON.stringify(changes),
          createHash("sha256").update(randomUUID()).digest("hex"),
          target,
          "DEV038_ISOLATED_BATCH",
          randomUUID(),
          "[]",
          JSON.stringify(actor),
        ],
      );
    await check(
      "verified v3 writer publishes 256 source artifacts with one reconcile and zero unchanged fence writes",
      async () => {
        await manage(await command("active", { validUntil: null }));
        await admin.query("TRUNCATE dev038_test.events");
        const changes = [];
        for (let index = 0; index < 256; index++)
          changes.push(
            await changeFor(
              `dev038-batch/method-${index}.json`,
              "management-methods",
              { test: "isolated", index },
            ),
          );
        const started = performance.now();
        await runtime.query("BEGIN");
        try {
          // Existing writer's real command limit is 32: eight publications share
          // one original transaction, including copy-forward of prior artifacts.
          for (let offset = 0; offset < 256; offset += 32)
            await publish(changes.slice(offset, offset + 32));
          await runtime.query("COMMIT");
        } catch (error) {
          await runtime.query("ROLLBACK");
          throw error;
        }
        assert.equal(await eventCount("reconcile"), 1);
        assert.equal(await eventCount("fence"), 0);
        assert.equal(
          (
            await admin.query(
              "SELECT count(*) FROM orgmaster_core.grease_trap_reconcile_queue_v1",
            )
          ).rows[0].count,
          "0",
        );
        assert.ok(
          performance.now() - started < 10000,
          "isolated source batch exceeded 10 second guard",
        );
        console.log(
          JSON.stringify({
            batchArtifacts: 256,
            reconcileCallbacks: 1,
            unchangedFenceWrites: 0,
            elapsedMs: Math.round(performance.now() - started),
          }),
        );
        await assert.rejects(
          publish(changes.slice(0, 32)),
          /PERSISTENCE_ARTIFACT_EXISTS/,
        );
      },
    );
    await check(
      "published employee retirement revokes consumer sessions in the source transaction",
      async () => {
        await manage(await command("active", { validUntil: null }));
        await session();
        await admin.query("TRUNCATE dev038_test.events");
        await admin.query("BEGIN");
        try {
          const source = (
            await admin.query(
              "SELECT artifact.batch_id,artifact.artifact_key,artifact.payload,trim(artifact.canonical_sha256) AS revision FROM orgmaster_core.persistence_authority authority JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=authority.active_batch_id AND manifest.artifact_key='orgmaster-workspace.v1.json' JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json' WHERE authority.singleton",
            )
          ).rows[0];
          const employeeRow = source.payload.state.employees.find(
            (value) => value.id === other.employeeId,
          );
          assert.ok(employeeRow);
          employeeRow.status = "inactive";
          const changes = [
            await changeFor(
              source.artifact_key,
              "workspace-version",
              source.payload,
              source.revision,
            ),
          ];
          await admin.query("SET LOCAL ROLE jenfu_orgmaster_runtime");
          await publish(changes, admin);
          await admin.query("SET CONSTRAINTS ALL IMMEDIATE");
          await admin.query("RESET ROLE");
          assert.equal(await eventCount("reconcile"), 1);
          assert.equal(await eventCount("fence"), 1);
          assert.equal(
            (
              await admin.query(
                "SELECT count(*) FROM grease_trap_core.sessions WHERE principal_id=$1",
                [other.principalId],
              )
            ).rows[0].count,
            "0",
          );
          assert.equal(
            (
              await admin.query(
                "SELECT count(*) FROM grease_trap_core.sessions WHERE principal_id=$1",
                [target],
              )
            ).rows[0].count,
            "1",
          );
        } finally {
          await admin.query("ROLLBACK");
        }
        assert.equal((await sessions(other.principalId)).length, 1);
        assert.equal(
          (await get(other.principalId, other.employeeId)).length,
          1,
        );
      },
    );
    await check(
      "unchanged final source publication does not revoke existing sessions",
      async () => {
        await admin.query("BEGIN");
        try {
          await admin.query(
            "UPDATE orgmaster_core.persistence_batches SET status='retired' WHERE id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)",
          );
          await admin.query(
            "UPDATE orgmaster_core.persistence_batches SET status='active' WHERE id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)",
          );
          await admin.query("COMMIT");
        } catch (error) {
          await admin.query("ROLLBACK");
          throw error;
        }
        assert.equal((await sessions()).length, 1);
        assert.equal((await sessions(other.principalId)).length, 1);
      },
    );
    await check(
      "publisher waits for in-flight consumer lock then revokes its committed session",
      async () => {
        const retirement = await command("retired");
        await application.query("BEGIN");
        await application.query(
          "SELECT pg_advisory_xact_lock_shared(hashtextextended('grease-trap:principal:'||$1,0))",
          [target],
        );
        await session();
        let finished = false;
        const publication = manage(retirement).finally(() => {
          finished = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 80));
        assert.equal(finished, false);
        await application.query("COMMIT");
        await publication;
        assert.deepEqual(await get(), []);
        assert.equal((await sessions()).length, 0);
      },
    );
    console.log(
      JSON.stringify({
        passed,
        source:
          "isolated PG18 owner/runtime identities; synthetic appointments; no production writes",
      }),
    );
  },
  { platformRoot },
);
