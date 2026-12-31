# QA-DEV-040-R2：OrgMaster independent continuous production release

> **現行驗收／正式結果**：發布生命週期驗收見 §12；已部署版本的正式證據見 §13（run `35063120604`）。本次重構的本地驗證不改寫已部署版本。下列早期事件與 oracle 為歷史，不是初始化重播要求。

> **歷史事件｜2026-09-11 R38 pre-auth amendment（歷史）**：R34 exact execution `orgmaster-prod-migration-runner-pfnz7`為production migration與data evidence：`7 applied／4 replayed／ledgerCount=11`且data PASS。此結果不等於candidate、entrypoint、traffic或QA-012 PASS；三者仍NOT_RUN。Current回歸要求以`conditions[type=Completed]`判定Cloud Run v2 execution，並驗own exact Job resource-scoped viewer。R37因AI-PDM source drift整體作廢且無OrgMaster app apply；fresh R38須以idempotent replay確認migration，不得人工rollback已套用DDL。

> **歷史事件｜2026-09-11 R28 amendment（歷史）**：R28 exact OrgMaster migration execution已建立，但在001～011、data import與principal CAS前因缺shared DB roles／schemas以SQLSTATE `42704`停止，generic operation GET另回403；candidate／entrypoint／traffic=0。新增oracle：禁止operations endpoint，Service PATCH改驗exact Service settled state，Job run以run前後child execution差集＋current args唯一匹配取得exact execution。Platform production DB bootstrap receipt未通過source／target／隔離數值與task-owned Job cleanup前不得dispatch。R28不計production PASS。

> **歷史事件｜2026-09-11 R27 amendment（歷史）**：R27 artifact gates PASS後，migration在execution建立前因exact Job readback缺viewer而安全停止；provider executions=0，DB／candidate／entrypoint／traffic=0。新增固定oracle：APP_INFRA_B complete-set須含google_cloud_run_v2_job_iam_member.migration_runner_viewer[0]，role=roles/run.viewer、resource為own exact Job、member為own deployer；project-wide或sibling binding均FAIL。Rollback／terminal必以immutable migrate receipt區分NOT_APPLIED與FORWARD_APPLIED。

> **歷史事件｜2026-09-10 R26 staged-IaC amendment（歷史）**：provider dry-run證實A／B錯誤分類會分別觸發B-mutates-A或A destroy既有B，兩者均已安全拒絕。SBOM IAM三地址現須為APP_INFRA_B additional `[0]`並由`incident_runtime_enabled=true`啟用；fresh B只允許三個SBOM＋exact-job override create，其他完整set read/no-op。

> **歷史事件｜2026-09-10 R25 IAM regression amendment（歷史）**：§8新增own-prefix SBOM、exact migration Job override與無人工介入oracle。R25 migration execution=0且不計production PASS；修正後須fresh source-frozen APP_INFRA及owner evidence。

> **歷史事件｜2026-09-10 R22 amendment（歷史）**：R22 Cloud Build及provider SLSA Level 3 provenance PASS；Artifact Analysis pre-discovery SBOM request以HTTP 400安全停止，terminal=`PRE_ACTIVATION_ABORTED`，無DB／candidate／entrypoint／traffic mutation。Provider scan為3 Critical＋15 High，依門檻阻擋。新增oracle：四kind＋exact digest occurrence分頁與scope readback、discovery-before-SBOM HTTP-400-only bounded retry、其他status立即FAIL、BUILD＋SBOM reference必備；production runner須為pinned Node 24 Distroless、UID/GID 65532且無global npm／不必要OS toolchain。Fresh aggregate `2026-09-10T074043-640Z`已含OrgMaster audit／DB boundary／build＋typecheck／diff check全PASS；R22不得計入production PASS。

> **歷史事件｜2026-09-10 R20 amendment**：R20證實source identity、source upload及migration bundle PASS；Cloud Build create因custom builder缺own `iam.serviceAccounts.actAs`回403，failure recovery PASS，後續stage未執行。新增固定oracle：APP_INFRA_B additional complete-set含`google_service_account_iam_member.builder_act_as_self`且stage A不得含，role/member/resource精確綁`orgmaster-prod-builder`自身，且不得含sibling/runtime/deployer/verifier。R21舊分類source lock作廢；fresh app-infra apply/readback前R20／R21不可計為production PASS。

> **歷史事件｜2026-09-08 DEV-012 S1C amendment（V2 historical；current見§7）**：當時新增official repo=`jedchang0308-jenfu/OrgMaster`／branch=`master`、owner source/runtime/intent chain、shared-LB host binding、internal verifier job、numeric smoke Secret、local data inventory→encrypted handoff→import→reconcile／restore，以及一筆明確human principal one-time bootstrap的驗證。Public `run.app`在該V2方案為FAIL；此入口判定已由§7 V3 direct-run contract取代。其data／principal與source provenance仍保留，local結果不得作current release authority。

- 文件成熟度：`V3 Architecture Finalized / RD Tech Lead PASS / Owner QA Contract Executed；V1／V2 Historical`
- 狀態：`V3 Owner PASS / S1B-21 PASS / DEV-012 S1C 8／8 PASS / S2 Paused for Operator Re-auth / Production Migration and Data PASS / Candidate、Entrypoint、Traffic NOT_RUN`
- 日期：2026-09-11
- 規格 authority：[DEV-040 §30](../specs/DEV-040-jenfu-platform-entitlement-user-integration.md)
- 上游 authority：Platform DEV-012 §29；contract SHA-256=`857f8a94ab13f63071156f85e76e5c675b348588b1126c147e0e54b431b6e8c5`

## 1. 目標與證據層級

證明 OrgMaster 可在沒有 sibling checkout／credential／traffic authority的情況下，持有自己的production profile、ordered migration、artifact、candidate、machine activation、canonical verification與rollback。固定案例只提供DEV-012 S1B owner implementation evidence；local fixture標`LOCAL_CONTRACT`、受控non-serving target標`CONTROLLED_PROVIDER`，不得標`PRODUCTION`或取代S2／S3的Billing、quota、正式DB／candidate／traffic證據。

## 2. Fixed owner denominator

