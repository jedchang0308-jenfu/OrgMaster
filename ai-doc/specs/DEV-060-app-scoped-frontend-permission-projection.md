# DEV-060：OrgMaster 地端 SSO 與應用內單一前端權限投影

- 現行切片（2026-10-30）：§13的local Principal sandbox仍在進行；主責回報真 PostgreSQL forward batch `5425902e-efca-4e9f-b8ec-f3a8d1364963` 已 audit-bound、舊批次保留 retired、fixture hash 不變，session GET 200。Chrome 組織圖／員工／職位各一筆 projection request 均 200。此證據限於已跑案例，不代表 lifecycle、完整 allow/deny、PR／CI 或 release 完成；§12的既有成果維持前階段範圍。

- 文件成熟度（§12 前階段）：Source / Local Acceptance Complete；原契約驗收範圍保持不變。
- 執行狀態（§12 前階段）：RD Self-check Passed / Local Acceptance Passed / PR Review Pending；真實 non-production activation DEFERRED。
- Native task：ORGMASTER/DEV-060#frontend-permission-projection。
- 跨專案主控：JENFU/DEV-021。
- 建立日期：2026-10-28（Asia/Taipei）。

人類已確認：目標採真實 non-production SSO 與 ADC impersonation，不新增永久 fake SSO；server 撤權立即生效，前端於下一次受保護操作收到 403 後失效 projection；non-production IAM 與真實外部 Chrome SSO journey 拆到另一個 session。本次只交付 source、local runner、deterministic SSO contract tests 與 permission projection。

## 1. 交付結果

在 OrgMaster 專用工作樹內同時交付：

1. 預設 http://localhost:1010、可由本 session 暫時覆寫為 http://localhost:12010 的可靠 local entrypoint。
2. 沿用既有 jenfu.sso-handoff.v2 的 Platform SSO callback，建立 OrgMaster 自己的 HttpOnly session。
3. authenticated app shell 只取得一次 OrgMaster global permission projection；導覽、module entry 與同 scope action 透過一個 provider／hook 讀取。
4. employee、management-method document 等 resource-specific capability 繼續由原 endpoint 回傳並由 server 授權，不為追求單一 request 而混成全域權限。

本任務不改 Platform 或 AI-PDM repo，不新增 Position 自動配權，也不把前端 snapshot 當成安全邊界。

## 2. Current-code inventory 與合併判定

實作前基線已查證：

- src/auth/AuthGate.tsx 已在持久 shell 取得目前 session，並區分 local development profile、Platform SSO 與 unavailable。
- src/components/GovernanceCenter.tsx 每次載入／refresh 會同時呼叫 loadGovernance() 與 loadGovernanceSession()；/api/orgmaster/governance/session 回傳 governance manage／publish／simulate 等 global capabilities。
- employee identity／number 管理 endpoint 回傳的是特定 employee 的 capabilities；management-method /session 與 document response 回傳的是該 module／document 的 create、edit、publish-readability 等能力。這些不是與 global projection 完全相同的 scope。
- AuthGate、AccountMenu 與 DirectoryDetailPanel 使用 auth／feature state，但目前沒有可供整個 app shell 共用的 OrgMaster permission projection。

因此第一切片固定為「一份 global app projection + 保留 resource projections」：

- 收斂 GovernanceCenter 的 global session request，並讓導覽／module entry／同 scope action 可共用。
- 不移除 resource endpoint 回傳的 capability；它們可與 global projection 共同決定 UI，但 server response 永遠優先。
- 若實作盤點再發現 consumer 綁定 workspace、department、employee 或 document，標記為 resource scope，不納入 global provider。

## 3. 責任與安全邊界

- OrgMaster 擁有 Principal／Employee、有效 role assignment、scope、期限、撤權與稽核；Platform 只擁有登入與 session handoff。
- Position、部門、組織圖與任職是組織主資料，不因存在某職位就自動產生 App grant。
- Provider 只投影 applicationId=orgmaster 的已發布 permission；不得回傳 AI-PDM、FMS、ProJED 或其他 App 的 capability。
- UI 可用 projection 決定顯示、停用與說明；route／API／mutation 必須重新驗證當下 verified session、scope 與 resource。
- 組織工作區的索引與版本文件每次讀取都要求目前已發布且仍有效的 OrgMaster 全域角色。AI-PDM 等其他任用可維持身分驗證，但不授予組織工作區讀取權。建立草稿、儲存版本與變更版本清單另外要求 `orgmaster.governance.manage`，Cloud SQL 寫入在既有持久化交易提交前重查授權。
- 「OrgMaster 工作區唯讀」沿既有角色目錄、指派與治理發布生效。此角色不得加入操作權限，指派必須設定截止時間。到期或撤銷後，仍持有有效登入工作階段也無法再次讀取工作區。
- Snapshot 不含 role assignment 明細、Position、subject、token、cookie 或其他 App grant；只傳最小 permission boolean 與追蹤欄位。

## 4. API contract

沿用既有 GET /api/orgmaster/governance/session，升級為 app projection owner，不新增語意重複的第二個 permission endpoint。回傳形狀固定為：

~~~ts
type OrgMasterPermissionCode =
  | 'orgmaster.governance.manage'
  | 'orgmaster.governance.publish'
  | 'orgmaster.governance.simulate'
  | 'orgmaster.identity.view'
  | 'orgmaster.identity.refresh'
  | 'orgmaster.employee-number.manage'
  | 'orgmaster.identity.invite'
  | 'orgmaster.identity.link'
  | 'orgmaster.identity.invitation.manage'
  | 'orgmaster.management_method.create'
  | 'orgmaster.management_method.read_readable'
  | 'orgmaster.management_method.read_draft'
  | 'orgmaster.management_method.edit_draft'
  | 'orgmaster.management_method.manage_read_availability'
  | 'orgmaster.management_method.manage_metadata'

type OrgMasterPermissionProjectionV1 = {
  contractVersion: 'orgmaster.frontend-permission-projection.v1'
  applicationId: 'orgmaster'
  principalId: string
  generatedAt: string
  governanceRevision: string
  permissions: Record<OrgMasterPermissionCode, boolean>
  management: { crossAppOverride: boolean }
}
~~~

契約規則：

- permission code 必須由現行 ORGMASTER_PERMISSIONS canonical catalog 推導，禁止在 route 與 UI 各維護一份手寫清單。上述 union 是本切片預期輸出，實作以 canonical typed source 為準。
- 對 verified principal 使用現行 published governance evaluation；development profile 沿 developmentPermissionForActor，不可另設 bypass。
- 無 session 為 401；verified session 但 permission false 仍回 200 projection；governance／identity authority 無法取得為 503，不回 all false。
- Response Cache-Control: no-store；第一切片只在 React provider 記憶體保存。
- 現有 GovernanceSession 的 manage／publish／simulate consumer 改讀 typed permission code，不保留第二套 boolean alias。
- 實作盤點補正：既有財務初始授權入口使用的 crossAppOverride 仍由 hasCrossAppOverride server guard 計算，以 management.crossAppOverride 回傳；它是 OrgMaster 自己的治理能力，不包含外部 App 的 capability。actor 的 employeeId 沿既有 AuthGate session 取得。

## 5. 前端 provider contract

新增 OrgMasterPermissionProvider 與 useOrgMasterPermissions()，放在 authenticated AuthGate 內、ProtectedApp 外；同一 shell 只存在一個 provider instance。

State：

- loading：初次取得中；保持 module entry／action 版面穩定，不把未知顯示成 denied。
- ready：含 projection 與 typed selector，例如 allows(code)。
- unauthenticated：endpoint 401；交回既有登入恢復流程，清除 snapshot。
- unavailable：503、timeout 或 contract mismatch；提供明確 retry，不產生 ready all-false。

Provider 必須：

- 以 principal ID 綁定 snapshot；principal 改變、logout 或 provider unmount 時立即丟棄。
- 對同一 shell 的 concurrent consumer 做 in-flight dedupe；route／module 切換不重新 fetch。
- 暴露 invalidate(reason) 與顯式 retry()；OrgMaster 完成會改變已發布 permission 的操作後 invalidation 一次。
- mutation 若回 403，先失效 snapshot 並提示權限可能已變更；不得自動重送非冪等命令。
- unmount／principal switch 後，舊 request 的 late response 不得覆寫新 state。
- 不使用 localStorage、sessionStorage、BroadcastChannel、Service Worker 或跨 App store。

## 6. Local SSO 與 runtime profile

下列為下一個 non-production activation session 的固定埠設定；本次只完成 config contract 與 deterministic tests，不建立／修改 service identity 或 IAM：

~~~dotenv
ORGMASTER_PUBLIC_BASE_URL=http://localhost:1010
ORGMASTER_JENFU_SSO_HANDOFF_MODE=on
ORGMASTER_JENFU_SSO_BROKER_ORIGIN=http://localhost:1000
JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT=<orgmaster-nonprod-service-account>
~~~

未來 activation 使用 12010／12000 的 exact origin；一次驗收不得混用 localhost 與 127.0.0.1。Local service token 使用 ADC impersonation，不接受 key file；production／Cloud Run 仍禁止 development impersonation path。本次以 injected token provider／handoff fixture 驗證相同 handler，不以 fixture 宣稱真實 SSO。

`npm run dev:local` 使用目前工作樹的單機 1011 入口；整合 1010 由 Platform 啟動。工程入口保留 `node scripts/dev-local.mjs --port 12010 --no-browser` 與 check-only。Windows child process 使用 npm.cmd 或等效可執行入口，避免 spawn EINVAL。只停止已驗證屬於本工作樹的 PID。

OrgMaster runtime 只使用 disposable／task-owned data；不得把 production 或 persistent staging database 當 fixture。SSO callback 建立 App-local session 後，permission endpoint 不應依賴 Platform runtime 持續在線。

## 7. 預定程式修改面

| 檔案／模組 | 修改目的 |
|---|---|
| .env.example | 預設 origin 改為 1010，補 local SSO／impersonation 說明但不放真實 identity |
| package.json、啟動本系統.bat、停止本系統.bat、本系統狀態.bat、scripts/dev-local-entry.mjs | 無參數及 solo 走自有 1011 本機登入，joint 走 1010 中央交接。2026-12-09 舊 local-sandbox-client wrapper 已退場；工程 dev-local.mjs 不再載入相鄰 Platform。原生 local-host 提供同工作樹／模式狀態及正常停止，沿 PID／啟動指紋及 runId 拒絕錯誤 owner；舊登入模式不算 solo 就緒。 |
| server/orgmasterGovernanceApi.ts | 將既有 /session 回應升級為 typed app projection；沿現行 actor／published permission evaluator |
| src/governance/apiClient.ts | 定義 v1 contract、runtime shape validation 與錯誤分類 |
| src/auth/OrgMasterPermissionProvider.tsx | provider、selector、dedupe、invalidation、late-response guard |
| src/auth/permissionContract.ts、permissionInvalidation.ts | canonical typed contract、runtime validation、同 App 記憶體內失效通知 |
| src/governance/aiPdmCatalog.ts | 保留 canonical permission code literal type，server／UI 共用 |
| src/App.tsx | 在 authenticated shell 掛載唯一 provider |
| src/components/GovernanceCenter.tsx | 移除 direct loadGovernanceSession；改讀 provider，publish／403 後 invalidation |
| 導覽／module entry 的實際 consumer | 只改接 global permission；resource-specific capability 保持原資料流 |
| src/accountEnrollment/apiClient.ts、src/managedIdentity/apiClient.ts、src/managementMethods/apiClient.ts | 401／403 通知 provider 失效，保留原 resource response 與命令語意 |
| vite.config.ts | 使用 worktree 自有 .codex-tmp/vite cache，local runner 採 runner config loader |
| server/orgmasterGovernanceApi.test.ts | projection allow／deny、401／503、development actor、無 Position 自動授權 |
| src/auth/OrgMasterPermissionProvider.test.tsx | dedupe、principal switch、retry、unmount、late response |
| server/orgmasterSsoHandoff.test.ts、src/auth/AuthGate.test.tsx | 1010／12010 callback、SSO login、logout／account switch 與錯誤語意 |

若最新官方基線已新增同責任 provider 或 endpoint，優先合併到現有 owner，不建立平行檔案。

## 8. 實作順序

1. 先把本文件與 task index 做成文件 commit，fetch 後安全更新 branch；不得從 dirty 主工作樹整包搬移。
2. 完成 1010 default／12010 override entrypoint 與 .env.example，以 check-only 驗證 port ownership。
3. 在 server 建立 typed projection response 與 shape test；先證明 200 denied、401、503 不混淆。
4. 建立 provider／hook，完成 in-flight dedupe、principal binding、invalidate／retry、late-response guard。
5. 改接 GovernanceCenter 與確認屬於 global scope 的 navigation／module consumer；保留 employee／document resource capabilities。
6. 以 deterministic principal A／B、injected service token 與 handoff fixture 驗證 callback、local session、logout／account switch；不得新增產品 fake-login bypass。
7. 跑 focused tests、build 與三畫面 permission-provider browser acceptance；1010 固定埠只驗 runner／UI。本次不執行真實 Platform SSO browser journey。

## 9. 驗收案例

### 9.1 本次 source／simulated acceptance

1. Injected service identity + deterministic handoff 建立 fixture A 的 OrgMaster local session，不連線或變更 Cloud IAM。
2. app shell 首次只呼叫一次 /api/orgmaster/governance/session；切換治理、員工身分、管理辦法三個畫面不因 route／module mount 重取 global projection。
3. Governance navigation 與 manage／publish／simulate action 對同一 permission code 結果一致。
4. management method document／employee resource capabilities 仍由其 server response 決定，不被 global provider 誤放行。
5. 200 + false、401、403 mutation、503／timeout 有不同 UI 與測試結果；503 不得變成 ready all-false。
6. governance publish／active version 變更後只 invalidation 一次；下一次 snapshot 使用新 revision。
7. server 在 stale snapshot 下回 403 時，UI 清除舊 projection、顯示訊息，不自動重送命令。
8. fixture A → B 後，不顯示 A 的 navigation／action；A 的 late response 不能覆寫 B。
9. callback state／PKCE／audience／service identity／account conflict negative cases保持 fail-closed。
10. Position、department 或 org chart 變更本身不產生 permission allow。

