import { createHash } from "node:crypto";
import {
  assertHoldingRevision,
  assertRetiredRevisions,
} from "./dev038-db-free-maintenance.mjs";
const canonical = (value) =>
  Array.isArray(value)
    ? `[${value.map(canonical).join(",")}]`
    : value && typeof value === "object"
      ? `{${Object.keys(value)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
          .join(",")}}`
      : JSON.stringify(value);
const hash = (value) =>
  createHash("sha256").update(canonical(value)).digest("hex");
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const exact = (value, keys) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const short = (value) =>
  String(value ?? "")
    .split("/")
    .at(-1);
const H64 = /^[a-f0-9]{64}$/u;
export function dbFreeDescriptor(profile) {
  return {
    applicationId: profile.application.id,
    projectId: profile.target.projectId,
    region: profile.target.region,
    serviceName: profile.target.serviceName,
    runtimeServiceAccount: `${profile.application.id === "platform" ? "platform" : "orgmaster"}-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com`,
    poolMax: profile.runtime.poolMax,
    canonicalOrigin: profile.target.canonicalOrigin,
  };
}
export function assertDbFreeMaintenanceBinding(intent, bucket) {
  if (!Object.hasOwn(intent ?? {}, "dbFreeMaintenance")) return null;
  const b = intent.dbFreeMaintenance,
    owner = intent.ownerApplicationId,
    service = owner === "platform" ? "jenfu-platform-prod" : "orgmaster-prod";
  if (
    !["platform", "orgmaster"].includes(owner) ||
    intent.principalOnlyRecovery ||
    bucket !== `jenfu-platform-prod-${owner}-release` ||
    !exact(b, [
      "receiptRef",
      "holdingRevision",
      "holdingImageDigest",
      "serviceUid",
    ]) ||
    !exact(b.receiptRef, ["uri", "sha256"]) ||
    !H64.test(b.receiptRef.sha256 ?? "") ||
    !new RegExp(
      `^gs://${bucket}/receipts/releases/[A-Z0-9][A-Z0-9-]{5,63}/db-free-maintenance\\.json$`,
      "u",
    ).test(b.receiptRef.uri ?? "") ||
    !new RegExp(`^${service}-dev038-hold-[a-f0-9]{12}$`, "u").test(
      b.holdingRevision ?? "",
    ) ||
    !new RegExp(
      `^asia-east1-docker\\.pkg\\.dev/jenfu-platform-prod/${owner}-release/${owner}-migration-runner@sha256:[a-f0-9]{64}$`,
      "u",
    ).test(b.holdingImageDigest ?? "") ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(
      b.serviceUid ?? "",
    ) ||
    b.holdingRevision === intent.previousRevision
  )
    fail("DEV038_MAINTENANCE_BINDING_INVALID");
  return b;
}
/** These appends require capacity and maintenance even when replaying sealed
 * stages. A binding permits baseline preparation but does not assert holding. */
export function assertAppendMaintenanceAuthority(intent,profile,releaseMode){
 if(!['DEV038_GREASE_TRAP_QUALIFICATION_APPEND','DEV057_LOGIN_PERFORMANCE_APPEND'].includes(releaseMode))return
 const binding=assertDbFreeMaintenanceBinding(intent,profile.artifact.releaseBucket)
 if(!binding)fail('DEV038_MAINTENANCE_BINDING_REQUIRED')
 if(releaseMode==='DEV057_LOGIN_PERFORMANCE_APPEND' && (intent.ownerApplicationId!=='orgmaster'
   || binding.receiptRef.uri!==`gs://${profile.artifact.releaseBucket}/receipts/releases/${intent.releaseId}/db-free-maintenance.json`
   || intent.sourceLockRef?.uri!==`gs://${profile.artifact.releaseBucket}/receipts/releases/${intent.releaseId}/source-lock.json`
   || !H64.test(intent.sourceLockRef.sha256??'')))fail('DEV038_MAINTENANCE_BINDING_INVALID')
}
export const ownerServingBaseline = (intent) =>
  intent.dbFreeMaintenance?.holdingRevision ?? intent.previousRevision;