| Case | 正向 oracle | 必驗負向／失敗 |
|---|---|---|
| `040-R2-01` | profile exact project／region／service／origin／runtime SA／pool6 | legacy／staging target、extra key、CLI override在I/O前拒絕 |
| `040-R2-02` | migration manifest逐項複製001～010並唯一append 011，exactly 11與checksum正確 | glob／字母排序、漏011、改applied SQL、execution done冒ledger PASS |
| `040-R2-03` | production DB guard只接受`jenfu-platform-prod/jenfu-platform-prod-pg/jenfu_prod`及exact identities | staging login、local writable fallback、wrong DB／schema、cross-core access拒絕 |
| `040-R2-04` | required env names、numeric Secret references、account enrollment與side effects disabled | Secret payload落證據、任意env、通知／outbox未授權即啟用 |
| `040-R2-05` | single `releaseCapsuleRef`、同hash job handoff、service-wide concurrency | stage／approve／skip／receipt／target input、人工GO、sibling checkout |
| `040-R2-06` | own source→own builder/log bucket→own registry immutable digest | sibling SA／repo、mutable tag、builder有Run／Secret／DB權限 |
| `040-R2-07` | candidate template-only且traffic0；activation traffic-only且exact revision | mixed mask、LATEST承接、HTTP200即LIVE、create service／IAM |
| `040-R2-08` | five identities、OIDC numeric IDs／workflow/ref/audience與own resource conditions | organization-only、wrong repo/workflow、sibling bucket／service／state |
| `040-R2-09` | APP_INFRA_A→immutable controller digest→B complete-set，B保留A | B刪A、wrong state、mutable tag、DB／runtime Secret／sibling resource混入 |
| `040-R2-10` | CAS create-if-absent、generation update、unknown outcome先readback | 412覆寫、lease偷鎖、不同input共用op、刪歷史重試 |
| `040-R2-11` | event→controller action≤120秒、重送／crash只一筆verified own rollback | email當action、錯owner／candidate、blind PATCH、sibling／全DB rollback |
| `040-R2-12` | login→employee／entitlement update→reload、schema/role/cross-DB deny、publication與cleanup完整 | default enrollment開啟、ephemeral file authority、中央代寫PASS、runtime residue |

分母固定12案；少一案即NOT_RUN，任一正向或負向oracle失敗即FAIL。`040-R2-01～12`整體對應DEV-012 `S1B-21`，並由中央 `S1B-22～24` 再驗migration authority、ordinary independent release與cross-repo closure。

## 3. Commands and execution order

```text
npm run test:dev-040:r2
npm run qc:dev-040:r2
npm run test:dev-040:abort
npm run check:db-boundary
npm test -- --testTimeout=30000
npm run build
terraform fmt -check / init -backend=false / validate（dev-040-production-release）
git diff --check
```

執行順序固定 profile／migration／DB guard→workflow／provider→IaC／IAM→controller fault→normal-entry／closure。Provider deny與candidate測試只可在明示task-owned／non-serving target；serving production不做可能成功的越權測試。所有暫時runtime必先記錄owner／port／process tree／cleanup condition，結束時只清自己並證明port／process／container／tmp residue=0。

## 4. Exit

十二案、owner commands、Terraform validate／plan fixture、direct docs與cleanup全部同source PASS後，owner結果最多為`040-R2 Implementation Complete / DEV-012 S1B-21 PASS / S2 Gated`。Fresh Billing／quota／authorization、正式migration、candidate、canonical與traffic仍為NOT_RUN；不得以本文件或fixture宣稱上線。

## 5. `CONTINUOUS_NO_DWELL_V2` QA amendment

原十二案分母不變，但040-R2-05～12依DEV-012 §25重跑：single input須自動交接release intent→application digest＋migration bundle＋pinned runner→deployment capsule→migration→inactive candidate/tag→machine decision→activation→canonical→tag cleanup；IaC必含own production migration job與run binding；001～011 ledger／schema／ACL readback在candidate前完成；temporary tag只指exact inactive revision且不改general traffic。

新增負例固定涵蓋intent預填未知facts、漏migration stage／job、staging runner冒production、execution done冒PASS、deployer取得migrator actAs／DDL、candidate無HTTP驗證入口、任意tag或LATEST authority、tag流量漂移／殘留、run中真人GO與CLI／workflow placeholder。第一次local owner PASS標`SUPERSEDED_BY_CONTRACT_V2`，全部v2 oracle與owner commands同source PASS前不得恢復S1B-21。
## 6. DEV-012 §26 runtime bridge 驗證補充

S1B-21／S1B-15須證明一容器holding baseline可透過已驗章runtime config建立`orgmaster`＋固定Cloud SQL proxy的兩容器0% candidate；缺proxy、mutable tag、非numeric Secret、漏plain env、錯VPC／runtime SA／probe／resource或一般traffic變更皆在provider write前FAIL。

## 7. `CONTINUOUS_NO_DWELL_V3_DIRECT_RUN_APP` current QA contract and result

本節依SPEC §30及Platform DEV-012 §29前向取代§§4～6中custom-domain、shared edge與nine-stage的current oracle；原12 owner cases保留基線，V3 delta由Platform S1C-01～08固定驗證。

| Gate | Current oracle | 結果 |
|---|---|---|
| Owner authority | V3 profile由OrgMaster擁有且hash exact；central只hash-ref；V2 bytes不變 | PASS |
| Control flow | 十stage，`candidate→entrypoint→verify` receipt鏈不斷，run中human action=0 | PASS |
| Entrypoint | fresh etag、exact三欄mask、template／traffic零漂移、no-op與unknown readback | PASS |
| Origin／Auth | canonical＋單一exact `ORGMASTER_RELEASE_CANDIDATE_ORIGIN`；wildcard／legacy host拒絕；session／CSRF／permission不退化 | PASS |
| Data／migration | 001～011、data inventory／reconciliation、first-principal CAS及cross-schema denial不被entry變更繞過 | PASS |
| Recovery | own traffic rollback→tag cleanup→entry baseline restore；already-direct baseline為no-op | PASS |
| Edge／scope | Hosting／LB／DNS=`RETAINED_UNUSED_EDGE`；TOTP、DEV-047、product UI及sibling均no-touch | PASS |
| Engineering exit | owner test、DB boundary、build／typecheck、diff、central S1C aggregate與cleanup | PASS |

Current evidence=`../../../Jenfu-Platform/output/dev-012/s1c/2026-09-09T111340-014Z/qc-report.json`，SHA-256=`bbd767fffb6364a770586cfe6122269ef1095184244a5ed4b2047d05d48b2b7f`。結果S1A 32／32、S1B 24／24、S1C 8／8，V3 Terraform validation PASS，scope=`LOCAL_RECORDED_PROVIDER`、`releaseAuthority=false`；只證明Architecture Finalized與V3 source implementation。正式data apply、principal mutation、Billing／quota、candidate、entrypoint、traffic與canonical仍`NOT_RUN`。

