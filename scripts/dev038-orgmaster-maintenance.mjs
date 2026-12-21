#!/usr/bin/env node
import { verifyOfficialAdmissionSource, verifySixSystemCapacityAdmission } from "./lib/dev038-six-system-capacity-admission.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import {
  createOwnerTransport,
  canonicalize,
  sha256,
  releasePaths,
} from "./lib/dev012-owner-release-runtime.mjs";
import { readGitAuthority } from "./lib/dev012-owner-prerequisite-producer.mjs";
import { createGitSourceIdentity } from "./lib/dev012-owner-stage-executor.mjs";
import {
  verifyOfficialMergedSource,
  latestSuccessfulProductionSourceQc,
} from "./lib/dev012-official-source-review.mjs";
import { assertToolBuildProof } from "./lib/dev040-tool-image-rotation.mjs";
import {readHistoricalToolBuildSource} from "./dev040-tool-image-rotation.mjs";
import {
  captureMaintenanceBaseline,
  buildHoldingPatch,
  buildMaintenanceTrafficPatch,
  assertHoldingRevision,
  assertRetiredRevisions,
  buildRestoreTemplatePatch,
  assertMaintenanceServingBaseline,
  assertRestoredRevision,
} from "./lib/dev038-db-free-maintenance.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = "jenfu-platform-prod-orgmaster-release";
const SERVICE =
  "projects/jenfu-platform-prod/locations/asia-east1/services/orgmaster-prod";
export const orgmasterMaintenanceDescriptor = Object.freeze({
  applicationId: "orgmaster",
  projectId: "jenfu-platform-prod",
  region: "asia-east1",
  serviceName: "orgmaster-prod",
  runtimeServiceAccount:
    "orgmaster-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com",
  poolMax: 6,
  canonicalOrigin: "https://orgmaster-prod-9536592944.asia-east1.run.app",
});
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const hash = (value) => sha256(canonicalize(value));
const short = (value) =>
  String(value ?? "")
    .split("/")
    .at(-1);

export async function verifyOrgmasterOfficialSource({
  root,
  source,
  githubToken,
  fetchImpl = fetch,
}) {
  const profile = JSON.parse(
    await fs.readFile(
      path.join(
        root,
        "config/release/dev040-orgmaster-independent-production-v3.json",
      ),
      "utf8",
    ),
  );
  const git = readGitAuthority(root, profile);
  if (
    source.schemaVersion !== "jenfu.dev012.owner-source-lock.v1" ||
    source.ownerApplicationId !== "orgmaster" ||
    source.status !== "SOURCE_FROZEN" ||
    source.releaseAuthority !== true ||
    source.clean !== true ||
    source.sourceRevision !== git.sourceRevision ||
    source.sourceTree !== git.sourceTree ||
    source.sourceSha256 !==
      sha256(createGitSourceIdentity(root, git.sourceRevision))
  )
    fail("DEV038_MAINTENANCE_SOURCE_INVALID");
  await verifyOfficialMergedSource({
    repository: profile.application.repository,
    branch: profile.application.branch,
    revision: git.sourceRevision,
    sourceTree: git.sourceTree,
    token: githubToken,
    rulesetId: 24077876,
    fetchImpl,
  });
  const checkResponse = await fetchImpl(
    `https://api.github.com/repos/${profile.application.repository}/commits/${git.sourceRevision}/check-runs?per_page=100`,
    {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${githubToken}`,
      },
      signal: AbortSignal.timeout(20000),
    },
  );
  if (
    !checkResponse.ok ||
    !latestSuccessfulProductionSourceQc(
      await checkResponse.json(),
      git.sourceRevision,
    )
  )
    fail("DEV038_MAINTENANCE_SOURCE_QC_REQUIRED");
  return { profile, git };
}

/** Reuse the reviewed immutable tool only through the existing exact Docker
 * COPY/input classifier and historical merged-source + latest QC proof. */
export async function verifyOrgmasterHoldingRunnerBuild({root,profile,sourceRevision,build,imageDigest,transport,githubToken,fetchImpl=fetch,readHistoricalSource=readHistoricalToolBuildSource,verifyBuild=assertToolBuildProof}){
 let buildSourceRevision=sourceRevision,artifactSourceProof=null
 if(build.sourceRevision!==sourceRevision){
  const readGithub=async endpoint=>{
   const response=await fetchImpl(`https://api.github.com/repos/${profile.application.repository}/${endpoint}`,{headers:{accept:'application/vnd.github+json',authorization:`Bearer ${githubToken}`},signal:AbortSignal.timeout(20000)})
   if(!response.ok)fail('DEV038_MAINTENANCE_HISTORICAL_SOURCE_UNAVAILABLE')
   return response.json()
  }
  const association=await readHistoricalSource({root,profile,sourceRevision,providerBuild:build.cloudBuild,readGithub})
  buildSourceRevision=association.sourceRevision;artifactSourceProof=association.sourceProof
 }
 await verifyBuild({root,profile,build,sourceRevision:buildSourceRevision,imageDigest,transport})
 return {buildSourceRevision,artifactSourceProof}
}