### 9.2 下一個 non-production activation session

真實 Firebase principal A／B、OrgMaster service identity 的 ADC impersonation、Platform 1000／12000 → OrgMaster 1010／12010 的外部 Chrome journey、global revoke 與 direct-entry equivalence 本次均為 `DEFERRED / NOT_RUN`。缺少 IAM 時由下一個 session 另行取得 exact project／authority，不回頭擴張本次 source scope。

## 10. RD 驗證與證據

2026-10-28 RD 自查；工作樹 `C:\VIBE CODING\.worktrees\OrgMaster\dev060-app-permission-provider-20261028`、branch `codex/dev060-app-permission-provider`。原 source checkpoint `da5ee08f2e7b90e8cb1619619bbc97c315447343`，文件修正 HEAD `d1919a70d29ed78dd58deefb057386a62c14ae7e`；其後 browser 發現提示推動工作區高度，已以單一 positioned feedback 修正，並在兩埠驗證 app top=0、無 document-height overflow。最後產品修改僅 provider feedback／CSS；之後的 test、runner 與文件不改產品行為。

已實作 canonical versioned projection、唯一 authenticated-shell provider、global consumers、publish／active-version 與 resource API 401／403 invalidation；保留 `management.crossAppOverride`、AuthGate actor、resource response 及 server 當下授權，沒有新增產品 fake login。