2026-09-10 shared-foundation handoff oracle：OrgMaster intent只接受own-bucket foundation mirror，bytes須等於Platform provider receipt；只有foundation可保留`shared-foundation` owner與Platform source provenance，infra/runtime/data owner或source drift仍FAIL。R15／R16安全停止不算正式PASS，須由fresh cohort重證。

2026-09-10 cross-OS／cross-Git source identity oracle：source lock與GitHub runner必對同一`git ls-tree -r -z --full-tree <revision>` canonical tree manifest取得相同SHA；manifest逐項綁mode／type／object ID／path，build上傳gzip則另有GCS bytes SHA。任何gzip／raw-tar跨環境bytes比較、tree manifest drift、空archive或identity fail後仍執行Cloud Build／migration／traffic都FAIL；R18／R19安全停止不算正式PASS。

## 8. R25 IAM correction oracle

S1B-21重跑必證明IaC／complete-set含`roles/storage.bucketViewer`、`roles/containeranalysis.notes.attacher`、只限encoded `orgmaster-release` prefix的`roles/storage.objectAdmin`，以及只限`orgmaster-prod-migration-runner`＋`orgmaster-prod-deployer`的`roles/run.jobsExecutorWithOverrides`。Sibling prefix／job／principal、無condition、project-wide object role、只有`run.invoker`或Terraform update／delete／replace均FAIL。

Managed build須由OrgMaster builder自行取得SBOM_REFERENCE與0 High／Critical scan，不接受human-generated SBOM。Managed migration須建立exact execution、完成001～011與data／principal readback，且在其PASS前traffic不變；R25只證明fail closed，不增加最終分子。

## 9. R28 exact provider readback／shared bootstrap oracle

Owner runtime須證明不呼叫`/operations/`；Service mutation只由exact Service settled readback、requested entry fields及零template／traffic drift判定。Migration POST前後完整分頁列出child executions，只接受唯一new＋exact current args match並輪詢該execution terminal；零筆、多筆、舊latest、args drift、unreadable或deadline均FAIL。沒有有效immutable migrate PASS receipt時，failure terminal不得標`FORWARD_APPLIED`，也不得進candidate／entrypoint／traffic。

Upstream negative gate須在production DB bootstrap receipt缺失、self-hash／Platform source／release／target漂移、8 group roles／8 IAM logins／8 memberships／11 schemas／1 extension／8 direct CONNECT不符、group CONNECT非0、PUBLIC CONNECT、`public` business object或task-owned Job cleanup未完成時，於OrgMaster dispatch前FAIL。Bootstrap PASS只建立shared prerequisites；001～011、data import、principal CAS、reconciliation、canonical smoke與最終QA仍須本owner獨立完成。

## 10. R40 one-time authority replay oracle

R34的成功data／principal CAS是唯一active authority；R39／R40失敗收據只證明candidate、entrypoint與traffic均未執行。Fresh source測試必新增以下固定oracle：

- 相同原始artifact inventory、governance source、catalog、media、preferences disposition及同一principal重跑時PASS，回傳`replayed=true／oneTimeAuthorityPreserved=true`，active data revision不變，requested revision另列。
- Replay前後`persistence_batches`筆數、`persistence_authority.active_batch_id／authority_version`與active governance bytes不變；不得把新release envelope當新business-data authority。
- 任一非governance artifact hash、governance原始source hash、catalog、media、preference、issuer／subject／employee、human admission或兩筆admin assignment漂移時，在candidate前FAIL且transaction rollback。
- Active batch缺失／非active、authority懸空或governance artifact缺失時固定`PRODUCTION_DATA_ACTIVE_AUTHORITY_INVALID`；不得fallback建立第二個authority。

Managed acceptance須以fresh owner run的migrate receipt及provider／DB readback證明上述正向不變量；local unit PASS只解鎖新source freeze，不冒充production結果。

## 11. R60正式結果與R78 retained validation（2026-09-15）

- R60 owner terminal=`RELEASED`；source=`dba1d4d3aa9f9bb947d56745b14c50ebd26674e5`；artifact=`asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster@sha256:5f1b11cd78e506a5b40e8f1da04f2019e327133d6e7976f09e8c37167e3b4373`；revision=`orgmaster-prod-3f9aa8c7818d`。
- Provider readback：Ready generation 72，100% traffic；ingress all、default URL enabled、invoker IAM disabled；canonical `https://orgmaster-prod-9536592944.asia-east1.run.app`。
- Smoke：root=200、`/api/auth/mode`=200；R60既有authenticated、DB、deny、rollback與cleanup分母維持PASS。
- R78只驗immutable terminal並給`RETAINED_LIVE`；無新intent、dispatch、deploy或traffic mutation。
- Boundary：ordinary release不需siblings；DEV-047與edge／legacy retirement分離，不是040-R2缺件。

Final=`040-R2 Production Level 4 Complete / R78 retained validation PASS`。本節以R60 terminal、R78 cohort join與2026-09-15 provider readback為authority，不由早期local evidence升格。

## 12. 發布生命週期回歸（2026-09-16，現行）

正向：來源 SHA 改變、001–011/infra/runtime 不變，可沿用已過期但不可變的歷史 RELEASED 證據；完整十階段且 migration job/data import/bootstrap 呼叫數為 0，terminal DB disposition=`UNCHANGED_VERIFIED`。下一次更新使用最近成功版本，不能回到首次建置；不再要求 `APPLICATION_ONLY` 旗標。基礎設施指紋只忽略已移除的 productionData metadata，其餘設定與未知新欄位均納入。

Schema runner：實際 `runMain` 的注入式 provider/PG harness 必須能只帶 bundle/output refs 執行及發布 schema receipt，不讀資料包、不建立 principal。既有十筆 ledger 只追加 011 一次，第二次為 no-op；空 ledger、缺 relation、歷史 checksum 變更在任何 DDL/INSERT 前失敗。Data/bootstrap 參數在 credential/network/DB 前拒絕。此 harness 為本地證據，不冒充 live PostgreSQL 或正式 runner image 驗證。

