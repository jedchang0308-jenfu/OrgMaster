import assert from "node:assert/strict";
import test from "node:test";
import {
  executeOrgmasterMaintenance,
  verifyOrgmasterHoldingRunnerBuild,
  orgmasterMaintenanceDescriptor as descriptor,
} from "./dev038-orgmaster-maintenance.mjs";
import {
  captureMaintenanceBaseline,
  buildHoldingTemplate,
} from "./lib/dev038-db-free-maintenance.mjs";
import { canonicalize, sha256 } from "./lib/dev012-owner-release-runtime.mjs";
const hash = (value) => sha256(canonicalize(value));
const releaseId = "ORGMASTER-DEV038-MAINTENANCE-TEST";
const name =
  "projects/jenfu-platform-prod/locations/asia-east1/services/orgmaster-prod";
const old = "orgmaster-prod-old",
  hold = "orgmaster-prod-dev038-hold-abcdef123456";
const image = `asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-migration-runner@sha256:${"a".repeat(64)}`;
const original = {
  name,
  uid: "own-service",
  etag: "before",
  generation: "1",
  observedGeneration: "1",
  terminalCondition: { state: "CONDITION_SUCCEEDED" },
  template: {
    revision: old,
    serviceAccount: descriptor.runtimeServiceAccount,
    scaling: { maxInstanceCount: 1 },
    containers: [{ image: "original" }],
  },
  traffic: [
    {
      type: "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION",
      revision: old,
      percent: 100,
    },
  ],
  trafficStatuses: [{ revision: old, percent: 100 }],
};
function fixture({
  activeOld = false,
  wrongUid = false,
  canonicalFailure = false,
  restoreCreated = false,
  restored = false,
  failReceiptOnce = false,
  unreferencedHolding = false,
  unreferencedRestore = false,
  invalidHolding = false,
} = {}) {
  const baseline = captureMaintenanceBaseline({
    descriptor,
    service: original,
    sourceRevision: "b".repeat(40),
  });
  const core = {
    schemaVersion: "jenfu.dev038.db-free-maintenance-receipt.v1",
    ownerApplicationId: "orgmaster",
    releaseId,
    sourceRevision: "b".repeat(40),
    holdingRevision: hold,
    holdingImageDigest: image,
    serviceUid: original.uid,
    baseline,
    status: "PREPARED",
    releaseAuthority: false,
  };
  const receipt = { ...core, receiptSha256: hash(core) },
    patches = [],
    outputs = [];
  const template = buildHoldingTemplate({ descriptor, image, revision: hold });
  let current = {
    ...original,
    uid: wrongUid ? "replacement" : original.uid,
    etag: "held-fresh-etag",
    template,
    latestReadyRevision: `${name}/revisions/${hold}`,
    latestCreatedRevision: `${name}/revisions/${hold}`,
    traffic: [
      {
        type: "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION",
        revision: hold,
        percent: 100,
      },
    ],
    trafficStatuses: [{ revision: hold, percent: 100 }],
  };
  if (unreferencedHolding) current = { ...current, latestReadyRevision: `${name}/revisions/${old}`, traffic: original.traffic, trafficStatuses: original.trafficStatuses };
  const restore = hold.replace("-hold-", "-restore-");
  if (restoreCreated || restored)
    current = {
      ...current,
      template: { ...original.template, revision: restore },
      latestReadyRevision: `${name}/revisions/${restore}`,
      latestCreatedRevision: `${name}/revisions/${restore}`,
    };
  if (unreferencedRestore) current.latestReadyRevision = `${name}/revisions/${hold}`;
  if (restored) current.trafficStatuses = [{ revision: restore, percent: 100 }];
  const transport = {
    async readJson() {
      return { value: receipt };
    },
    async readBytes() {
      throw Object.assign(new Error("missing"), { code: "MISSING" });
    },
    async request(url, options) {
      if (options?.method === "PATCH") {
        const body = JSON.parse(options.body);
        assert.equal(body.etag, current.etag);
        assert.equal(body.name, name);
        assert.match(url, /updateMask=(template|traffic)&allowMissing=false$/);
        patches.push({ url, body });
        if (body.template)
          current = {
            ...current,
            template: body.template,
            latestCreatedRevision: `${name}/revisions/${body.template.revision}`,
            latestReadyRevision: `${name}/revisions/${body.template.revision}`,
          };
        if (body.traffic)
          current = {
            ...current,
            traffic: body.traffic,
            trafficStatuses: body.traffic,
          };
        current = { ...current, etag: `next-${patches.length}` };
        return { name: "own-operation" };
      }
      if (url.includes("/revisions/")) {
        const restored = url.endsWith(`/revisions/${restore}`);
        return {
          ...(restored
            ? { ...original.template, revision: restore }
            : template),
          name: `${name}/revisions/${restored ? restore : hold}`,
          conditions: [{ type: "Ready", state: "CONDITION_SUCCEEDED" }],
          ...(!restored && invalidHolding ? { containers: [{ ...template.containers[0], image: "unreviewed" }] } : {}),
        };
      }
      if (url.includes("serving.knative.dev"))
        return {
          items: [
            {
              metadata: { name: old },
              status: {
                conditions: [
                  {
                    type: "Active",
                    status: activeOld ? "True" : "False",
                    reason: activeOld ? "Serving" : "Retired",
                  },
                ],
              },
            },
          ],
        };
      assert.equal(url, `https://run.googleapis.com/v2/${name}`);
      return structuredClone(current);
    },
    async putJson(uri, value) {
      if (failReceiptOnce) {
        failReceiptOnce = false;
        throw new Error("synthetic receipt failure");
      }
      outputs.push({ uri, value });
      return { ref: { uri, sha256: hash(value) } };
    },
  };
  return {
    verifyCapacityAdmission: async () => ({ status: "PASS" }),
    transport,
    patches,
    outputs,
    fetchImpl: async () =>
      new Response(
        canonicalFailure ? "unexpected" : "系統維護中，請稍後重新整理。\n",
        { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } },
      ),
  };
}
const input = (action) => ({
  schemaVersion: "jenfu.dev038.orgmaster-maintenance-input.v1",
  action,
  releaseId,
  maintenanceRef: {
    uri: "gs://jenfu-platform-prod-orgmaster-release/receipts/test.json",
    sha256: "c".repeat(64),
  },
});
test("holding retry reads current revision, changes only traffic and publishes only after retirement+canonical proof", async () => {
  const f = fixture();
  await executeOrgmasterMaintenance({
    input: input("hold"),
    ...f,
    sleep: async () => {},
  });
  assert.equal(f.patches.length, 0);
  assert.equal(f.outputs[0].value.retired.status, "PASS");
});
test("restore resumes created revision, completed switch and lost receipt without duplicate mutations", async () => {
  for (const [options, expected] of [
    [{ restoreCreated: true }, 1],
    [{ restored: true }, 0],
  ]) {
    const f = fixture(options);
    await executeOrgmasterMaintenance({
      input: input("restore"),
      ...f,
      sleep: async () => {},
    });
    assert.equal(f.patches.length, expected);
    assert.equal(f.outputs[0].value.status, "PASS");
  }
  const f = fixture({ failReceiptOnce: true });
  await assert.rejects(
    executeOrgmasterMaintenance({
      input: input("restore"),
      ...f,
      sleep: async () => {},
    }),
    /receipt failure/,
  );
  assert.equal(f.patches.length, 2);
  await executeOrgmasterMaintenance({
    input: input("restore"),
    ...f,
    sleep: async () => {},
  });
  assert.equal(f.patches.length, 2);
  assert.equal(f.outputs[0].value.status, "PASS");
});
test("unknown service replacement or remaining old DB revision cannot publish holding success", async () => {
  for (const options of [
    { wrongUid: true },
    { activeOld: true },
    { canonicalFailure: true },
  ]) {
    const f = fixture(options);
    await assert.rejects(
      executeOrgmasterMaintenance({
        input: input("hold"),
        ...f,
        sleep: async () => {},
      }),
      /UID_DRIFT|RETIREMENT_TIMEOUT|PROBE_FAILED/,
    );
    assert.equal(f.outputs.length, 0);
  }
});
test("restore rebuilds original template before switching and uses a fresh etag for both changes", async () => {
  const f = fixture();
  await executeOrgmasterMaintenance({
    input: input("restore"),
    ...f,
    sleep: async () => {},
  });
  assert.equal(f.patches.length, 2);
  assert.deepEqual(f.patches[0].body.template, {
    ...original.template,
    revision: hold.replace("-hold-", "-restore-"),
  });
  assert.equal(f.patches[1].body.etag, "next-1");
  assert.equal(f.outputs[0].value.status, "PASS");
});