export function assertDbFreeMaintenanceReceipt({ intent, profile, receipt }) {
  const b = assertDbFreeMaintenanceBinding(
    intent,
    profile.artifact.releaseBucket,
  );
  if (!b) fail("DEV038_MAINTENANCE_BINDING_REQUIRED");
  const { receiptSha256, ...core } = receipt ?? {};
  const d = dbFreeDescriptor(profile);
  const ref = (value) =>
    exact(value, ["uri", "sha256"]) &&
    value.uri.startsWith(`gs://${profile.artifact.releaseBucket}/receipts/`) &&
    !value.uri.includes("..") &&
    H64.test(value.sha256 ?? "");
  if (
    !exact(receipt, [
      "schemaVersion",
      "ownerApplicationId",
      "releaseId",
      "sourceRevision",
      "sourceLockRef",
      "baselineIntentRef",
      "runnerProvenanceRef",
      "capacityAdmissionRef",
      "holdingRevision",
      "holdingImageDigest",
      "serviceUid",
      "baseline",
      "status",
      "releaseAuthority",
      "receiptSha256",
    ]) ||
    hash(core) !== receiptSha256 ||
    receipt.schemaVersion !== "jenfu.dev038.db-free-maintenance-receipt.v1" ||
    receipt.ownerApplicationId !== intent.ownerApplicationId ||
    receipt.sourceRevision !== intent.sourceRevision ||
    receipt.releaseId !== intent.releaseId ||
    canonical(receipt.baselineIntentRef) !==
      canonical(intent.baselineIntentRef) ||
    receipt.status !== "PREPARED" ||
    receipt.releaseAuthority !== false ||
    !ref(receipt.sourceLockRef) ||
    !ref(receipt.runnerProvenanceRef) ||
    !ref(receipt.capacityAdmissionRef) ||
    receipt.holdingRevision !== b.holdingRevision ||
    receipt.holdingImageDigest !== b.holdingImageDigest ||
    receipt.serviceUid !== b.serviceUid ||
    receipt.baseline?.service?.uid !== b.serviceUid ||
    receipt.baseline?.sourceRevision !== intent.sourceRevision ||
    canonical(receipt.baseline?.descriptor) !== canonical(d) ||
    !receipt.baseline?.originalRevisions?.includes(intent.previousRevision)
  )
    fail("DEV038_MAINTENANCE_RECEIPT_INVALID");
  const { baselineSha256, ...baseline } = receipt.baseline;
  if (hash(baseline) !== baselineSha256)
    fail("DEV038_MAINTENANCE_BASELINE_HASH_INVALID");
  return receipt;
}
export async function listOwnerRevisions({ profile, transport }) {
  const rows = [],
    tokens = new Set();
  let token;
  for (let page = 0; page < 100; page++) {
    const url = new URL(
      `https://${profile.target.region}-run.googleapis.com/apis/serving.knative.dev/v1/namespaces/${profile.target.projectId}/revisions`,
    );
    url.searchParams.set(
      "labelSelector",
      `serving.knative.dev/service=${profile.target.serviceName}`,
    );
    url.searchParams.set("limit", "100");
    if (token) url.searchParams.set("continue", token);
    const result = await transport.request(url.toString());
    if (!Array.isArray(result.items ?? []))
      fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
    rows.push(...(result.items ?? []));
    token = result.metadata?.continue;
    if (!token) {
      if (new Set(rows.map((row) => row.metadata?.name)).size !== rows.length)
        fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
      return rows;
    }
    if (tokens.has(token))
      fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
    tokens.add(token);
  }
  fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
}
/** A PREPARED receipt authorizes no runtime transition by itself. Every protected
 * stage checks the native service and the complete revision inventory afresh. */