恢復：舊 intent 缺 baseline 不可進入任一成功發布階段，但 rollback 與歷史證據讀取仍可用；候選 smoke 失敗維持原流量，activation 後 rollback 回到前版並清除 candidate tag，DB disposition 不得誤記成 FORWARD_APPLIED。Rollback 不逆轉已套用 schema。

反向：SQL、infra/config、runtime/Secret version、current revision、owner/source/ref hash、未 RELEASED terminal、殘留 tag、缺 baseline/verifier 或 fresh authorization 不符均須失敗；新 candidate 仍須通過 build/scan/內部 smoke 才能取得流量。不能把 baseline DB evidence 記成本次 live ledger QC。

UI：resume session 同樣載入 server capability；flag=false 或 capability discovery 失敗時不呼叫 managed API，保留既有 session 與唯讀身分；flag=true/dev profile 才開啟新區塊。後端權限與 fenced writer 不變。

執行：`npm run qc:dev-040:r2` 一次涵蓋 owner/prerequisite/routine tests、abort、DB boundary、全量 Vitest 與 client/server build。正式驗收以本次 workflow terminal 與 provider readback 為準；local PASS 不升格為部署完成。

本次本地結果（2026-09-16，生命週期重構工作樹）：`qc:dev-040:r2` PASS，報告=`output/dev-040-r2/s1b/DEV040-R2-S1B-20260916T075205273Z-2AFA5D49/owner-report.json`。涵蓋 `test:dev-040:r2` 55/55、`test:dev-040:abort` 6/6、DB boundary、全量 Vitest 200 files／815 tests PASS（既有 1 file／1 test skipped）、TypeScript 與 client/server production build PASS；另 `test:dev-012:production-data` 4/4、`git diff --check` PASS。這是同一執行者的本地驗證，`releaseAuthority=false`，不冒稱獨立 QC 或正式部署。既有 Vite 未來 native loader 相容性與 chunk size 提示不影響本次建置成功。

容量歷史：上輪固定 25 GiB 預留導致預檢 BLOCKED；本輪使用者於單次例外提案後指示「提交及部屬」，依該續行指示執行既有依賴的小型 Vite 建置（先前 dist/dist-server 共 2,215,465 bytes，執行前 C 槽約 33.5 GiB）。沒有安裝套件、建置本機容器、清理資料或修改全域容量政策。正式發布只更新應用程式，migration runner image 不重建、不執行。

## 13. 2026-09-16 ordinary release 實測結案

### 13.1 現行：生命週期分離發布

- 結果：`RELEASED / LIVE_VERIFIED`；[protected workflow 35070877802](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/35070877802) 十階段全數成功，2026-09-16 16:03:55（Asia/Taipei）finalized，remainingHumanAction=0。本次一次 dispatch 成功，沒有重播初始化或新增人工關卡。
- Release：`ORGMASTER-REL-20260916075344615-5E35167`；source=`5e3516737f7fc98cf0e2a1a30bdb2852a0817b0e`，已提交及推送 `master`；revision=`orgmaster-prod-293bc6b9e677`，provider Ready、100% traffic、candidate tags=0。前版／rollback reference=`orgmaster-prod-0adafd3cce7d`。
- Artifact：`asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster@sha256:bb5981eb368b6f01de4080a717b0afc5a48c4db00e5833bb072dd726e1e54f08`；build/provenance/SBOM/scan PASS，20 findings、blocking findings=0。
- Capsule：`gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20260916075344615-5E35167/release-intent.json#sha256=dd89d32bab4606e15ba261307ce947b3158e1f2cce2c30d6f9f525517b588746`。Terminal 在上述 release 目錄的 `dd89d32bab4606e15ba261307ce947b3158e1f2cce2c30d6f9f525517b588746/terminal.json`，object SHA-256=`be5bce4f528344b011a7d1182aef94e198e3a196dd06e14bd9cfdcf22a660dbf`。
- DB：`UNCHANGED_VERIFIED`；migrationsExecuted=0、dataImportsExecuted=0、liveLedgerRead=false；未執行 DDL、資料／principal bootstrap、Terraform apply、IAM 或 sibling 變更。Schema runner 原始碼已提交，但正式 runner image 未重建／執行，不能宣稱已驗證該 image。
- Smoke：inactive candidate 6/6 與 canonical 6/6 PASS，涵蓋 auth-mode、session create/reload、authenticated DB read、unauthenticated 401、logout 後 401。Canonical=`https://orgmaster-prod-9536592944.asia-east1.run.app`。
- 瀏覽器：Playwright 1440×1000 真實載入[登入頁截圖]（本機留存，版本未核 `../../output/playwright/dev040-35070877802/login.png`），HTML/JS/CSS/favicon/auth-mode 均 200，畫面無可見錯誤；console 唯一錯誤是乾淨未登入 session 的 `/api/auth/me=401`（預期拒絕存取），沒有 module/chunk/runtime 載入錯誤。暫時 session=`dev040-release-35070877802`／owner PID=37796 已關閉並確認 process/ports 不存在，未干擾使用者分頁。
- 本地驗證見 §12；QC 後僅補寫證據文字，受測程式／設定／測試未變。Vite 未來 native loader/chunk 提示、GitHub checkout/setup-node 的 Node 20 棄用提示為非阻擋警告，未混入本次修正。
- 發布後 `npm run deploy:production -- --check`=`READY`，自動採用本次 RELEASED capsule 與 `orgmaster-prod-293bc6b9e677` 為下一次 baseline；未再次 dispatch。原有未追蹤 `scripts/tmp-button-drag.mjs`、`test-results/` 保留且排除提交／archive。
- 範圍：DEV-040 發布生命週期精簡已完成；DEV-047 012／Directory／admission 仍未啟用。本段為事後 evidence-only 更新，不另部署文件提交。

### 13.2 歷史：前次 ordinary release