test('holding reuses an older official runner only after exact source association and full original build proof',async()=>{
 const current='a'.repeat(40),previous='b'.repeat(40),build={sourceRevision:previous,cloudBuild:{id:'original'}},profile={application:{repository:'owner/repo'}}
 let associated=0,verified=0
 const common={root:'fixture',profile,sourceRevision:current,build,imageDigest:image,transport:{},githubToken:'in-memory-fixture',readHistoricalSource:async args=>{associated++;assert.equal(args.sourceRevision,current);assert.equal(args.providerBuild,build.cloudBuild);return {sourceRevision:previous,sourceProof:{status:'HISTORICAL_MERGED_SOURCE_VERIFIED'}}},verifyBuild:async args=>{verified++;assert.equal(args.sourceRevision,previous);assert.equal(args.imageDigest,image);assert.equal(args.build,build)}}
 const result=await verifyOrgmasterHoldingRunnerBuild(common);assert.equal(result.buildSourceRevision,previous);assert.equal(associated,1);assert.equal(verified,1)
 await assert.rejects(verifyOrgmasterHoldingRunnerBuild({...common,readHistoricalSource:async()=>{throw new Error('TOOL_ARTIFACT_SOURCE_INVALID')}}),/ARTIFACT_SOURCE_INVALID/)
 assert.equal(verified,1)
})
test('same-source holding keeps the original full build proof and does not invent a historical association',async()=>{
 const current='a'.repeat(40);let verified=0
 const result=await verifyOrgmasterHoldingRunnerBuild({root:'fixture',profile:{},sourceRevision:current,build:{sourceRevision:current},imageDigest:image,transport:{},readHistoricalSource:async()=>assert.fail('same source requires no association'),verifyBuild:async args=>{verified++;assert.equal(args.sourceRevision,current)}})
 assert.equal(verified,1);assert.equal(result.artifactSourceProof,null)
})


