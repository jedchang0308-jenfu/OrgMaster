# DEV-013 OrgMaster consumer capsule

- Owner: OrgMaster
- Source task: `Jenfu-Platform / DEV-013 / 013-S2`（SSO consumer）；managed staging successor: `013-S4-L3-ORGMASTER-ENV`
- Native tracking: `OrgMaster / DEV-048`（managed staging owner package；一併索引既有 consumer 前置實作，不追溯改寫原任務編號）
- Contract lock: `contracts/jenfu-sso-handoff/v1/contract-lock.json`
- Status: `L3 managed staging complete / production owner profile guard off / L4 exact authorization gated`

## 來源、任務索引與歷史補正（2026-09-17）

- 本文件位於 **OrgMaster repository** 的 `ai-doc/specs/DEV-013-orgmaster-sso-consumer.md`；「DEV-013 OrgMaster consumer」是跨專案 consumer capsule 名稱，不是 OrgMaster 本地 DEV-013，也不是另外建立的 Codex 執行緒。保留檔名以維持既有引用。
- 初始實作由 Jenfu-Platform 的 Codex 執行緒「修復跨系統單一登入」（thread ID: `01a0a8b2-1d1d-7243-baee-0567f90cbcdc`）執行；工具事件 `exec-ebbebecf-9707-4c20-b0d2-1d6bc5337711` 在 OrgMaster 執行 `git switch -c codex/dev-013-orgmaster` 及提交。初始 commit: `2c1a8dc50a21882e7fda9fab149f6a311ee7ef5b`（`feat(dev-013): add OrgMaster SSO consumer`）。Git author／committer 署名不能用來判定是人類操作。
- Branch reflog 的建立事件時間為 **2026-09-16 23:28:46 +08:00**；先前回覆的 22:13:54 是起點 commit 的時間，不是 branch 建立時間。原始 branch 與 commit 均保留，不以補正文件改寫歷史。
- 原 capsule 的 `Native task: DEV-013-S2` 為錯誤標示。OrgMaster 本地 DEV-013 是既有「樹狀圖節點寬度縮至 60%」UI 任務，維持原狀；目前 managed staging owner package 由 [dev_task 的 DEV-048](../dev_task.md#dev-048dev-013-013-s4-l3-orgmaster-env-managed-staging-owner-package) 追蹤，本段只補齊它的 consumer 前置實作來源，不新增或回填另一個歷史 DEV。
- 授權紀錄與技術必要性分開判斷：不能以「跨應用整合需要」或後續 owner 工作授權，直接認定先前跨專案操作已獲授權；本段也不把未核對到的原始授權補寫為已核准。本次人類「執行修改」授權限於已討論的文件補正與全域防再發設定，不授權新的 consumer 開發、branch 操作或 release。
- 本次文件補正依全域跨專案授權規則執行；後續跨專案開發須先取得人類明確指定目標與動作範圍的授權，讀取目標 AGENTS 並重新確認 Git 狀態。任務來源／本地 ID／文件地圖須同步，不能只留在來源專案的對話內。

## Boundary

OrgMaster consumes Platform `jenfu.sso-handoff.v1` for the fixed `orgmaster` audience. It keeps the OrgMaster host-only session cookie, local account and permission checks, central auth epoch read, and local logout authority. It does not read Portal cookies, accept Firebase bearer tokens from another host, create shared session keys, or modify Platform or AI-PDM schemas.

## Implemented surface

<a id="dev015-sso-error-return"></a>

### Platform DEV-015 單次操作登入：拒絕／取消返回（2026-11-25，source candidate）

`/api/auth/jenfu-sso/callback` 相容兩種互斥格式：`code,state,iss`，或僅 `error,state,iss`；後者只接受 `access_denied`／`temporarily_unavailable`。必須先驗證唯一交易 cookie 的簽章、原 state、issuer 與 15 分鐘期限，才清除交易 cookie 並返回 `/login`，保留原交易的 `returnTo`。錯 state、無／重複 cookie、過期、混合 code/error、重複或額外 query 均拒絕，不承認取消、不重啟 broker、不建立／撤銷本地 session。

登入頁分別顯示「登入未完成或目前沒有權限」與暫時不可用，保留目的頁供重試；「改用其他 Google 帳號」走既有 `reauth=1 → prompt=login`。未變更身份映射、權限或 SSO 成功 handoff 版本。驗證：`orgmasterSsoHandoff.test.ts`、`AuthGate.test.tsx` 共 63/63，TypeScript 通過；原 sandbox localhost EACCES 後於允許 localhost 的 host 重跑同範圍通過。尚未跨 owner 整鏈、真實 Google 或正式發布。

原生隔離旅程發現登入入口仍顯示 Platform 名稱；已改為「登入 OrgMaster」與「使用 Google 登入」，保持原 returnTo／SSO 路由。AuthGate 13/13 與 TypeScript 通過；首輪舊測試仍期待舊 CTA 文案而失敗，已同步新產品文案重驗，未更改行為斷言。真實 Google 首輪與 ADC 阻塞由 Platform 主控統一記錄，這些 focused 結果不代表整鏈已通過。

真實隔離旅程追加差額：consumer 取 service token 時會優先讀 `CLOUDSDK_CONFIG`，native launcher 必須與 explicit `GOOGLE_APPLICATION_CREDENTIALS` 綁到同一份 task ADC，且依原 suite 覆寫成各 owner 既有 impersonation。Directory config 僅於既有 DEV058 development/test 非 Cloud lane、Firebase/DWD/ADC quota project 均為 nonprod、實際檔案為 `authorized_user` ADC 且無 service-account key 欄位時允許 explicit ADC；production、Cloud runtime、service-account/private-key、錯 project 保持拒絕。已驗原交易的 callback 遇 5xx 依賴失敗時回本地 `/login` 短原因並保存 returnTo；無效 state／cookie、過期及身份衝突不因此放寬，不建立 session 或自動循環。Directory／SSO HTTP／AuthGate／permission recovery focused 90/90、TypeScript PASS；主控保留此前 native callback JSON 首敗與 ADC 首敗，未改寫成通過。

Windows `process.env` 大小寫不敏感，故同一 canonical ADC 透過小寫別名讀回時視為同一路徑，仍驗上述實際檔案及非正式條件；不同別名路徑仍拒絕。新增兩個等值／衝突斷言，90/90 與 TypeScript 重驗通過。隔離 task ADC 的 bounded OrgMaster serviceidentity probe 只保存 Google 公鑰驗證的 audience／subject／email／email_verified 全部等值布林，不保存 token；實際 managed mode 讀回 true。

原生隔離行政 lifecycle 接線追加：沿 Platform 既有 local administration generator 產生 v2 sidecar 與 candidate manifest，精確綁定兩個 owner roots、Platform／OrgMaster／FMS origins、原 authenticated profile／SQL profile hash、實際 PostgreSQL postmaster PID／startToken／data directory／port 與 task authorized-user ADC hash。OrgMaster 從 opaque runtime 取得 lifecycle、撤 session relay 與 FMS handoff 目標；HTTP／query／Host 不提供 target override。v1 固定 1000／1010／1030 相容；production、Cloud runtime、private-key、錯 Google caller、檔案／PG tuple 漂移與非 loopback origins 仍拒絕，原 session fence、近期核身、SQL workload、CAS、receipt 不變。focused runtime／lifecycle／composition／AuthApi 96/96、共用撤 session transport 的 FMS 相容 2/2、TypeScript PASS。這只完成接線與唯讀 executor／queue／真 Google workload caller 前置，不代表已指派或發布 FMS 測試權限，也不宣稱跨 owner 完整驗收。

此任務 worktree 保留於 `C:/VIBE CODING/Jenfu-Platform/.local/dev015-consumers/OrgMaster` 供 Platform 主控整鏈驗收；主控完成或不再需要此候選後檢查保存與清理，不發布正式環境。

2026-11-25 來源同步追加：原候選 `254702365f1b8437c246ad29916bd18d64b24795` 基於 `3683cac1c2705d0c01a344f30ea81b6ec5308c21`；fetch 後將 `origin/master@de4009cb3ec85bdfc276fcf93a9984cb05dec498` merge 進同一功能分支，merge commit 為 `c78adb4be6944e490634f03908bc2f5f2fb07187`，沒有 rebase／force push。唯一衝突是 `dev_task.md` 頂部的獨立新增索引，兩邊條目均保留；原失敗與 63/63 證據不改寫。上游增加使用者清單服務的 auth runtime／Vite composition，因此在該 merge source 補驗 SSO HTTP 與 AuthApi **71/71 PASS**、TypeScript PASS；SSO handler、AuthGate、兩者原測試與 dependency lock 均與原候選相同，原 13 個 AuthGate 案例沿用。此後只追加本來源與證據說明，不改 executable inputs；未重跑全套、執行 migration、啟用中央 redirect opt-in、修改 provider 或發布。

- `server/orgmasterSsoHandoff.ts`: signed transaction cookie, exact callback／state／PKCE validation, attached service identity exchange, stale principal／epoch guard, account conflict handling, and local session creation.
- `server/orgmasterAuthApi.ts`／`orgmasterAuthEpochRepository.ts`: `authState v2` on direct Firebase exchange and every protected request; SSO mode discovery remains default-off.
- `src/auth/AuthGate.tsx`／`authApiClient.ts`: when the owner mode is enabled, show only the Platform login entry and preserve local／development modes otherwise.

## Runtime and release inputs

`ORGMASTER_JENFU_SSO_HANDOFF_MODE` is `off` by default. Enabling requires the exact Platform broker origin and provider-readback OrgMaster `run.app` callback in the owner release profile. The attached service account is obtained through Application Default Credentials; no service-account key is accepted. Rollback is `target off` after `launch → accept` drain, retaining the auth-state and original-auth-time guards.

## Verification entrypoints

`npm run test:dev-013`, `npm run check:db-boundary`, and `npm run build` are the owner-local checks. Local PASS does not close QA-013 or authorize managed non-production／production release.

## Production L4 owner readiness（2026-09-18）

The ordinary production owner profile `config/release/dev040-orgmaster-independent-production-v3.json` defaults `ORGMASTER_JENFU_SSO_HANDOFF_MODE=off`, permits only the controlled values `off／on`, and fixes the Platform broker origin to `https://jenfu-platform-prod-9536592944.asia-east1.run.app`. Every handoff-mode change, including initial default-off guard and rollback, requires source-bound `jenfu.dev013.l4-owner-transition-authorization.v1` plus `jenfu.dev013.l4-owner-transition-readiness.v2`, bound to owner, source revision, release ID, complete controlled environment, prior value and an immutable predecessor receipt. `deploy:production` accepts a live `jenfu.dev013.l4-execution-authorization.v2` root whose human scope binds target, resources, allowed／forbidden actions, risk and expiry but contains no source revision, or a released owner terminal carrying `sequence-root.v2`. OrgMaster source SHA, migration-runner digest, 001–014 manifest, candidate and deployed revision remain machine-bound by the owner release capsule and receipts. A source change invalidates affected build／test／migration／candidate／provenance evidence and reruns those gates; it does not itself require renewed human authorization. Exact `guard／activate／rollback`, migration, live-data, IAM, traffic, rollback, canonical smoke, scope／target and destructive-operation gates remain unchanged.

This is a guard-capable production input, not a release receipt. Production Cloud Run template／traffic, IAM, database, Secret, retained edge, Billing, custom-domain, Hosting, and shared-load-balancer mutations remain zero. Activation remains owner-native and must follow Platform `accept` → OrgMaster `on` → Platform `launch`; rollback is the reverse drain to the retained guard-capable `off` revision. The exact production target still requires separate human authorization before L4 execution.

## 013-S4-L3-ORGMASTER-ENV owner package

Local tracking ID: `DEV-048`（the repository-native `DEV-013` is an older UI task; this alias prevents identifier collision without changing the Platform task ID）.

Status: `READY_FOR_NONPROD_APPLY / releaseAuthority=false / exact provider preflight confirms service missing`. Platform current source-bound read-only preflight confirms the runtime identity exists and is enabled, while exact `jenfu-platform-nonprod / asia-east1 / orgmaster-stg` is absent. No Terraform apply, Cloud Run deploy, migration, candidate creation, activation, rollback, or traffic mutation has been run by this slice. This status does not mean L3, production, or DEV-013 is complete.

The applyable profile is `config/dev-013/l3-orgmaster-staging.json`; the Terraform root is `infra/google-cloud/dev-013-l3-orgmaster`. Both lock the Platform machine-readable manifest `jenfu.dev013.l3-managed-staging.v2` SHA-256 `bc51a29b28a34a6316f41e3a2cfb0bc399c07befc8fc61334014f24627bae30d` and canonical contract aggregate SHA-256 `e6307a6a1ab9ddfc15f918992d640b625fcd70a688c52e8ce712489d9ff86483`. Any drift is a hard stop.

The package uses one app-owned state prefix, `dev-013/orgmaster-staging`, and two exact same-state stages:

1. `OWNER_INFRA_A` creates only the OrgMaster Artifact Registry repository, evidence bucket, and their exact owner/QC IAM bindings.
2. After the frozen source is built and provider-read back as an immutable digest, `OWNER_RUNTIME_B` adds the existing runtime identity readbacks, Firebase viewer binding, and `orgmaster-stg` Cloud Run service.

The runtime target is exactly `jenfu-platform-nonprod / asia-east1 / orgmaster-stg / jenfu_stg`, attached to `dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam.gserviceaccount.com`. It has `min_instance_count=0`, deletion protection, a pinned Cloud SQL Auth Proxy sidecar on the exact private connection, IAM database authentication, and no owner／DDL／migrator identity or migration job. `ORGMASTER_JENFU_SSO_HANDOFF_MODE=off`; the broker origin and public base URL are derived from provider readback inputs and are rejected if they are placeholders, custom domains, legacy origins, or not the exact `run.app` authorities allowed by the Platform manifest.

Receipt與release順序固定如下：

1. `OWNER_RUNTIME_B` provider hard join只能產生`jenfu.dev013.l3-target-bootstrap-receipt.v2 / TARGET_BOOTSTRAP_READY`；此時`ORGMASTER_JENFU_SSO_HANDOFF_MODE=off`，receipt同時保存exact active revision作rollback security floor，並以`boundaries.secretReferences`綁定`ORGMASTER_SESSION_HASH_PEPPER → dev010-stg-orgmaster-runtime-config:<numeric version>`。它只供Platform source freeze v3使用，不能進L3 browser gate。
2. Platform broker建立後，candidate plan接受同一OrgMaster artifact repository內的新source revision／tree及immutable digest，並以fresh provider etag與目前100% active revision鎖住零流量發布；guard-capable security floor保留為獨立rollback target，candidate把handoff mode設為`on`且不得改動既有traffic。
3. `candidate-receipt`以provider readback證明新revision、etag、origin、broker、callback、identity與mode，但狀態只有`ENABLED_REVISION_READY`。
4. activate plan只接受該candidate receipt並只修改OrgMaster traffic。Post-activation readback必須證明`mode=on`、exact candidate revision承擔100% traffic、numeric Secret reference不漂移且etag已更新，才可產生`jenfu.dev013.l3-owner-receipt.v2 / OWNER_READY_FOR_L3_BROWSER`。

Candidate／activate／rollback planning is owner-native and read-only by default. Every plan is constrained to the OrgMaster service, revision, runtime environment, and traffic. Candidate source更新時必須先證明原active revision仍維持100% traffic；activation retains auth-state v2 and the original-auth-time guard；rollback只回已provider hard-join且guard-capable的off security floor，不得回pre-DEV-013 artifact。

Owner commands:

- `npm run freeze:dev-013:l3 -- --stage OWNER_INFRA_A|OWNER_RUNTIME_B ...`（`OWNER_RUNTIME_B`必須提供`--runtime-secret-receipt`；`--runtime-secret-version`一律拒絕）
- `npm run verify:dev-013:l3:plan -- --stage OWNER_INFRA_A|OWNER_RUNTIME_B ...`
- `npm run receipt:dev-013:l3:owner -- bootstrap-receipt ...`
- `npm run receipt:dev-013:l3:owner -- candidate-receipt ...`
- `npm run receipt:dev-013:l3:owner -- owner-receipt ...`
- `npm run release:dev-013:l3 -- --request <file>`（只讀計畫）
- `npm run bootstrap:dev-013:l3:secret`（固定target的read-only empty-version preflight）；只有另行nonprod授權後才可加`--execute --authorization=DEV013-L3-ORGMASTER-FIRST-SECRET-VERSION --output <new-path>`
- `npm run test:dev-013:l3`

Required Secret Manager object: `dev010-stg-orgmaster-runtime-config`, consumed only through a numeric version as `ORGMASTER_SESSION_HASH_PEPPER`. Manifest v2 defines `versionBootstrap.mode=OWNER_GENERATED_IF_EMPTY` and `minimumEntropyBytes=64`; the executor refuses any existing version and requires the exact execute capability plus a clean committed OrgMaster source. It encodes 64 bytes of entropy as UTF-8-safe base64url, streams the payload through stdin, zeroes the in-memory buffers after the provider call, and emits a self-hashed `jenfu.dev013.secret-version-bootstrap-receipt.v1 / FIRST_VERSION_CREATED` receipt bound to source revision/tree, exact target, version `1`, provider state and `secretPayloadCaptured=false`. `OWNER_RUNTIME_B` source freeze verifies this receipt, requires the same revision/tree, derives the numeric version from it and stores its SHA-256; caller-provided version input is forbidden. No secret value belongs in source, Terraform variables, plans, receipts, or logs.

If an independently preserved governance-only `AGENTS.md` commit advances the same branch after version 1 is created, the first-version executor must not run again. The owner may instead use the exact `DEV013-L3-ORGMASTER-SECRET-CONTINUITY` capability to produce `jenfu.dev013.secret-version-continuity-receipt.v1`: the original source must be a Git ancestor; the changed paths must equal `AGENTS.md` plus this continuity specification, executor, verifier, and their two tests; the current worktree must be clean; and provider metadata must still report exact numeric version 1 as `ENABLED`. The fixed set is encoded as `ORGMASTER_SECRET_CONTINUITY_CHANGED_PATHS`; it contains no application runtime, dependency, image, Terraform, or release-target input. This receipt records zero mutations and no payload; any other path change fails closed and requires a new architecture decision.

## L3 原生操作（取代舊 --execute）

測試站只用 npm run release:dev-013:l3 -- --request <file> 檢查計畫。需要 PowerShell 指令時執行 `npm.cmd run --silent release:dev-013:l3 -- --request <file> --print-command`，僅列印通過檢查的 gcloud.cmd 指令，不執行。候選、啟用及回復均需在原受保護邊界核對目標及最新狀態後再使用，勿將輸出直接導入執行。維持候選零流量、啟用與回復前重讀現役版本，保留操作後查回。正式 DEV-040 不變。