- 結果：`RELEASED / LIVE_VERIFIED`；[protected workflow 35063120604](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/35063120604) 十階段全數成功，2026-09-16 14:28:50（Asia/Taipei）finalized，remainingHumanAction=0。
- Release：`ORGMASTER-REL-20260916061820313-22566AC`；source=`22566ac41cd1324e0dece1cd06f6a33cd595a00f`；revision=`orgmaster-prod-0adafd3cce7d`；provider Ready、100% traffic、candidate tags=0。
- Artifact：`asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster@sha256:e2bee43c498669ecbe34c364f5b30e2b5b695e1aadbddd16987b658069029beb`；build/provenance/SBOM/scan PASS，20 findings、blocking findings=0（不宣稱零弱點）。
- Capsule：`gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20260916061820313-22566AC/release-intent.json#sha256=7161e1e96d803a0e5e4ff1a983fc8a0c760cfc1eb4f9b20707743405b149636a`。
- Terminal：上述 release 目錄內 `7161e1e96d803a0e5e4ff1a983fc8a0c760cfc1eb4f9b20707743405b149636a/terminal.json`；object SHA-256=`e535140df29040a3a21b9824bf53c0f99b52f62ddfdf142170447f60ddfc83bb`，self receipt SHA-256=`9c1a7ec35355aba90ffedc2bdf9a0fc3a5e35e759a747d8dffe3ca84a988a48f`。
- DB：`UNCHANGED_VERIFIED`，migrationsExecuted=0、dataImportsExecuted=0、liveLedgerRead=false；沿用 R60 migration 證據，本次 canonical `preference-db-read=200`。沒有重新 bootstrap、Terraform apply、權限變更或 sibling 操作。
- Smoke：inactive candidate 6/6 與 canonical 6/6 PASS，涵蓋 auth-mode、session create/reload、authenticated DB read、unauthenticated 401、logout 後 401。Public `/api/auth/mode=200`、`managedLoginEnabled=false`。
- 瀏覽器：Playwright Chromium 1440×1000 已實際載入並人工視覺檢視[正式登入頁]（本機留存，版本未核 `../../output/playwright/dev040-35063120604-login/login.png`）。一次性 CLI exit=0、task owner PID 1264 已結束；未啟動 local server。另識別的 `dev068-title-child-drop-*` browser daemon 屬其他工作，未觸碰，cleanup 由原 owner 負責。
- RD 回歸：owner release/prerequisites 49/49、abort 6/6、DB boundary PASS、Vitest 200 files／815 tests PASS（既有 1 file／1 test skipped）、client/server build PASS；DEV-047 contract 12/12 PASS。最後 local gate report=`output/dev-040-r2/s1b/DEV040-R2-S1B-20260916T061751543Z-E87F4D44/owner-report.json`，其 releaseAuthority=false；正式完成依上列 managed evidence，不冒稱獨立 QC。
- 首次 run `35062309077` 因 provider tag hostname 誤判，在 activation 前停止；failure cleanup PASS，原版仍 100% traffic。修正後重跑成功，失敗證據保留，非人工取消或放寬 hostname wildcard。
- 成功後再跑 `npm run deploy:production -- --check`=`READY`，已自動採用新正式版為下次 baseline，沒有 dispatch 第二次。原 `scripts/tmp-button-drag.mjs`、`test-results/` 保留且不納入 archive。
- 範圍：相容程式已部署；DEV-047 的 012／正式 Directory 憑證／admission 啟用未執行，不混算成本次已交付功能。這些不再阻擋一般程式更新。本文為事後 evidence-only 更新，不產生另一輪程式部署。

## 14. DEV-013 Production L4 012–014 controlled append validation（2026-09-18，current）

G2 failed-attempt oracle：GitHub run `35299453716` 的 verify 以 `principal_directory_unavailable` 終止；Workflow execution `f6d56dae-2b1b-415a-a748-dc1f621285a4` 在 session create 取得 503，Cloud Run DB proxy連線成功，production traffic保持 `orgmaster-prod-bd2c2ccb8291` 100%。這證明缺的是 owner migration admission view，不得以重試 smoke、人工改 DB或直接切流處理。

驗證分母：

| ID | Oracle | PASS |
|---|---|---|
| M14-01 | Profile exact set | 001–014 path/order/source/applied hash精確；baselineCount=10 |
| M14-02 | Prefix preservation | production baseline bundle前 11 entries與新 bundle逐欄相同 |
| M14-03 | Controlled append | 只有 DEV-013 sealed transition接受 012／013／014；ordinary release對相同差異拒絕 |
| M14-04 | Runner target | fresh source-matched APP_INFRA_IMAGE_ROTATION digest；exact project／region／job／DB／IAM login，bundle entryCount=14；bootstrap/data args在任何 credential/network前拒絕 |
| M14-05 | Ledger | 001–010缺失或任一 checksum不符時零寫入；既有011 replay，依序套用012–014，readback=14；第二次為0 applied |
| M14-06 | Stage order | raw migration receipt PASS前不得建立 candidate；成功 terminal=`FORWARD_APPLIED` |
| M14-07 | Failure recovery | migration後 candidate／smoke失敗時traffic維持或回復前版、tag清除、無 down migration |
| M14-08 | Subsequent release | forward receipt可作immutable baseline；完整001–014 unchanged回到零DDL ordinary path |
| M14-09 | Boundaries | sibling schema、DB、service、retained edge、Billing、Hosting、LB與service deletion mutation=0 |
| M14-10 | Product | candidate與canonical session create／reload、DB read、logout後401及DEV-013 global logout PASS |

本地必跑命令與正式provider證據依DEV-040 §36。Fresh source、migration-runner digest、migration manifest、artifact、candidate／deployed revision與predecessor re-attestation必須由machine-verifiable capsule／receipt互相hash-bound；human root v2只綁production scope與期限，不能含source set。舊`e15121a` v1 authorization及failed release capsule不可重用，但未來source變更本身不得成為重新取得human authorization的理由。

2026-09-18 local result：M14 source gates PASS；`test:dev-040:r2` 62／62、abort 6／6、DEV-050 targeted 39／39、contract 6／6、full regression 209 files／863 passed／1 skipped、DB boundary、client/server build與diff check PASS。Owner report=`output/dev-040-r2/s1b/DEV040-R2-S1B-20260918T030624987Z-13CD50E6/owner-report.json`，evidenceScope=`LOCAL_CONTRACT`、releaseAuthority=false。M14-09～10的production provider結果仍待有效production-scope authorization與fresh machine evidence後執行。

## 15. DEV-013 app-session ACL fix-forward validation（2026-09-18，current）

G2 recovery oracle：run `35307497175` 的owner migration receipt已證明012–014正確套用；Workflow execution `099792a7-ebe5-4ef2-bfab-b9b2ec315948`在session create取得503，Cloud SQL log以同一時間與runtime login證明`permission denied for table app_sessions`。terminal=`PRE_ACTIVATION_ABORTED`、正式traffic仍為前版100%、candidate tag已清理、DB=`FORWARD_APPLIED`。這是ACL fix-forward，不能重跑舊source、人工GRANT或down migrate。