| 檢查 | 實際結果與限制 |
|---|---|
| 最後 source typecheck + client/server build | PASS；`tsc --noEmit`、Vite client build、Vite SSR build，兩個 Vite 階段使用 `--configLoader runner` 避免共享依賴 cache。UI 修正後重驗，見 `tmp/dev060-post-browser-build.log`；既有 chunk-size warning 保留。 |
| 最後 provider／治理／module focused checks | 3 files、24 tests PASS；含 publish 後 revision-2、activation 後 revision-3 的 state readback。 |
| 恢復後 focused contract／provider／治理 checks | 10 files、110 tests PASS；其後受影響部分由上一列重驗。 |
| SSO negatives／server projection／module entry | 3 files、56 tests PASS；與其他 focused suite 重疊，不相加。 |
| 全 app suite | 188 files PASS、2 skipped；1090 tests PASS、5 skipped。此證據早於最後局部修改，只重用未受影響範圍；跳過案例未列 PASS。 |
| Auth suite／launcher | auth 5 files、35 tests PASS；launcher 10/10 PASS。後續未改 auth handler 或 launcher。 |
| 1010 default／12010 override | 兩個 task-owned runner 實際啟動，HTTP 200 與 exact-worktree listener PID 查證通過；結束後兩埠皆 AVAILABLE。 |
| 1010 local browser | **10/10 PASS**；1440×900、Chromium 153.0.8010.12，manifest `output/playwright/dev060/1010/2026-10-28T12-36-30-967Z/manifest.json`。 |
| 12010 local browser | **10/10 PASS**；同 viewport／browser，manifest `output/playwright/dev060/12010/2026-10-28T12-38-10-054Z/manifest.json`。 |
| PR／required CI | [Draft PR #186](https://github.com/jedchang0308-jenfu/OrgMaster/pull/186)。`d1919a7` 的 Production Source QC PASS；後續最新 HEAD 狀態以 PR 為準，本機 RD 自查不宣稱獨立 QC。 |
| 真實 non-production IAM／ADC／外部 Chrome SSO | 依原決策 **DEFERRED / NOT_RUN**；沒有正式環境操作。 |

### 10.1 原第 9.1 節驗收對照

| 原案例 | 本次實際證據 |
|---|---|
| 1：injected identity／handoff／App-local session | 1010／12010 deterministic HTTP A/B callback、HttpOnly local session、broker-independent session read、logout PASS；不冒充外部 SSO browser journey。 |
| 2：三畫面共用一次 global projection | 兩埠治理、員工、管理辦法切換後，首次 shell projection request count=1。 |
| 3：navigation／actions 一致 | typed selector、治理 action／module focused checks，加上 browser ready-denied 停用同 scope 入口；workspace／resource 自身限制仍保留。 |
| 4：resource capability 不被 global 誤放行 | 兩埠管理辦法 create=false 與 employee identity resource actions=false 的 UI 測試 PASS，global admin allow 仍無法產生資源 action。 |
| 5：200 false／401／403／503／timeout 分開 | 兩埠 ready-denied 無 retry error、401 清 shell 並提供登入恢復、503／timeout 顯示 retry、403 顯示撤權提示；各有 screenshot／status 紀錄。 |
| 6：publish／active-version invalidation | 兩埠各操作只增加一個 projection request；focused state readback 使用新 revision。 |
| 7：stale projection 下 403 | 兩埠真實 client 對 injected 403 的命令只送一次，provider 失效、入口停用並顯示提示，未重送命令。 |
| 8：A→B／late response | 兩埠既有 development profile A logout／B login 後無 A 的治理入口；principal switch／unmount／A late response 由 provider focused tests 查證。 |
| 9：SSO negative contracts | state、audience、PKCE、service proof、account conflict HTTP／contract tests fail-closed PASS；真實非正式 IAM journey 仍在第 9.2 節 deferred。 |
| 10：組織主資料不自動授權 | verified published grant 撤銷後，即使加入 Position、department、任職與組織圖來源，server projection 仍全 denied。 |

Browser evidence 為 **LOCAL_SIMULATED**：既有 administrator／employee development profiles；permission status／revision、no-op publish／activation 與 rejected mutation response fixtures；resource-denied fixtures；為顯示既有員工身分 UI 而在測試頁面注入 employee-number feature discovery。未新增產品 fake-login／authority bypass，沒有 token／cookie／ADC／驗證碼紀錄；sample data 僅在此工作樹的 `data/`，有 `.dev060-disposable.json` marker，保留未刪除。Browser runner 已收斂為 `scripts/dev060-permission-browser.mjs`，拒絕未知 data 或非 exact-worktree runtime；需由 Host 供應既有 Governor session／script binding 後執行。

### 10.2 首敗、來源與資源收尾

- 首輪 unit 68 PASS／27 FAIL（舊 session owner fixtures）與一項 5s timeout 的後續獨立失敗均留在 `tmp/`；改接 provider、沿專案 30s timeout 重驗後通過。
- Windows PID 查詢 5s timeout 的兩次失敗由 readback 證實；改為有界 15s 後真實 listener 測試通過。
- 第一個 browser failure 保留於 `output/playwright/dev060/1010/manifest.json`、`failure.png`：fresh workspace 首次並行初始化先 500 後 200，permission session 200、無 pageerror。先以單次 API bootstrap 完成 fixture，再顯式等待 workspace ready；沒有放寬授權或省略案例。早期 8-case、9-case 與最終 10-case 各自保留 timestamped evidence，未覆寫首敗。
- 依賴沿 exact-lock 現成 release-worktree junction 重用，450 個實際 package manifest 無版本差異、44 個 optional package 缺省；未安裝套件。初次共享 Vite cache 留存未刪，後續使用 task cacheDir／runner loader。
- 原 build／integration 預檢 BLOCKED 不是產品失敗。人類其後明確接受本次容量風險，原 session `a5bea155-2945-48dc-83e9-f9eaaedce5f8` 取得 HUMAN_RISK_ACCEPTED。
- build lease `a63ad416-95f5-4eb3-83eb-1b4a3868c8fe` 與既有 10 GiB browser lease `2cf54726-5b41-4d1a-bd1f-96531cbb6685` **均 RELEASED / completed**；主控已明確將 UI 修正後 build refresh 納入同一 10 GiB integration 範圍，未建立第二個 concurrent reservation。
- 自有 listener PID／Chromium 皆停止並解除 fingerprint 登錄，1010／12010 已釋放；其他 session／專案未被停止。原 `tmp/dev060-main-handoff.md` 留存 exact SHA、PR／CI、manifest、lease receipt 與保留資料責任；`tmp/` 未加入 PR。

本次 source／deterministic／local UI 範圍已完成；PR review／最新 required CI 沿既有流程，不 merge／release。真實 non-production activation 維持第 9.2 節 **DEFERRED / NOT_RUN**，未縮減原驗收分母。

## 11. 完成與停止條件

完成條件：

- 1010 default／12010 override 可由 task-owned entrypoint 啟動且不干擾未知 process。
- SSO callback 與 app-local session 的 deterministic focused tests 通過。
- global provider 只有一個 owner，已知 consumer 不再 direct fetch 同 projection；resource projections未被錯誤合併。
- 401／403／503、fixture switch、invalidation 與 late response 均有 focused test及 local UI 結果。
- 真實 non-production IAM、ADC impersonation 與外部 Chrome SSO 明確為 `DEFERRED / NOT_RUN`，不列入本次 PASS。
- 本 repo diff、測試與 PR 可獨立於 Platform／AI-PDM review。

遇到下列情況只停止受影響動作並記回本 DEV：

- consumer 實際屬於不同 application／workspace／employee／document scope。
- server authorization 缺失，或 projection 需要新增資料庫 schema 才能計算。
- local test 會寫入 production／persistent staging，或需要下載 service-account key。
- 任何 non-production／production IAM、Secret、credential authority、authorized domain 或 production runtime change；本次一律 deferred。
- 工作樹出現未知且與本任務檔案重疊的修改，或 port owner 無法驗證。

資料庫 migration、IAM／Secret、正式資料、production deployment、真實 non-production SSO activation、其他 App provider 及跨 App cache 均不在本任務。

## 12. P5 續授權 checkpoint（2026-10-28）

使用者已指示續做真實 non-production SSO 及三 repo protected merge，並完成 ADC 授權；前文 P5 deferred 是先前階段快照，現行整鏈狀態以 Platform DEV-021 §12 為準。沒有 production release／資料／IAM／Secret 授權。

本輪修正 owner transform，限制 001–009 歷史 owner rebind 並保留 ACL recipients，010 之後只 unwrap；既有 001–010 package hashes 不變。46 項相關 source／runner tests 與 DB boundary 通過，獨立唯讀 cross-review 無阻擋。主控按原始來源順序在 task-owned 15432 cluster 修復 23 項受影響 Platform-role ACL（包含 REVOKE），未重播 migration 或改舊收據。

真實 SSO 後 `/api/auth/me` 已確認 Principal A、沒有 developmentProfile；SSO 模式的 profiles endpoint 404。AuthGate 先驗證真實 session，server 及下游 resolver 不再讓 dev cookie／headers 覆蓋真實 Principal，logout 使用正常撤銷路徑；純 local 角色模式保留。113 項相關測試與型別檢查通過。正常 workspace／permission projection 200，Platform 全域登出後 OrgMaster `/me` 及 projection 401。

隔離 workspace fixture 曾缺合法 manifest entry 與預設層級，已使用 owner factory 修補，不改產品 guard 或角色。三視圖切換只有一次 projection request；既有 session 直接進入 App 與 Portal SSO 的 permission map 相同。錯誤 callback 400，原 Principal 不變；SSO 模式 dev profiles 404。兩個真實 service-identity／audience 負測均在 broker 回 401。

使用者已明確決定 Principal 撤權案例待補：目前 Firebase A／B 不具有 managed-identity lifecycle 資料，現行 owner API 禁止直接停用 active admission；未用登出、app-grant withdrawal 或偽造 AAL2 代替。其餘本輪 P5 項目已完成；Cloud SQL IAM、Google Workspace 端登入及完整業務流程不在本次通過聲明內。

本任務 Chrome、三個 App 與 PG15432 已按指紋停止，12000／12010／12020／15432 釋放；12 個尚待釋放的 runtime registry records 已核銷，capacity lease 釋放、session ended。資料／私密設定與 ignored 證據保留供後續，未入 Git。最新 required CI／merge 狀態以 PR #186 provider 為準，沒有 production 變更。

<a id="local-synthetic-fixtures"></a>

## 13. 現行切片：版本化虛構身分與生命週期fixture（2026-10-29）

Native=`ORGMASTER/DEV-060#local-synthetic-fixtures`；跨專案來源=`JENFU/DEV-021#local-principal-sandbox`。共用契約與A～J任務鏈唯一維護於Platform `ai-doc/specs/DEV-021-platform-app-permission-projection-contract.md` §14，本文只定義OrgMaster責任。參與者是Platform DEV-021、PDM DEV-126與FMS DEV-069；DEV-057不重開，DEV-059保留既有正式FMS producer來源。

### 13.1 Fixture owner與版本join

OrgMaster提供版本化synthetic Principal／Employee／company／role assignment／scope／grant及其lifecycle資料，供Platform local issuer與App server透過typed contracts消費。OrgMaster不簽發共用session；App capability由各App定義。正式canonical人員資料與原writer保護維持既有責任，日常fixture不讀取或複製正式任用、provider session、密碼或credential。

fixture manifest至少含common contract version、fixtureVersion／既有規則下的內容hash、sandboxId／generation、catalog version／catalogSha256／roleDefinitionHash、來源定義版本；每個scenario含虛構Principal／Employee、identityIssuer／subject、company、有效scope／role／grant、期限、authEpoch、accountLifecycleVersion／profileVersion及預期狀態。case可有意配置invalid／expired／revoked，但不得把缺失資料自動補成active。

PDM定義沿`ai-pdm.role-catalog.2026-10-10.v7`九角色；owner檔為`config/catalogs/ai-pdm-role-catalog.v7.json`，reader在`server/aiPdmRoleCatalogRepository.ts`。FMS沿自己的版本catalog／protected grants。只同步定義與已審查版本，不同步正式人員任用，也不藉管理職位自動配權。檔案raw SHA與catalogSha256是不同欄位，沿現有validator驗證，不能拿其中一個覆蓋另一個。

fixture importer／bootstrap僅寫task-owned OrgMaster資料，維持typed Principal、scope／期限、CAS、audit及runtime非owner限制；透過版本contract供其他App讀取，不能直接寫PDM／FMS core。需要schema時用`db/migrations`新forward-only migration；若純fixture可沿現有factory完成，不為文件新增DDL。

### 13.2 交付切片與驗收

| 待辦 | 依賴與交付 | 完成證據 |
|---|---|---|
| O60-A 來源／定義收斂 | Platform共用profile；核對專屬writer、現有v7及FMS版本、typed readers／fixture factory | 記錄來源與版本join；未混入既有dirty server差異 |
| O60-B 虛構fixture | active／無grant／wrong company／wrong scope／expired／revoked／disabled scenarios，正反資料完整 | parser／owner factory測試及隔離PG typed readback |
| O60-C lifecycle | lifecycle變更傳回Platform權威更新epoch／撤銷，App下次protected request失效；reset與generation一致 | 停用／撤權／期限、CAS、舊session拒絕；故障不產生半套active grant |
| O60-D OrgMaster consumer | 自身AuthGate／App session adapter接common profile，保留唯一OrgMasterPermissionProvider與resource projections | 正常OrgMaster三視圖、換帳號／late response、401／denied／unavailable分流 |
| O60-E PR／CI／地端交付 | 合併本owner切片；可與其他repo獨立交付 | focused tests、typecheck／受影響build、SQL變更時DB boundary；provider required CI與protected master merge；1010／12010交付 |
| O60-F 真實鏈／發布準備 | 若正式producer／consumer受本次影響，驗證真實非正式owner publication及相容性 | 真實身分／授權／撤權獨立證據；local fixture PASS不代填 |
| O60-G 發布／結案 | 自有正式範圍沿DEV-040及`npm run deploy:production`；common任務鏈H～J | 自有source／artifact／native receipt與served version；正式拒絕sandbox、正常OrgMaster權限及受影響FMS contract readback；回復與資源交接 |

現行（2026-10-30）：O60-A已建立獨立writer並核對官方基線。O60-B／D仍為`IN_PROGRESS`：native materializer已加入可驗hash-chain的publication audit event；主責回報真 PostgreSQL forward batch=`5425902e-efca-4e9f-b8ec-f3a8d1364963`、source revision=`99682eed…35a458`、fixture hash不變、舊批次保留為retired、`audit_bound=true`。`/api/orgmaster/governance/session` 回應200；Chrome組織圖、員工、職位各僅發出一次permission projection request且均回應200、無permission error。OrgMaster source範圍50項focused tests與strict TypeScript通過；另一child的7項fake-SQL測試屬合成證據，與主責真PG證據分開。

本輪補充的隔離合成profile lifecycle證據見[Platform DEV-021 R1 JSON](<C:/VIBE CODING/.worktrees/Jenfu-Platform/dev021-local-principal-sandbox-20261029/ai-doc/qa/evidence/DEV021-LOCAL-PROFILE-LIFECYCLE-20261030-R1.json>)：`profile_changed` event=`5f7a9290-7ae1-42ea-8a62-ed6d594e5d75`，lifecycle version 1→2，central auth epoch=3；錯 generation／fixture hash、stale／future version及foreign Principal投影均被拒絕，完全相同的native projection／event重播未再次變更或增加epoch。四個舊App session均401；首輪fresh PDM login的401失敗保留，修復後四個App readback均200。這只證明該isolated synthetic profile、source及runtime；不證明reset／generation完整一致、真實managed Principal、production、IAM或Secret。O60-C lifecycle因此仍為部分進行中；reset與generation案例待驗，真實managed-identity lifecycle撤權沿§12既有決定維持`DEFERRED / NOT_RUN`。

External-specialist來源修正採新增`orgmaster.local-principal-fixtures.2026-10-30.v2`，common envelope仍是`jenfu.local-principal-fixtures.v1`。V2 factory以同一個`createdAt`產生90天project grant；native materializer將有效的內部active sponsor寫入`sponsorEmployeeId`，並設`reviewDueAt = validUntil - 30 days`，同時保留external Employee無department／position／assignment anchor。原v1 builder與既有hash `a4d2ab8fa27246339d8bed2a7a5bc5cd5b27fcb8fc4f4007248f55d87905505f`固定不變；本輪未改寫immutable envelope、既有manifest或generated data。未來若需更新sandbox，應以單一新`createdAt`呼叫`buildLocalPrincipalSandboxFixtureV2({ createdAt })`，將同一時間交給native materializer，並建立新的sandboxId、generation及profile；只發布新的versioned fixture/hash，不覆寫舊生成物。Fixture／native／profile及OrgMaster callback focused tests共27項通過；callback測試使用mock client／pool，只證明v2 fixtureVersion/hash傳入token-proof API，不是live API或DB驗證。本輪未執行build、DB、runtime／cloud或production操作。

O60-C reset／generation、完整allow/deny、PR／required CI及release仍未完成；上述source與隔離lifecycle證據不代填未跑案例，也不結案。共用cluster狀態見Platform DEV-021 §14.14。

### 13.3 Conformance與交付條件

common／fixture／catalog版本hash不符、Principal或Employee停用、grant過期／撤銷、company／scope不符應明確拒絕。fixture endpoint、bootstrap、lifecycle及reset控制面同時要求development＋loopback＋explicit flag；正式／非loopback不可啟用，不能用dev cookie／headers覆寫正式Principal。中央session authority不可用時回unavailable，不自動採用固定角色。

隔離PG需證明typed owner資料實際持久化、contract view／runtime ACL正確、peer core不可讀、lifecycle與audit一致；Chrome證據另證明正常使用入口及單一投影。日常sandbox、真PG、真實Google／owner publication、production各按原證據層記錄。

正式發布輸入不帶fixture資料或local key；需要發布的owner先維持新舊contract相容，consumer就緒才啟用。自有發布失敗依DEV-040既定traffic→tag→entry recovery，不能回退資料或跨改其他App。未受影響正式artifact只需有效相容證據，無需為參與整合重部署。

DEV-060新增切片只有在O60-A～G適用工作完成且主責收到可追溯結果時結案；若已部署但必要功能／撤權未驗，標`DEPLOYED / ACCEPTANCE_PENDING`。正式target或外部身分條件缺少只阻塞相依階段，source／隔離驗證可繼續。現行source／隔離runtime進度沿§13.2及Platform DEV-021 §14.14記錄，正式操作尚未執行。

## 14. FMS 人員任用的 owner workspace

角色版本啟用沿同一OrgMaster own-session writer。正常API以`/applications/financial-management-system/catalog/activation`讀現行版本，`/preview`只讀相容差異，`/activate`帶原requestHash／previewHash／commandId提交，`/commands/{commandId}`查原結果；前綴均為`/api/orgmaster/governance`。舊`catalog/releases/publish` HTTP入口使用相同preview-proof啟用handler，不保留可繞過正常preview的平行HTTP寫入。import准入只允許讀預覽；正式套用須分別持有import、publish、activate三項具名權限，cached replay亦須當下仍有三權。角色缺失若影響任何active-status任用即拒絕，退役仍保留既有任用與authoring catalog lineage；並行版本由原CAS決定唯一成功者。收據與publication／audit原子提交，附加record的完整內容、requestHash與previewHash進同一audit hash；泛用治理讀取不回傳此proof，原Principal仍需catalog.read資格才可查原命令。上述source不是FMS normalized owner receipt或跨系統已啟用證據；尚需FMS server-owned immutable intent、accepted typed owner reader與正常UI交接驗證，完成前保持IN_PROGRESS。

FMS `/admin/users` 由正常 Platform OrgMaster launch 進入 `/fms/role-assignments`。治理操作在 OrgMaster 自有已驗證 session 內完成；不轉貼 FMS actor、不沿用本地 users 或開發身分 headers。普通 FMS 判權仍讀原 Tier-0 投影。

- `GET /api/orgmaster/governance/applications/financial-management-system/employees` 是 `orgmaster.fms-employee-directory.v1`：沿現有 FMS workspace owner role 加 exact-Principal `role_assignment.manage`；只回 employeeId、displayName、未具名權威提供時為null的employeeNumber、active／assignable，以及 directoryRevision、governanceRevision、readAt／cursor。搜尋 q 最多80字，預設20／上限50；cursor綁搜尋與版本。不得回整份組織資料、聯絡或財務個資。
- 既有 role-assignments workspace 回傳目前任用、canonical可指派roles及原preview／publish權限決策。新增任用需在職Employee且角色可指派；撤銷使用既有assignmentId與其Employee／scope／role，停用Employee仍可撤銷既有任用，不藉此開啟新任用。目標與角色均需明確選擇，不預選owner角色。
- preview／publish／commands收據沿原OrgMaster API與CAS、目錄綁定、原子audit及Principal v2 session／epoch fence。收據讀取要求既有FMS任用管理權限，且只解析此App任用namespace；重播仍驗當下publish權限。
- 結果未知時，原commandId／requestHash／previewHash按Principal存於分頁sessionStorage；不存憑證或任用輸入。重新載入後仍先查原收據，not_found不冒稱拒絕或清除；`COMMAND_NOT_OBSERVED`等不確定結果不得改發新命令。資料版本衝突提供重新載入／預覽，不能靠使用者反覆F5。
- 工作區返回入口 `/api/orgmaster/governance/applications/financial-management-system/return` 只使用已設定SSO broker（或明確local sandbox平台origin）組固定Platform FMS launch；不接受request提供目的地。回到FMS後由其原權限provider明確刷新一次。

此接法重用OrgMaster的人類session與寫入權威，不新增delegated-human-session、IAM或Secret。來源、隔離Chrome、真實SSO與正式發布分開驗證，進度只回填原DEV-060／JF-FMS DEV-069與DEV-068。

隔離native initializer可由顯式`fixtureSource.fmsManagement={scenarioId,capabilities}`建立管理測試資料，預設不建立。OrgMaster只接受既有active `human_personal`虛構身分，原fixture的公司只接受固定FMS業務ID `jenfu-machinery`／共同隔離ID `company-jenfu`，原fixture與native policy均須有company-jenfu workspace有效`role-owner`；capabilities只限原FMS任用兩項及十項protected operations，逐項明列、不得重複。grant綁其exact Principal／Employee及原任用期限，納入同一policy publication／audit與artifact source hash；不由HTTP／runtime呼叫，不更新既有publication，不授予PDM override或system_admin。非owner、錯公司／scope、停用或不支援capability拒絕。一般財務身分的403案例保留，新增管理fixture只供允許案例。

Platform地端runtime的fixture readiness與bootstrap精確驗證分開：bootstrap仍以原publication／grantVersion逐欄比對；runtime可接受較新native publication中語意完全相同的任用。grantVersion對齊已驗證的現行出版版本；OrgMaster自身虛擬catalog的id／整份policy hash可隨新版更新。FMS catalog version／content hash也可隨較新publication前進，但舊grant必須逐欄符合immutable scenario fixture（僅grantVersion可對齊原版本）；再與現行owner grant完整比對。角色definition hash、公司／scope、status與有效期、Principal／Employee、lifecycle／epoch仍固定；任用撤銷、新增／改角色、偽造舊catalog hash或同版本漂移不得取得fixture准入。其他外部App catalog檢查不變，不重寫fixture、已套用publication或舊收據消除差異。

OrgMaster的auth mode只驗runtime target／listener／私有profile與既定catalog配置，不逐一讀全部scenario的任用資格；單一Principal無任用或已停用不使其他人登入入口關閉。每次session仍驗native Principal／Employee／epoch、immutable fixture identity與lifecycle/session binding、有效owner publication及中央introspection。業務權限由原生current owner projection／每次操作writer判定，不能以初始fixture grant等同登入服務配置。中央明確401／403拒絕映射為該session失效；真正authority／target不可用仍503。bootstrap精確內容驗證保留。

2026-11-01 續作：已接收並保存 FMS 原始 checkpoint（intentId／operationId／inputHash、身分、來源與四項 expected revision），新收據封存採 orgmaster.sorted-json.v1，避免 jsonb 鍵順序影響讀回。一般 migration 041 提供僅供 FMS runtime SELECT 的 versioned receipt／current-binding views；manifest 以完整檔案 bytes SHA 綁定。新增正常 catalog-activation 畫面，只接受伺服器配置的 FMS origin 與原 opener／nonce，仍由 OrgMaster 自己的 verified session writer 寫入。10 分鐘只限制新 intent 准入；原命令逾期後仍可唯讀恢復。此切片的 source／unit 檢查已完成；原生 PG、Chrome 整鏈、CI 與正式啟用尚待完成，DEV-060 保持 IN_PROGRESS。

中央啟用交接允許瀏覽器未保留 opener：FMS 只向自己建立的固定 OrgMaster origin 視窗傳送資料；OrgMaster 首次 init 綁定唯一來源視窗與 nonce，後續不得更換。此通道不傳遞人類憑證或授權，實際寫入仍由 OrgMaster verified session／三項 protected grants 判定。FMS capabilityIds 的完整空陣列表示不授予能力，接收端須原樣保留；缺欄位或 null 仍拒絕，不補預設能力。原生驗證首次 422 已保留，修正後整鏈讀回尚待完成。

2026-11-01 R12／R13 續作：正常外部 Chrome／synthetic SSO／隔離 PG 已完成交接、預覽、OrgMaster單次啟用與 FMS typed recovery confirmed／active，原 operation 為 `7cfd0bcf-5213-474a-bc2d-bf15bcd694fd`。041 view讀回一筆applied，FMS保留首次422的issuer與新issuer，只有一筆immutable confirmation。撤銷任用保留原catalog快照，驗證僅接受受publication hash與audit約束的歷史catalog；恢復任用不得沿舊目錄繞過當前角色檢查。已驗新SSO讀新目錄與revoked身分FMS入口拒絕。正式041／新目錄發布及完整DEV-068／DEV-065驗收仍待，以上不代表正式發布完成。

FMS 視窗未回覆 issuance 時，OrgMaster 的15秒等待只解除介面忙碌，保留原 operation 查詢並標示未知；不宣稱伺服器拒絕、不取消已離開分頁的 FMS 寫入、不重送。等待結束後忽略晚到的 issuance，避免背景新增 OrgMaster activate；已收到 checkpoint 並送出的 activate 不受此介面計時器中止。此分支由 React／mock transport 測試驗證，尚非新增 Chrome 或正式證據。

正式伺服器在 `NODE_ENV=production` 且 Cloud Run `K_SERVICE=orgmaster-prod` 時，預設使用既有 FMS canonical origin 與 formal realm；其他環境仍使用明確設定。顯式 local 或無效 override 在正式環境會拒絕，不能退回預設值掩蓋設定錯誤。此部署預設已有來源單元測試，正式 provider／整鏈證據另驗。

### 14.1 migration 041 專用正式發布 lane

正式 migration 041 只能由 `deploy:production -- --dev060-fms-catalog-activation-append --dev060-infra-ref=URI#sha256=HASH` 選取。authorization／readiness 固定為 `devId=DEV-060`、`slice=060-FMS-CATALOG-ACTIVATION`，remediation 只綁 `dev060-orgmaster-041`；不得沿 DEV-059 名義、普通 tool rotation、其他 controlled mode 或任意 migration 參數執行。既有 ten-stage workflow 與單一 `releaseCapsuleRef` input 不變。

DEV-060 runner mode 只接受 production ledger 已完整驗證的 38 筆（040）→39 筆（041）單筆 forward append，或完整39筆的零DDL replay。37筆或更早、foreign prefix、順序／version／name／checksum漂移均須在 `BEGIN` 或 migration SQL 前拒絕；成功收據只能是 `applied=1,replayed=38` 或 `applied=0,replayed=39`。001–040與39筆profile維持原identity，不因本lane重寫；DEV-059既有恢復範圍亦保持不變。

<a id="daily-local-test-binding"></a>

## 1010 日常地端測試接入（2026-11-16）

沿 `JENFU/DEV-021#daily-local-test-binding`，由本次 Platform Codex session 主控四系統整合，本任務負責 OrgMaster 啟動、虛構 Principal／Employee 與任用 fixture，以及自有 DB schema 和版本化 contracts。

- 2026-11-17 日常綁定收斂為 Jenfu 共用地端測試環境。Platform 的 `npm run dev:local` 固定啟動 `C:\VIBE CODING\Jenfu-Platform`、`C:\VIBE CODING\OrgMaster`、`C:\VIBE CODING\AI_PDM`、`C:\VIBE CODING\JF-FMS-daily`，四個應用共用 `jenfu_local_shared_daily`。OrgMaster 僅使用 `orgmaster_core`／`orgmaster_contract` 與自己的 runtime role，migration、資料與回復責任仍由本專案持有。原 1030 內容作為一般地端測試資料，日常重啟保留共用測試狀態；重建時依各 owner 的 fixture／migration 重新產生。

- `scripts/dev-local.mjs` 的整合模式使用主控一次保存的工作樹、1010 loopback origin 與 OrgMaster runtime DB 設定。啟動後核對綁定的本機 PostgreSQL 與 role，沿現有 sandbox adapter／native session 入口。日常整合不以 JSON 工作區作替代來源；獨立 JSON 預覽仍由明確入口使用既有工作區。
- 四系統整合啟動與重開讀同一 PG target，OrgMaster 自有 schema 及 runtime 最小權限不變。一次初始化由 owner 流程準備虛構身分與任用，日常重開從已保存狀態讀回。
- 隔離候選驗收涵蓋 Portal 正常 SSO、既有任用讀回、允許與拒絕，以及錯誤 DB／非 loopback 綁定在啟動階段拒絕。結果與候選版本回填既有任務或 PR。2026-11-16 固定 `1010` 由 Platform 與 FMS 兩入口冷啟動均 ready，訪客的受保護 API 回 `401`。既有日常 `active` 合成身分只具 PDM／FMS 任用，OrgMaster 在 Portal 如預期呈 `no_access`。在 12000／12010 隔離候選，具 OrgMaster 任用的合成身分已從 Portal 正常 SSO 並讀回 OrgMaster 原生 session 200。新候選的 158 步初始化與 postnative 五階段均通過。保留兩個首次失敗：地端 057 的搜尋路徑造成 persistence_authority 無法解析，以及 SSO 嘗試用 v3 檢視比對 v2 綁定。修正原生執行器的 057 搜尋路徑與地端 reader 固定讀取已綁定 v2，現行真實環境的 v3 優先策略維持原樣。候選埠及候選 PG 已釋放，日常資料與 OrgMaster 任用範圍維持原設定。

- 後續依使用者授權，`jf-fms-daily` 的 `active` 合成測試身分新增 `role-orgmaster-admin` 任用，發布版本為 `assignment-policy-local-jf-fms-daily-orgmaster-r2`。從 Platform 日常登入點 OrgMaster 卡片可進入 `http://localhost:1010/`，原生 session 及重整後均回 `200`，訪客回 `401`。此變更沿用原工作樹、資料庫與設定路徑。
- 2026-11-16 後續由同一 Platform 日常入口驗證 OrgMaster `1010`、AI-PDM `1020`、FMS `1030` 均可進入，三個 native session 首次及重整後均回 `200`，訪客三端均回 `401`。1020 由 `AI_PDM-formal-runtime` 的獨立程序交回固定 Platform 啟動器後，四個日常埠以已綁定工作樹啟動。FMS 的 207 個業務資料關聯指紋保持 `1eff95bb7468a109bfef29d056aa8e253874c14c3a8935efe675882450e9c742`，1,007 筆原始應收、付款任務、資金群組和銀行帳戶讀回通過。
<a id="dev021-owner-handoff"></a>

## DEV-021 獨立開發與中央任用交接（2026-12-03）

1011 的操作者與任用由 OrgMaster 管理，資料服務應提供兩個入口都能使用的同一個本機 DB 及受限 OrgMaster runtime 帳號。1010 的正常 callback 是 `/api/auth/jenfu-sso/callback`。Portal 負責核身、交接與中央撤銷，OrgMaster 提供已發布任用與各版本讀取介面。下列是候選整合前的原始碼盤點。

| App | 現有交接與權限責任 | 需共同驗證 |
|---|---|---|
| OrgMaster | `jenfu.sso-handoff.v2`；既有 local-principal sandbox 另用登記及 introspect。產品 writer v3 綁原生 session、Principal、Employee、epoch。 | 1000 兩種登入交接到 1010；中央合成與非正式 Google 個別綁定 issuer、subject、Principal、Employee。一般請求不得繼續逐次呼叫中央 introspection。 |
| AI-PDM | v2；既有 OrgMaster PDM publication client 使用 `/api/internal/pdm-session-revocation/v1`，權限依任用以及 workspace／project。 | 以實際候選驗撤銷確認後發布及其他 Principal 不受影響。 |
| JF-FMS | v3；`/api/internal/fms-session-revocation/v1` 與 `/readback`，財務能力從公司範圍任用取得。 | 依 FMS owner 的角色目錄、公司、穩定角色及版本綁定，驗未明示財務任用時的拒絕。 |
| ProJED | v4；main／quick 有各自精確 origin 及 callback。OrgMaster 出版 Principal 資訊，成員、工作區、產品註冊屬 ProJED。 | 由 owner 提供隔離 callback 與原生 session 撤銷證據；入口或同名員工均不產生成員資格。 |
| grease-trap | v5；`/api/auth/jenfu-sso/callback`，既有後端讀取 `platform_contract.read_grease_trap_principal_auth_state_v1`，資格由 OrgMaster 管理。 | owner 綁新版資料來源、兩個 origin 及本機 session 撤銷確認。舊 Firebase 埠繼續由原產品使用。 |

既有 `server/localPrincipalSandboxFixture.mjs` 的 envelope v1、v2 builder 保留原內容與 hash。新增 `buildLocalPrincipalSandboxFixtureV3({createdAt, ownerRoleDefinitions, ownerDirectGrants})`，fixtureVersion 為 `orgmaster.local-principal-fixtures.2026-12-03.v3`，沿同一 envelope 與 native materializer。新增三個不同人物 `app-administrator`、`platform-administrator`、`orgmaster-viewer`，Principal 為 `local-<scenarioId>`，Employee 為 `employee-local-<scenarioId>`，issuer 為 `urn:jenfu:local-principal-sandbox`。名稱本身不賦權，owner 必須明示提供 grant。PDM／FMS 角色仍由各 App 的有效目錄與公司範圍決定。ProJED／grease-trap 沿原註冊／資格，Google 按真實 provider pair 另行任用。

### 正常入口及配置

在 App 工作樹安裝依賴後，單機執行 `npm run local:host`，讀本工作樹忽略版控的 `.local-host.local.json`。整合執行 `npm run local:host -- --integrated`，讀 `.local-host.integrated.local.json`。兩者皆可用 `--config <absolute-json>` 或伺服器環境變數 `ORGMASTER_LOCAL_HOST_CONFIG` 指定私有配置。啟動器使用呼叫所在工作樹，預設不開瀏覽器，沿既有 PID／port 所有權與 cleanup 機制。配置示意如下，日常 origin 分別為 1011／1010，隔離測試用不同埠。

```json
{
  "format": "orgmaster.local-host.v1",
  "mode": "standalone",
  "origin": "http://localhost:1011",
  "databaseUrl": "<restricted OrgMaster loopback runtime PostgreSQL URL>",
  "sessionKey": "<stable random 32-byte hex>",
  "dataServiceBinding": "<absolute local-data-service binding JSON>"
}
```

資料服務使用專案自己的 `@jenfu/local-data-service` 1.0.1，封裝於 `vendor/jenfu-local-data-service-1.0.1.tgz`，SHA-256 為 `527f48b9c89d409579a0886557b91f0d5054513c30d712e138a5076408635854`，npm lock 另鎖定 SHA-512 integrity。無相鄰 Platform 原始碼載入。binding 依中央 v1 契約，managed 綁 clusterRoot／sandboxId，external 綁 stateRoot／loopback host／port。啟動以 App／模式／工作樹 hash 登記 consumer，保存 lease，正常結束後釋放自己的需求。未提供 binding 表示資料服務由外部管理。兩模式的 databaseUrl 指向同一個本機業務 DB，啟動與單機 API 均核對 loopback／DB 標記／受限 runtime role。

整合配置增加 `environment`，供原生 auth runtime 使用。至少包含 `ORGMASTER_PUBLIC_BASE_URL`（須等於 origin）、`ORGMASTER_JENFU_SSO_BROKER_ORIGIN`、`ORGMASTER_JENFU_SSO_HANDOFF_MODE=on`、`ORGMASTER_SESSION_HASH_PEPPER`、`JENFU_FIREBASE_PROJECT_ID`、`JENFU_IDENTITY_ISSUER`、`JENFU_IDENTITY_AUDIENCE` 與既有四個 `VITE_JENFU_FIREBASE_*` 公開配置。Google 限非正式專案，沿既有產品 v2。另保存 `ORGMASTER_LOCAL_HOST_CALLER_TOKEN`，須為只屬 OrgMaster client 的 43 字元 base64url。明確 local integrated runtime 兩種 code 都只交換一次，Portal 依 code 來源回 v2 或 `jenfu.local-host-handoff.v1`。中央測試須精確核對 source、issuer、audience、provider pair、mappingRevision、epoch、任用版次形狀、60 秒期限與原生 Principal admission，禁止來源 fallback。

單機 issuer 為 `urn:orgmaster:standalone`，兩個 profile 為 `administrator`、`employee`，使用固定且互異的 `orgmaster-standalone-<profile>` Principal 與 `employee-orgmaster-standalone-<profile>` Employee。任用在 `orgmaster_core.local_standalone_appointments`，權限在已驗明 request 內投影到同一產品 evaluator，中央治理文件仍以原資料儲存。單機 HTTP 不接受中央治理發布命令。切換／登出撤銷該 cookie 對應的原生 session，任用變更增加 epoch，v3 writer 在交易內核對 session／epoch／任用。單機 cookie 為 `orgmaster_standalone_session`，整合為原生 `orgmaster_session`，不共用 cookie。

### 隔離 PG 初始化與中央任用

1. 準備 owner 已有的 native PG 基線、受限 runtime login、versioned catalogs 與合成人員。油脂 owner 的 `npm run local:prepare` 先建立其 roles／兩 schema／001～003 與 exact invalidate EXECUTE，之後 OrgMaster 沿原生 migration 執行器補至 081。每個 owner 僅安裝自己的來源。
2. 在本機 DB 標記 `jenfu.local-principal-bootstrap.v1:<sandbox>:<generation>`、loopback host 與 restricted role 下，安裝 local 048～053。048 建單機任用與 session fence，049 建中央測試初始化 adapter，050 在原生 080 後重接單機 session fence，051 修正共同 writer 的 continuity 影響範圍，052 建可追溯 workload bootstrap，053 將任用變更與 session 建立序列化。這些 local SQL 均不在普通正式 release profile。
3. 中央測試初始化命令為 `node scripts/dev060-central-test-initialize.mjs --config <absolute setup JSON> --command <absolute command JSON> --receipt <absolute output JSON>`。setup JSON 沿上述 format，`mode=integrated` 並額外提供獨立的 `migratorUrl`。此 setup 配置與 App runtime 配置分開保存。命令沿 `orgmaster.administration-command.v1`，operation 固定 `initialize_platform_administrator`，environmentKey 為本機 DB 名，expected 保留治理 revision／組織 revision／administrationVersion CAS。target 為已發布 P/E，directoryKey 固定 `{"source":"central-test","issuer":"urn:jenfu:local-principal-sandbox"}`。adapter 由當下 native facts 產生來源 hash 與 previewHash，呼叫原生交易。Google proof／Directory observation 均不由此 adapter 產生。
4. 原生初始化目前要求首位 root 同時具有一筆明示 OrgMaster administration grant。兩筆 grant 分別記錄，沒有角色繼承。其他 App 管理員及業務角色各自明示任用。初始化收據的 `activation=pending` 仍須經原 lifecycle outbox／Platform receipt／producer completion，不能直接更新狀態。未知結果先以同命令加 `--status` 讀回。
5. migrator 以 `SELECT orgmaster_core.configure_local_lifecycle_workloads_v1(<command UUID>, <OrgMaster runtime role>, <Platform runtime role>)` 建本機 typed workloads，roles 須為已有受限 login，並具各自 owner runtime membership。它寫不可變 before／after receipt。producer Principal 為 `principal-workload:orgmaster-managed-identity-lifecycle`、provider subject 為 `local-orgmaster-lifecycle-relay`。consumer 為 `principal-workload:platform-principal-lifecycle-invalidation`、subject 為 `local-platform-lifecycle-invalidation`。兩者 issuer 均為 `urn:jenfu:local-principal-sandbox`，DB SESSION_USER 按這次命令精確綁定。

OrgMaster → Platform 的 PDM／FMS 撤權沿原 dispatch/readback/reconcile 與 typed receipt。整合 environment 加 `JENFU_LOCAL_HOST_RELAY_FILE`，私有檔按中央 `jenfu.local-host-relay.v1`，每一方向及精確 path 保存 caller token／hash，sender 增加 `X-Jenfu-Local-Relay`。PDM 開 `ORGMASTER_PDM_SESSION_REVOCATION_ENABLED=true`，FMS 開 `ORGMASTER_FMS_SESSION_REVOCATION_ENABLED=true`，其 DB publication control 仍由原 owner 設定。正式 OIDC transport 保留。油脂已有 `grease_trap_contract.invalidate_principal_sessions_v1(text)` 同交易 hook；ProJED Google 有 `projed_contract.invalidate_google_sessions_v1(text)`，中央測試精確 tuple hook 由 ProJED owner 提供。

中央 lifecycle 另登錄 OrgMaster → Platform 的精確 `/api/internal/principal-lifecycle/v2` relay binding。正常 App 整合 runtime 使用原 `createAdministrationLifecycleDispatcher`。初始化後可由 owner 執行 `node scripts/dev060-local-lifecycle.mjs --config <absolute integrated JSON>` 跑一個原生 cycle，必要時明確加 `--resume-blocked`，沿原生 claim／dispatch／receipt／complete／retry，最多兩筆 claim。此命令使用配置中的受限 runtime SESSION_USER，沒有直接更改 delivery 狀態。sender 的 15 項聚焦回歸通過，含本機方向 pin 與 production 拒絕。

### 本輪 RD 自查

受測工作樹為 `C:/Users/user/.codex/worktrees/eab6/OrgMaster`，分支 `codex/dev021-orgmaster-local-host`，基線 `754dcae`。隔離 DB 是日常已關閉 PG 的本任務副本，data directory 為本工作樹 `.codex-tmp/dev021-pg`，port 53461；API／UI 用 12111，沒有占用 1000～1065 或 51870。業務資料只在此副本寫入。

- auth／Google SSO／central callback／relay／native fixture／permission 六檔 103／103 PASS；lifecycle sender 15／15 PASS；Node fixture／native bootstrap 22／22 PASS。TypeScript 與 client/server build PASS，build 保留既有大 bundle 提示。
- `node scripts/qc-dev060-standalone-http.mjs --config <absolute standalone config> --last-admin-employee <isolated last-admin employee ID>` 已由正常 HTTP 登入、儲存及讀回測試職掌，舊 cookie 切換後 401、唯讀讀取 200／寫入 403、登出後 401。中央 root 任用仍 pending 時純職掌更新 200，嘗試停用最後 root 所屬員工仍被 native continuity 拒絕，revision／員工狀態完整回復。
- 根因是共同 writer 對每次 artifact 寫入無條件呼叫 continuity。051 保留原生鎖、前後 intrinsic lifecycle facts 與員工狀態快照。只有治理文件／身分 facts／員工狀態變更才呼叫最後管理員檢查，適用兩個本機模式，沒有更改 pending 狀態或 formal SQL。
- 無視窗 Edge 經測試選單登入及重整 PASS，pageerror 0。證據在 `output/dev060-local-host/ui-result.json`、`standalone-login.png`、`standalone-reload.png`、`standalone-http-result.json`。
- 1.0.1 external lease 已由正常入口啟動 12112、核對工作樹與 HTTP200，測試結束後需求數為零，外部 PG 保留運作。結果在 `data-service-v101-result.json`。1.0.0 本輪舊測試 state 的摘要與 1.0.1 正規化摘要不同，原檔保留，1.0.1 另用新隔離 stateRoot，未切換日常叢集。單機任用停用另驗舊 session 401／新登入 403／恢復任用後新登入 200，結果在 `standalone-revocation-result.json`。
- 真實 native 中央初始化為 `applied`，administrationVersion 1，收據 `.codex-tmp/central-receipt.json`，activation 仍待中央 lifecycle ack。052 workload bootstrap command 為 `42dc8877-045d-4ffc-96d8-f65bbc70f127`，兩個實際 runtime 為 `local_orgmaster_runtime_d060_20261029`／`local_platform_runtime_d021_20261029`，bindingVersion 2。
- 首敗保留，包含 sandbox HTTP EACCES、runtime row lock 權限不足、冷載入健康逾時、舊 schema 的 LAST_PLATFORM_ADMIN、076 缺油脂 role、中央 pending 使無關職掌寫入 500。修正後上述聚焦範圍依實跑結果記錄。UI 編輯職掌的額外 locator 探索尚未納入 PASS。

中央真實雙登入、跨模式同一職位說明讀回、中央改權後各 App session 撤銷、兩 cookie 同時共存、v3 fixture 逐站實際任用與完整 Google 非正式真人證據，仍由待合併候選的主控隔離整合驗收完成。單站合成／本機 PASS 不結案跨系統驗收。跨系統驗收前保留 PR，不 merge、不執行正式發布。

2026-12-03 新增人類規格要求正式與本機 App 管理員均具該 App 全部權限。候選 `3d50cbd` 已實作五站 current definition、預設全權 binding、legacy 有效投影相容與 082～085 forward，詳 [DEV-070 現行交接](DEV-070-platform-super-admin-authority-contract.md#app-admin-full-access)。產品 source／runner 131、DEV070 契約 56、產品授權 50，隔離 PG exact ACL／apply-replay、同 Principal 九組 scope、實際 Platform nested init 均已自查；原 pending 事件仍保留供主控 HTTP 聯測。不是只替測試人物加業務角色。

原 branch 的三筆候選 commit 為 `acac68e`、`75199f1`、`3d50cbd`，已推送並建立 [draft PR #306](https://github.com/jedchang0308-jenfu/OrgMaster/pull/306)，禁止合併與正式發布。首個 required CI run `47093380739` 因 Docker dependency stage 缺少 vendored 1.0.1 tgz 而 ENOENT，後續 npm 未安裝造成的 pg 缺失是衍生前提失敗，原 log 在 `output/dev060-local-host/pr306-ci-first-failure.log`。修正在同 PR 為兩個 npm stage COPY 精確 artifact，並讓獨立 source／PG 驗證依 app/tool 依賴安裝 outcome 執行，保留既有 required QC 與單一 owner 入口；5 項既有封裝／source-QC focused 測試通過，後續 CI 結果由 PR 原生紀錄追蹤。

CI 修正 `5b4d27f` 的 run `47094324745` 已通過 app/tool 依賴、兩個 runtime image、PG18 native catalog／Portal/local046 與工具映像；應用測試為 2013 PASS／4 FAIL／10 既有 skip。四項失敗是本輪漏更新的三站 UI／browser enum／batch fixture 及管理員投影缺 business review 的舊斷言，依人類五站全權規格更新後 focused 39 PASS，負向授權案例保留。原第二輪失敗 log 在 `output/dev060-local-host/pr306-ci-second-failure.log`。本機完整既有 source 套件完成 598 PASS／1 既有 skip，接續 DEV070 契約 56 PASS；不以局部修正覆寫舊 run 結果。

### 2026-12-03 後續：私有停止與中央 C setup

候選 `749026d` 的 required Production Source QC run `47095803899` SUCCESS。後續同 PR 增加父 ChildProcess IPC 字串 `shutdown`：只有持有 fork handle 的啟動者可送出，未知訊息忽略，父 channel 斷線亦清理自身子樹。Windows 正常停止須先等自身 npm／cmd／Node 結束，再由 wrapper 釋放原 binding／consumer／lease，最後斷開 IPC；沒有 HTTP 關機入口。原 SIGINT／SIGTERM 與既有入口保留。實際 fork 12113 回 code 0、port released、lease demand 0→1→0；外部 PG 保留，證據 `private-ipc-native-result.json`。Windows focused 18 PASS，另補清理無法驗明時回失敗且不無限等待的 1 PASS。sandbox CIM 不可用的失敗另留 `private-ipc-sandbox-cim-failure.log`，僅清除已核對 PID／父 PID／建立時間的本次測試樹，再於可讀 CIM 的環境重驗。

本輪 additive setup 安裝 `db/migrations/local/056_dev021_additive_test_operators.sql`，不納正式 release profile、不改已套用 SQL。固定只新增 `local-dev021-finance-operator` 與 `local-dev021-super-only`；Employee=`employee-<Principal>`，issuer=`urn:jenfu:local-principal-sandbox`、subject=Principal。owner 函式核對 loopback／本機 DB marker／SESSION_USER migrator membership，拒絕 runtime；不接受任意 target 或資料 payload。保留舊政策、draft、歷史 publishedVersions、其他員工與任用。新 identities 沿原 native writer 產生 frozen lifecycle，ACK 前仍無 canonical mapping。初始化來源與結果有 immutable local receipt，不能冒充 Google／Directory proof 或既有 human intent。

正常入口為 `node scripts/dev060-local-test-operators.mjs --config <absolute private setup JSON> --command-id <UUID> [--prepare] --receipt <absolute JSON>`；`--prepare` 只安裝固定 056，經原 executeMigration 精確 byte receipt。JSON 延用 integrated local-host，setup 額外有 `migratorUrl`；若沿既有本機 owner bridge 的 postgres control 連線，另以 `disposableDataDirectory` 精確核對 data_directory 後切 `SESSION AUTHORIZATION jenfu_orgmaster_migrator`，runtime 配置不含這兩項。初始化呼叫既有 PDM/FMS publication wrapper、savepoint rehearsal、prepare／terminal、CAS／readback；未知結果先讀 native operation/receipt，不更換 command 重送。

publication 前提由 `node scripts/dev060-local-publication-setup.mjs --config <private setup JSON> --receipt <absolute JSON>` 經原 `transition_pdm_session_publication_v1`／`transition_fms_session_publication_v1` 啟用，保留 expected revision、pending、FMS ready 檢查，禁止直接 UPDATE enabled。53461／jenfu_local_shared_daily 實跑 before：兩者 false/revision 0、FMS ready=true、pending=[]；after：兩者 true/revision 1。證據 `publication-setup-result.json`。私有 sender 綁定仍由 Platform relay contract 管理。

實際 setup command `8e84fa18-8cc4-476c-a43d-bc5e17f193a9`，policy=`assignment-policy-8e84fa18-8cc4-476c-a43d-bc5e17f193a9`、authorityVersion=10、sourceRevision=`7846c16dadf80fce9521cea7f60783f5e21857e080f627276ceb7bb975d89ef5`。operator 明示 OrgMaster 現有業務角色、FMS owner appointment，加且只加 `financial-management-system.role_assignment.manage`／`.publish` 兩項 managementGrant；無平台超管／App administrator direct grant。super-only 沒有任何業務任用。setup operation `35a771b0-9c79-427c-8fa3-ad064e06af9b` 只 target 兩個新增 Principal（FMS 只 target operator），不含 local-active；PDM prepare/terminal、FMS prepare/terminal 真實收據均已 published。首次 PDM_PUBLICATION_PENDING 保留；PDM readback 404、FMS prepare 已存在後，以同一 typed event 一次有界 dispatch 取得 PDM receipt。terminal 在新 identity ACK 前曾回 FMS_REVOCATION_SOURCE_UNVERIFIED 503，正常 identity ACK 後同 command 重播得到 published terminal，不改 barrier。identity event `bf6ce5d6-d105-410f-9f6f-efd044e55c75` 已由既有 queue 完成，`--identity-only` 僅呼叫原 repository claim/dispatch/receipt/complete，不排 Directory refresh。

super-only 的第二階段為同入口加 `--grant-super`，固定 target 此 fixture 人物，呼叫 native administration command，非手改 grant。command=`b78b98cc-a5d6-4d9b-a996-4b06e7fbc95b`、grant=`00fa689b-dcf0-45fe-98d2-7c3a0aaef810`、administrationVersion=2、publishedPolicyId=`assignment-policy-8744082a-a124-4354-9eaa-c31a9dbe5224`、event=`de070bba-e2d6-45d8-b211-940dc6c8f132`，正常 dispatcher completed=1/pending=false，原 receipt 讀回 acknowledged。不存在從平台超管推導 FMS／其他 App 權限。`super-only-grant-receipt.json`、`operator-setup-readback.json` 保留精確收據。

`qc-dev060-local-test-operators-postgres.mjs --config <absolute private test-copy JSON>` 的七組真 PG 回歸均 rollback：舊資料保留、receipt 重播、事件僅新人物、ACK 前拒絕、最小明示 grant、重複人物拒絕、實際 runtime EXECUTE 拒絕。測試副本固定 `jenfu_local_dev021_admin082c`，與共用 C 資料分開，結果 `additive-operators-postgres-result.json`。

operator 已由 Platform 新增選單 id=`finance-operator` 後正常 central-test→OrgMaster PKCE callback→native session→受保護 workspace→typed revoke preview 通過。證據 `finance-operator-normal-session.json`，cookie 只保留測試程序記憶體。OrgMaster 12010 原未啟動，owner 用正常 integrated wrapper 起服務（wrapper PID44284、API PID43536），不重啟中央12000/FMS12030。C target 原任用 `local-assignment-active-financial-management-system-role-owner` 仍 active、validFrom=2026-01-01、validUntil=null。**尚未撤回**：正式 `isRetiredAssignmentRole`／RESTORE guard 不允許重指派舊 role-owner，撤回前已向主控揭露恢復限制，不能以手改資料或放寬正式政策完成測試。此 setup／preview 不宣稱 C 撤權 PASS；後續需主控收斂能正常恢復的原生操作範圍，再留 prepare ACK 後的觀察窗口。

主控後續已定案替代方案：保留 local-active 的 retired owner 任用，使用已 ACK 的 `super-only` 人物作 C target。operator 正常 API 發布 `role-finance-staff`，command=`dbb2bd7f-437a-45db-8b09-0b2b73eb8648`、assignment=`financial-assignment-5974d70bc8607ab7229fa0ee34be72e6`、publication=`assignment-policy-97f6e34a-751b-44bb-8e40-82d67f5d49eb`／version6／snapshotHash=`c1731c12cd46e28ca9b9fc36445fc6b7849027bf0ebe32629c9d4211c4decbeb`。canonical mappingVersion6；平台超管原 grant active，沒有 FMS Appadmin。operation=`4fde23fc-a8c0-481e-b8df-c6c2e52896e1` 已 published，FMS terminal 有真實收據。正常入口為 `/api/orgmaster/governance/applications/financial-management-system/role-assignments/preview`／`publish`，完整 CAS／requestHash／previewHash 輸入與讀回在 `finance-staff-initial-request.json`／`finance-staff-initial-assignment.json`。此為新 target 的 baseline setup，還不是撤回；FMS owner 自身補此 exact Employee 的 company/profile link 後建立 fresh observer，才進入 prepare 觀察。原 local-active observer 僅驗非干擾。

本輪觀測 adapter `orgmasterLocalPublicationPause.ts` 只在明確 `NODE_ENV=development`、integrated、loopback App/PG、非 Cloud Run，並配置私有 `ORGMASTER_LOCAL_PUBLICATION_PAUSE_FILE` 時適用。binding 固定 commandId／精確 DB／單一 Principal／15 分鐘內有效期／ackFile。正常已驗 guard 與 typed FMS client 先取得真 prepare receipt，再寫 binding 同目錄 `prepared.json` 的 commandId/operationId/prepareEventId/receiptId；只有收到同四 ID 加 observedBlocked=true 的外部觀測檔才繼續，最多等待40秒。原60秒publication期限不延長，不修改 command/receipt/ack/CAS；逾時留原 pending 供正常取消/reconcile，沒有產品HTTP pause入口。未配置時使用原client，production／standalone／remote target拒絕。8 項 adapter／7 項原 financial entitlement 共15 PASS，型別檢查 PASS；真正 C 結果另記，不用單元模擬冒充跨事件證據。

056 第一次 staged DB boundary 自查發現 compatibility header 寫成 `additive; no production entrypoint`，原 parser 僅接受 enum 或空白分隔註解。此 SQL 已在本機套用，因此保留原 bytes／local receipt；沿既有 applied-local supplementary declaration 補該精確 path/LF SHA256 的 compatibility=additive，不放寬未知 header 類別。補充宣告只可用三個原 enum，不能矛盾已有有效 header。byte drift／其他 path／core boundary 的反例保留，boundary self-test26 PASS；不重寫已套用收據。此 metadata 說明同步在 DEV-040 recovery reference 的 DEV010 規則，沒有擴張正式release權限。

### 中央 C 真實撤回／恢復結果（2026-12-03）

Source commit `4ac3380acfe99380f10d5c4b531f10971aa2ab86` 的 [required Production Source QC 47106436203](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/47106436203) 全部 SUCCESS，含兩個runtime、PG18原生契約／local046、隔離工具映像及完整既有 QC。C 使用相同 source 的正常 verified operator API、53461 task-owned PG、Portal12000、OrgMaster12010、FMS12030。FMS owner 在自身 native profile 流程補新 Employee 的 company link，未加業務權。此為 central-test 的真實組合 HTTP／SQL 證據；真人 Google 仍未驗。

新 target observer PID13840 在 2026-12-03T12:33:17.043Z 正常中央登入／PKCE／session／read／save200，2096 revision19，context=`300ddd09e841c72353e096dd08a3bc28bbf3af9d3fececa571c9a67a584f9810`，expiresAt=`2026-12-04T04:33:07.278Z`。舊 PID32464 在事件前正常退出，不能冒充這次基準。主控／FMS armed 自動 watcher後才送撤回。

撤回 command=`e5477d22-104f-49ed-8172-b565aaf431bb`，operation=`3204542c-ad8e-4f76-9ef7-4a41e60bfd94`，只有 FMS target `local-dev021-super-only`、PDM targets=[]。真 prepare event=`d803fa04-399c-4fda-8f9c-ca97a38c110b`／receipt=`af7165b7-d6a3-4bf7-8c1b-111b4cda9ea3` 在12:35:22.158Z套用；觀測檔12:35:22.183Z生成後，FMS用同一程序持有的cookie核自己的持久prepare/pending/唯一target，舊session401、舊write401（SESSION_INVALID）、正常新登入callback401、新nativeSession數0，才在12:35:26.964Z寫同四ID的continue。正常writer在12:35:27.502Z提交；沒有延長40秒等待或60秒原expiry。

撤回 publication=`assignment-policy-5ac95526-55df-49d8-a6df-a45cd3e59cc4`／version7／hash=`de33053db992a318633d7d7b098289428baf73f1a2dfb848797149092bfecf33`；terminal event=`3b28df08-05b0-4620-a44f-f6a6813c4748`／receipt=`3de81b34-eedf-4206-9785-013ed1de5e9e` published。原平台超管grant仍active、canonical mappingVersion7有效，FMS active appointments/Appadmin皆空；現役v5 reader正常SQL回0列、FMS pending=0、identity pending=0。FMS12:37:36.275Z驗正常Portal登入200、FMS start200、Portal authorize404 portal_application_not_available；相同純超管Portal身分直接FMS save/session401 IDENTITY_REQUIRED。這是已發布無資格拒絕，與prepare的SESSION_INVALID及source unavailable分開。

看到上述published觀測PASS後，operator正常preview/publish恢復原staff，command=`47f8f123-664b-4833-b43b-a3a9cd304cc0`、operation=`17c52763-43a9-4486-8a46-591c5b88c6ca`。publication=`assignment-policy-a1950f2b-e24f-4356-a6da-1fc5492b3b25`／version8／hash=`f4aa25a3bd960fe30ab3f2468f62c7ebbeeca5415531768f7510f880bbd12b37`；terminal event=`fa9b81f0-b3e3-41d6-8947-eff842869fa7`／receipt=`035d6e1c-6911-42a4-a1d3-ee49cf411bee` published。原assignment ID、role、workspace/company-jenfu及有效期保留，v5回1列、fullAccessGrant=null、兩類pending=0。FMS12:40:34.550Z證原舊session仍401，新中央登入／PKCE／native session／read／save／reload200，2096revision20、updatedBy同Employee。原local-active／PID36880在12:41:14.418Z仍session/read200、同原context、revision20，其retired owner任用未動。

證據均在 `output/dev060-local-host`：`finance-c-result.json` 彙整四段與來源；`finance-staff-{initial,withdraw,restore}-{request,assignment}.json` 保存正常API輸入與結果；`finance-{withdraw,restore}-published-proof.json` 是原生SQL讀回。FMS原觀測在其工作樹 `.local/dev069-c-auto-13840.json`、非干擾觀測 `.local/dev069-revocation-observer-1796301674823.json`。組合時間線與精確收據相符，無手改grant/status、偽造receipt或跳guard。

此輪owner啟動的12010已透過父ChildProcess IPC正常退出code0，port交回Platform組合器；私有等待點沒有留在中央產品配置。原12111 standalone/PID9784與53461/PostgreSQL PID36364保留供主控雙模式／後續聯測，FMS兩個observer由FMS owner在E切換前正常logout／關閉。原生資料與local receipt保留；主控完成隔離組合並保存證據後，才清理本工作樹`.codex-tmp`內本任務私有配置、外部lease state與PG副本，禁止停止／刪除原日常cluster或其他owner資源。全部正式發布仍暫停，PR306保留draft。

### E 後 PDM→grease→ProJED 的 owner 窗口盤點

主控已續授權原PR開發及隔離整合；C成功沿用。只讀基準為53461／jenfu_local_shared_daily、publication version8／policy `assignment-policy-a1950f2b-e24f-4356-a6da-1fc5492b3b25`、governanceRevision=`9c35eed7a385bbacb22daa2fbb9295a934764a986a078802d41fc630a85f7d71`、administrationVersion2、pending=[]。保存 `output/dev060-local-host/five-app-window-inventory.json`。下列CAS僅供盤點，真正每次preview前重新讀取；不在Platform E期間改共用任用，也不自啟／自停中央12000或主控接管的12010。

| 窗口 | target／前態 | actor／正常writer | 恢復與驗收前提 |
|---|---|---|---|
| PDM | Portal `pdm-admin` → P=`local-catalog-pdm-admin`／E=`employee-local-catalog-pdm-admin`，issuer=urn:jenfu:local-principal-sandbox、subject=P。canonical version8；目前只有原業務任用，沒有ai-pdm administration direct grant。 | `super-only` → P=`local-dev021-super-only`／E=`employee-local-dev021-super-only`，獨立global超管grant仍active。正常Org native session；`/api/orgmaster/governance/administrators` GET取CAS與currentBindings，POST `/preview`後POST `/commands`，原PDM prepare/receipt/CAS/publication/terminal/lifecycle ACK。080接受有效aal1/aal2 session，不需冒充TOTP或Google。 | 新grant綁 `ai-pdm.administration.2026-12-01.v2`／hash `cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4`／profile `role-application-system-admin`。撤回只動新grant，保留舊業務任用；以全權snapshot消失及原業務scope外操作拒絕驗降權，不能因仍有業務任用而期待無資格登入拒絕。恢復為新的正常grant命令，舊revoked grant不改active。全能力／代表性寫入與觀察器由PDM owner準備，窗口由Platform排。 |
| grease | 現 `grease_trap_qualifications_v1` 空表，無已發布user/administrator資格。可用既有canonical人物明示任用，最終target按油脂owner／主控精確pins選定。 | 相同獨立global超管可走 `/api/orgmaster/grease-trap-qualifications/v1` GET/POST。command=`orgmaster.grease-trap-command.v1`、commandId、principalId/employeeId、expectedRevision、status active/retired、validFrom/validUntil、reason；管理員再明示assignmentRole=administrator。原079 manager guard、command replay、per-Principal鎖及SQL同交易 `invalidate_principal_sessions_v1(text)`。 | 初任用expectedRevision0，後續從GET／receipt讀新revision；撤回retired與恢復active均用新command及當前revision，保留原role/有效期。App管理員的全部案件能力與普通人自己的案件範圍分開；若同人另有administration grant，撤user不能誤認已撤全部資格。全權及撤權hook由082已接，無新增HTTP relay。 |
| ProJED | owner提供三個精確P/E：`dev021-projed-admin`／`employee-dev021-projed-admin`，viewer/outsider同前綴替換；issuer=urn:jenfu:local-principal-sandbox，subject=P。目前三位均不在Org canonical。App內UUID及viewer成員資格由ProJED owner既有accounts.json提供，Org不改。 | 需先local-only additive admission固定三組owner pins，經native identity publication／Platform ACK，再由獨立super-only正常administrators writer加派projed grant。body與PDM相同，只用projed current binding。 | definition=`projed.administration.2026-12-03.v1`／hash `220d80443398909c4250e4d02e1b19ba7b4c6e03d06d11dd7daba6435a97f35c`／profile `projed-full-application-administration`。Org083已呼叫one-argument hook；ProJED0057/0058已提供同交易App generation/guard/receipt，保留global epoch/mapping。初始化後先讀versioned Platform auth-state核對owner預置mappingRevision1/authEpoch1，不猜值；有漂移由owner正常bootstrap調整。撤回／恢復沿原grant transaction與ACK，不能變global epoch來完成App-only撤權。 |

以上為確切接線／前提，尚非三站整鏈PASS。必要補碼留在同PR，寫入仍依主控E後PDM→grease→ProJED序列。普通／別App／已撤銷負向須按同一Principal真實原有scope判定，不能把legacy business role當新App administration全權。

盤點後 source 已補：`orgmasterLocalPublicationPause.ts` 共用相同四ID觀測機制，PDM binding 須明示 targetApp=ai-pdm，未指定仍相容原FMS binding；不會攔到另一App，仍40秒且不延長原publication期限。PDM／FMS對應原typed client／receipt原樣傳遞，fragmented ack檔僅在時限內繼續等待完整JSON，不能當作確認。等待點與administration store/API共23項、型別通過，首個readonly-array型別失敗另留原log，未重跑不受影響的C。

新 `db/migrations/local/057_dev021_projed_test_people.sql` 固定新增上述三位P/E與URN pair，保留其他政策、草稿、管理／業務任用及App UUID；不授任何角色，來源明記owner synthetic。新增immutable receipt，沿native artifact writer／typed identity outbox，ACK前canonical仍拒絕。正常setup命令為 `node scripts/dev060-local-test-operators.mjs --config <absolute private integrated setup JSON> --command-id <new UUID> --projed-people --prepare --receipt <absolute JSON>`，同命令可replay原receipt；runtime與migrator URL必須同loopback host/port/database，Cloud／standalone與runtime EXECUTE拒絕。此local057不納正式release profile。新SQL在任何持久apply前已跑staged DB boundary PASS（81檔）與self-test26 PASS，共用庫尚未套用／新增人物。

### 全套共存人物與 OrgMaster 業務驗收前提

主控要求單一 Portal session 依序交接五 App；local057 在尚未持久套用前補固定 `full-suite` 群組。沿相同 setup CLI 改用 `--full-suite-person`，只新增 P=`local-dev021-full-suite`／E=`employee-local-dev021-full-suite`，issuer=`urn:jenfu:local-principal-sandbox`、subject=P。它與 `--projed-people` 分開執行、互斥，不在 ProJED 窗口提前新增全套人物。receipt 綁 fixtureKey，同一 command 跨群組拒絕，沒有任意人物或角色 payload。兩群組各在專用 admin082c 副本完整 rollback 9 PASS，包含歷史／其他員工保留、精確 targets、ACK 前 canonical 拒絕、零 App grant、重播／跨群組 conflict／重複人物與 runtime 拒絕；結果為 `additive-projed-people-postgres-result.json`、`additive-full-suite-person-postgres-result.json`。這些是初始化自查，不是實際五站驗收。

全套人物初始化排在 PDM→grease→ProJED 獨立窗口之後；由獨立 super-only 操作者沿正常 `orgmaster.administration-batch-command.v2` 的 preview／commit 明示五個 `application_system_admin`，不授平台超管。各 App owner 以自己的正常 native helper 建精確 Principal／Employee／公司或專案映射，不以同名／email 合併、不把本機 UUID 當中央 Principal。Platform 在原生 identity ACK 與 App grant publication 閉合後加入精確 selector；版本／epoch 從實際 versioned reader 讀回。五站資格、代表性受權操作與後續停止／重啟證據由同一有效 Portal session 累積。

OrgMaster §4 舊 standalone HTTP 證據可沿用登入／讀寫／唯讀403／logout／LAST_PLATFORM_ADMIN 回歸，但原 dev021-duty 尚未與 dev021-position 建關係，不能冒充同一職位跨模式證據。只讀盤點 `org-cross-mode-before.json` 保存目前 workspace revision、職位與 duty 原值／relations=[]；產品 Position 無 description，說明位於其配置的 Duty.description。短窗口依正常 current-maintenance writer 加精確 duty-position relation，standalone 改說明→integrated 讀回→integrated 改說明→standalone 讀回，普通唯讀修改403，再恢復原 description 與原 relations。每次保存重讀 CAS；不在 PDM 任免期間寫共同工作區。正常 UI 層尚缺的編輯證據另補，不能拿 rollback 或原未連結職掌代替。

### 有界 PostgreSQL 函式量測窗口

主控授權只在本任務 disposable cluster 暫設 `track_functions=all`，不重啟／不 reset counter／不增 extension 或角色權限。具名入口：`node scripts/dev060-local-function-measurement.mjs enable|status|restore --config <absolute private integrated setup JSON>`。它核對實際 loopback 127.0.0.1:53461／jenfu_local_shared_daily、postgres control SESSION_USER、精確 `.codex-tmp/dev021-pg` data_directory 及同一 postmaster start；狀態以 wx 保存於 `.codex-tmp/dev021-function-measurement-state.json`，結果 `function-measurement-window.json`。

2026-12-03T13:26:26.777Z 開啟，期限15:26:26.777Z（台北21:26～23:26），原值 none／source=default、無有效 auto.conf override；ALTER SYSTEM SET 後只 pg_reload_conf，實際讀回 all／configuration file／同 root postgresql.auto.conf 第3行、pending_restart=false。首次 pg_file_settings 路徑比對因 Windows 斜線差異漏列 autoEntries，原快照保留；修正為 normalize 後補讀 `function-measurement-normalized-readback.json` 明示唯一 applied all 條目，沒有第二次設定或 reload。管理讀回只證明配置；各 worker 尚須 hook-ready、實際 backend all、同來源 positive control 與 before/after deltas。SQL inline／無法計數的覆蓋限制必須明列，不能把未覆蓋當零查詢。

此窗口由 OrgMaster owner 負責，在後續需要的 PDM／grease／ProJED／fullsuite 量測完成或期限前恢復。2026-12-03T15:21:04.915Z 因目前測量已結束、共享資格包仍待真人批准，沿原入口 ALTER SYSTEM RESET track_functions 再 reload，讀回 none／source=default、autoEntries=[]／fileEntries=[]、pending_restart=false；同一 postmaster start 保持08:50:59.371Z。`function-measurement-window.json` 的 phase=restored／restoredAt 已閉合，早於原15:26:26.777Z期限；沒有重啟PG、reset counter或停止其他owner runtime。未來實際有需測phase才另開有界窗口，不延長原窗口等待人類。

### 單機正常 UI 投影契約補正

`9a93c3a` 的 required Production Source QC `47117263555` SUCCESS（包含runtime/tool images與PG18）。後續準備職掌UI時發現實際畫面「目前無法確認操作權限」：正常 native auth/me、governance/session、workspace 都200，server投影有15個管理權限＋既有duty_map.review共16欄，前端permissionContract卻只認管理15欄，造成PERMISSION_CONTRACT_MISMATCH。不是資料庫／任用失效，不重建人物或放寬guard。

第一個修法 `0690811` 把前端也擴成16欄，局部provider／AuthGate恢復24項與API24項通過，UI可讀；required CI `47118539897` 完整應用2027 PASS／1 FAIL／10 skip，指出既有v1明文固定15管理欄位。保留此CI首敗 `frontend-business-projection-ci-first-failure.log`。最終收斂為server恢復原v1的15欄；前端原validator／seed不改語意，仍拒missing／unknown／非boolean／錯Principal，業務操作沿原server evaluator及明示Appadmin全權。API真response直接交前端validator新增roundtrip斷言；provider／AuthGate／API／business guard四檔57 PASS、TypeScript PASS。沒有另造權限wire或刪掉業務全權。首輪API5項因sandbox loopback EACCES失敗保留 `frontend-business-projection-focused.log`，同檔在可連線環境24 PASS；後續完整相容結果為 `frontend-v1-compatibility-focused.log`。

無視窗Edge於原12111正常選管理員登入，修前投影200但畫面拒絕，記 `ui-duty-readonly-inspection.log`；第一修法UI可讀另留 `ui-duty-readonly-after-projection-fix.log`。最終v1相容來源於正常wrapper／新本機runtime密碼啟動後，auth/me／session／workspace皆200，投影15欄；正常Edge導覽／工作職掌可讀、pageerror=0、業務寫入=0，記 `standalone-after-rotation-readback.json`、`ui-duty-v1-compatible-after-rotation-ready.log`、`ui-duty-readonly-inspection.json`／png。這是正常UI登入／讀取回歸；目前職掌尚無部門關係，不能冒充同職位說明UI保存或跨模式業務驗收，後者仍等主控窗口。

### 隔離測試秘密處置與086交付續點

本輪一次錯誤的單行private JSON文字篩選輸出了本機秘密；不把原含密工具輸出轉貼、保存至公開log或提交。脫密影響盤點在 `private-exposure-sanitized-inventory.json`／`task-secret-rotation-scope.json`。最初auto-review拒絕，未執行；之後本聊天真人直接回答「核准本任務範圍輪換」，才於2026-12-03T14:04:54.180Z沿已備妥task-only guarded腳本一次執行。只改既有53461副本的postgres／Org runtime密碼及實際同值Org session/caller秘密；兩舊密碼fresh connect均28P01、新密碼成功、角色屬性及postmaster start不變，未global logout／升epoch／改日常51870或正式。已知日常source密碼與控制值相同的關係只在內存比對，未試登或修改日常；其任務外責任另交主控。

rotationId=`0a2b46b5-781f-457a-b549-3c2f77492194`；六份owner私有配置原子替換，Platform只需刷新其OrgMaster runtime／caller pin再正常重啟12010。12111現用sessionKey與暴露值不同，保留；其DB binding已換新密碼。prepared metadata在fresh-auth結果確認後刪除多餘新舊秘密副本，只留檔案／phase／file-hash，canonical秘密仍只在原私有bindings。脫密結果 `task-secret-rotation-sanitized.json`，Platform的caller／舊native cookie拒絕與12010新登入仍待owner readback，不冒充全部完成。

12111原PID9784經原終端SIGINT停止（exit1，port釋放）；三次正常wrapper冷啟後第二次HTTP health失敗，自清理各自子樹、未動未知PID，首敗與其後獨立失敗保留。診斷只補HTTP狀態，未放寬45秒啟動／15秒所有權health期限。以正常fork wrapper保留私有IPC後，HTTP200／exact worktree成功，現Vite PID33224、wrapper20764、父15408／exec77192。只讀probe顯示配置的localhost原生API200；127.0.0.1別名auth mode403的origin pin保留。冷啟首敗原因尚未完全證實，不能把後來成功改寫成原先通過。證據 `standalone-rotation-restart.log`、`standalone-rotation-restart-after-source-checks.log`、`standalone-readiness-diagnostic.json`／runtime.log。該standalone仍保留供主控後續；結束時父只送自身ChildProcess shutdown、等子樹與原lease release後退出。

086油脂資格manager的正常grant／typed ACK隔離實證與範圍見[DEV070](DEV-070-platform-super-admin-authority-contract.md#app-admin-full-access)。精確profile改為78→83共五SQL，保持歷史78-prefix及082～085 bytes／receipts；已跑192項release／receipt／local ledger source自查PASS、DB boundary90檔PASS、型別PASS。新086僅在全新task-owned測試cluster驗證、測後清理；共用53461未apply或改任用。required CI續同PR306，不merge、不正式發布。

候選 `0ac1e65` required CI `47125211854` 的runtime／tools／PG18均成功、完整來源598 PASS／1既有skip，後於v4 manifest的086 DDL清單未生成而拒絕（`admin086-ci-first-failure.log`）。沿原generator重生，唯一artifact差異為v4 manifest追加086 filename，definition hash與歷史v1/v2未改；DEV070契約56 PASS。同來源086已在專用admin082c經原executeMigration native apply／exact replay PASS，原pending／零資格／零命令完全保留（`admin086-native-test-copy.json`）。完整Windows啟停檔首輪sandbox CIM前提失敗留4個測具listener，先核原runner命令／建立時間／native fingerprint再只清其後代，49369／49376／49386／49389皆釋放；不動App或獨立測試。改在可讀CIM環境、臨時目錄固定本工作樹後完整19 PASS，證據 `failed-native-test-cleanup.json`／`local-health-full-native-recheck.log`。原sandbox失敗仍保留，不算產品成功。

### Google fixture setup：使用既有 provider record 的本機預授權

`d34ba43` required CI `47126638512` SUCCESS。主控已開 Google setup 獨占窗口，PDM 尚無 intent／grant。主控同輪 COO 結論沿用：Platform 是唯一 provider evidence owner，OrgMaster 不再重讀 ADC／重核同一 provider 事實。首次 global ADC 的 invalid_grant/invalid_rapt、SDK quota header 缺口、含空白路徑漏引號及其後指定ADC的auto-review拒絕分層保留；拒絕後未再讀指定ADC／切其他憑證重試。曾於14:38取得的真SDK metadata成功證據仍只是 metadata，不升格 Google 產品登入。最終入口沒有 ADC／SDK／provider request 程式；只消費 Platform 已成功的 credential-free readback 與明確 digest，不建通用 attestation／registry，不改 ADC／IAM／Google 帳號，也不要求真人重登。

本輪 source record 是 Platform `output/dev021-owner-integration/google-mapping-readback-1796307410276.json`，SHA256=`70f21537062640c0634e0eaf1e3ba565d3f4e5a22e4e6d7711baf34cac5f75f4`。入口核 project=jenfu-platform-nonprod、issuer=https://securetoken.google.com/jenfu-platform-nonprod、精確UID digest=`f61e7899fd7bb912192ff283a51a7d87f17d0ff733669b3fbb082c718c0196d3`、Google provider ID、emailVerified=true／disabled=false及原record writes=0／realGoogleLogin=NOT_RUN。實際UID/provider subject只在原record、owner私有proof及正常PG identity facts，公開收據只UID digest。`readbackRecordedAt`是該來源檔案的記錄時間（14:16:50.277Z），不冒充真人authentication time或新的lookup；本機預授權可重用原事實，不自加5分鐘近期核身期限。Portal後續真ID token／disabled／revocation及原session／epoch／publication期限均保留。

正常入口：`node scripts/dev060-local-google-person.mjs --config <absolute owner integrated setup JSON> --provider-reference <absolute Platform readback> --provider-sha256 <the exact SHA above> --command-id 9b5cd249-fcc6-4255-b293-308f5057b49a --prepare`。`--verify-only`只核來源、寫owner私有metadata proof與脫密收據，DB/provider requests皆0；`--status`以同command讀原native receipt，未知寫入先readback。真正prepare要求local058 bytes已存在當前git commit，沿原executeMigration/source receipt，不能換command重送未知結果。配置只收明確 integrated／loopback origin、53461／jenfu_local_shared_daily、精確本工作樹PG root；控制連線核postgres後沿原SESSION AUTHORIZATION切org migrator，runtime不能EXECUTE。外部proof不是runtime授權入口。

local058只建立固定P=`local-dev021-google-suite`／E=`employee-local-dev021-google-suite`的本機預授權與human_personal admission，issuer/UID保持真非正式pair；不建Google帳號／Directory觀測、無email猜身分、無synthetic URN替換，也無root／App／業務grant。保留原資料、draft／歷史／任用，經原native artifact writer／PDM-FMS publication wrapper／frozen lifecycle，ACK前canonical仍拒絕。local049／057的synthetic URN限制不改。後續獨立root actor正常任用FMS finance-staff（company-jenfu，無FMS Appadmin）及Org／PDM／ProJED／grease四App current direct admin；各App owner仍建精確native映射，平台超管維持0。只在主控setup窗口持久寫入；清理沿正常撤回、身分停用及稽核，不刪immutable reservation或動Google provider。

`qc-dev060-local-google-person-postgres.mjs --config <owner admin082c QC JSON> --provider-proof <owner private normalized record>`在專用副本完整rollback 8 PASS：精確receipt重播／非登入聲明、歷史與所有舊grant保留／零新grant、真issuer/UID與固定P/E、唯一新target與ACK前拒絕、其他員工與組織資料保留、錯project/issuer/UID／停用未驗證及extra欄位拒絕、未來記錄時間／同command換來源／重複人拒絕、實際runtime ACL拒絕。首輪fixture誤用postgres SESSION_USER（superuser被runtime membership guard拒絕）保留；改沿CLI原org migrator session後PASS，未放寬guard。證據 `google-person-native-rollback.json`。CLI錯來源SHA的預期拒絕是 `google-preauthorization-b47ba1c1-eb2a-46bd-af10-7fe465cb09c3-provider-record.json`，寫入0；正確record `google-preauthorization-9b5cd249-fcc6-4255-b293-308f5057b49a-provider-record.json`。此處尚非shared publication／真人Google UI驗收。

`9ae4fc7` required Production Source QC `47132168748` SUCCESS。其後實際 shared prepare 在程序啟動前被 auto-review 拒絕：缺少這組共享身分／治理持久寫入的直接人類授權，未執行 local058 或任用；主控已集中提出一次資格包問題，owner 未換 writer／side path 重試。去密可審核包為 `fixture-authorization-package.json`；15:01:46.740Z 原生 readback `google-setup-baseline-readback.json` 明示 local058 未安裝、reservation=0、canonical=0、Google grants=[]、pending=0，原 publication version8／administrationVersion2 保持。原先只批准的 task-secret rotation 不擴成此資格包批准。

<a id="google-projed-local-admission"></a>
### 合併後補充：既有 Google 人物的 ProJED 本機 admission

PR306 已合併至 `3b22497cf033fb2e3abe317fe0f1181aba59869b`；以下是其後五 App 準備發現的同任務 follow-up，不改既有正式 enrollment 的 Google workload 身分要求。本機 synthetic publisher 的 URN 不得冒充 Google workload。新 local059 與 `scripts/dev060-local-google-projed.mjs` 僅接既有 immutable local058 receipt，固定 P=`local-dev021-google-suite`、E=`employee-local-dev021-google-suite`、nonprod issuer／UID digest 與原 provider record source digest；不重讀 ADC、不送 provider request、不以 email 推導身分。

正常入口是 `node scripts/dev060-local-google-projed.mjs --config <absolute owner integrated setup JSON> --command-id <new UUID> --person-command-id 9b5cd249-fcc6-4255-b293-308f5057b49a --source-ref-sha256 70f21537062640c0634e0eaf1e3ba565d3f4e5a22e4e6d7711baf34cac5f75f4 --prepare`。僅允許 development/non-Cloud-Run、integrated origin12010、127.0.0.1:53461／jenfu_local_shared_daily，連線後再核 task-owned physical data directory；SQL 同核 task marker 與 migrator SESSION_USER。prepare 要求 source 已凍結於 git HEAD，沿 native local receipt installer，正式 85-row migration profile與舊 applied bytes不變。

此交易保留既有 Firebase issuer／UID，核原 provider record 的 google.com subject 並建立同 Principal 的 accounts.google.com alias，先呼叫既有 `projed_contract.invalidate_principal_sessions_v1(text)`，再建立原 `projed_principal_admissions`，沿原 sequence／timestamp 產生 mapping revision。只用既有 `orgmaster.projed-principal.v1` 九欄 reader，不增加 handoff wire；Org／ProJED App admin 仍須正常行政 writer，這個入口的 grantChanges=0、global epoch／publication 不變。global 或 ProJED pending 拒絕，其他 App pending 不阻擋；runtime 與 ProJED migrator 無此 setup EXECUTE。Portal 真 Google token、disabled／revocation 與 ProJED v4 verifier保持原樣。

同 command 重播只回 immutable receipt；不同來源／重複人／已撤銷 admission 不可換 command 覆寫或重啟。未知寫入先以同 command 加 `--status` 查原收據，status 不代表當下有效權限。每次 CLI 觀測寫唯一 attempt 檔，首收據不覆寫；私有九欄 admission 檔僅在內容完全相同時重用。4 組 source 自查涵蓋旗標、exact target、正式／Cloud Run拒絕及重播／重複 status 不發生 EEXIST。

nonce 真 PG `google-projed-native-0fc2b8004ad548abbb819fe66d87f2db.json` 的12組涵蓋 native apply/replay、錯來源／UID、ACL、scope pending、別人已綁 Google pair、正常 admission、撤銷後重播拒絕與零 grant／epoch 變動；前次空 provider-pairs 測具未形成 pending 的首敗 `19b4f322…` 保留。`google-projed-native-9dddc7f8d450433ca367bf065641fa47.json` 補實際 Platform `read_projed_principal_state_v1` 與 consumer parser：Firebase UID 與 Google provider subject 確實不同，v1 admission／Platform state唯一且 P/E/native revision 精確；原 Firebase admission、FMS v5、PDM v6（含 v2 App admin）、Grease v1 reader 各一列且 before/after 完全一致（FMS僅移除每次 read_at）。兩次 nonce DB／private dump 均清除，原 shared data 未寫入。SQL source SHA256=`18f213d4c1acb5ed586ae50a7da5bc452703e9a7c73951768393f80872312942`。

共享 local059 apply／真 Google admission及正常 Org／ProJED grant須等職位說明 UI 窗口原值還原閉合。上述是 RD 隔離自查與本機預授權，尚非實際 v4 Google 登入／同一 Portal session 五 App 成功，正式發布仍禁止。

<a id="workspace-draft-commit-response"></a>
### 合併後職掌規劃草稿：提交與回應分開確認

Platform 在 `3b22497`／standalone12112 的單次正常建立回500；原 current revision／state 未變，但 `draft-ebe09448-d6d4-41a0-83e3-4af1656f4132` 已提交且可讀，未重送。首敗為 Platform `output/dev021-owner-integration/org-crossmode-ui-first-failure-20261204.json`。owner 同資料 nonce 副本使用正常 standalone session／native SQL guard／workspace API，僅 OS listener fingerprint 為 in-process transport fixture；`workspace-native-03687fb4f35246dbaf113f17c3d6c11e.json` 同樣回500／一筆ready草稿／current不變，捕捉到 `orgmasterPersistenceRepository.ts` 的 COMMIT 等待例外。原始 UI 沒有完整 stack／response body，未冒稱每個歷史錯誤已唯一歸因。純 COMMIT event-loop stall 探測未重現，亦保留，不拿它當正向證據。

本機 pool 原 client/SQL deadline同為5秒；client改10秒以保留 SQL5秒後的回應餘裕，正式 pool35／30秒與所有 server/session/epoch/CAS guard 不變。相同原生副本 `workspace-native-a49d7aa0f7c041a5b2dc2fad8714be03.json` 回201；最終 request/actor綁定版 `workspace-native-2574144ea0c04f088077776960337eff.json` 同為201／只新增一筆ready草稿／current不變／forged body actor未採用。全部 nonce DB、private dump/config 已清理，未改共享原草稿。

正常建立可加 `creationRequestId` UUID；server固定 draft ID並在原 manifest記此nonce及 verified Principal（body actor欄位不採用），GET index投影目前verified reader。v1舊entries不變且仍可讀；新增欄位缺半、ID不符或actor無效拒絕。職掌初始化在500／transport未知時僅重新GET index，必須本次nonce、精確ID、原sourceVersion、actor與reader全部相同且唯一ready草稿才續原CAS保存；不按同名任選、不重送create，401／403／409不走未知恢復。舊半初始化草稿由使用者明確重開後沿既有resume路徑完成，不建立替代草稿掩蓋首敗。這是RD隔離自查；正常UI跨模式職位說明、唯讀拒絕與原值恢復仍由主控／Platform補實證。

### 既有未編入圖的職掌說明

Platform 在 `5c60e935` 的原草稿 `draft-ebe09448-d6d4-41a0-83e3-4af1656f4132` 正常開啟 `dev021-duty` 明細後套用說明，前端誤報「細部職掌不存在」；原說明與 current 未變，暫時關係已還原。首敗保留於 Platform `output/dev021-owner-integration/org-crossmode-existing-duty-first-failure-20261204.json`；原 311 草稿建立修復與正常重開證據仍有效，不重建草稿。

既有模型允許 duty 尚未編入 map，搜尋／明細也以目前版本的 duties 為來源；describe-duty 卻額外要求 membership。現在只核同版本 duty 存在，保留輸入／輸出模型驗證、2000字限制、其他 duty／位置／關係不變。正常 App 的唯讀權限、server guard 與 workspace CAS 路徑均未改。回歸涵蓋已編圖／未編圖的說明套用、文件讀回及原值恢復、缺少 duty／過長拒絕，以及實際 component 搜尋→明細→說明套用與唯讀不提供編輯。修前 domain 與 component 的相同錯誤已重現；修後 editing／clipboard／component 共110項與 TypeScript／client／server build通過。這是 RD 自查；原草稿的跨模式正常 UI 保存／讀回／唯讀拒絕／恢復仍由 Platform 於新來源續驗。

### 正常入口健康探測釋放連線

前述三次 wrapper 啟動首敗仍保留，原因尚未完整證實。另以真實未結束 HTTP response 重現 `checkLoopbackHealth` 只讀 headers 後未釋放 body／連線：修前 focused test 失敗 `HEALTH_RESPONSE_CONNECTION_RETAINED`，保存在 `health-response-body-first-failure.log`。共同 probe 現在取得 status 後取消 body，保留45秒啟動／15秒所有權檢查、origin pin、工作樹與未知PID保護。完整原生啟停檔20 PASS（`health-response-body-full-native.log`）。

使用新程序走原 `scripts/local-host.mjs` 正常入口，12114連續三輪皆通過 exact-worktree HTTP200／匿名mode200，僅以各自父ChildProcess私有IPC shutdown，三次exit0且port釋放。無瀏覽器預熱、無登入／業務寫入，原shared cache保留；結果 `health-body-entrypoint-result.json` 與三輪log，臨時配置已清除。這證明目前新程序正常入口可啟停，不能把它標成清空cache的冷啟證據，亦不將較早三次失敗追認為同一已證根因。原12111 standalone與53461資料副本繼續保留供主控剩餘業務／跨模式驗收。

## 本機持續登入切片（2026-12-10）

Native task：ORGMASTER/DEV-060#local-persistent-login；跨專案引用 JENFU/DEV-021。

正常 solo/joint launcher 的開發模式、loopback origin 與隔離資料 target 共同成立，且正常身分/任用驗證成功後，原生 session 使用明確的 `local_persistent` 與 `jenfu.local-session-policy.v1` 資格。回應為 `session: {expiresAt:null,persistence:'local-unbounded',policyVersion:'jenfu.local-session-policy.v1'}`；30 天持久 cookie 在有效回訪時續存，server session 不依此 cookie 期限到期。正式 session 期限不變。登出、epoch、任用撤回、scope 與任用有效期繼續套用。

Joint 接收 Platform `contracts/local-session-policy/v1/README.md` 的 exact `jenfu.local-host-handoff.v2` 與 `jenfu.local-google-handoff.v1`；舊 central v1 保留有限來源期限。Google proof 只從已驗 broker 交換取得，保留 `secondFactor: null | 'totp'`；code/assertion 的 60 秒上限與一次性交換不變。消費端部署順序為 owner forward migration 091 → consumer → 主控共同代表驗收後才啟用 Portal client；本 PR 不啟用 Portal 或發布正式環境。

Migration 091 是加法欄位與 writer expiry 判定更新。既有非 null `expires_at` 保留有限記錄值，只有明確本機 policy 可以忽略它；治理寫入與 generation fence 使用相同資格，仍重查撤權與 epoch。091 SQL 內容與本輪先前以候選編號 088 驗過的 SQL 雜湊相同，因最新 master 已採用 088–090 而順延，不修改已套用檔案。

驗證：先前 HTTP handoff 53/53 與 PostgreSQL 18.4 migration/session 正反例通過，fixture owner 首敗保留；隔離候選 parser/repository/governance writer 聚焦測試 59/59 通過。PostgreSQL 僅使用 disposable fixture，已停止並釋放 port。完整 typecheck/required checks 由 PR CI 執行。正常 browser 關閉回訪及代表性業務讀寫仍待共同整合，不能以 focused PASS 代替。A–M 作受影響案例索引，重用未變證據，不展開角色/業務/啟停次序全組合。