test('ready unreferenced holding switches after exact native verification despite latestReady naming the original app',async()=>{
 const f=fixture({unreferencedHolding:true});await executeOrgmasterMaintenance({input:input('hold'),...f,sleep:async()=>{}});
 assert.equal(f.patches.length,1);assert.match(f.patches[0].url,/updateMask=traffic/);assert.equal(f.patches[0].body.etag,'held-fresh-etag');assert.equal(f.patches[0].body.traffic[0].revision,hold);assert.equal(f.outputs[0].value.retired.status,'PASS');
});
test('unreferenced holding with an unreviewed native image cannot change traffic or seal success',async()=>{
 const f=fixture({unreferencedHolding:true,invalidHolding:true});await assert.rejects(executeOrgmasterMaintenance({input:input('hold'),...f,sleep:async()=>{}}),/HOLDING_NOT_DB_FREE/);assert.equal(f.patches.length,0);assert.equal(f.outputs.length,0);
});
test('a ready unreferenced restore uses its verified original template before changing traffic',async()=>{
 const f=fixture({restoreCreated:true,unreferencedRestore:true});await executeOrgmasterMaintenance({input:input('restore'),...f,sleep:async()=>{}});assert.equal(f.patches.length,1);assert.match(f.patches[0].url,/updateMask=traffic/);assert.equal(f.patches[0].body.traffic[0].revision,hold.replace('-hold-','-restore-'));assert.equal(f.outputs[0].value.status,'PASS');
});