| ID | Oracle | PASS |
|---|---|---|
| M15-01 | Immutable prefix | 001–014的path／version／source／applied hash逐欄不變 |
| M15-02 | Migration 015 scope | 只引用`orgmaster_core.app_sessions`；先驗relation與owner；不改資料、欄位、contract或sibling schema |
| M15-03 | Minimum privilege | OrgMaster runtime只有SELECT／INSERT／UPDATE／DELETE；TRUNCATE=false；PUBLIC、Platform與AI-PDM runtime無table privilege；owner仍為migrator |
| M15-04 | Real repository DML | task-owned PostgreSQL以runtime role完成insert／select／update／delete，sibling SELECT均SQLSTATE 42501 |
| M15-05 | Controlled append | 只有sealed DEV-013 transition可由001–011 baseline追加精確012–015；ordinary或任一hash／順序漂移拒絕 |
| M15-06 | Recovery receipt | ledgerCount=15；applied為0～4、replayed=15-applied；boundary與jenfu_dev／jenfu_stg denial PASS；其他組合拒絕 |
| M15-07 | Runner provenance | fresh exact-source runner digest與APP_INFRA_IMAGE_ROTATION receipt相符，只允許exact migration Job image更新 |
| M15-08 | Pre-activation gate | raw receipt PASS前candidate=0；candidate session create／reload與DB probe PASS前traffic不得切換 |
| M15-09 | Failure safety | 任一失敗維持／回復前版traffic、清除own candidate tag、保留forward ledger、無down migration或service deletion |
| M15-10 | Completion join | fresh production-scope root、exact-source owner evidence、G1 re-attestation、G2 terminal與後續DEV-013 sequence hash-chain完整；browser/global logout/observation另依DEV-013 L4分母 |

Local PASS只可增加M15-01～06的source／isolated證據；M15-07～10必須在有效的human production-scope authorization下，以fresh provider receipts與browser evidence判定。舊v1 root `DEV013-L4-AUTH-20260918-003`不得作v2 sequence root；source `8c89b442…`、runner digest `806dce6e…f783`與failed capsule不得重用。若target／resource／allowed／forbidden action／risk／expiry均未改變，source SHA改變本身不要求新的人類授權，但必須重建受影響的machine evidence。

## 16. DEV-014 lifecycle producer contract remediation validation（2026-09-21，current）

Failure oracle：Platform run `35579062204`／execution `platform-prod-migration-runner-8ztzn`在migration 006 prerequisite以SQLSTATE `55000`終止；未建立candidate、未切traffic。修復只能由OrgMaster owner migration 016先發布缺少的producer contract。

| ID | Oracle | PASS |
|---|---|---|
| M16-01 | Immutable prefix | 001–015 path／version／source／applied hash逐欄不變 |
| M16-02 | Contract shape | 兩view欄位、security barrier、Platform event filter與manifest version／signature exact |
| M16-03 | Principal continuity | lifecycle barrier後仍由append-only reservation取得舊principal；不依賴active-only mapping |
| M16-04 | Minimum ACL | 只有Platform migrator可讀contract；PUBLIC與三runtime拒絕；Platform migrator不能讀OrgMaster core |
| M16-05 | Controlled append | 只有`014-PRODUCER-CONTRACT` exact payload接受15→16；ordinary、DEV-013、hash／runtime drift均拒絕 |
| M16-06 | Runner provenance | fresh exact-source runner digest與APP_INFRA_IMAGE_ROTATION receipt相符；exact migration Job／DB／IAM login |
| M16-07 | Stage order | raw migration receipt PASS前candidate=0；成功後readback ledgerCount=16，replay=0 applied |
| M16-08 | Failure safety | 失敗維持前版traffic、清理own candidate、無down migration／人工SQL／service deletion |
| M16-09 | Consumer join | fresh OrgMaster conformance綁source／artifact／contract；Platform 006／007其後PASS |
| M16-10 | L4 completion | Platform／OrgMaster／AI-PDM browser、global logout與observation依DEV-014完整分母PASS |

2026-09-21 local：`qc:dev-052:contract=PASS`、PostgreSQL 18.4 D52-01～03 PASS且runtime清理完整、`test:dev-040:r2=74／74`、abort 6／6、完整產品回歸875 PASS／1 skipped、client／server build及DB boundary PASS。Production授權已取得。第一次run `35583624698`中prepare／build PASS，migration execution `orgmaster-prod-migration-runner-g276r`在DB連線前因runner entryCount=15與16-entry bundle不符而以`MIGRATION_SET_DRIFT`安全停止；candidate／traffic mutation=0、ledger仍為001–015。修正後本機owner 74／74、abort 6／6、完整產品回歸875 PASS／1 skipped、client／server build與DB boundary PASS；M16-06須以fresh source／runner rotation重建，M16-07～10待重試後provider evidence，不把第一次失敗計為migration已套用。

## 17. DEV-053 application registration remediation

| ID | Gate | PASS |
|---|---|---|
| M17-01 | Production-shaped policy | active applications只提供`id`時，001–017後registry精確為`ai-pdm／orgmaster／platform`，active、pending、revision 1 |
| M17-02 | Controlled append | 只有`014-APPLICATION-REGISTRATION` exact payload接受16→17；ordinary、DEV-013、016 mode、hash或runtime drift拒絕 |
| M17-03 | Receipt | migration Job receipt為`ledgerCount=17／applied=0..1／replayed=17-applied`，boundary與跨DB denial PASS |
| M17-04 | Live fence | admission on時consumer set改變使governance write整筆回滾；set不變可繼續 |
| M17-05 | Least privilege | sync routine只有OrgMaster migrator owner可直接執行；runtime與Platform migrator不可直接執行 |
| M17-06 | Production sequence | migration 017 APPLIED＋REPLAY後，重建fresh admission operation，依序OrgMaster APPLIED＋REPLAY、Platform APPLIED＋REPLAY，再進L4 |

Migration 017的Production apply需要fresh merged source、immutable runner digest、saved plan SHA與exact migration授權；本節與local PASS不構成Production DDL授權。


<a id="18-dev-070-administration-formal-closure"></a>

## 18. DEV-070 administration formal closure

權威為 [DEV-070 §8.2、13–20](../specs/DEV-070-platform-super-admin-authority-contract.md)。此為既有owner QA計畫的受影響增量，不另造驗收人員／全員legacy遷移前置。成熟度維持 `IMPLEMENTING / RD Readiness Review`；本機PASS不代表正式READY。