export async function verifyDbFreeMaintenance({
  intent,
  profile,
  transport,
  service,
  allowOriginal = false,
  requireSourceLock = false,
  candidate = null,
  verifyCapacityAdmission,
}) {
  const b = assertDbFreeMaintenanceBinding(
    intent,
    profile.artifact.releaseBucket,
  );
  if (!b) return null;
  const receipt = assertDbFreeMaintenanceReceipt({
    intent,
    profile,
    receipt: (
      await transport.readJson(b.receiptRef, profile.artifact.releaseBucket, [
        "receipts",
      ])
    ).value,
  });
  if (requireSourceLock && canonical(receipt.sourceLockRef) !== canonical(intent.sourceLockRef))
    fail("DEV038_MAINTENANCE_SOURCE_MISMATCH");
  if (
    service.name !==
      `projects/${profile.target.projectId}/locations/${profile.target.region}/services/${profile.target.serviceName}` ||
    service.reconciling === true ||
    service.terminalCondition?.state !== "CONDITION_SUCCEEDED" ||
    service.generation == null ||
    String(service.generation) !== String(service.observedGeneration)
  )
    fail("DEV038_MAINTENANCE_SERVICE_NOT_SETTLED");
  if (service.uid !== b.serviceUid)
    fail("DEV038_MAINTENANCE_SERVICE_UID_DRIFT");
  const active = transport.effectiveRevision(service);
  if (allowOriginal && active === intent.previousRevision) {
    if (
      canonical(service.template) !==
      canonical(receipt.baseline.service.template)
    )
      fail("DEV038_MAINTENANCE_BASELINE_DRIFT");
    if (typeof verifyCapacityAdmission !== "function")
      fail("DEV038_CAPACITY_ADMISSION_VERIFIER_REQUIRED");
    const capacity = await verifyCapacityAdmission({
      intent,
      profile,
      transport,
      receipt,
      service,
      revisions: await listOwnerRevisions({ profile, transport }),
      candidate: null,
      allowOriginal: true,
    });
    return {
      capacity,
      status: "PREPARED_NOT_APPLIED",
      holdingRevision: b.holdingRevision,
      receiptRef: b.receiptRef,
    };
  }
  if (active !== b.holdingRevision)
    fail("DEV038_MAINTENANCE_HOLDING_NOT_ACTIVE");
  const d = dbFreeDescriptor(profile),
    revision = await transport.getRevision(profile, b.holdingRevision);
  const holdingProof = assertHoldingRevision({
    descriptor: d,
    revision,
    image: b.holdingImageDigest,
  });
  const targets = service.trafficStatuses ?? [],
    holding = targets.filter(
      (row) =>
        short(row.revision) === b.holdingRevision &&
        !row.tag &&
        Number(row.percent) === 100,
    );
  if (
    holding.length !== 1 ||
    targets.some(
      (row) =>
        !holding.includes(row) &&
        !(
          candidate &&
          short(row.revision) === candidate.candidateRevision &&
          row.tag === candidate.tag &&
          Number(row.percent ?? 0) === 0
        ),
    )
  )
    fail("DEV038_MAINTENANCE_TRAFFIC_DRIFT");
  const project = (rows) =>
    (rows ?? [])
      .map((row) => ({
        revision: short(row.revision),
        tag: row.tag ?? null,
        percent: Number(row.percent ?? 0),
      }))
      .sort((a, b) => canonical(a).localeCompare(canonical(b)));
  if (canonical(project(service.traffic)) !== canonical(project(targets)))
    fail("DEV038_MAINTENANCE_TRAFFIC_DRIFT");
  const revisions = await listOwnerRevisions({ profile, transport });
  // Exempt only the exact freshly verified holding and this sealed zero-traffic
  // candidate. A similarly named unknown holding revision is never DB-free proof.
  if (!revisions.some((row) => row.metadata?.name === b.holdingRevision))
    fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
  const retired = revisions.filter(
    (row) => row.metadata?.name !== candidate?.candidateRevision,
  );
  assertRetiredRevisions({
    descriptor: d,
    baseline: receipt.baseline,
    revisions: retired,
    holdingProof,
  });
  if (typeof verifyCapacityAdmission !== "function")
    fail("DEV038_CAPACITY_ADMISSION_VERIFIER_REQUIRED");
  const capacity = await verifyCapacityAdmission({
    intent,
    profile,
    transport,
    receipt,
    service,
    revisions,
    candidate,
  });
  return {
    status: "DB_FREE_HOLDING_VERIFIED",
    holdingRevision: b.holdingRevision,
    receiptRef: b.receiptRef,
    capacity,
  };
}
