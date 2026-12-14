import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import {
  captureMaintenanceBaseline,
  buildHoldingTemplate,
} from "./lib/dev038-db-free-maintenance.mjs";
import {
  assertDbFreeMaintenanceBinding,
  assertAppendMaintenanceAuthority,
  assertDbFreeMaintenanceReceipt,
  verifyDbFreeMaintenance,
  listOwnerRevisions,
  ownerServingBaseline,
} from "./lib/dev038-db-free-release.mjs";
import { parseDeployProductionArgs } from "./dev040-deploy-production.mjs";
const canonical = (v) =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
          .join(",")}}`
      : JSON.stringify(v);
const hash = (v) => createHash("sha256").update(canonical(v)).digest("hex");
const profile = JSON.parse(
  fs.readFileSync(
    "config/release/dev040-orgmaster-independent-production-v3.json",
  ),
);
function fixture() {
  const descriptor = {
    applicationId: "orgmaster",
    projectId: "jenfu-platform-prod",
    region: "asia-east1",
    serviceName: "orgmaster-prod",
    runtimeServiceAccount:
      "orgmaster-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com",
    poolMax: 6,
    canonicalOrigin: profile.target.canonicalOrigin,
  };
  const ref = (name) => ({
    uri: `gs://${profile.artifact.releaseBucket}/receipts/releases/DEV038-MAINTENANCE/${name}.json`,
    sha256: "c".repeat(64),
  });
  const old = "orgmaster-prod-old",
    hold = "orgmaster-prod-dev038-hold-abcdef123456",
    image = `asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-migration-runner@sha256:${"b".repeat(64)}`,
    uid = "12345678-1234-1234-1234-123456789abc";
  const service = {
    name: "projects/jenfu-platform-prod/locations/asia-east1/services/orgmaster-prod",
    uid,
    etag: "v1",
    generation: "1",
    observedGeneration: "1",
    terminalCondition: { state: "CONDITION_SUCCEEDED" },
    template: {
      serviceAccount: descriptor.runtimeServiceAccount,
      scaling: { maxInstanceCount: 1 },
      containers: [{ name: "orgmaster", image: "old" }],
    },
    traffic: [{ revision: old, percent: 100 }],
    trafficStatuses: [{ revision: old, percent: 100 }],
  };
  const baseline = captureMaintenanceBaseline({
    descriptor,
    service,
    sourceRevision: "a".repeat(40),
  });
  const binding = {
    receiptRef: ref("db-free-maintenance"),
    holdingRevision: hold,
    holdingImageDigest: image,
    serviceUid: uid,
  };
  const intent = {
    releaseId: "DEV038-MAINTENANCE",
    ownerApplicationId: "orgmaster",
    sourceRevision: "a".repeat(40),
    previousRevision: old,
    baselineIntentRef: ref("prior-intent"),
    dbFreeMaintenance: binding,
  };
  const core = {
    schemaVersion: "jenfu.dev038.db-free-maintenance-receipt.v1",
    ownerApplicationId: "orgmaster",
    releaseId: "DEV038-MAINTENANCE",
    sourceRevision: intent.sourceRevision,
    sourceLockRef: ref("source-lock"),
    baselineIntentRef: intent.baselineIntentRef,
    runnerProvenanceRef: ref("runner-provenance"),
    capacityAdmissionRef: ref("capacity-admission"),
    holdingRevision: hold,
    holdingImageDigest: image,
    serviceUid: uid,
    baseline,
    status: "PREPARED",
    releaseAuthority: false,
  };
  const receipt = { ...core, receiptSha256: hash(core) },
    template = buildHoldingTemplate({ descriptor, image, revision: hold });
  const held = {
    ...service,
    template,
    traffic: [{ revision: hold, percent: 100 }],
    trafficStatuses: [{ revision: hold, percent: 100 }],
  };
  const holding = {
    ...template,
    name: `${service.name}/revisions/${hold}`,
    conditions: [{ type: "Ready", state: "CONDITION_SUCCEEDED" }],
  };
  const retired = (name) => ({
    metadata: { name },
    status: {
      conditions: [{ type: "Active", status: "False", reason: "Retired" }],
    },
  });
  let rows = [
    retired(old),
    {
      metadata: { name: hold },
      spec: { containers: [{ image }] },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
  ];
  const transport = {
    readJson: async () => ({ value: receipt }),
    getRevision: async () => holding,
    effectiveRevision: (s) =>
      s.trafficStatuses.find((r) => !r.tag && Number(r.percent) === 100)
        ?.revision,
    request: async () => ({ items: rows }),
  };
  return {
    image,
    intent,
    receipt,
    service,
    held,
    transport,
    binding,
    old,
    hold,
    retired,
    setRows: (r) => {
      rows = r;
    },
  };
}
test("maintenance CLI and intent accept only exact own immutable proof; old sealed baseline is preserved", () => {
  const f = fixture();
  assert.equal(
    assertDbFreeMaintenanceBinding(f.intent, profile.artifact.releaseBucket),
    f.binding,
  );
  assert.equal(ownerServingBaseline(f.intent), f.hold);
  assert.equal(
    parseDeployProductionArgs([
      `--db-free-maintenance-ref=${f.binding.receiptRef.uri}#sha256=${f.binding.receiptRef.sha256}`,
      "--dev038-grease-trap-qualification-append",
    ]).dbFreeMaintenanceRef.uri,
    f.binding.receiptRef.uri,
  );
  for (const mutate of [
    (i) => (i.dbFreeMaintenance.extra = true),
    (i) =>
      (i.dbFreeMaintenance.receiptRef.uri =
        i.dbFreeMaintenance.receiptRef.uri.replace(
          "orgmaster-release",
          "platform-release",
        )),
    (i) => (i.dbFreeMaintenance.holdingImageDigest += ":latest"),
    (i) => (i.principalOnlyRecovery = {}),
  ]) {
    const i = structuredClone(f.intent);
    mutate(i);
    assert.throws(
      () => assertDbFreeMaintenanceBinding(i, profile.artifact.releaseBucket),
      /BINDING_INVALID/,
    );
  }
  assert.throws(
    () =>
      parseDeployProductionArgs([
        `--db-free-maintenance-ref=${f.binding.receiptRef.uri}#sha256=${f.binding.receiptRef.sha256}`,
        "--resume-capsule-ref=invalid",
      ]),
    /CONTINUATION_REF_INVALID/,
  );
});
test("115-121 requires the same frozen source and release before capacity and retirement checks", async () => {
  const f = fixture();
  const mode = "DEV057_LOGIN_PERFORMANCE_APPEND";
  const intent = { ...f.intent, sourceLockRef: f.receipt.sourceLockRef };
  assert.doesNotThrow(() => assertAppendMaintenanceAuthority(intent, profile, mode));
  const { dbFreeMaintenance, ...absent } = intent;
  assert.throws(() => assertAppendMaintenanceAuthority(absent, profile, mode), /BINDING_REQUIRED/);
  assert.throws(() => assertAppendMaintenanceAuthority({ ...intent, releaseId: "OTHER-RELEASE" }, profile, mode), /BINDING_INVALID/);
  const verify = (overrides) => verifyDbFreeMaintenance({
    ...f, profile, intent, requireSourceLock: true, allowOriginal: true,
    verifyCapacityAdmission: async () => ({ status: "PASS" }), ...overrides,
  });
  assert.equal((await verify({})).status, "PREPARED_NOT_APPLIED");
  await assert.rejects(verify({intent: { ...intent, sourceLockRef: { ...intent.sourceLockRef, sha256: "f".repeat(64) } }}), /SOURCE_MISMATCH/);
  await assert.rejects(verify({verifyCapacityAdmission: undefined}), /CAPACITY_ADMISSION_VERIFIER_REQUIRED/);
  await assert.rejects(verify({allowOriginal: false}), /HOLDING_NOT_ACTIVE/);
  assert.equal((await verify({allowOriginal: false, service: f.held})).status, "DB_FREE_HOLDING_VERIFIED");
});
test("PREPARED proof permits source/build preparation against original template and grants no candidate authority", async () => {
  const f = fixture();
  const result = await verifyDbFreeMaintenance({
    ...f,
    profile,
    allowOriginal: true,
    verifyCapacityAdmission: async () => ({ status: "PASS" }),
  });
  assert.equal(result.status, "PREPARED_NOT_APPLIED");
  await assert.rejects(
    verifyDbFreeMaintenance({ ...f, profile }),
    /HOLDING_NOT_ACTIVE/,
  );
  const changed = structuredClone(f.service);
  changed.template.containers[0].image = "other";
  await assert.rejects(
    verifyDbFreeMaintenance({
      ...f,
      profile,
      service: changed,
      allowOriginal: true,
      verifyCapacityAdmission: async () => ({ status: "PASS" }),
    }),
    /BASELINE_DRIFT/,
  );
});
test("fresh native holding plus all old retired revisions and verified capacity are required", async () => {
  const f = fixture();
  await assert.rejects(
    verifyDbFreeMaintenance({ ...f, profile, service: f.held }),
    /CAPACITY_ADMISSION_VERIFIER_REQUIRED/,
  );
  let called = 0;
  const verifyCapacityAdmission = async (args) => {
    called++;
    assert.equal(
      args.receipt.capacityAdmissionRef.uri,
      f.receipt.capacityAdmissionRef.uri,
    );
    return { status: "PASS" };
  };
  assert.equal(
    (
      await verifyDbFreeMaintenance({
        ...f,
        profile,
        service: f.held,
        verifyCapacityAdmission,
      })
    ).status,
    "DB_FREE_HOLDING_VERIFIED",
  );
  assert.equal(called, 1);
  f.setRows([
    {
      metadata: { name: f.hold },
      spec: { containers: [{ image: f.image }] },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
    {
      metadata: { name: f.old },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
  ]);
  await assert.rejects(
    verifyDbFreeMaintenance({
      ...f,
      profile,
      service: f.held,
      verifyCapacityAdmission,
    }),
    /NOT_RETIRED/,
  );
});
test("tampered source, receipt and capacity binding fail before runtime authority", () => {
  const f = fixture();
  for (const mutate of [
    (r) => (r.sourceRevision = "f".repeat(40)),
    (r) => (r.baseline.service.template.containers[0].image = "tamper"),
    (r) => delete r.capacityAdmissionRef,
    (r) => (r.releaseAuthority = true),
  ]) {
    const r = structuredClone(f.receipt);
    mutate(r);
    assert.throws(
      () =>
        assertDbFreeMaintenanceReceipt({
          intent: f.intent,
          profile,
          receipt: r,
        }),
      /RECEIPT_INVALID/,
    );
  }
});
test("sealed candidate exemption requires the exact zero-traffic tag and rejects other active targets", async () => {
  const f = fixture(),
    candidate = {
      candidateRevision: "orgmaster-prod-candidate",
      tag: "candidate-123456789abc",
    };
  f.held.trafficStatuses.push({
    revision: candidate.candidateRevision,
    tag: candidate.tag,
  });
  f.held.traffic.push({
    revision: candidate.candidateRevision,
    tag: candidate.tag,
  });
  f.setRows([
    f.retired(f.old),
    {
      metadata: { name: f.hold },
      spec: { containers: [{ image: f.image }] },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
    {
      metadata: { name: candidate.candidateRevision },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
  ]);
  assert.equal(
    (
      await verifyDbFreeMaintenance({
        ...f,
        profile,
        service: f.held,
        candidate,
        verifyCapacityAdmission: async () => ({ status: "PASS" }),
      })
    ).status,
    "DB_FREE_HOLDING_VERIFIED",
  );
  f.held.trafficStatuses[1].percent = 1;
  await assert.rejects(
    verifyDbFreeMaintenance({
      ...f,
      profile,
      service: f.held,
      candidate,
      verifyCapacityAdmission: async () => ({ status: "PASS" }),
    }),
    /TRAFFIC_DRIFT/,
  );
});
test("native revision inventory consumes every page and rejects pagination cycles", async () => {
  let calls = 0;
  const transport = {
    request: async () =>
      ++calls === 1
        ? {
            items: [{ metadata: { name: "old" } }],
            metadata: { continue: "next" },
          }
        : { items: [{ metadata: { name: "unknown" } }] },
  };
  assert.equal((await listOwnerRevisions({ profile, transport })).length, 2);
  assert.equal(calls, 2);
  await assert.rejects(
    listOwnerRevisions({
      profile,
      transport: {
        request: async () => ({ items: [], metadata: { continue: "cycle" } }),
      },
    }),
    /INVENTORY_INVALID/,
  );
});

test("an unknown holding-shaped revision and mismatched native holding image cannot bypass retirement", async () => {
  const f = fixture(),
    hold = {
      metadata: { name: f.hold },
      spec: { containers: [{ image: f.image }] },
      status: { conditions: [{ type: "Active", status: "True" }] },
    };
  f.setRows([
    f.retired(f.old),
    hold,
    {
      metadata: { name: "orgmaster-prod-dev038-hold-111111111111" },
      status: { conditions: [{ type: "Active", status: "True" }] },
    },
  ]);
  await assert.rejects(
    verifyDbFreeMaintenance({
      ...f,
      profile,
      service: f.held,
      verifyCapacityAdmission: async () => ({ status: "PASS" }),
    }),
    /NOT_RETIRED/,
  );
  hold.spec.containers[0].image = "other";
  f.setRows([f.retired(f.old), hold]);
  await assert.rejects(
    verifyDbFreeMaintenance({
      ...f,
      profile,
      service: f.held,
      verifyCapacityAdmission: async () => ({ status: "PASS" }),
    }),
    /HOLDING_NOT_DB_FREE/,
  );
});

test('manual append authority requires a typed binding while original-baseline preparation still verifies qualified capacity',async()=>{
 const f=fixture(),mode='DEV038_GREASE_TRAP_QUALIFICATION_APPEND'
 assert.throws(()=>assertAppendMaintenanceAuthority({...f.intent,dbFreeMaintenance:undefined},profile,mode),/BINDING_INVALID/)
 const absent={...f.intent};delete absent.dbFreeMaintenance
 assert.throws(()=>assertAppendMaintenanceAuthority(absent,profile,mode),/BINDING_REQUIRED/)
 assert.doesNotThrow(()=>assertAppendMaintenanceAuthority(absent,profile,'ROUTINE_UNCHANGED_RUNTIME'))
 assert.doesNotThrow(()=>assertAppendMaintenanceAuthority(f.intent,profile,mode))
 let observed
 const result=await verifyDbFreeMaintenance({...f,profile,allowOriginal:true,verifyCapacityAdmission:async args=>{observed=args;return {status:'PASS'}}})
 assert.equal(result.status,'PREPARED_NOT_APPLIED');assert.equal(observed.allowOriginal,true);assert.equal(observed.intent.previousRevision,f.old)
 await assert.rejects(verifyDbFreeMaintenance({...f,profile,allowOriginal:true,verifyCapacityAdmission:async()=>{throw new Error('expired qualification')}}),/expired qualification/)
 await assert.rejects(verifyDbFreeMaintenance({...f,profile,verifyCapacityAdmission:async()=>({status:'PASS'})}),/HOLDING_NOT_ACTIVE/)
})