test('OrgMaster actual holding service accepts navigation and API probes and rejects false maintenance', async () => {
  const { probeMaintenance } = await import('./dev038-orgmaster-maintenance.mjs')
  const { createHoldingServer } = await import('./dev038-platform-holding-server.mjs')
  const server = createHoldingServer('orgmaster')
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  try {
    await probeMaintenance(origin)
    const page = await fetch(origin + '/', {headers:{accept:'text/html'}})
    const script = (await page.text()).split('<script>')[1].split('</script>')[0]
    const { createHash: hashScript } = await import('node:crypto')
    assert.ok(page.headers.get('content-security-policy').includes('sha256-' + hashScript('sha256').update(script).digest('base64')))
    const vm = await import('node:vm')
    const now = Date.now()
    for (const offline of [true,false]) {
      const handlers = {}, button = {}, status = {}, redirects = [], navigation = {onLine:true}
      const on = (event, handler) => { handlers[event] = handler }
      const doc = {hidden:false,querySelector:sel=>sel==='button'?button:status,addEventListener:on}
      const stale = Promise.withResolvers()
      let calls = 0
      const ready = () => Response.json({version:1,eventId:'qa',state:'ready',scope:'all',updatedAt:new Date(now),expiresAt:new Date(now+90000)})
      vm.runInNewContext(script,{document:doc,window:{addEventListener:on},navigator:navigation,AbortSignal,AbortController,
        Date:{now:()=>now,parse:Date.parse},location:{pathname:'/',replace:target=>redirects.push(target)},
        clearTimeout(){},setTimeout(){},fetch:async()=>++calls===1?stale.promise:calls===2?new Response(null,{status:404}):ready()})
      const pending = button.onclick()
      if (offline) {
        navigation.onLine = false
        handlers.offline?.()
        assert.match(status.textContent,/離線/)
        navigation.onLine = true
        await handlers.online?.()
      } else {
        doc.hidden = true
        handlers.visibilitychange()
        doc.hidden = false
        await handlers.visibilitychange()
      }
      stale.resolve(ready())
      await pending
      assert.deepEqual(redirects,[])
      assert.equal(calls,2)
      await button.onclick()
      assert.deepEqual(redirects,['/'])
      await button.onclick()
      assert.deepEqual(redirects,['/'])
    }
    for (const [offset,expiry,accepted] of [[40,90000,true],[2000,90000,true],[2001,90000,false],[40,40,false],[40,39,false],[-1,0,false]]) {
      const destinations = [], button = {}
      const data = {version:1,eventId:'qa',state:'ready',scope:'all',updatedAt:new Date(now+offset),expiresAt:new Date(now+expiry)}
      vm.runInNewContext(script, {Date:{now:()=>now,parse:Date.parse},AbortSignal,AbortController,window:{addEventListener(){}},navigator:{onLine:true},
        document:{querySelector:sel=>sel==='button'?button:{},addEventListener(){}},
        location:{pathname:'/login',replace:target=>destinations.push(target)},
        clearTimeout(){},setTimeout(){},fetch:async()=>Response.json(data)})
      await button.onclick()
      assert.deepEqual(destinations,accepted?['/login']:[])
    }
    await assert.rejects(probeMaintenance(origin, async () => Response.json({ code: 'OTHER' },
      { status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '60' } })), /CANONICAL_PROBE_FAILED/)
  } finally { await new Promise(resolve => server.close(resolve)) }
})

test('release notice owner validates before writing and refuses stale generations', async () => {
  const { changeNotice } = await import('./lib/release-notice-owner.mjs');
  const release = 'a'.repeat(64);
  const schedule = { action:'schedule', generation:0, eventId:'9aec7363-62c8-4b04-bca8-bcf31a2436e0',
    scope:'writes', startsAt:'2030-01-01T03:00:00Z', expiresAt:'2030-01-01T03:10:00Z' };
  let calls = 0;
  const client = { async query(sql, args) {
    calls++;
    assert.match(sql,/generation = \$4/);
    assert.equal(args[1],release);
    return { rowCount:0 };
  } };
  for (const invalid of [{scope:'other'},{generation:-1},{action:'replace'},{eventId:release},{startsAt:'2030-02-30T03:00:00Z'}]) {
    await assert.rejects(changeNotice(client,release,{...schedule,...invalid}),/INPUT_INVALID/);
  }
  assert.equal(calls,0);
  await assert.rejects(changeNotice(client,release,schedule),/NOTICE_CONFLICT/);
  assert.equal(calls,1);
});
