#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createOwnerTransport } from "./lib/dev012-owner-release-runtime.mjs";
import { produceOwnerCapacityAdmission } from "./lib/dev038-capacity-qualification.mjs";
import { verifyOrgmasterOfficialSource } from "./dev038-orgmaster-maintenance.mjs";
import { splitQualificationUri } from "./lib/dev038-six-baseline.mjs";
import { assertFirstReleaseAdmission, verifyOfficialAdmissionSource } from "./lib/dev038-six-system-capacity-admission.mjs";
import { canonicalize, sha256 } from "./lib/dev012-production-capacity-runner.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = "jenfu-platform-prod-orgmaster-release";
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const exact = (value, keys) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
function ref(value, prefix) {
  if (
    !exact(value, ["uri", "sha256"]) ||
    !value.uri.startsWith(prefix) ||
    value.uri.includes("..") ||
    !/^[a-f0-9]{64}$/u.test(value.sha256 ?? "")
  )
    fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
}
/** This owner wrapper writes only OrgMaster's existing receipt bucket. The
 * shared benchmark is read as an immutable qualified fact; it is never executed
 * here and neither qualification nor this admission authorizes a release. */
export async function executeOrgmasterCapacityAdmission({
  input,
  transport,
  githubToken,
  root = ROOT,
  verifySource = verifyOrgmasterOfficialSource,
  produceAdmission = produceOwnerCapacityAdmission,
  now = () => new Date(),
  readProfile = async (file) => JSON.parse(await fs.readFile(file, "utf8")),
}) {
  if (
    !exact(input, [
      "schemaVersion",
      "releaseId",
      "qualificationRef",
      "sourceLockRef",
      "ownerBindings",
      "pinnedBindings",
    ]) ||
    input.schemaVersion !==
      "jenfu.dev038.orgmaster-capacity-admission-input.v1" ||
    !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(input.releaseId ?? "") ||
    !Array.isArray(input.ownerBindings) ||
    input.ownerBindings.length !== 3 ||
    !Array.isArray(input.pinnedBindings) ||
    input.pinnedBindings.length !== 3
  )
    fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
  ref(input.sourceLockRef, `gs://${BUCKET}/receipts/`);
  ref(
    input.qualificationRef,
    "gs://jenfu-platform-prod-platform-release/receipts/dev-038/capacity-qualified/",
  );
  const source = (
    await transport.readJson(input.sourceLockRef, BUCKET, ["receipts"])
  ).value;
  if (
    source.ownerApplicationId !== "orgmaster" ||
    source.releaseId !== input.releaseId
  )
    fail("DEV038_ORG_CAPACITY_SOURCE_INVALID");
  const verified = await verifySource({ root, source, githubToken });
  const ownerBindings = [];
  for (const row of input.ownerBindings) {
    if (!exact(row, ["profilePath", "baselineIntentRef", "root"]))
      fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
    const profile = await readProfile(row.profilePath);
    if (!["platform", "orgmaster", "ai-pdm"].includes(profile.application?.id))
      fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
    // The owning candidate is classified against this exact official source.
    // Siblings classify their actual RELEASED source, never caller-selected SHAs.
    ownerBindings.push(
      profile.application.id === "orgmaster"
        ? {
            profilePath: path.join(
              root,
              "config/release/dev040-orgmaster-independent-production-v3.json",
            ),
            baselineIntentRef: row.baselineIntentRef,
            root,
            sourceRevision: source.sourceRevision,
          }
        : { ...row },
    );
  }
  for (const row of input.pinnedBindings)
    if (
      !exact(row, ["applicationId", "evidencePath"]) ||
      !["fms", "projed", "grease-trap"].includes(row.applicationId)
    )
      fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
  const split = input.qualificationRef.uri === splitQualificationUri;
  const intent = { ownerApplicationId: "orgmaster", releaseId: input.releaseId, sourceRevision: source.sourceRevision };
  const receipt = { baselineIntentRef: ownerBindings.find(row => row.sourceRevision)?.baselineIntentRef };
  const uri = `gs://${BUCKET}/receipts/releases/${input.releaseId}/six-system-capacity-admission.json`;
  // The operator supplies Platform's reviewed producer as code, never a
  // module path in the input. Check its sole write before sealing and on readback.
  async function putAdmission(target, value, options) {
    if (target !== uri || receipt.capacityAdmissionRef ||
        canonicalize(options) !== canonicalize({bucket: BUCKET, prefix: "receipts"}) ||
        canonicalize(value.servingQualificationRef) !== canonicalize(input.qualificationRef))
      fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
    assertFirstReleaseAdmission({value, intent, receipt, profile: verified.profile, now: now()});
    receipt.capacityAdmissionRef = {uri, sha256: sha256(canonicalize(value)+"\n")};
    return transport.putJson(target, value, options);
  }
  const result = await produceAdmission({
    transport: split ? {...transport, putJson: putAdmission} : transport,
    qualificationRef: input.qualificationRef,
    ownerApplicationId: "orgmaster",
    releaseId: input.releaseId,
    sourceLockRef: input.sourceLockRef,
    ownerBindings,
    pinnedBindings: input.pinnedBindings,
  });
  if (split) {
    if (!receipt.capacityAdmissionRef || canonicalize(result.ref) !== canonicalize(receipt.capacityAdmissionRef))
      fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
    await verifyOfficialAdmissionSource({transport, intent, receipt, profile: verified.profile, now: now()});
  }
  return result;
}
async function main() {
  if (
    process.argv.length !== 4 ||
    process.argv[2] !== "--input" ||
    !process.argv[3].replaceAll("\\", "/").startsWith("output/dev-038/inputs/")
  )
    fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
  const file = await fs.realpath(path.resolve(ROOT, process.argv[3])),
    boundary = await fs.realpath(path.join(ROOT, "output/dev-038/inputs"));
  if (!file.startsWith(boundary + path.sep))
    fail("DEV038_ORG_CAPACITY_INPUT_INVALID");
  const input = JSON.parse(await fs.readFile(file, "utf8"));
  const githubToken =
    process.env.GH_TOKEN ??
    execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const result = await executeOrgmasterCapacityAdmission({
    input,
    githubToken,
    transport: createOwnerTransport({
      token: process.env.GOOGLE_OAUTH_ACCESS_TOKEN ?? "",
    }),
  });
  console.log(
    JSON.stringify({
      status: "PASS",
      ref: result.ref,
      releaseAuthority: false,
    }),
  );
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error.code ?? error.message);
    process.exitCode = 1;
  });