| ID | 驗證範圍／oracle | 目前證據與待辦 |
| --- | --- | --- |
| D70-01 | 原39 prefix／042 bytes不變，只append042/044/045至42、排除043；source/appliedSHA、typedmode／authority／runtime／stage／Job一致，未知prefix拒絕 | 已提交P2 gate／CI green；A/B/C更新045後新pins與contracts18項、release Node458項與工具封裝13項PASS；A/B/C新delta已由9dcd8d7 CI42097390030驗證；之後local delta另列 |
| D70-02 | FMS只讀app-scoped三欄姓名view；ordinary／admin有中文，root-only／未任FMS clone無姓名，generic ACL拒絕，dependencyfault無global fallback | HEAD6146162真PG及requiredCI已通過；actual本人header／local／production未驗 |
| D70-03 | owner-only nonsensitive intent：exacttarget/source/CAS、≤15min、immutable／revoke/status、runtime不能admit或換target；不得human token Job env/Secret/file | 新7項Node focused＋三cluster資格／ownerfence正反PASS；actual runner隔離 sealed image/metadata/ledger joins與Job override3項PASS，實際closedJob未dispatch |
| D70-04 | 既有Platform服務OIDC入口先FirebaseGoogle crypto；無intent不查Directory；命中才fresh AAL1/2≤300s／trueDirectory／Employee／pair/reservation | 新12項unit及真HTTP fixture-boundary案例PASS；真Google／Directory／service OIDC未驗 |
| D70-05 | legacy canonicalPID reuse、fresh Principal只verifiedcompletion建立、無publication完整source permissions、CAS／一次checkpoint／並發／rollback；globaladmission不暗開 | 三cluster真PG PASS（含fresh concurrent、globaloff／revoke）；更完整source Job＋staleCAS／provider fault／expiry矩陣仍須受影響收斂 |
| D70-06 | B exact receipt/outbox/hash／reason SQL predicate；Platform-only bool，依賴壞throw；filteredclaim不得租無關queue，blocked recovery只本lane | 最新三cluster已驗positive／wronghash／非行政、Org runtime拒、scoped blocked恢復且無關blocked維持；其他runtime／dependencyfault新bool專項與實際localconsumer仍待主控／owner核 |
| D70-07 | 真runtime boundeddispatch→actual registry/lease/generation→Platformtypedconsume→Orgack；pending不發session/root，舊epoch失效；fullDirectoryflag不開 | 新HTTP/PG actual Platform owner adapter＋typedack PASS；productioncanonical OIDC／localclosedtransport／normal本人entry仍待；12秒cycle deadline及scoped resume已定向驗證；不把fixture drain當部署worker證據 |
| D70-08 | C first-install只有freshroot+同publisher+actualownerimmutablehandoff、exacthash/CAS，唯一新增fixedsystem-admin，legacy6/custom／ordinary／draft保留；不假operationgrant | 76focused＋restrictedPG/FMS TSconsumer1 PASS；ownerHTTP合成issuance、minimalJSON IOport明列，實際FMS ledger／Google transport／productparse／完整同cluster矩陣待驗；FMS5a source已以shared permit收斂human root／readonly handoff aggregate≤+3 connections/instance，正式所有effective revisions／instances的整體容量仍待驗 |
| D70-09 | C獨立typedreceipt／pointconfirmation，原normalreceipt相容；current資格與immutableissuance分開；adopt後normal appgrant→ack→五明示operations | source／有界consumer正反已驗；真本人正常UI、讀回及撤權／catalog更新完整鏈待驗 |
| D70-10 | reviewed source／requiredCI／sealed baseline與工具image provenance→ownerworkflow→實際migration/runtimeactivation/smoke；045至v3activation有界42501，禁止downSQL或舊writer fallback | PR213 protected MERGED；head66c／CI42124604384及master26d／CI42130394177 terminal SUCCESS，receipt P2 CLOSED／真046 component成功（FMS ABI stubs非整鏈）。26 source/runtime refs已由normal producer建立並讀回；append／tool normal check首敗分別SMOKE_REUSE_RECEIPT_INVALID／TOOL_ROTATION_STATE_BASELINE_CHANGED。新source correction驗consumed-reuse immutable anchor／ancestry／sealed fullstate、direct APP_INFRA相容、DEV070 directtoolref三方綁定及fresh Job缺漏／漂移時零migration／candidate；delta review P2真重現declared canonical ref＋missing/null proof rawinfra錯過native Job gate；已補required verified proof＋resolved/r/a/intent雙向join，直接verifyRoutineRelease反例修前FAIL保留、修後三檔154項PASS。無ref rawinfra相容；修前R2 492與未變tool89保留，P2 source複核CLOSED；修正版42a／PR214已merge mastera669，PR CI42140408887及main CI42141287180 SUCCESS；新source/runtime refs、normaltool check（75addresses／DDL0）及standalone normal build189027fd／digest73c25bcc均PASS，exact證據見spec§22。review-only plan75地址僅Job image更新、未normal prepared／APPLIED。tool closure改變仍須正常獨立rotation及fresh Job readback；primary／formal SQL migration／主應用runtime／本人兩環境NOT_RUN |

歷史隔離checkpoint（Org9dcd8d7，以下兩段保留當時證據與未完成狀態；當前Portal consumer／跨專案進度見[Platform DEV-022 整合驗收與證據範圍](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/99f37e82ee1c72a6c7b8525d4567c50d8b8785c0/ai-doc/specs/DEV-022-platform-super-admin-cross-project-plan.md)，Org最新狀態見D70-10與spec§22合併後checkpoint）：A/B `server/orgmasterAdministrationEnrollment.test.ts` 12 PASS；`scripts/dev070-enrollment-owner-operation.test.mjs` 7 PASS（包括於`test:dev-070:contracts`總18，不重複加總）；`scripts/qc-dev070-enrollment-postgres.mjs` 三task-owned clusters、真Org HTTP＋restrictedSQL＋Platform owner consumer／ack PASS，Firebase／Directory／caller verifier採注入fixture。C `vitest.dev070-catalog-adoption.config.ts` 1 PG integration＋actual FMS TSconsumer PASS，12files76focused另列；minimalJSON IO與synthetic ownerissuance不是產品parse或provider證據。所有任務cluster finally清理；實際環境不得當fault／cleanup fixture。