export async function verifyOrgmasterHoldingSource({
  root,
  source,
  input,
  transport,
  githubToken,
  fetchImpl = fetch,
}) {
  const { profile, git } = await verifyOrgmasterOfficialSource({
    root,
    source,
    githubToken,
    fetchImpl,
  });
  const build = (
    await transport.readJson(input.runnerProvenanceRef, BUCKET, ["receipts"])
  ).value;
  const runnerSource=await verifyOrgmasterHoldingRunnerBuild({root,profile,build,sourceRevision:git.sourceRevision,imageDigest:input.holdingImageDigest,transport,githubToken,fetchImpl});
  await verifyOfficialAdmissionSource({
    transport, profile, receipt: input,
    intent: { ownerApplicationId: "orgmaster", releaseId: input.releaseId, sourceRevision: git.sourceRevision },
  });
  return {
    status: "OFFICIAL_MERGED_SOURCE_AND_RUNNER_VERIFIED",
    sourceRevision: git.sourceRevision,
    ...runnerSource,
  };
}

export async function executeOrgmasterMaintenance({
  input,
  transport,
  githubToken,
  root = ROOT,
  sleep = delay,
  fetchImpl = fetch,
  verifySource = verifyOrgmasterHoldingSource,
  verifyCapacityAdmission = verifySixSystemCapacityAdmission,
}) {
  const d = orgmasterMaintenanceDescriptor;
  if (
    !["prepare", "hold", "restore"].includes(input?.action) ||
    input.schemaVersion !== "jenfu.dev038.orgmaster-maintenance-input.v1" ||
    !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(input.releaseId ?? "")
  )
    fail("DEV038_MAINTENANCE_INPUT_INVALID");
  const base = `gs://${BUCKET}/receipts/releases/${input.releaseId}`;
  const service = () =>
    transport.request(`https://run.googleapis.com/v2/${SERVICE}`);
  const ready = (value) =>
    value.reconciling !== true &&
    value.terminalCondition?.state === "CONDITION_SUCCEEDED" &&
    String(value.generation) === String(value.observedGeneration);
  async function observation(uri, value) {
    try {
      const existing = await transport.readBytes(uri, {
        prefixes: ["receipts"],
      });
      const previous = JSON.parse(existing.bytes.toString());
      const stable = (row) => {
        const copy = { ...row };
        delete copy.observedAt;
        delete copy.serviceEtag;
        return copy;
      };
      if (
        hash(stable(previous)) !== hash(stable(value)) ||
        !Number.isFinite(Date.parse(previous.observedAt))
      )
        fail("DEV038_MAINTENANCE_OBSERVATION_CONFLICT");
      return existing;
    } catch (error) {
      if (error.code !== "MISSING") throw error;
    }
    return transport.putJson(uri, value, {
      bucket: BUCKET,
      prefix: "receipts",
    });
  }
  async function waitRevision(revision, validateRevision) {
    for (let attempt = 0; attempt < 180; attempt++) {
      const current = await service();
      // A ready, unreferenced revision can be Retired while latestReady still
      // names the serving application. Verify the exact native template first.
      if (ready(current)) {
        let native;
        try {
          native = await transport.request(
            `https://run.googleapis.com/v2/${SERVICE}/revisions/${revision}`,
          );
        } catch (error) {
          if (error.code !== "MISSING") throw error;
        }
        if (native && short(native.name) !== revision)
          fail("DEV038_MAINTENANCE_REVISION_READBACK_MISMATCH");
        const condition = native?.conditions?.find(row => row.type === "Ready");
        if (condition?.state === "CONDITION_FAILED")
          fail("DEV038_MAINTENANCE_PROVIDER_FAILED");
        if (condition?.state === "CONDITION_SUCCEEDED") {
          validateRevision(native);
          return current;
        }
      }
      if (current.terminalCondition?.state === "CONDITION_FAILED")
        fail("DEV038_MAINTENANCE_PROVIDER_FAILED");
      await sleep(2000);
    }
    fail("DEV038_MAINTENANCE_PROVIDER_TIMEOUT");
  }
  async function patch(body, mask) {
    // The exact helper-generated body includes the fresh etag; no IAM, entrypoint,
    // service scaling or other service/resource field is part of this mutation.
    const result = await transport.request(
      `https://run.googleapis.com/v2/${SERVICE}?updateMask=${mask}&allowMissing=false`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!result?.name) fail("DEV038_MAINTENANCE_OPERATION_MISSING");
  }
  async function revisionsV1() {
    const rows = [],
      tokens = new Set();
    let token;
    for (let page = 0; page < 100; page++) {
      const url = new URL(
        "https://asia-east1-run.googleapis.com/apis/serving.knative.dev/v1/namespaces/jenfu-platform-prod/revisions",
      );
      url.searchParams.set(
        "labelSelector",
        "serving.knative.dev/service=orgmaster-prod",
      );
      url.searchParams.set("limit", "100");
      if (token) url.searchParams.set("continue", token);
      const result = await transport.request(url.toString());
      if (!Array.isArray(result.items ?? []))
        fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
      rows.push(...(result.items ?? []));
      token = result.metadata?.continue;
      if (!token) return rows;
      if (tokens.has(token))
        fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
      tokens.add(token);
    }
    fail("DEV038_MAINTENANCE_REVISION_INVENTORY_INVALID");
  }
  if (input.action === "prepare") {
    if (!/^[a-f0-9]{12}$/u.test(input.nonce ?? ""))
      fail("DEV038_MAINTENANCE_NONCE_INVALID");
    const source = (
      await transport.readJson(input.sourceLockRef, BUCKET, ["receipts"])
    ).value;
    await verifySource({
      root,
      source,
      input,
      transport,
      githubToken,
      fetchImpl,
    });
    const previous = (
      await transport.readJson(input.baselineIntentRef, BUCKET, ["receipts"])
    ).value;
    const control = JSON.parse(
      (
        await transport.readBytes(`gs://${BUCKET}/control/active.json`, {
          prefixes: ["control"],
        })
      ).bytes.toString(),
    );
    const { controlSha256, ...core } = control;
    const current = await service();
    if (
      hash(core) !== controlSha256 ||
      control.ownerApplicationId !== "orgmaster" ||
      control.state !== "FINALIZED" ||
      control.result !== "RELEASED" ||
      control.releaseId !== previous.releaseId ||
      control.sourceRevision !== previous.sourceRevision ||
      current.trafficStatuses?.length !== 1 ||
      Number(current.trafficStatuses[0].percent) !== 100 ||
      short(current.trafficStatuses[0].revision) !==
        control.candidateRevision ||
      current.trafficStatuses[0].tag
    )
      fail("DEV038_MAINTENANCE_RELEASED_BASELINE_INVALID");
    const profile = JSON.parse(
      await fs.readFile(
        path.join(
          root,
          "config/release/dev040-orgmaster-independent-production-v3.json",
        ),
        "utf8",
      ),
    );
    const paths = releasePaths(
      profile,
      previous,
      input.baselineIntentRef.sha256,
    );
    const readStage = async (uri, stage) => {
      const value = JSON.parse(
        (
          await transport.readBytes(uri, { prefixes: ["receipts"] })
        ).bytes.toString(),
      );
      const { receiptSha256, ...core } = value;
      if (
        hash(core) !== receiptSha256 ||
        value.ownerApplicationId !== "orgmaster" ||
        value.releaseId !== previous.releaseId ||
        value.sourceRevision !== previous.sourceRevision ||
        value.stage !== stage ||
        value.status !== "PASS"
      )
        fail("DEV038_MAINTENANCE_RELEASED_BASELINE_INVALID");
      return value;
    };
    const [terminal, candidate, runtimeRead, nativeRevision] =
      await Promise.all([
        readStage(paths.terminal, "terminal"),
        readStage(paths.candidate, "candidate"),
        transport.readJson(previous.runtimeConfigRef, BUCKET, ["receipts"]),
        transport.request(
          `https://run.googleapis.com/v2/${SERVICE}/revisions/${control.candidateRevision}`,
        ),
      ]);
    if (
      terminal.facts?.result !== "RELEASED" ||
      terminal.facts.candidateRevision !== control.candidateRevision ||
      candidate.facts?.candidateRevision !== control.candidateRevision ||
      candidate.facts.artifactDigest !== terminal.facts.artifactDigest
    )
      fail("DEV038_MAINTENANCE_RELEASED_BASELINE_INVALID");
    const runtime = runtimeRead.value.runtimeConfig ?? runtimeRead.value;
    if (hash(runtime.template) !== runtime.serviceTemplateSha256)
      fail("DEV038_MAINTENANCE_RELEASED_BASELINE_INVALID");
    const expected = structuredClone(runtime.template);
    const app = expected.containers.find(
      (row) => row.name === profile.runtime.containerName,
    );
    const proxy = expected.containers.find(
      (row) => row.name === profile.runtime.cloudSqlProxyContainer,
    );
    if (
      !app ||
      !proxy ||
      !candidate.facts.cloudSqlProxyResolvedImage ||
      !candidate.facts.tagUri
    )
      fail("DEV038_MAINTENANCE_RELEASED_BASELINE_INVALID");
    app.image = terminal.facts.artifactDigest;
    app.env = (app.env ?? []).filter(
      (row) => row.name !== profile.environment.candidateOriginEnvironmentName,
    );
    app.env.push({
      name: profile.environment.candidateOriginEnvironmentName,
      value: candidate.facts.tagUri,
    });
    assertMaintenanceServingBaseline({
      descriptor: d,
      service: current,
      servingRevision: nativeRevision,
      expectedTemplate: expected,
      resolvedProxyImage: candidate.facts.cloudSqlProxyResolvedImage,
    });
    const baseline = captureMaintenanceBaseline({
      descriptor: d,
      service: current,
      sourceRevision: source.sourceRevision,
      servingRevision: nativeRevision,
    });
    const value = {
      schemaVersion: "jenfu.dev038.db-free-maintenance-receipt.v1",
      ownerApplicationId: "orgmaster",
      releaseId: input.releaseId,
      sourceRevision: source.sourceRevision,
      sourceLockRef: input.sourceLockRef,
      baselineIntentRef: input.baselineIntentRef,
      runnerProvenanceRef: input.runnerProvenanceRef,
      capacityAdmissionRef: input.capacityAdmissionRef,
      holdingRevision: `orgmaster-prod-dev038-hold-${input.nonce}`,
      holdingImageDigest: input.holdingImageDigest,
      serviceUid: current.uid,
      baseline,
      status: "PREPARED",
      releaseAuthority: false,
    };
    await verifyCapacityAdmission({
      intent: {
        ownerApplicationId: "orgmaster",
        releaseId: input.releaseId,
        sourceRevision: source.sourceRevision,
      },
      profile,
      transport,
      receipt: value,
      service: current,
      allowOriginal: true,
    });
    const receipt = { ...value, receiptSha256: hash(value) };
    return transport.putJson(`${base}/db-free-maintenance.json`, receipt, {
      bucket: BUCKET,
      prefix: "receipts",
    });
  }
  const receipt = (
    await transport.readJson(input.maintenanceRef, BUCKET, ["receipts"])
  ).value;
  const { receiptSha256, ...core } = receipt ?? {};
  if (
    hash(core) !== receiptSha256 ||
    receipt.ownerApplicationId !== "orgmaster" ||
    receipt.schemaVersion !== "jenfu.dev038.db-free-maintenance-receipt.v1" ||
    receipt.releaseId !== input.releaseId ||
    receipt.status !== "PREPARED" ||
    receipt.releaseAuthority !== false
  )
    fail("DEV038_MAINTENANCE_RECEIPT_INVALID");
  let current = await service();
  if (current.uid !== receipt.serviceUid)
    fail("DEV038_MAINTENANCE_SERVICE_UID_DRIFT");
  const profile = JSON.parse(
    await fs.readFile(
      path.join(
        root,
        "config/release/dev040-orgmaster-independent-production-v3.json",
      ),
      "utf8",
    ),
  );
  await verifyCapacityAdmission({
    intent: {
      ownerApplicationId: "orgmaster",
      releaseId: receipt.releaseId,
      sourceRevision: receipt.sourceRevision,
    },
    profile,
    transport,
    receipt,
    service: current,
    allowOriginal: true,
    restoring: input.action === "restore",
  });

  if (input.action === "hold") {
    if (short(current.latestCreatedRevision) !== receipt.holdingRevision) {
      await patch(
        buildHoldingPatch({
          descriptor: d,
          baseline: receipt.baseline,
          current,
          image: receipt.holdingImageDigest,
          revision: receipt.holdingRevision,
        }),
        "template",
      );
    }
    current = await waitRevision(receipt.holdingRevision, native =>
      assertHoldingRevision({ descriptor: d, revision: native, image: receipt.holdingImageDigest }),
    );
    const revision = await transport.request(
      `https://run.googleapis.com/v2/${SERVICE}/revisions/${receipt.holdingRevision}`,
    );
    const holding = assertHoldingRevision({
      descriptor: d,
      revision,
      image: receipt.holdingImageDigest,
    });
    current = await service();
    if (
      current.trafficStatuses?.length !== 1 ||
      short(current.trafficStatuses[0].revision) !== receipt.holdingRevision ||
      Number(current.trafficStatuses[0].percent) !== 100 ||
      current.trafficStatuses[0].tag
    )
      await patch(
        buildMaintenanceTrafficPatch({
          descriptor: d,
          current,
          revision: receipt.holdingRevision,
        }),
        "traffic",
      );
    let retired;
    for (let attempt = 0; attempt < 180; attempt++) {
      current = await service();
      const targets = current.trafficStatuses ?? [];
      if (
        ready(current) &&
        targets.length === 1 &&
        short(targets[0].revision) === receipt.holdingRevision &&
        Number(targets[0].percent) === 100 &&
        !targets[0].tag
      ) {
        try {
          retired = assertRetiredRevisions({
            descriptor: d,
            baseline: receipt.baseline,
            revisions: await revisionsV1(),
            holdingProof: holding,
          });
          break;
        } catch (error) {
          if (error.code !== "DEV038_MAINTENANCE_OLD_REVISION_NOT_RETIRED")
            throw error;
        }
      }
      await sleep(2000);
    }
    if (!retired) fail("DEV038_MAINTENANCE_RETIREMENT_TIMEOUT");
    const response = await fetchImpl(d.canonicalOrigin, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (
      response.status !== 503 ||
      response.headers.get("set-cookie") !== null ||
      response.headers.get("retry-after") !== "60" ||
      (await response.text()) !== "系統維護中，請稍後重新整理。\n"
    )
      fail("DEV038_MAINTENANCE_CANONICAL_PROBE_FAILED");
    await probeMaintenance(d.canonicalOrigin, fetchImpl)
    return observation(`${base}/db-free-maintenance-hold.json`, {
      schemaVersion: "jenfu.dev038.db-free-maintenance-observation.v1",
      maintenanceRef: input.maintenanceRef,
      holding,
      retired,
      serviceUid: current.uid,
      serviceEtag: current.etag,
      observedAt: new Date().toISOString(),
      status: "PASS",
      releaseAuthority: false,
    });
  }
  // Provider readback resumes a created restore revision or a completed traffic
  // switch after a lost receipt. Never recreate a revision of uncertain outcome.
  const restore = receipt.holdingRevision.replace("-hold-", "-restore-");
  const liveTargets = current.trafficStatuses ?? [];
  if (
    liveTargets.length !== 1 ||
    ![receipt.holdingRevision, restore].includes(
      short(liveTargets[0].revision),
    ) ||
    liveTargets[0].tag ||
    Number(liveTargets[0].percent) !== 100
  )
    fail("DEV038_MAINTENANCE_RESTORE_REQUIRES_HOLDING");
  const holdingProof = assertHoldingRevision({
    descriptor: d,
    revision: await transport.request(
      `https://run.googleapis.com/v2/${SERVICE}/revisions/${receipt.holdingRevision}`,
    ),
    image: receipt.holdingImageDigest,
  });
  let restoreProof;
  if (short(current.latestCreatedRevision) === restore) {
    current = await waitRevision(restore, native =>
      assertRestoredRevision({ descriptor: d, baseline: receipt.baseline, revision: native }),
    );
    restoreProof = assertRestoredRevision({
      descriptor: d,
      baseline: receipt.baseline,
      revision: await transport.request(
        `https://run.googleapis.com/v2/${SERVICE}/revisions/${restore}`,
      ),
    });
  }
  assertRetiredRevisions({
    descriptor: d,
    baseline: receipt.baseline,
    revisions: await revisionsV1(),
    holdingProof,
    restoreProof,
  });
  if (!restoreProof)
    await patch(
      buildRestoreTemplatePatch({
        descriptor: d,
        baseline: receipt.baseline,
        current,
        revision: restore,
      }),
      "template",
    );
  current = await waitRevision(restore, native =>
      assertRestoredRevision({ descriptor: d, baseline: receipt.baseline, revision: native }),
    );
  assertRestoredRevision({
    descriptor: d,
    baseline: receipt.baseline,
    revision: await transport.request(
      `https://run.googleapis.com/v2/${SERVICE}/revisions/${restore}`,
    ),
  });
  if (short(current.trafficStatuses?.[0]?.revision) !== restore)
    await patch(
      buildMaintenanceTrafficPatch({
        descriptor: d,
        current,
        revision: restore,
      }),
      "traffic",
    );
  for (let attempt = 0; attempt < 180; attempt++) {
    current = await service();
    if (
      ready(current) &&
      current.trafficStatuses?.length === 1 &&
      short(current.trafficStatuses[0].revision) === restore &&
      Number(current.trafficStatuses[0].percent) === 100
    ) {
      return observation(`${base}/db-free-maintenance-restore.json`, {
        schemaVersion: "jenfu.dev038.db-free-maintenance-observation.v1",
        maintenanceRef: input.maintenanceRef,
        restoredRevision: restore,
        originalTemplateSha256: hash(receipt.baseline.service.template),
        serviceUid: current.uid,
        serviceEtag: current.etag,
        observedAt: new Date().toISOString(),
        status: "PASS",
        releaseAuthority: false,
      });
    }
    await sleep(2000);
  }
  fail("DEV038_MAINTENANCE_RESTORE_TIMEOUT");
}
async function main() {
  if (
    process.argv.length !== 4 ||
    process.argv[2] !== "--input" ||
    !process.argv[3].replaceAll("\\", "/").startsWith("output/dev-038/inputs/")
  )
    fail("DEV038_MAINTENANCE_ARGUMENT_INVALID");
  const file = await fs.realpath(path.resolve(ROOT, process.argv[3])),
    boundary = await fs.realpath(path.join(ROOT, "output/dev-038/inputs"));
  if (!file.startsWith(boundary + path.sep))
    fail("DEV038_MAINTENANCE_ARGUMENT_INVALID");
  const input = JSON.parse(await fs.readFile(file, "utf8"));
  const githubToken =
    process.env.GH_TOKEN ??
    execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const result = await executeOrgmasterMaintenance({
    input,
    githubToken,
    transport: createOwnerTransport({
      token: process.env.GOOGLE_OAUTH_ACCESS_TOKEN ?? "",
    }),
  });
  console.log(JSON.stringify({ status: "PASS", ref: result.ref }));
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((error) => {
    console.error(error.code ?? error.message);
    process.exitCode = 1;
  });

export async function probeMaintenance(origin, read = fetch) {
  let legacy
  for (const [path, accept] of [['/api/service-status', 'application/json'], ['/api/auth/me', 'application/json'], ['/', 'text/html']]) {
    const result = await read(new URL(path, origin), { redirect: 'manual', headers: { accept }, signal: AbortSignal.timeout(15000) })
    const body = await result.text()
    const type = result.headers.get('content-type')?.split(';')[0]
    const old = type === 'text/plain' && body === '系統維護中，請稍後重新整理。\n'
    legacy ??= old
    let valid = old
    if (!old && type === accept && path === '/') valid = body.includes('<h1>OrgMaster 維護中</h1>') && body.includes('60 秒')
    if (!old && type === accept && path !== '/') {
      const data = JSON.parse(body)
      const now = Date.now()
      valid = data.code === 'SERVICE_MAINTENANCE' && data.retryAfterSeconds === 60 &&
        (path !== '/api/service-status' || (data.version === 1 && data.scope === 'all' && data.state === 'maintenance' &&
          data.eventId === 'orgmaster-hold' && Date.parse(data.updatedAt) <= now + 2000 && Date.parse(data.updatedAt) < Date.parse(data.expiresAt) && Date.parse(data.expiresAt) > now))
    }
    if (!valid || old !== legacy || result.status !== 503 || result.headers.has('set-cookie') ||
        result.headers.get('cache-control') !== 'no-store' || result.headers.get('retry-after') !== '60')
      fail('DEV038_MAINTENANCE_CANONICAL_PROBE_FAILED')
  }
}
