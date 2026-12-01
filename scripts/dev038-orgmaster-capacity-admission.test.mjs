import assert from "node:assert/strict";
import test from "node:test";
import { executeOrgmasterCapacityAdmission } from "./dev038-orgmaster-capacity-admission.mjs";
const own = "gs://jenfu-platform-prod-orgmaster-release/receipts/",
  sourceRevision = "a".repeat(40);
const ref = (uri) => ({ uri, sha256: "b".repeat(64) });
function fixture() {
  const input = {
    schemaVersion: "jenfu.dev038.orgmaster-capacity-admission-input.v1",
    releaseId: "ORGMASTER-DEV038-CAPACITY",
    qualificationRef: ref(
      "gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity-qualified/shared/benchmark.json",
    ),
    sourceLockRef: ref(own + "source-lock.json"),
    ownerBindings: ["platform", "orgmaster", "ai-pdm"].map((id) => ({
      profilePath: id,
      root: `C:/source/${id}`,
      baselineIntentRef: ref(own + id + ".json"),
    })),
    pinnedBindings: ["fms", "projed", "grease-trap"].map((applicationId) => ({
      applicationId,
      evidencePath: applicationId + ".json",
    })),
  };
  let called = 0,
    sourceChecked = false,
    captured;
  const dependencies = {
    root: "C:/owner/OrgMaster",
    transport: {
      readJson: async () => ({
        value: {
          ownerApplicationId: "orgmaster",
          releaseId: input.releaseId,
          sourceRevision,
        },
      }),
    },
    verifySource: async (args) => {
      assert.equal(args.source.sourceRevision, sourceRevision);
      sourceChecked = true;
    },
    readProfile: async (applicationId) => ({
      application: { id: applicationId },
    }),
    produceAdmission: async (args) => {
      called++;
      assert.equal(sourceChecked, true);
      captured = args;
      return { ref: ref(own + "result.json") };
    },
  };
  return {
    input,
    dependencies,
    called: () => called,
    captured: () => captured,
  };
}
test("fixed owner admission verifies official source and binds own candidate source without a caller SHA or alternate target", async () => {
  const f = fixture();
  await executeOrgmasterCapacityAdmission({
    input: f.input,
    ...f.dependencies,
  });
  assert.equal(f.called(), 1);
  const actual = f.captured();
  assert.equal(actual.ownerApplicationId, "orgmaster");
  assert.equal(actual.releaseId, f.input.releaseId);
  const ownRow = actual.ownerBindings.find((row) => row.sourceRevision);
  assert.equal(ownRow.sourceRevision, sourceRevision);
  assert.equal(ownRow.root, f.dependencies.root);
  assert.equal(
    ownRow.profilePath.replaceAll("\\", "/"),
    "C:/owner/OrgMaster/config/release/dev040-orgmaster-independent-production-v3.json",
  );
  assert.equal(
    actual.ownerBindings.filter((row) => row.sourceRevision).length,
    1,
  );
});
test("foreign bucket, alternate owner action and caller source overrides fail before publication", async () => {
  for (const mutate of [
    (i) => {
      i.ownerApplicationId = "platform";
    },
    (i) => {
      i.sourceLockRef.uri = i.sourceLockRef.uri.replace(
        "orgmaster-release",
        "platform-release",
      );
    },
    (i) => {
      i.ownerBindings[0].sourceRevision = "f".repeat(40);
    },
    (i) => {
      i.action = "qualify-benchmark";
    },
    (i) => {
      i.pinnedBindings[0].poolMax = 1;
    },
  ]) {
    const f = fixture();
    mutate(f.input);
    await assert.rejects(
      executeOrgmasterCapacityAdmission({ input: f.input, ...f.dependencies }),
      /INPUT_INVALID/,
    );
    assert.equal(f.called(), 0);
  }
});
test("a failed official source check or failed branded producer cannot create a PASS owner receipt", async () => {
  const f = fixture();
  await assert.rejects(
    executeOrgmasterCapacityAdmission({
      input: f.input,
      ...f.dependencies,
      verifySource: async () => {
        throw new Error("source denied");
      },
    }),
    /source denied/,
  );
  assert.equal(f.called(), 0);
  await assert.rejects(
    executeOrgmasterCapacityAdmission({
      input: f.input,
      ...f.dependencies,
      produceAdmission: async () => {
        throw new Error("unverified pool bindings");
      },
    }),
    /unverified pool bindings/,
  );
});