保留首次失敗：SQL42725／42883、fresh concurrent自己pending導致403、C current_catalog內建名稱衝突、一次045pin轉錄造成checksum拒絕；各有對應source／oracle修正後定向PASS，舊log不改成成功。尚未完成的positive／negative／failure／blocked分開記，不以新SHA或文件日期重跑未變範圍；required gate仍正常執行。真Google、closed local profile／OIDC、actualSQL SESSION_USER、provider/native ledger/catalog、本人四app正常入口與正式smoke按有效環境逐項補證，兩環境完整分母不縮。該歷史checkpoint當時Portal A consumer只有parser/client初稿，未接exchange／測試；local既有NOLOGIN owner group-session僅readonly前置，sourcewrapper及target/proof尚待，不推論已primary mutation；這些舊source待辦不作當前狀態。

新 mode 補強：`test:dev-040:r2` 458＋18共476 PASS；actual fixed Job transport override／unknown execution reuse／mixing拒絕3項PASS；production-tool hermetic staging3＋database/readback10 PASS，使用task-owned exactlocked pg8.21 closure，canonical node_modules不變。GCS／metadata／Run API為隔離 doubles；source proof可支持packaging與guard，不支持實際provider執行。closure606,223 bytes清理遭自動核准審查拒絕而保留，lease已釋放，詳DEV070§20。

2026-11-06歷史checkpoint（由66c修正／26d merge後CI接續）：已提交78076616d893f1dc828731a1079a793021528938，required [CI42121234195](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/42121234195) terminal SUCCESS：app220files／1397passed／7conditional skips、Node61、release458＋contracts31（共489）、rotation61＋26、packaging3＋10、abort6、build／boundary／runtime及三toolimageimports。新增必跑ephemeral PG18 exact3 owner-bootstrap＋046 component SQL PASS，涵蓋owner/body/ACL CAS、actual restricted roles拒絕、exact2 bindings／immutable receipts／replay／rollback／窄ACL；FMS ABI stubs，不冒完整Platformfoundation／FMS consumer。913d431／CI42119330925 SUCCESS是前一checkpoint；保留c5首CI42116668770因sudo -E環境遺失而SQL前失敗；913修explicit env allowlist／service netnamespace，不改046真loopback guard。

DEV070§22 actual readonly CLI plan已核canonical refs、OS postmaster、actual runtime／NOLOGIN owner資格及真Google migrator OIDC，ledger40／raw042 preserve／pending044+045；初次CREATE保留字alias失敗修後成功，沒有primary mutation。新local intent adapter source/mock Node13（原7＋新增6）／contracts31、TypeScript／diffcheck PASS；已提交78076616，required CI42121234195 terminal SUCCESS。驗收包含typed intent／≤15min／source-CAS／exactEmployee/DirectoryKey/knownPrincipal或null、credentials拒絕、一次admit/revoke、expired/revoked/drift拒絕、unknown COMMIT→status、pending與ack區分；只call既有045窄函數，不授root或產human token atrest。044/045/046及packets bytes不變，既有native SQL證據可重用。

歷史780後P2增量（後已由66c CI42124604384及merge CI42130394177成功覆蓋）：standard status --plan抽共用receipt reader並與commit replay共用，對照input／column／response plan hash、commandId及實際046 shape，owner Node15／contracts33 PASS；原plan合法／查無null、samecommand變造plan與partial／mismatched storedreceipt拒絕、unknown COMMIT不自動重送已定向驗證。existing PG18 component新增讀actual046 receipt與變造plan拒例當時待新CI，後已成功，044/045/046不改。plan/status是SQL只讀，但既有neutral inspect可刷新同ownedcluster controlrecord metadata及plan可寫create-only output；不改profile/target、不啟停runtime。

下一步：原Luna reviewer delta已CLOSED，無剩餘必修P1/P2；PR213已merge且合併後required CI成功，再由主控join actuallocal prerequisites／fresh owner plan與精確bridge；之後指定本人intent→真Firebase Google／freshDWD→completion→OIDC HTTP/Platform eligibility／consume／Orgack→正常四app session及FMS sameactor ownledger／adoption。actuallocal與production兩環境產品驗收均為NOT_RUN／未完成，尚無primary ownership／DDL／registry／ledger／intent／grant寫入或正式發布；不得以mock、readonly前置或component PASS替代。兩環境完整分母及既有source／隔離證據沿原範圍保留，不為新SHA重跑未變部分。


2026-11-06 D70-10最新增量（詳DEV070§23，更新上述歷史NOT_RUN）：normal tool rotation已APPLIED，a669 release42146303437正式39＋042／044／045共42rows成功；candidate／entrypoint後governance_session ORGMASTER_SOURCE_UNAVAILABLE，verify失敗並FORWARD_APPLIED／PRE_ACTIVATION_ABORTED。045後舊writer拒絕，舊revision100%／無tags、禁止SQLrollback。本次source修復缺v3時固定probe選v2、v3存在失效不降版，新增12unit與required既有PG18service的10案真SQL相容性／ACL／唯讀交易向量。完整app1409＋Node61／release493、build／DBboundary／packaging13 PASS；CI／review及正式新artifact／smoke待驗，不能標正式PASS。PG fixture僅projection-shaped SQL contract，非fullproducer DDL或真人。localDDL／首位intent／grant／真Google／nativeack／正常四app UI及完整兩環境驗收分母保留；第一個有效失敗與APPLIED正式ledger不可回寫成NOT_RUN。


2026-11-06 local-owner新首敗／v2修復（DEV070§24）：主控回報正式Org24ff019 RELEASED／100%，與地端未完成分開。local normal owner freshplan7fe8982f後commit genericUNAVAILABLE，native ERROR是070因writer已有new-owner grantee而ACL2→1被literal cardinality誤拒；立即normal只讀status40／raw042／bridgefalse／receiptnull，無blind retry。070原040cdcc source、過期plan、044045046／raw042／業務／privatepointer不動；新增exact071，expected與actual按真正owner替換後grantor＋grantee＋privilege／grantable OR精確等價，其餘hash／body／definer／config／CAS／target／receipt不放寬。Node16／contracts34／TypeScript／boundary及self-tests8 PASS；必跑原GHA PG18 lane加native13案（含070原形狀FAIL／071PASS及extra/lost ACL／grantoption／body／foreignowner／target拒絕），CI與primary實際071／046安裝仍待證。沒有本slice localPG／npmci／fullappbuild／primarywrite；保留unknown COMMIT→status、不改舊收據，source／fixture不作本人兩環境PASS。
