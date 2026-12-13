# OrgMaster　工作區同步、治理清單與身分刷新

2026-12-11 開發交接。工作區沿 ORGMASTER/DEV-020，治理、身分及發布沿 ORGMASTER/DEV-057。原始操作是從 Platform 或 OrgMaster 登入，再由超級管理員開啟「角色治理 → 使用者管理 → AI-PDM」。目標是登入後能操作、分頁能讀出正確清單，頁面閒置時只產生必要的版本查詢。

<a id="current-data-and-login"></a>

## DEV-057 · 現行資料、登入與超管清單（2026-12-13）

**12/14 最新結論。** [119 身分點查與 120 清單、畫面](#dev057-120-candidate)已完成本站開發自查，待乾淨 Platform 候選跨站複核。[118 本機隔離完整計時](#dev057-118-final)中，直入與經 Platform 的 510 人基準及十倍歷史均達標。2,550 人組仍超標，保留完整名單及原門檻，待人工評估。草稿 #353 未合併、未發布。

**P0 · ORGMASTER/DEV-057**　來源 ID [`JENFU/DEV-015#six-app-health`](../../../Jenfu-Platform/ai-doc/specs/DEV-015-portal-login-performance-and-pdm-publication.md#six-app-health)。依[共用量測與成長測試](../../../Jenfu-Platform/ai-doc/specs/DEV-015-portal-login-performance-and-pdm-publication.md#health-measurement)回填本站版本、樣本、失敗及未驗範圍。沿[相容、回復與退役條件](../../../Jenfu-Platform/ai-doc/specs/DEV-015-portal-login-performance-and-pdm-publication.md#health-retirement)獨立交付。本節為新一輪開發契約。 DEV-020 負責工作區，DEV-070 負責管理員資格，DEV-040 承接本專案發布工具。

**接手基線。** [#352](https://github.com/jedchang0308-jenfu/OrgMaster/pull/352) 已合併至 `e83b0c4`，[發布流程](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49110529086) 完成。先核對含 113、114 的版本。沿用[兩輪 510 筆結果與測試入口](https://github.com/jedchang0308-jenfu/OrgMaster/blob/e83b0c4f37c7e8c9859d9bacb99a9d43ee4ecae0/ai-doc/specs/DEV-057-governance-read-performance.md#1213-第二輪完整清單與登入)。既有 Platform 身分的四組隔離測試，完整操作中位數 9.11 → 5.04 秒。清單請求開始前已經過 2.13–2.63 秒，清單 HTTP 另佔 2.48–2.67 秒。只改清單無法達成 2 秒目標。正式 AI-PDM 分頁 503 仍按[原始案例](#governance-503)獨立回歸。

### 實作順序與停止條件

1. **把現行讀取從歷史拆開。** 先對照 `persistence_authority` 的 active batch、現行工作區版本、已發布治理版本與現有員工／Principal 對應、任用、管理資格。按實際計畫重用可按鍵取得的現行資料。對仍需解析整份歷史的部分，才在自有 schema 增加可由指定發布版本重建的現行資料。發表、現行資料、版本指標及稽核同交易提交。跨站撤銷先按既有事件確認，再切換現行版本。失敗保留前一完整版本，禁止新舊混讀。草稿與歷史仍可回看，不能改變正式登入。
2. **驗證後替換 SQL。** 從既有 092、097、101、110–114 追到實際生效定義，分開單人單 App、單人多 App、多人單 App、完整清單四種讀取。新核心函式直接寫明 SQL、範圍與回傳欄位，避免在 migration 解析舊函式文字再拼裝授權判斷。沿用版本化契約、來源權限及資料隔離。新 migration 在隔離庫由相同版本建立現行結果，逐欄比對名單、順序、資格、來源版本及有效區間，只排除觀測時間等非業務差異。測缺來源、重複身分、外部協作者、撤回、將生效及到期邊界。差異未釐清不得換讀。
3. **建立登入與快照。** [回呼](../../server/orgmasterSsoHandoff.ts)核對身分與授權世代。由同一交易建立 Session 及可證明有效的准入快照，避免[首次 me](../../server/orgmasterAuthApi.ts)再次完整解析。保留即時停用、撤銷世代、身分歧義、實際資格及期限。外部來源欠缺可靠失效訊號時沿原查核，不擴大快取。先量測全域 generation 變動，再依能證明的 Principal、App 和相依來源限縮失效。範圍不明保守重驗，不讓無關帳號登出。驗改權和登入交錯、發表失敗、臨界到期、同裝置切人。
4. **縮短到畫面可用的路徑。** 在 [App](../../src/App.tsx) 與 [使用者管理](../../src/components/GovernanceUsers.tsx) 確認身分與管理權後，讓獨立的清單讀取和工作區初始化並行。編輯仍等待正確版本與衝突檢查。切分頁取消或忽略舊回應，避免同條件重查。分頁所需欄位不全、版本或身分有變時重新取數。DEV-020 [工作區同步](../../src/workspace/serverSynchronization.ts)維持修訂摘要，背景停止非必要輪詢，回前景只在版本改變時重取。雙窗未存草稿不被覆蓋。
5. **保留清單語意。** [後端清單](../../server/orgmasterUsers.ts)先驗管理權，依 `applicationId` 限縮資格來源，沿既有員工對應共用本次批次結果。保留已確認關係、無關係、衝突、不可確認，以及單一來源不可用的差別。只有顯示資料缺失時不可捏造資格或清空其餘名單。保留 ProJED 專有欄位、外部帳號與單獨入口。完整清單不裁切，AI-PDM 分頁查其他 App 資格 0 次。
6. **DEV-040 先在本站收斂遷移驗證。** 以既有發布清單推導前綴及待執行差異，正常變更無新增專用判斷。以 113／114 的 107 → 109、合法 108 續接、109 重播及錯誤 106、雜湊漂移作新舊計畫對照。特殊批次另保留原限制。確認來源、工具及回復版本相容後才移除重複分支，歷史檔案不動。

### 驗收順序

- 從 `server/orgmasterSsoHandoff.test.ts`、`server/orgmasterAuthApi.test.ts`、`server/orgmasterUsers.test.ts`、`src/components/GovernanceUsers.test.tsx`、`src/workspace/serverSynchronization.test.ts` 定位。隔離 PostgreSQL 保留原 19 組等價比對及拒絕案例，逐類記錄實際執行計畫、掃描列、暫存量與耗時。歷史放大時現行讀取不得展開所有版本，單人登入不得展開全員資格。
- 用已發布來源的 `scripts/test-dev057-login-performance.ts` 重測「全部」。補 Platform 與 OrgMaster 兩入口的超管實際點選 AI-PDM、重新載入、快速切到 ProJED 再返回、搜尋與篩選。分開記冷暖、重開、首次登入及使用者操作。全部可搜尋 p50／p95 ≤2／4 秒，單一分頁 ≤500／1,000 ms。核對完整筆數與原資料一致，正常讀取 200、503 與逾時 0，無登入 401，無管理權 403。空結果、來源失敗與暫時斷線須可區分，恢復後可重試。
- 交 Platform 各 reader 版本與實測結果，交 ProJED 本人管理員查詢的等價證據。普通 PDM 發布按既有三方切換，未確認前不將 v1 回執當成保留 Session。各消費者及恢復版本完成切換、舊讀取無使用後，移除舊查詢及過渡開關。

### 12/13 隔離候選與未完成驗收

基底 `e83b0c4`、分支 `codex/six-health-1213-org`。在 PG18 從 Platform 38a4 的 510 筆合成備份（SHA-256 前綴 `129005d41608`）還原，依序安裝 LF 來源 111–114，再驗 115（`e37bd313bffd`，清單順序 110）。第一輪用 CRLF 套用 113 會因舊函式文字比對失敗，重播工具改讀 LF，無改寫既有 migration。所有證據相對於本次工作樹的 `output/dev057-login-performance/`，輸出不入版控。

- 115 在同交易依 active batch、現行工作區及 active policy 重建員工狀態、身分連結、准入與期限。保留同一身分的競爭資料，現行任用與管理權逐次驗證。草稿／歷史仍在原資料。沿 101 的全域失效，外部 AI-only 不快取。沒有證據證明各原生來源能逐人失效，未縮小失效範圍。
- 回呼用一條連線在交易內建立 Session、核對完整 provider pair、Epoch 及准入快照。首次 me 保留即時撤銷查核。管理權成立時直接治理入口並行載入清單，切換分頁忽略舊回覆。編輯仍依原工作區版本與 CAS。Portal 原地保留 `read_portal_principal_visibility_v1`、`read_administration_state_v1`、`read_portal_target_visibility_v1` 與 `read_portal_orgmaster_visibility_v1`。ProJED 及其餘消費者不需改契約版本。
- DEV-040 以同一份 profile 驗證來源、前綴及追加差異，保留舊已發布 107／109 與歷史 108 續接案例。原 115 候選接受 109 或已驗 110。加入 116 後，以 109 為已發布前綴，110 僅准續接，111 為完整清單。原 106、內容漂移及額外列仍拒絕。原始版本與 115 保持相容，可退回原應用程式、不做 down migration。退役待消費者與復原版本均確認無使用。此處未執行正式工具輪替或發布。

**原生 SQL。** `health-1797171058364/comparison.json` 同一 REPEATABLE READ 交易內 23 組全部相等，保留清單陣列順序，集合比較去除 observed_at。下表為各一次查詢毫秒，另用 nested auto_explain 記錄實際掃描列估計（各關聯節點回傳與過濾列乘迴圈數之和），與最外層暫存區塊。時間與診斷分開量測。

| 查詢 | 改前 → 改後 ms | 掃描列改前 → 改後 | 暫存寫入頁改前 → 改後 |
| --- | ---: | ---: | ---: |
| 身分對 | 689 → 172 | 3,339 → 2,388 | 0 → 0 |
| Portal 地圖 | 1,678 → 735 | 16,606 → 14,700 | 2,805 → 0 |
| 管理員狀態與本人 root | 670 → 462 | 13,434 → 12,894 | 707 → 0 |
| AI-PDM 點查 | 354 → 200 | 6,924 → 6,654 | 0 → 0 |
| FMS 點查 | 177 → 97 | 2,676 → 2,585 | 0 → 0 |
| 油脂站點查 | 124 → 53 | 2,524 → 2,433 | 0 → 0 |
| 全部 | 3,359 → 1,235 | 74,615 → 40,423 | 0 → 0 |
| AI-PDM 清單 | 1,589 → 651 | 20,246 → 22,690 | 0 → 0 |

**瀏覽器。** `benchmark/{before-direct,before-platform2,after-direct2,after-platform2}/result.json` 使用無視窗 Edge、原生 SSO broker、既有合成 Platform 登入及超管身分，分開新後端與同池暖機。各組各 1 次，列出逐筆，無 p95。起點為 launch 或 SSO start，終點為全部列可見、搜尋可用，另記實際輸入完成。AI-PDM 三欄依序為切入、重新載入、快速切往 ProJED 再返回，含資格篩選。單位均為 ms。

| 入口 | 全部改前 → 改後 | 改後搜尋成功 | AI-PDM 改前 → 改後 |
| --- | ---: | ---: | --- |
| 直接冷 | 18,809 → 5,013 | 5,092 | 4,234／4,768／4,757 → 1,449／1,900／1,359 |
| 直接暖 | 15,026 → 3,719 | 3,771 | 3,598／4,713／4,256 → 1,067／1,264／1,073 |
| Platform 冷 | 23,187 → 5,275 | 5,314 | 4,208／3,972／4,827 → 1,300／944／1,317 |
| Platform 暖 | 17,572 → 4,761 | 4,812 | 8,240／3,718／3,615 → 1,485／964／1,178 |

改後 4/4 正常旅程成功，510 筆逐欄雜湊一致，AI-PDM 510 筆、2 筆有資格。匿名 401，無權 403 由伺服器測試覆蓋。第一組 Platform 暖機腳本誤點已開啟面板，定位逾時保留於 `before-platform`，依 aria-pressed 修正後重新配對。兩入口重開至搜尋 2,422／2,298 ms，兩次斷線後重試成功，模擬失焦 3.2 秒各 0 個背景請求。共機建置與測試負載會變動。完整畫面、分頁、跨站及重開時間尚未達標。

**成長與回歸。** `health-1797171058364/growth.json` 各組先留首次、再取 20 筆身分點查，nearest-rank p50／p95 為基準 72.64／89.94 ms、歷史 28 → 280 版 80.71／124.32 ms、使用者 510 → 2,550 人 74.48／92.93 ms。歷史 p95 增加 38%，超過目標。5 倍使用者增加 3.3%。均核對同人資格及完整筆數。這是 SQL 點查，未證明完整登入 p95。原生 ABI 拒絕、撤銷、競爭、未生效、到期、外部來源及復原 18 組通過。相關 Vitest 161 項、發布與傳送 37 項通過。DEV-040 等 358 項首跑 46 項因測試中更動來源與 115 雜湊失敗，固定後由 `output/release4.log` 至 `release6.log` 重驗所有失敗。建置與 DB boundary 通過。尚缺十人同步登入、實際 6 小時、真人 Google、正式 503 後測、雲端 CPU、完整三方 A/B 及撤銷讀回，不能據此切換或發布。

**重跑。** 在乾淨候選建置後，執行 `node scripts/test-dev057-health.mjs <Platform-38a4-root> growth`。最後一參數改為 `direct` 或 `platform` 可測各入口。本輪依 12/13 22:54 更新，重跑時用 `platform 360` 進行 6 小時，記錄週期操作、斷線恢復、失焦、重開、程序 CPU、記憶體及連線池至 `round-1/cycles.jsonl`。最後引數是分鐘。PG 與合成資料只在自有拋棄環境運作。

**三方接點。** 從 `scripts/lib/dev057-isolated-pdm-publication.mts` 呼叫 `publishIsolatedRoleChange({handle, principalId, employeeId, relay, commandKey, roleId: 'role-qa'})`。handle 提供專屬 client、dataRoot、host、port、databaseName、targetClass。relay 接受固定路徑與 command，回傳原生 Response。只允許 dev014 或精確 jenfu_local_dev014 隔離命名。此入口合成任用寫入，走原生 impact、鎖定、outbox、讀回及終態查核。普通改權須帳號時間軸不變且明確注入 v2，停用、強制終止、全域登出維持 v1。無三方確認前正式預設仍為 v1。

**候選後續查核。** `c81359f` 的 SQL 在另一個新叢集按相同順序各取 40 筆（`health-1797171723737/growth.json`），基準、10 倍歷史、5 倍使用者的 p50／p95 分別為 52.82／63.81、34.13／42.14、82.85／109.76 ms。兩輪的尾端增幅並不穩定，不能宣告完整登入成長已通過。來源 CI [首輪](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49120835247) 在兩個舊模組先載入時碰到循環引用。已將啟動時的純範圍計算與實際計畫的完整前綴驗證分開，保留前綴與雜湊檢查，兩個原敗案例及相關 16 項在本機通過。

三方聯測限 57bd 合成備份（SHA-256 前綴 `5bd98447afa7`）。用原 Firebase 主角呼叫 `const person = await prepareIsolatedOrdinaryPrincipal({handle, principalId, employeeId, relay, consumePlatformEvent})`。relay 需處理 v1 與 v2 以及各自 readback，consumePlatformEvent 由 Platform owner 注入原生 lifecycle 消費器。完成後登入 A，再執行 `await publishIsolatedRoleChange({handle, ...person, relay, commandKey})` 並登入 B。準備時用 v2 增加研發，經原生管理命令及 v1 撤掉該人 PDM 應用管理權，等待 Platform 消費並讀回終態。保留原 Firebase 身分與全體 Platform 超管。未更綁 legacy，也不建立第二位超管。

`output/role57b.log` 在獨立 PG18 還原 57bd 並補 OrgMaster 097–115，直接呼叫原生 PDM 3c17 接收函式及 Platform 38a4 lifecycle 適配器，三次 prepare／published 均有實際回執。Portal 入口仍可見，有效角色由僅 role-rd 變為 role-rd 加 role-qa。PG 已清理。此層不含 HTTP relay、A／B 的實際可見動作或強制終止，交主控驗新版 B 增加 `numbering.drawing_revision_lifecycle_review`、A 仍維持原動作集合。另一份 38a4 備份的 lifecycle 需要 FMS 撤銷前置，曾回 `FMS_REVOCATION_PREPARE_REQUIRED`，保留拒絕且不挪作三方證據。

**後續效能查核。** [ebfc297 的來源 CI](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49121276485) 通過。短測 `health-1797171917615` 的 Platform 冷登入可操作為 3,734 ms，兩次重開並實際搜尋 1,818／1,797 ms，兩次斷線恢復，閒置請求與等候均為 0。額外改用員工狀態索引的實驗 `output/measure2.log` 同資料各 6 次，AI-PDM 分頁由 223–285 ms 變成 288–355 ms，未納入 SQL 115。前端另將逐身分搜尋全員及准入的迴圈改為一次索引，保留第一筆同 ID 的顯示與有效條件。耐久測試用 `soak.json` 記錄程序、開始與屆期，每 30 週期檢查磁碟和隔離庫大小，`cycles.jsonl` 逐筆記錄重開、恢復、HTTP 錯誤與資源。初始登入與耐久分開計時，未完成前不算通過。

**三方隔離讀回與候選的界線。** [草稿 #353](https://github.com/jedchang0308-jenfu/OrgMaster/pull/353) 的 `286fe7f` 經[來源 CI](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49122831928)通過。主控 PG18 `pdm-trio-34/result.json`（Platform 203e9346、OrgMaster ebfc297 加當時的測試前置、AI-PDM e13bbb12d）SHA-256 為 `f7bbf3de601b37f228038c4dd669c044b42e5395da7e808ffa2f07362f93f9be`。已比對其中三個發送端檔案與 286fe7f 的工作樹位元，全部相同。準備程式 `dev057-isolated-pdm-publication.mts` 的 SHA-256 為 `96b265e0f4c387921aa4f144477b6c318ffbd9442c27aaa90ab7f580461954c5`。前輪 33 誤把後端判權代碼當成前端開關，34 改查實際報表、後端判權與工作。共 13 項通過，資料庫及程序清理完成。任用寫入為合成，意圖、轉送、回執與 Session 為原生。準備期間拒絕新登入、保留 A，遺失回應由讀回確認且無重送，取消後可再登入。A 未獲報表與審核權、工作 403，B 可看報表並通過判權和工作。單獨終止 A 後 A 的帳號與權限 401、工作 403，B 仍為 200。終止 B 後也拒絕。保留 v1 及拒絕混用收據。

**預設關閉的發送端。** 另加 116（清單 111，來源 SHA-256 前綴 `98e4105ae923`）使舊意圖含未完成操作均保持 v1，runtime 可隨新意圖寫入協定，不可事後改協定。產品端 [PDM 用戶端](../../server/orgmasterPdmRevocationClient.ts) 沿用原生固定 Platform 端點、身分驗證、逾時、限長及未知回應讀回。只有明確配置 `ORGMASTER_PDM_SESSION_PUBLICATION_V2_ENABLED=true` 才提供 v2。既有協調器的選配介面名為 `isolatedPublication`，執行時不載入測試前置，也不執行 DDL。僅普通任用、角色及委派在帳號有效時間軸相同時走 v2。管理員撤權、停用、明確終止、來源不明與 owner 維護仍走 v1。沒有修改環境或啟用。正式切換前需先完成 116 與全體 reconciler 更新，排清舊 worker，確認三站版本，使用真正治理命令重驗準備與終態後再由 Platform 協調。關閉前先凍結新發布並清空 v2 未決操作。禁止以舊程式改派 v1 或下修 schema。

**116 查核。** 原有 PG 測試先遇 409 目錄版本衝突，再發現測試庫欠缺 099 的刷新讀取與 065 擁有者資料。補回完整管理資格前置與原生必要讀取後，`output/qc116d.log` 通過未決 v1 接續、欄位權限、管理 HTTP、Directory 停用、維護與排空。另用 57bd 原庫加 116，`output/role116.log` 的回傳由真實 PDM 接收函式產生，經產品用戶端注入本機 fetch 適配器，遺失終態後讀回且無重派，角色由研發變更為研發加品保。此處未驗實際網路或憑證。發送端等 40 項、遷移與本機 32 項、型別及 DB boundary 通過。三方 34 的完整登入證據仍限原始輸入。

**6 小時耐久的原始啟動。** 12/13 22:54 已改為六站各 6 小時，沿原程序累計。 固定 286fe7f、SQL 111–115，並未包括後加的發送端與 116。保留當時的啟動命令 `node scripts/test-dev057-health.mjs <Platform-38a4-root> platform 4320` 與原始 deadline，依更新後的 360 分鐘驗收。短測 `health-1797172790592` 及長跑 `health-1797172945494` 均為同 510 筆資料。兩次冷登入可操作／搜尋完成分別為 3,898／4,153、4,958／5,012 ms。AI-PDM 切入／重載／返回分別為 655／631／662、783／930／1,354 ms，每次 510 筆、2 筆有資格且內容雜湊相等。樣本不足以推估 p95。長跑自台北時間 12/13 22:43:44.930 起算，12/14 04:43:44.930 後的首筆完整週期為末筆。輸出位於 `health-1797172945494/after-platform/round-1/`，原始設定保留於 `soak.json`。首輪重開及恢復為 3,352／1,365 ms。

**實際收尾。** 台北時間 2026-12-14 04:44:16.718 完成第 663 輪，實際 6 小時 31.788 秒。`cycles.jsonl` 的完整週期操作失敗 0、閒置請求 0、連線池等待最大 0。收尾程序 PID 33340 依 `soak-72h-286fe7f/six-hour-status.json` 核對所有權後，只關閉這次無視窗 Edge。原測試器仍按 4,320 分鐘截止，在下一次導覽收到瀏覽器已關閉，`after-platform/result.json` 留下 FAILED，工作程序與原包裝均退出 1。不可把有效的 663 輪改判成包裝退出 0。原應用與 broker PID 41772、埠 62353／55937，PG PID 15760、埠 64769，父程序 PID 40440。`round-1/cleanup.json` 與外層 `cleanup.json` 均已確認釋放。僅代表 286fe7f 的六小時樣本，不延伸為無洩漏結論或後續 116／117 的耐久驗收。

**產品接線重測。** [240cde4 的來源 CI](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49124175435) 已通過。在 57bd 另加 116 後，`publishIsolatedRoleChange({handle, ...person, relay, productionClient})` 會核對隔離叢集及 116 的已驗證約束，再採用帶 v2 的產品端，該次不執行測試 DDL。原前置仍可沿用。重測 `output/role116prod.log` 在真實 PDM 接收函式讀回研發 → 研發加品保，未使用備援 relay。主控後續三方紀錄見下節。

**開發交接。** 治理讀取若以稽核綁定的原目錄驗證成功，直接採用該次驗證結果，移除重複驗證同份草稿的成本。無法證明來源或有參照錯誤時仍沿原始目錄與歷史核對。既有治理、API 及發送端 42 項通過，改善幅度待獨立量測。主控安排驗證時請用另一乾淨候選副本，先 `npm ci`、`npm run build`，再依上方 `growth`、`direct`、`platform` 各自啟動拋棄 PG。需 PG18、無視窗 Edge、38a4 合成備份與原生 broker。發送端回歸設 `DEV070_PLATFORM_FIXTURE_ROOT` 為 38a4 的 Platform 根目錄後執行 `node scripts/qc-dev057-pdm-session-publication-postgres.mjs`。本輪耐久已收尾，不重啟。

### 10 位不同使用者同時登入

於乾淨候選工作樹使用 Node 24、PG18 及已安裝的專案依賴。唯讀引用 Platform 38a4 的固定雜湊備份和 73d8 候選的原生模組、依賴。執行一輪即可，無需啟動瀏覽器、既有服務或耐久測試。

```powershell
node scripts/test-dev057-health.mjs C:/Users/user/.codex/worktrees/38a4/Jenfu-Platform concurrent 0 C:/Users/user/.codex/worktrees/73d8/Jenfu-Platform
```

[驗證入口](../../scripts/lib/dev057-concurrent-login.mts)獨立還原拋棄 PG，現行腳本套用 111–118。原 510 筆是治理清單筆數，現行工作區有 506 筆員工紀錄。備份中 500 個容量帳號使用專用 issuer，符合隔離 Firebase issuer 的 managed identity 只有 3 個。沿[成長樣本](../../scripts/test-dev057-current-governance.mjs)另建 10 組員工、Principal 與 provider pair，保留原有綁定。測試前置加一般 OrgMaster 任用，沒有管理權。以版本化帳號、Portal 身分和可見性、授權世代與 OrgMaster 登入資格逐一核對。前置不符時標記 `BLOCKED`，不縮小分母。

10 組 Playwright HTTP Cookie 各自從既有 Portal Session 出發，同時走 OrgMaster start → [Platform authorize](../../scripts/lib/dev057-concurrent-portal.mts) → callback（含服務間 token 交換）→ 首次 `/api/auth/me`。共用一個 OrgMaster 服務、一個 Platform broker、同一個 PG，分別用原生連線池上限 6 和 4，SQL 期限 30 秒。每步 HTTP 用戶端期限 40 秒，無重送。合成範圍包括初始 Portal Session、Firebase 帳號回應與服務身分，未涵蓋真人 Google、前端可操作時間或 10 位超管同時開清單。

查看命令印出的 `output/dev057-login-performance/health-*/concurrent.json` 及同目錄 `cleanup.json`。前者保存候選、實際載入的 Platform 模組與 SQL 雜湊、加人前後的人數、逐人分段 HTTP 狀態與耗時、身分核對、失敗步驟、503、服務不可用轉址和 HTTP 逾時，不寫 Cookie 或授權碼。p50／p95 僅統計成功者，以最近秩計算並列樣本數，10 筆時 p95 即最慢值。要求 10／10 身分正確、兩站各 10 個不同 Session Cookie、伺服器最後收到的 start 早於最早完成的 me、authorize 有重疊，且 503、不可用轉址、逾時皆為 0。須同時確認 HTTP 與連線池已關、PG 已停、埠已釋放、暫存已移除及程序退出碼 0。

### 12/14 Luna 隔離複核與三方交接

**併發。** 首次沙箱攔下回環連線，`health-1797196343591` 原始 97581c5 在第 1 人前置失敗。`health-1797196510796`、`health-1797196641843` 追到 Platform 初始化世代時的 SQLSTATE 55000。原測具漏了 `v_principal_alias_history_v1` 依賴的 managed 保留紀錄。只為十組新增的 provider pair 建立原生保留資料，再由 Platform runtime 配合 DEV-022 的 `initializePrincipalForAdministrationFixture` 初始化並讀回。沒有調低准入、替換身分或寫死世代。

`health-1797196863032/concurrent.json` 與同目錄的 `luna-test-only.patch` 綁定 97581c5 加當時四檔測具。PG 18.4、111–116，員工 506 → 516、Principal 510 → 520，10／10 身分正確，Portal 與 OrgMaster 各 10 個不同 Cookie，最高同時授權 10、重疊 462.45 ms。start 至首次 me 的 p50／p95 為 652.37／755.96 ms，503、逾時、不可用轉址及登入失敗均 0，清理完成。這是 HTTP 併發，不包含瀏覽器首屏。收斂版移除了診斷期間允許髒工作樹的例外，原生初始化後再次核對世代。

**117 開發自查。** `health-1797200394267/concurrent.json` 在乾淨的 f88c756、Platform a971e782、PG 18.4 套用 111–117。10／10 身分正確，兩端各 10 個 Session，同時授權峰值 10，重疊 511.85 ms。start 至首次 me 的 p50／p95 為 681.02／759.00 ms。503、逾時、不可用轉址、失敗均 0。程序退出 0，HTTP、連線池、PG、埠和暫存均已清理。另有 9 個測試檔共 120 項、遷移與分組 12 項、建置、測具型別及 DB boundary 通過。036 既有刪除警告保留。開發自查與 Luna 複核分開記錄。

**原版兩入口。** 97581c5、38a4 舊 broker、PG 至 115，23 種讀取前後相等。前端 JS SHA-256 前綴 `e6f36bdeab43`。各一筆冷、暖，全部和 AI-PDM 各 510 列，其中 2 人符合 AI-PDM。每次原生 me 一次，搜尋、切換、重新載入及由 ProJED 返回均成功，完整列雜湊相等，匿名 401，503、逾時 0。數字單位為 ms，不能推算 p95。

| 原始結果 | 冷／暖可操作 | 冷／暖確認搜尋 | AI-PDM 冷切入／重載／返回 | 暖切入／重載／返回 |
| --- | ---: | ---: | ---: | ---: |
| `health-1797197121643/after-direct` | 2258／1549 | 2294／1577 | 523／577／578 | 496／509／496 |
| `health-1797197196207/after-platform` | 2402／1800 | 2430／1828 | 430／469／650 | 473／450／425 |

**原始成長超標。** `health-1797197011439/growth.json` 先保留每組首次，再固定順序各測 20 筆身分點查，p50／p95 基準 33.48／36.99、歷史 28 → 280 版 46.02／65.87（+78.07%）、使用者 510 → 2,550 人 44.96／55.46（+49.93%）。結果相同，兩種增幅都超標。這裡計時的是 owner 連線的 SQL，不是登入全程。

**產品 v2 的隔離聯測。** 主控 Platform `output/dev-015/six-health/pdm-owner-116-43/result.json`（SHA-256 前綴 `756fc6d39cb2`），Platform b7316a92／OrgMaster 97581c5／AI-PDM 96b257f6，14 項通過、退出 0、清理完成。116 配合本機明確開啟的產品 sender，普通權限寫入用合成測具。意圖和交易走產品，fetch 適配器在同一程序送達 Platform handler，再用回環 HTTP 送至 AI-PDM。準備、終態遺失回應時讀回，取消、版本不符與 v1 相容通過。既有 A 保留研發快照，新登入 B 取得品保報表與審核權。另 `pdm-reauth-42/result.json`（`b927d25c72d4`）15 項來源雜湊相符，58 ms 同秒重驗為 `HANDOFF_REAUTH_REQUIRED`，無 HTTP 409，1,392 ms 後新交接成功。未使用真人、正式憑證、正式網路或瀏覽器。v2 預設仍關閉，尚需真實治理命令與端到端身分驗收。

<a id="dev057-journeys"></a>
### 12/14 先核對歷史依賴，再量兩個入口

**首敗與歸因。** 下列目錄均相對 `output/dev057-login-performance/`。PG18.4 的 `health-1797197889643/groups.json` 保留 116 的巢狀計畫。身分點查未掃治理歷史，三組的登入輸入同為 24,147 bytes，查詢仍需現行工作區、身分對應與 owner 資料。固定順序的點查尖峰不能直接歸因於歷史量。首屏則確實多次讀完整治理檔。38a4 舊來源的 `health-1797198146628` 中，十倍歷史的直入／Platform 至搜尋為 8,481／8,950 ms，交接只占約 0.36／0.59 秒。2,550 人為 3,981／5,600 ms。這是定位用單次樣本。

**117 讀取邊界。** [新增遷移](../../db/migrations/117_dev057_current_governance_read.sql)在 DEV-040 清單順序 112，來源與交易內容 SHA-256 前綴為 `75b493a1895c`、`24e68c548cbd`。保留原 115、116。沿 115 同交易重建，只取當前發布與至多一個可供驗證的歷史目錄來源。稽核鏈、草稿及目錄驗證仍在伺服器執行。讀取核對生效批次與原檔修訂，無足夠證明時回讀完整檔。原有 Session、即時資格、撤權與寫入檢查不變。工作區 GET 和治理 Session 用現行資料，`GET /api/orgmaster/governance/?view=current` 只送版本、契約及遮罩後的綁定必要欄位。歷史與編輯仍讀完整文件，清單不能成為編輯狀態。變更綁定前另取完整文件，核對身分、唯一連結、狀態、准入與修訂，再用完整文件的版本送原命令。兩視圖的草稿／歷史／命令哨兵、未授權拒讀、重讀不改檔與切換編輯納入原測試。單獨中介層缺身分提供者回 503，已驗證但無權者回 403，正常應用匿名清單回 401。

**等價與缺來源。** 僅改 OrgMaster 自有清單，沒改 Platform、AI-PDM、ProJED 或 FMS 消費的公開契約。原生 PDM v6 仍負責判權。候選包括任用、代理接收人和管理授權，按現行對應去重。1–4 組使用逐人 v6，其餘沿全量 v6。首版以固定員工前綴取樣找不到五人（`health-1797200031258`），改按現行真人帳號類型與唯一對應取自同一合成庫。[`sparse` 對照](../../scripts/lib/dev057-directory-pdm-comparison.mjs)在單一可回滾交易保留管理員授權，以工作區狀態隔離既有 PDM 管理員。比較完整 Principal 集合及預期接收人，任一差異即失敗。`health-1797200062342/sparse.json` 12 項通過，含 0、1、4、5 位候選、有效代理、代理與來源任用各自到期／撤回、來源任用消失，以及移走無參數 v6 後兩路都拒絕（42883）。原生資料、角色目錄和 v6 均未替換成假回應。

**配對。** 早期 `health-1797198857532` 五倍人數測具原地修改已發布內容，破壞稽核雜湊而觸發完整回讀。現於三組同樣追加一份有稽核雜湊的合成發布，歷史 29 → 290，Principal 510 → 2,550，員工 506 → 2,546，綁定 501 → 2,541。另一次不採用的清單聯結在 `health-1797199236323` 五倍組寫入 203,064 個暫存區塊，兩查詢為 3,124／2,794 ms。改為單次建立員工欄位索引。`health-1797199345925/groups.json` 對 116／117 的全部、AI-PDM、OrgMaster、FMS、ProJED 共 3 × 5 組完整結果雜湊一致，含順序與各列資格。歷史組完整治理檔由 8,073,124 增至 74,012,020 bytes，現行讀取均為 1,015,207 bytes。五倍組現行讀取 1,842,987 bytes，全部與 AI-PDM 各仍寫入 702 個暫存區塊，需保留在驗收結果。

| 組別 | 全部 SQL 前→後 ms | AI-PDM SQL 前→後 ms | 直入搜尋／分頁／合計 ms | Platform 搜尋／分頁／合計 ms |
| --- | ---: | ---: | ---: | ---: |
| 基準 | 447 → 437 | 271 → 261 | 1,085／409／1,541 | 1,832／483／2,388 |
| 歷史十倍 | 466 → 376 | 272 → 230 | 1,033／419／1,509 | 1,766／432／2,260 |
| 人數五倍 | 1,696 → 774 | 1,446 → 430 | 2,327／1,230／3,748 | 3,057／1,111／4,400 |

SQL 是單次配對。瀏覽器為 `health-1797199905777/after-journey-check/result.json`，97581c5 加開發中 117 及首屏精簡版，之後另收緊編輯版本來源。備份端 95f7828b、候選 a971e782、broker SHA-256 前綴 `060c3aeec715`。六次均完整 510 或 2,550 列且 AI-PDM 符合者 2 位，完整治理檔 SQL 0 次、503／逾時／不可用轉址 0，清理完成。合計包含實際切換與驗證，不能加總重疊階段。僅開發自查，無 p50／p95。五倍人數的清單 SQL、關係查詢及全列畫面仍有放大，特別是 Platform 和 AI-PDM，尚未達成長驗收。

**供獨立驗證的入口。** 兩工作樹須乾淨且前後版本不變。Node 24、已裝專案依賴、PG18、無視窗 Edge。38a4 僅提供原備份及 binding，73d8 提供實際載入的候選與相依。使用相同建置時沿用，前端來源有變更才在本站執行 `npm run build`。依序單獨執行，各自清理。下列為 118 指令。117 與 118 的完整計時均已執行，開發自查的 `journey-check` 單獨記錄。舊版 `growth/direct/platform` 只用於追溯早期 115。

```powershell
$backup = 'C:/Users/user/.codex/worktrees/38a4/Jenfu-Platform'
$candidate = 'C:/Users/user/.codex/worktrees/73d8/Jenfu-Platform'
node scripts/test-dev057-health.mjs $backup sparse 0 $candidate
node scripts/test-dev057-health.mjs $backup profile
node scripts/test-dev057-health.mjs $backup journeys 0 $candidate
```

[`journeys` 固定分組](../../scripts/lib/dev057-journey-plan.mts)用單一 PG18 叢集、三個獨立還原庫及單一瀏覽器 worker。建議保留 3 GiB 可用記憶體與 3 GiB 磁碟，估計 9–20 分鐘。每組身分、員工、管理權、對應與入口資格須相符。六種對稱次序輪流先走 Platform 和直入，各區塊先保留兩次暖機，再交錯八次。共 180 次，暖機 36 次單列，每組每入口 24 次正式計時。每次從既有 Portal 登入態重新交接，清除本站 Cookie 並核對新 Session，測到全部可搜尋，再切 AI-PDM 並驗證兩名可篩選者。未計真人 Google、正式網路或跨站身分提供者。不中途補樣、重跑選佳或縮小分母。

查看 `groups.json`、`after-journeys/result.json`、`after-journeys/journey-summary.json`、各輪及外層 `cleanup.json`。逐筆列瀏覽器、交接、回呼、首次 me、治理 Session、完整名單、分頁、SQL、失敗和阻塞。至少 20 筆成功才列最近秩 p50／p95，合格仍須每組足 24 筆且無失敗。全部搜尋 2／4 秒，Platform 跨站 1.5／3 秒，分頁 500／1,000 ms。搜尋與至篩選完成的 p95 各按同入口基準比較，歷史增幅 ≤10%、人數增幅 ≤20%。超標仍保留結果並退出失敗。117 只需重驗本站上述路徑及同庫的相容性，未變的 116 sender、公開授權契約與既有六小時原始紀錄分開保留。

**獨立執行結果。** `health-1797200779297` 在 e788742、Platform a971e782 完成 180／180，含 36 次暖機，以下各列均有 24 筆正式樣本。搜尋及篩選均使用完整名單。下表時間為 p50／p95，單位 ms。成長以未四捨五入的各入口 p95 計算。測試期間工作樹曾短暫修改獨立的職掌地圖測試檔，在 PG 準備階段另跑 37 項回歸，於瀏覽器開始前結束。受測產品、建置和量測腳本未變，未在計時中提交。

| 入口及組別 | 全部可搜尋 | AI-PDM 分頁 | 至篩選完成 | 搜尋／至篩選完成 p95 增幅 |
| --- | ---: | ---: | ---: | ---: |
| 直入基準 | 974／1,040 | 408／435 | 1,438／1,540 | 基準 |
| 直入歷史十倍 | 943／1,013 | 396／444 | 1,384／1,499 | −2.61%／−2.66% |
| 直入人數五倍 | 2,233／2,332 | 1,177／1,270 | 3,607／3,802 | +124.33%／+146.79% |
| Platform 基準 | 1,106／1,199 | 402／442 | 1,535／1,695 | 基準 |
| Platform 歷史十倍 | 1,114／1,173 | 396／436 | 1,573／1,633 | −2.22%／−3.68% |
| Platform 人數五倍 | 2,471／2,718 | 1,165／1,314 | 3,886／4,156 | +126.63%／+145.21% |

503、逾時、不可用轉址及操作失敗均 0，匿名 401。歷史組及基準通過，人數五倍超標。`after-journeys/journey-summary.json` 的 `OVER_LIMIT` 為效能結論，`groups.json` 記子程序退出 1，清理完成。保留原始失敗，不選樣重測。以 Platform 的基準→人數五倍 p95 為例，交接 356→691、全部 HTTP 572→1,102、全部 SQL 498→846、AI-PDM SQL 240→507、關係查詢累計 99→457，完整治理檔 SQL 仍為 0。各階段重疊，後續仍須處理交接、清單計算、員工關係與全列畫面成本。

**來源 CI 首敗。** [49171846979](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49171846979) 的 PostgreSQL 18 與映像建置通過。職掌地圖兩例只模擬完整文件，工作區 GET 新增的現行讀取沒有測試資料，回 503。沿原測具每次從同一份可撤回的任用資料建立現行投影，保留完整版本閱讀、限定部門、禁止審核、撤權後 403 和不呼叫模型等斷言。職掌地圖與工作區共 37 項已在本機通過。此修正只動測試與紀錄。

### 12/14 人數五倍的有界修正與保留缺口

**名單與管理輸入。** `view=current` 的 `links` 來自已授權管理員可讀的草稿身分連結與第一筆啟用的准入資料，僅供綁定顯示及管理。草稿可以有尚未發布或已停用的連結。這不是有效登入名單，不授權、也不供編輯回寫。即時資格仍由本站清單及各 App 的生效契約決定。即使子系統讀取失敗，管理員仍可查閱已獨立授權的綁定，不能由此推定有資格。

**版本對照。** 下列 SHA-256 前綴依各目錄 `groups.json` 的原始工作樹檔案記錄。97581c5 的開發測具與後續 e788742 的量測程式有差異，不能把舊單次計畫當作後者的完整計時，也不能把 117 的 180 筆外推到 118。

| 目錄後綴 | 來源及用途 | current-governance | health | login-performance |
| --- | --- | --- | --- | --- |
| 1797199345925 | 97581c5 加開發檔，117 SQL 配對 | 3f3832c4cad6 | c8c6357937be | e2130e65d839 |
| 1797199905777 | 97581c5 加開發檔，117 六次自查 | 3f3832c4cad6 | 3f2b5ba13c00 | 8ff429ec0a19 |
| 1797200779297 | e788742，117 獨立完整計時 | 3f3832c4cad6 | 9fde5a8c08c2 | 8ff429ec0a19 |
| 1797201818241 | 5d6a9d6 加開發檔，118 SQL 配對 | cc6006088820 | c36969e2312a | 3bee4b34e7ac |
| 1797202185240 | 5d6a9d6 加開發檔，118 六次自查 | cc6006088820 | 2022391af909 | 8648de72aa7c |
| 1797202546759 | e5cb81bc，118 獨立完整計時 | cc6006088820 | 2022391af909 | 8648de72aa7c |

**定位與實作。** 5d6a9d6 的[來源 CI](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49173519920)通過。`health-1797201658140` 在拋棄庫的回滾交易觀察 117。2,550 人批次關係花 190.5 ms，嵌套候選查詢 165.5 ms，原生對應僅 45.5 ms。強制逐次重排使大組降至 98.0 ms，但基準由 48.1 增至 57.2 ms，故不採用。

[118](../../db/migrations/118_dev057_directory_batch_assembly.sql)為第 113 項，來源與交易內容 SHA-256 前綴 `095f708a4287`／`f38fe8310f46`。只更新 orgmaster_core 的批次候選與管理清單函式，保留原輸入、內外兩層範圍檢查、權限與公開契約。外層改以集合核對指定 Principal，避免每個 provider pair 掃描整個陣列。各 App 仍逐一查即時資格並分開標示來源失敗，全部列的資格 JSON 一次組裝，沒有 ProJED 附加資料的既有列直接保留。不將顯示姓名的簡化查詢當成員工關係，後者還須判定衝突、來源、時限及缺資料。兩者仍獨立讀取，沒有跨請求快取。

**同交易配對。** `health-1797201818241/groups.json` 的 `comparison.before/after/assembled` 分別代表 116／117／118。三組各五種清單完整內容及順序相同。三組各驗全量、混合（重複、空字串、NULL、缺人及首尾）、空陣列及 NULL 四種員工關係，含來源、修訂與時限逐欄雜湊一致。以下均為 117 → 118 單次毫秒，關係欄含查詢計畫量測。未移除變慢項目。

| 組別 | 全部 | AI-PDM | OrgMaster | FMS | ProJED | 員工關係 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 基準 | 423 → 351 | 217 → 197 | 151 → 158 | 116 → 140 | 73 → 70 | 40.3 → 36.6 |
| 歷史十倍 | 481 → 367 | 224 → 231 | 167 → 176 | 129 → 140 | 76 → 72 | 49.4 → 51.8 |
| 人數五倍 | 763 → 641 | 444 → 408 | 315 → 330 | 239 → 271 | 151 → 172 | 187.6 → 88.3 |

**資格與失敗。** `health-1797201950880` 的前 15 案通過。另設僅有 Platform 超管的負例，直接使用管理命令被 `FMS_PUBLICATION_WRITER_REQUIRED` 攔下。改由原生發布協調器依實際開關比較完整影響。若需要跨 App 發送即停止，不提供模擬回執。由 Platform DEV-022 原生接收生命週期事件。`health-1797202037779/sparse.json` 在 118、Platform a971e782 下 16 案通過。含原 12 案、原庫 PDM App 管理員、具對應但無任用、任用無員工對應，以及原生新增僅 Platform 超管。該超管確實生效且沒有任何應用管理員資格，全量 v6 與清單均排除該人，兩位原合格者不變。所有寫入只在專屬拋棄庫，已清理。

**畫面及有界自查。** [使用者管理](../../src/components/GovernanceUsers.tsx)按當次名單、系統、綁定與篩選條件保留本次畫面列，減少對話框、提示及定時更新重建整表的次數。每次換分頁仍重新驗權、讀完整名單及產生全部符合條件的 HTML 列。第一版在子系統失敗時漏了已獨立授權的綁定，原兩個測試拒絕。修正後 47 項畫面、12 項分組及遷移測試、建置與測具型別檢查通過。

`health-1797202185240/after-journey-check/result.json` 每組各入口一次，PG 18.4，候選 broker 與前輪相同。全部及 AI-PDM 的內容雜湊與 e788742 同組同入口 30 次逐筆相符，完整 510 或 2,550 列、具資格 2 位，匿名 401，503、逾時、不可用轉址和操作失敗均 0。各輪及外層清理完成。

| 組別 | 直入搜尋／分頁／合計 ms | Platform 搜尋／分頁／合計 ms |
| --- | ---: | ---: |
| 基準 | 1,091／414／1,555 | 1,884／460／2,415 |
| 歷史十倍 | 1,012／377／1,434 | 1,746／462／2,276 |
| 人數五倍 | 2,188／1,018／3,474 | 3,113／1,240／4,612 |

**開發自查的限制。** 上述六次自查無法估計 p95，也未重跑耐久。人數五倍的 Platform 單次交接、全部 HTTP 及關係 SQL 累計為 952、1,070、241 ms，部分互相重疊。全部和 AI-PDM 各仍寫入 702 個暫存區塊。單人 Portal 對應與目標查詢在舊巢狀計畫仍會展開 5,084 筆來源，跨站入口需由 Platform 與 OrgMaster 配對縮小，不能忽略多重對應或生命週期失效。若再合併清單與關係查詢，需讓原關係契約在同一請求提供完整來源、衝突、有效期限及獨立讀取失敗語意。前端換頁仍要處理所有 HTML 列，不能用截斷或顯示前次資格換速度。118 未改 115–117、公開身分契約或 PDM sender。消費端針對本站全部與單 App、ProJED 清單的批次員工關係重驗，保留原拒絕案例及五倍成長門檻。

<a id="dev057-118-final"></a>
### 12/14 118 雙入口本機隔離完整計時

**驗收結論為 `OVER_LIMIT`。** 直入及經 Platform 的 510 人基準、510 人十倍歷史，完整清單搜尋與 AI-PDM 切頁篩選皆通過。2,550 人組兩入口皆未通過，38 項效能檢查中的 10 項未過均在此組。操作 180／180 成功，效能超標使子程序退出 1。草稿 [#353](https://github.com/jedchang0308-jenfu/OrgMaster/pull/353) 保留供人工評估，未縮減名單、放寬門檻、合併或發布。

主控安排 Luna 使用 OrgMaster [e5cb81bc](https://github.com/jedchang0308-jenfu/OrgMaster/commit/e5cb81bce977355c8e29f2c83f98d15ef2b0b2a7)（[來源 CI 通過](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49175194632)）、Platform `a971e782`、Node 24.12.0、PG 18.4、遷移 111–118 及無視窗 Edge。38a4 的 `95f7828b` 只提供原合成備份與綁定，broker 由 73d8 載入。從既有合成 Platform 登入態開始，計入 SSO 交接與新建本站 Session。此批不含真人 Google、正式流量或生產效能。

六種組合各有 6 筆暖機及 **24 筆計時樣本**。由原始逐筆資料排除全部 36 筆暖機後，按最近秩重算 144 筆的分組 p50／p95，與摘要相符。前輪六次開發自查未混入。下表各欄為 p50／p95，單位 ms。搜尋與起點至篩選完成均已包含交接，各階段不可再加總。

| 名單人數／歷史版本 | 入口 | SSO 交接 | 全部可搜尋 | AI-PDM 切頁與篩選 | 起點至篩選完成 |
| --- | --- | ---: | ---: | ---: | ---: |
| 510／29 | 經 Platform | 311／341 | 1,074／1,134 | 366／420 | 1,514／1,587 |
| 510／29 | 直入 | 227／268 | 909／983 | 389／415 | 1,345／1,430 |
| 510／290 | 經 Platform | 319／356 | 1,060／1,163 | 367／439 | 1,465／1,593 |
| 510／290 | 直入 | 229／266 | 940／1,011 | 404／453 | 1,392／1,484 |
| 2,550／29 | 經 Platform | 622／659 | 2,230／2,398 | 984／1,092 | 3,453／3,632 |
| 2,550／29 | 直入 | 439／503 | 1,968／2,091 | 1,002／1,091 | 3,130／3,385 |

**相對增幅。** 使用未四捨五入的同入口基準 p95 比較搜尋及起點至篩選完成。歷史十倍經 Platform 為 +2.56%／+0.37%，直入為 +2.88%／+3.77%，均在 10% 以內。人數五倍經 Platform 為 +111.40%／+128.82%，直入為 +112.84%／+136.63%。單看搜尋即超出 20% 上限 91.40 及 92.84 個百分點。

**絕對時限。** 人數五倍直入搜尋仍符合 2,000／4,000 ms。經 Platform 搜尋的 p95 符合 3,000 ms，p50 分別超出一般搜尋與跨站門檻約 230 及 730 ms。AI-PDM 分頁上限為 500／1,000 ms，經 Platform 超出約 484／92 ms，直入超出約 502／91 ms。

**相同資料與拒絕。** 每次均完整呈現 510 或 2,550 列，篩選後均為 2 位有資格者。兩份名單的逐列雜湊與 117 同組同入口一致，排除觀測時間。沿用上述 16 項原生資格、12 組關係、15 組清單的獨立對照。每次首次 me 一次且身分相符，匿名清單 401。503、逾時、不可用轉址、操作失敗皆 0。

**剩餘成本。** 經 Platform 的基準到人數五倍，交接 p95 341 → 659 ms、全部 HTTP 492 → 922 ms、全部 SQL 432 → 789 ms、AI-PDM SQL 225 → 467 ms、關係 SQL 累計 81 → 185 ms，完整治理檔 SQL 均為 0 ms。若續作，先核對單人交接中全員對應的讀取，再配對同請求共享關係結果及完整 HTML 列的更新成本。保留即時撤權、關係衝突、來源失敗與全部可搜尋列，人工評估前不變更驗收範圍。

**本機證據。** 目錄 `output/dev057-login-performance/health-1797202546759/`。下列為 SHA-256 前綴。18 輪的瀏覽器情境與應用、broker 埠已關閉，外層瀏覽器、PG、連線和暫存均已清理。

| 檔案 | SHA-256 前綴 | 內容 |
| --- | --- | --- |
| `groups.json` | `ad817553c1fcb77c` | 實際來源、備份、三組規模與雜湊，`FAILED`、`childExit=1` |
| `after-journeys/result.json` | `d22b1c307ce2fe46` | 逐筆操作、身分及拒絕，操作層為 `PASS` |
| `after-journeys/journey-summary.json` | `85bdf26a253d23b2` | 樣本完整、逐項門檻與效能結論 `OVER_LIMIT` |
| `cleanup.json` | `584c3d118b2eebb6` | 外層拋棄式叢集、埠、暫存與路徑核對 |

<a id="dev057-120-candidate"></a>
### 12/14 119 身分點查與 120 清單、畫面候選

**驗收仍未完成。** 最近一次獨立完整計時是 [118 的 OVER_LIMIT](#dev057-118-final)。以下是 1b98 的 PG 18.4 合成庫與無視窗 Edge 開發自查。沒有重新執行 6 小時、180 次完整登入或任何正式動作。115–118 及 116 的 v2 發送開關維持原樣。

**原因與介面。** 118 的 144 筆計時紀錄中，每次經 Platform 有三次身分對應、三次 OrgMaster 目標查詢，直入各兩次。510 → 2,550 人，經 Platform 單次 SQL 中位數分別為 15.3 → 60.5、55.0 → 103.2 ms，兩種清單的 SQL 為 400.7 → 718.8、199.9 → 424.7 ms。舊身分檢視先展開 1,004 或 5,084 筆有效對應，再套用提供者條件。

- 119 `2f697f0` 新增 `orgmaster_contract.read_active_principal_mappings_for_identity_v1(p_issuer text,p_subject text) RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1`。只將新函式執行權授予 `jenfu_platform_runtime`，當次仍檢查原檢視 SELECT 及 v2 函式 EXECUTE。既有讀者繼續使用原檢視。Platform 使用相同欄位、版本降序、最多取兩筆判歧義。新函式本身不截斷，也不接受外部指定 Principal。已安裝但不可用時拒絕，不能用舊結果授權。
- 由 typed subject、受管帳號及現行治理連結取同一提供者組合的全部候選，逐一以原生規則核對所有別名、員工衝突、生效期限與生命週期。未命中時保留原查詢以驗證來源。原 `read_portal_orgmaster_visibility_v1` 簽名不變，同次共用候選的完整帳號。一般資格仍查配對唯一性，管理員仍查全別名、任用、目錄與撤權。身分對應、應用可見性、清單管理權各自判定。
- 120 `033cd08` 用 115 同交易更新的員工狀態與未解決身分索引。管理員入口使用既有 `current_session_admin_v1` 的原生有效授權，限本人 OrgMaster 的 `application_system_admin`，單有 Platform 超管無法取得清單。保留原 Session、epoch、來源及權限檢查。
- 同次已授權清單從非服務帳號產生目標，呼叫原 `read_principal_employee_relationships_v1` 一次。只用 ACTIVE 對應查姓名、組合 OrgMaster 資格和選擇 PDM 候選，仍由原 v6 判 PDM 資格。伺服器可要求同批關係供顯示，驗證格式、唯一性和範圍，移除私有欄位再回應。缺少伴隨資料時沿用原有查詢，僅 ProJED 新增的目標另查。來源缺失、衝突及無關係仍分別表達。每次切頁重查，沒有跨請求的資格快取。畫面既有的帳號綁定是管理輸入，不能據以判定有效登入資格。
- 每 32 列一個原生 tbody，支援的瀏覽器延後不可見區塊排版。各列仍有五欄、原生控制項及完整 DOM，篩選使用同次回應的列元素，換人或重讀即依新資料重算。窄螢幕保留直式排列。沒有分頁或減少樣本。

**PG 計畫。** 119 的同一交易前後各取一份含巢狀查詢的 EXPLAIN ANALYZE BUFFERS。單位 ms，僅作定位。

| 人數／版本 | 身分 118 → 119 | 目標 118 → 119 |
| --- | ---: | ---: |
| 510／29 | 16.9 → 5.7 | 68.4 → 41.2 |
| 510／290 | 14.6 → 4.8 | 62.7 → 39.2 |
| 2,550／29 | 56.9 → 7.6 | 121.0 → 43.4 |

120 在每組核對原完整、四個單站清單的逐欄雜湊，另比對同批員工關係、完整與精簡管理員投影、錯誤身分拒絕、撤回關係讀權不附帶結果。兩種清單各只出現一次全員對應和一次批次關係。五倍組的兩份計畫各由 702 個暫存寫入區塊降至 0。下表為 120 最後一次開發診斷，前兩欄為 119 → 120，舊值尚未加上後續獨立員工關係 SQL。後兩欄為相同資料組 118 → 120。與同機元件自查部分重疊，保留 2,550 人目標查詢變慢及本站 Session 點查 112.7 → 227.0 ms，不推算登入 p95 或宣告達標。

| 人數／版本 | 完整清單 ms | AI-PDM ms | 身分 ms | 目標 ms |
| --- | ---: | ---: | ---: | ---: |
| 510／29 | 583 → 486 | 411 → 322 | 18.5 → 4.5 | 80.2 → 37.0 |
| 510／290 | 660 → 499 | 483 → 283 | 19.1 → 4.3 | 73.6 → 42.8 |
| 2,550／29 | 1,375 → 1,191 | 785 → 498 | 87.5 → 7.7 | 158.4 → 163.0 |

**畫面自查。** `.codex-tmp/dev057-render.mjs` 比較 118 與修改中的 React 元件，程式內合成回應，每輪交換順序。2,550 列清空搜尋至切換 AI-PDM，初版兩輪 657 → 160、620 → 200 ms，保留列元素版 613 → 221、814 → 227 ms。最後一列可用鍵盤開啟、關閉後焦點回復、Shift+Tab 至前列，窄螢幕亦可開啟。後續只修表頭欄寬優先順序。此項不含真實 HTTP、登入或資料庫。輸出為 `output/dev057-render-1797204709202.json`、`output/dev057-render-1797205192285.json`。元件與 API 66 項、遷移及量測 12 項、量測 TypeScript、建置與 DB 邊界檢查通過，保留既有 036 及 bundle 大小警告。

**證據位置。** 本工作樹 `output/dev057-login-performance/health-<編號>/`。各列為當時 HEAD 加開發檔，按輸出內實際遷移雜湊識別，均有 `cleanup.json` 確認專屬叢集停止、埠釋放與暫存移除。119、120 正規化 SQL SHA-256 前綴分別為 `d93e9d68a630`、`5da7e50d1d81`。

| 編號 | 起點與範圍 | 檔案 | SHA-256 前綴 |
| --- | --- | --- | --- |
| 1797204448933 | 934c594 加 119 計畫 | groups.json | 259d30668088e4a7 |
| 1797204535117 | 934c594 加 119，20 項 | identity.json | 121b9d20b0a4e40d |
| 1797204893979 | 2f697f0 加 120 初版 560c20d66382，仍寫 702 區塊 | groups.json | e5e5a94a234f6a81 |
| 1797205092703 | 2f697f0 加 120 最終 SQL 及計畫 | groups.json | b513c1332d852f7a |
| 1797205277193 | 2f697f0 加 120，22 項 | identity.json | 85359d4e6b4f2c36 |

身分案例用原檢視與舊目標函式做雙向 EXCEPT ALL，含同提供者歧義、跨別名衝突、無 typed owner、未生效／過期／撤回、已確認個人連結與停用、未知或空值、受管帳號控制權關閉及還原、非 Platform 角色拒絕、來源失效及權限回復。120 的 `profile` 之後僅在測具擴充 `identity`、`sparse`，不更改完整計時規則。自查不代表正式 Google 身分、正式資料或獨立驗收。

**CI 首敗與修正。** [d33c727 的 Source QC](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/49180634818) 由 `SESSION_CANONICAL_FIXTURE_SOURCE_UNCOVERED` 攔下 120 的管理員檢視，獨立的工具建置與 R2 QC 仍完成。原身分配對元件測試已納入實際 115 狀態表、觸發器、120 的 Session 讀取改寫與完整管理員檢視。沿用原本的帳號與對應 ABI 輸入，原生對應則由上述還原庫負責。新增在職狀態停用及回復的完整與單人結果比對。本站拋棄式 PG18 結果為 20 項通過，叢集、埠及資料目錄已清理，見 `output/dev057-pair120.log`。來源覆蓋防線及其他遷移測試 9 項通過。僅修改配對測試與本節，119、120 SQL 及網頁輸入不變。

**交給 Luna。** 需 OrgMaster 及 73d8 Platform 均乾淨，Platform 已提交 119 消費端，38a4 僅提供原合成備份與綁定。交接時 73d8 的 `a862d3db` 另有未提交檔，故尚未執行 120 的跨站資格對照與完整登入。沿用 1b98 已建置的 `dist/index.html`（SHA-256 前綴 `3b749ee3dab4ec6c`），如更換建置輸入才重建。使用單一拋棄式 PG18、單一無視窗 Edge，依序執行。identity 與 profile 自查已完成，可沿用。後三項依主控安排，在同機低負載且輸入固定時執行，預留約 30 分鐘，屬安排估計。

```powershell
$backup = 'C:/Users/user/.codex/worktrees/38a4/Jenfu-Platform'
$candidate = 'C:/Users/user/.codex/worktrees/73d8/Jenfu-Platform'
node scripts/test-dev057-health.mjs $backup identity
node scripts/test-dev057-health.mjs $backup profile
node scripts/test-dev057-health.mjs $backup sparse 0 $candidate
node scripts/test-dev057-health.mjs $backup journey-check 0 $candidate
node scripts/test-dev057-health.mjs $backup journeys 0 $candidate
```

先核對原生 v6 與關係批次、六次接線，再由主控安排每入口每組 24 次，另外 36 次暖機排除，沿用全部列、拒絕與錯誤檢查。十倍歷史 p95 增幅上限 10%、五倍人數 20%，其餘絕對門檻不變。完整登入與切頁均需重驗。共用現行讀取也須由 Platform 核對管理投影、目標資格和原檢視相容。保留原讀者、帳本及前一應用版本作相容回復，不回退 DB、不覆寫既有遷移、不啟用 v2。

## 正式失敗與優先順序

12/11 台北時間 08:55:48 與 10:14:23，正式清單分別耗時 58.8、51.9 秒並回 503；兩筆都對到 PostgreSQL 取消清單查詢。12/10 同一正式版本有一次成功但花了 27.2 秒，請求跨過 CPU 上升時段。08:58–09:08 工作區索引收到 25 次讀取，中位數 21.0 秒；同期服務的文件讀取 SQL 共 2,516 次，包含同時段其他操作。08:33–13:08 另有 342 筆背景刷新讀取員工連結表被拒，與管理員的清單逾時分別驗收。

<a id="governance-503"></a>

## DEV-057 · 超級管理員開啟治理清單的 503（2026-12-11）

08:55:48 與 10:14:23 兩筆正式清單各等了 58.8、51.9 秒，PostgreSQL 取消查詢後 API 回 503。截圖所選的是 AI-PDM 分頁。優先修正整條清單讀取，與工作區摘要、背景刷新各自交付。ProJED 登入另有 11 筆命中 OrgMaster 管理員契約，修法與受測身分見 [DEV-070](DEV-070-platform-super-admin-authority-contract.md#projed-admin-timeout)。

1. 從現行 `/api/orgmaster/users/v1` 追到資料庫。將所選 App 傳給後端，在讀取資格前依 App 分流，僅對該批唯一 Principal 批次取中央身分與員工關係；「全部」與沒帶 App 的既有呼叫保留完整結果。以實際計畫確認沒有在底層重新展開全 App。保留搜尋、身分類型、登入資格與原 ProJED 分頁行為。[既有清單實作及案例](#directory-and-session)
2. 在代表性多 App、多身分類型資料及相近併發下，以超級管理員分別從 Platform、OrgMaster 進「角色治理 → 使用者管理 → AI-PDM」，重載並在「全部」、AI-PDM、ProJED 間切換。比較改前後同一資料的名單、資格、筆數及篩選結果；AI-PDM 分頁讀其他 App 的資格 0 次。成功樣本清單 API 200，畫面顯示預期名單，逾時／503 為 0；快速切換後不能被舊回應覆寫。
3. 驗有權但零筆時顯示空清單、無管理權或登入失效時依原授權拒絕、必要來源中斷時明示讀取失敗。留兩入口的樣本數、失敗率、點擊至名單可用、SQL 耗時／掃描列數與暫存量，在原 timeout 下比較；正式觀察沿相同入口及自然請求記錄。兩筆歷史值作逐筆對照。

**共用登入的上游相依。** JENFU/DEV-015 需要 AI-PDM、JF-FMS、油脂截留器三者按 Principal＋App 取得目前有效資格與版本。先驗現有版本化 reader 的實際計畫，若需新增則由 OrgMaster 維護單一目標契約。確認所有影響該資格的來源都會反映在版本，同一人的其他 App 獨立異動不改本目標；各 client 分開交接。[Platform 共用 SSO 驗收](../../../Jenfu-Platform/ai-doc/specs/DEV-015-portal-login-performance-and-pdm-publication.md#shared-target-sso)

<a id="workspace-summary"></a>

## DEV-020 工作區只同步修訂摘要

- **修改入口。** 可見頁面成功同步後約 1.5 秒又讀索引。現行 `getWorkspaceIndex` 會檢查並重讀目錄，再逐一載入、解析各版本全文。保留索引對呼叫端必要的欄位，從既有目錄與各文件修訂值批次產生摘要，讓查詢次數不隨版本數逐份增加。只有選定版本的內容變動才取該份全文。沿用目前標籤頁隱藏時暫停及請求防重疊行為。[版本索引](../../server/orgmasterWorkspaceStore.ts) · [前端同步](../../src/workspace/serverSynchronization.ts)
- **資料與相容。** 目錄修訂代表版本新增、改名、封存等結構變更；一般存檔只改個別文件。須同時涵蓋兩種修訂。可重用持久層既有摘要；若保存額外摘要資料，讓內容與摘要在同一交易更新。既有版本同樣可讀，遺失／損壞的版本仍能被辨認。保留多視窗寫入衝突及未儲存編輯的保護。[原版本工作區契約](DEV-020-organization-version-workspace.md)
- **正常入口驗收。** 同一組現行版與多份草稿，用兩個視窗開啟。資料無變動時，每輪索引讀取版本全文 **0 份**；只修改目前版本且目錄修訂不變時，另一視窗仍會發現並只載入變更的全文。另驗改名／封存與未儲存草稿衝突。比較改前後的每輪 SQL、全文份數與同步耗時。

**2026-12-11 工作區實作與本機結果。** `098_dev020_workspace_summary.sql` 新增 OrgMaster runtime 專用 `read_workspace_summary_v1(text[])`，一個 SQL snapshot 回目錄與各文件 canonical revision；只回傳尚未驗證修訂的全文。server 以修訂雜湊保留現有完整 parser 的成功／失敗摘要，不另存需雙寫的持久摘要。一般存檔不依賴目錄修訂變化；本機 JSON 以檔案識別／大小／mtime／ctime 決定摘要失效。索引不再逐份執行 migration gate，已知損壞的選定版本也不重抓全文。

- **針對性驗證：** `server/orgmasterWorkspaceStore.test.ts` 與 `src/workspace/serverSynchronization.test.ts` 共 24 個案例通過，涵蓋冷／暖摘要、文件單獨修訂、深層／JSON 損壞、改名／封存、CAS、未儲存衝突、隱藏暫停與請求防重疊。命令為 `node node_modules/vitest/vitest.mjs run server/orgmasterWorkspaceStore.test.ts src/workspace/serverSynchronization.test.ts --configLoader runner --maxWorkers=1 --testTimeout=30000 --pool=threads`。先前 sandbox 的 5 秒測試及 fork 啟動逾時保留為環境失敗，後續同案例通過；不作正式驗收解讀。
- **實際 PostgreSQL 18.4：** `node scripts/test-dev020-workspace-summary-postgres.mjs` 使用自有一次性資料庫與 101 份合成版本，每輪均為 1 條摘要 SQL。冷啟動驗證 101 份全文／236.49 ms，暖機 0 份／40.49 ms，僅文件改動而目錄 SHA 不變時 1 份／10.44 ms，再次暖機 0 份／11.12 ms。`EXPLAIN ANALYZE` 為 102 列、6.712 ms、26 shared-hit blocks；無關角色執行 reader 與 runtime 直讀 table 均被 42501 拒絕，資料庫程序、port 與資料目錄已清理。這些耗時只屬隔離樣本，尚未取得正式自然流量改後對照。
- **兩個正常頁面：** 使用本任務獨立 `13020`、無視窗 Edge 與合成 `dev-principal-local-admin`，同一現行版及三份草稿。無變更時兩窗版本 GET 0 次；只存選定草稿且目錄修訂不變時，每窗僅 GET 該版 1 次；改名／封存只更新摘要。另一窗存檔時保留本機未儲存部門並顯示衝突，放行延遲的舊 PUT 後 API 回 409，現行版內容不變。前三項成功證據沿用；dirty 案例第一次被 Vite source full reload 打斷，停止來源變動後只續跑該案並通過。[結果](../../output/playwright/dev020-workspace-summary/result.json)／[原失敗與前三項成功](../../output/playwright/dev020-workspace-summary/failure.json)／[衝突畫面](../../output/playwright/dev020-workspace-summary/unsaved-conflict.png)。測試 JSON 資料帶本任務 marker 並已清除，未使用正式資料或真人 Google 身分。
- **明示界限：** 無異動 0 份全文是已驗證修訂的暖機行為；程序冷啟動或摘要快取逐出時仍需完整 parser 驗證既存文件，以保留損壞資料辨識。快取最多 2,048 份修訂，不新增資料庫寫入或跳過 parser；正式 migration／發布及正式自然樣本由本專案 owner 後續流程接續。

<a id="managed-refresh"></a>

## 並行修復 · DEV-057 讓背景身分刷新能完成

`readManagedRefreshImpactPrincipals` 直接讀 `orgmaster_core.projed_employee_links_v1`，正式背景身分遭拒。改由 OrgMaster 自有的受控查詢，以既有可信 Directory 識別鍵算出刷新所影響的 Principal。保持原有別名、員工連結及遞迴委派的影響範圍；無法縮小範圍時沿既有完整判定。沿用工作負載身分及角色邊界，任何新增資料庫函式、授權均經 forward-only migration。[影響對象查詢](../../server/orgmasterManagedRefreshImpact.ts) · [刷新流程](../../server/orgmasterManagedIdentityLifecycleRepository.ts)

以實際背景角色、含個人連結及委派的隔離資料走一次排程刷新。驗證成功提交、應涵蓋的人員及原本應拒絕的呼叫端。發布後用自然發生的同類刷新讀回完成結果，再看後續週期是否仍有相同拒絕。單看排程 HTTP 200 或錯誤筆數下降不足以判定完成。

**2026-12-11 原生刷新提交與收尾。** [整鏈腳本](../../scripts/test-dev057-managed-refresh-complete.ts) 在另一個自有完整 PostgreSQL fixture 套 099，使用實際 `orgmaster-prod-runtime@jenfu-platform-prod.iam` 與已登錄的 `principal-workload:orgmaster-managed-identity-lifecycle`，經原生 repository `enqueueDue → claimRefresh → completeRefresh`，不是手造 leased 成功。首次原案實際失敗於 `PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING`：088 的 statement fence key 只有 trigger depth，observations upsert 的 INSERT／UPDATE 互相覆寫。保留該 [failure](../../output/dev057-managed-refresh/failure.json)，加入 103 forward-only 關聯／操作／深度分鍵後，原生 complete 交易提交成功。

- 原生 claim 1 筆、lease generation／attempt 均為 1；讀回 queue=`completed/applied`、observation=`suspended`、identity=`conflict`，authority 加 1。同一 claim 重播回 `applied` 且不再次加版。
- 三個受控候選包含本人、停用的歷史別名、未來／遞迴／循環委派對象；四個 PDM impact 判定階段全部沿同一份三人 scope。未登錄 workload 的 runtime 仍被拒絕。
- 原生 lifecycle delivery 後再執行 publication reconciliation，實際讀回 `prepare`、`published` 及 terminal `{ selected: 1, completed: 1 }`，沒有以 queue 完成推定發布閉合。PDM 收據傳輸是合成 receiver；OrgMaster queue、寫入、CAS、audit／publication／lifecycle 交易為真實 PostgreSQL。Directory `suspended` 也是隔離合成觀察，不代表真人 Google／正式排程驗收。
- [最終結果](../../output/dev057-managed-refresh/result.json) 包含上述提交、scope、重播、terminal 及 cleanup；自有 port 與資料目錄均已清除。正式自然刷新樣本與下一週期拒絕率仍待發布後觀察，不以這份隔離結果宣稱正式完成。

<a id="directory-and-session"></a>

## DEV-057 清單分流與正常請求的身分成本

| 項目 | RD 工作與驗收 |
| --- | --- |
| 依分頁查詢 | 讓選定系統傳到後端，單一分頁只讀該 App 的資格及必要中央身分；「全部」才彙整各系統。可新增相容版本或擴充介面並保留未指定系統的既有呼叫。員工關係按這批名單的唯一 Principal 批次讀取，避免每人重新展開整份中央資料。保留搜尋、分類、資格、外部帳號及 ProJED 獨立讀取。切頁晚回的上一批資料不得蓋過目前分頁。[清單介面](../../src/components/GovernanceUsers.tsx) · [清單服務](../../server/orgmasterUsers.ts) · [既有驗收](DEV-057-user-directory-readback-task.md) |
| 清單案例 | 由具權限管理員進入「全部」、AI-PDM、ProJED，依序切頁及重載。AI-PDM 分頁查其他 App 的資格 **0 次**；同一資料的名單、資格與分類等價。真空清單、來源不可用、登入失效與無管理權各有正確結果。隔離重現兩次正式 503 的讀取路徑，再按可比流量比較清單可使用時間與逾時數。 |
| 一般請求 | `verifySession` 會依序讀登入、重查有效人員對應、核對撤銷世代。優先讓登入當下的一次解析結果可重用；一般讀寫僅核對本地登入有效、資源範圍及必要的操作權限。確認既有撤銷／到期能涵蓋後再移除重複查詢。比較 SSO 回呼、首次身分讀取及打開工作區前後耗時；驗證合法登入、終止後拒絕與越權拒絕。[工作階段驗證](../../server/orgmasterAuthApi.ts) |

### 2026-12-11 一般請求與 writer 入站快照結果

`101_dev057_session_admission_snapshot.sql` 新增 OrgMaster 自有的 session admission snapshot／generation。既有登入在首次一般請求以現行 `v_orgmaster_session_principals_v2` 完整核對一次，保留 provider-pair 的唯一性、Principal／Employee、契約版本與 mapping version。後續在同來源及有效期限內重用結果；每次仍讀本地 session 及 Platform `read_principal_auth_state_v3` 的即時 epoch／revoked-before，並非程序內 TTL 或略過撤銷。時間邊界與 canonical 採同一 `CURRENT_TIMESTAMP`，已在查詢中跨過的邊界不會被排除而延長快照。

- **正常 API 與交易邊界：** AuthApi 改用 session repository 的 `readAdmissionState`，暖機後每次一般請求為 session 讀取與快照／live epoch 讀取各一條。writer helper 保留原 exact session 綁定與 `FOR SHARE`，在同交易內使用同一快照及 live epoch；最後實際 SQL identity-fenced v3 writer、管理權限判定、CAS、audit 與既有撤銷交易界線維持原檢查。
- **失效來源與一般存檔：** Principal、provider pair、員工關係、Directory／admission、lifecycle 與有效發布改動會在同交易使快照失效。零筆 UPDATE 或相同列不失效。非 current 草稿、治理 draft-only、current 文件非員工內容，以及實際 copy-batch writer 切換到相同登入來源的批次，不使所有登入重新解析；current 員工、發布或來源完整性變動仍會失效。首次讀取、相關來源變動、有效邊界到達時會重新讀 canonical，不能將暖機零展開解讀為永久不查權威來源。
- **例外分支：** 只有能另以本地普通角色、Platform root 或 OrgMaster direct-admin 證明入站的身分會快取。若唯一入站依據是外部 AI-PDM 管理員 catalog，仍逐請求讀 canonical，避免未受 OrgMaster trigger 管理的外部 catalog 變動被快照遮蔽。本機持續登入與 synthetic development profile 沿既有保護及驗證路徑；正式環境不採用本機旗標。這一版沒有合併 PDM 普通發布 v2。
- **針對性測試：** `node node_modules/vitest/vitest.mjs run --configLoader runner --no-cache --maxWorkers=1 server/orgmasterAuthApi.test.ts server/orgmasterSessionRepository.test.ts server/orgmasterGovernanceWriteActor.test.ts`，三檔 **57/57** 通過。涵蓋快照路徑不再呼叫 JS Principal／epoch reader、即時 epoch 與 revoked-before 拒絕、失效／到期 session、不符 Principal、來源中斷及 writer 原綁定／本機限制。`tsc --noEmit` 與 DB boundary 通過，僅保留既有 036 warning。
- **真實隔離 PG／HTTP 八案：** 設定 `ORGMASTER_DEV057_PROJED_ROOT=C:/Users/user/.codex/worktrees/a04f/ProJED`、`ORGMASTER_DEV057_PDM_ROOT=C:/VIBE CODING/AI_PDM`，執行 `C:/VIBE CODING/ProJED/ProJED/node_modules/.bin/tsx.cmd scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --session-snapshot-only`。八案全部通過：正式 schema 無本機欄位、五次實際 HTTP（**10 SQL、0 次 canonical 展開、合計 50.680 ms**）、writer helper（**2 SQL、0 次 canonical 展開**）、來源改動只重驗一次、草稿／current 非身分內容、到期邊界重驗、真 copy-batch 一般存檔、已提交登出／到期與 writer 拒絕。runtime 直接改私有快照 table 被 42501 拒絕，資料庫／HTTP 資源由 fixture 清理。heartbeat 每分鐘若需寫入，該次仍可多一條活動時間 UPDATE，不包含在上述暖機樣本。

以上是 task-owned PostgreSQL 與合成 verified session 的 RD 自查。首次 SSO、跨站真人入口、正式一般流量與寫入整鏈的實測不由此八案代替；正式自然樣本仍須發布後依相同操作讀回。

<a id="pdm-publication-v2"></a>

## 交給 Platform 主控的 AI-PDM 普通發布

OrgMaster 負責分類發布意圖及提供可讀的新版本。普通 PDM 任用／角色異動使用 `jenfu.pdm-session-publication.v2`；帳號停用等需立即終止的事件保留 v1 撤銷路徑。AI-PDM 的角色／委派到期對下一次登入生效；登入自身到期仍依原作用範圍終止。核對回執的事件、階段、版本關聯與摘要，v2 收據明示保留既有登入。回應遺失先讀回原事件，使用者無權限或事件未完成時不得誤報成功。[現行治理邊界](DEV-057-identity-and-grant-contract-boundary.md#pdm-session-revocation) · [PDM 接收端](https://github.com/jedchang0308-jenfu/AI-PDM/pull/669)

搭配 JENFU/DEV-015 的轉送及 AIPDM/DEV-121，在同一候選組合實際做普通發布、舊登入繼續使用、新登入取得新版本、明確終止後舊工作遭拒，再驗發布與登入交錯及事件取消／重送。到此才啟用普通發布 v2。以上工作區、清單及背景刷新可各自實作及交付。


## 2026-12-11 隔離開發與配對紀錄

候選工作樹為 `C:\Users\user\.codex\worktrees\6d2b\OrgMaster`，分支 `codex/orgmaster-governance-read-performance`，受保護遠端基底 b66120f。此節隨驗證進展更新。

- 096 提供 Platform `read_portal_target_visibility_v1(text,text)`，欄位為 application_id、assignment_version bigint、authorization_version text、visibility_state。authorization_version 為本人目標有效資格摘要，供發碼與換碼比較。assignment_version 維持既有 assertion 數值相容。未知人／不支援 App／無資格回零列，依賴失敗拋錯。
- 096 提供 ProJED `read_projed_application_administrators_v1(text,text)`，第二參數可 NULL，回傳原 v1 tuple，保留舊無參數與列舉 view。已與 ProJED 0eac33bd 的實際 consumer 在一次性 PostgreSQL 18.4 驗證有效一列、Employee 不符零列、原 view 等價及 ACL。同一有效管理員的原view實際計畫33.892 ms，point reader8.947 ms，皆1列、temp讀寫0；資料量仍須與Platform505人及ProJED正常入口配對。
- FMS 隔離案例證實可由 effective administration 單獨放行，當時原生 authority 為零列。摘要納入有效 grant ID、起訖與 definition。以正常 owner replace 命令改 FMS 到期日，摘要改變，AI-PDM 與 grease-trap 的資格摘要相同。
- 099 將背景影響對象的 SQL 移入 owner SECURITY DEFINER，依 SESSION_USER 綁定 workload，保留可信 Directory key、遞迴委派、別名及確認連結。隔離角色通過具名對象、未知來源回完整判定、foreign role 拒絕。原生排程 claim／complete／publication 已在本文件 managed-refresh 段完成隔離驗證；正式自然週期仍待驗。
- 100 對已確認員工連結先 materialize 本人有效 link，供 JENFU/DEV-007 的 505 人同資料計畫配對。Platform 的同資料主控回執 `38a4/Jenfu-Platform/output/dev-007/principal-state/2026-12-11T10-53-58.858Z-29f528c4/result.json` 為 LOCAL_SYNTHETIC_POSTGRES_ONLY／PASS，含三識別逐項不符拒絕、撤權、停用及實際 ProJED guards；本人連結 shared-buffer hits 由 2629 降至 86。這是 DEV-007 本人身分查詢證據，不以當時三個目標均零列的 `dev-015/target-login/sql/after100` 樣本證明有效 App 授權或 SSO 加速。
- Session repository 在正式未套本機091欄位時可 create/read/revoke。一般查詢的 last_seen_at 每分鐘最多寫一次，兩次連讀的 updated_at 相同且 revoke 讀回有效。身分與 epoch 查核併行，74項 auth/SSO測試通過。一般API省除重型重查已由101完成上述聚焦與八案隔離驗證。已整合受保護master 6ee27d9的正式schema修復，並重驗107項session/writer/auth/SSO。
- 清單聚焦 Vitest 41/41。四人隔離PG六案通過，新舊名單／資格等價，AI-PDM 其他App資格0次。舊all 468.922 ms，新AI-PDM 244.921 ms，batch employee 8.783 ms。正式負載與兩次歷史503的逐筆比較仍待取得。
- 097 支援兩個明確前置：原直接 `projed_employee_links_v1 link` 與本任務100的 `selected_links` 本人來源，兩者互斥辨認，未知 body 仍以 predecessor drift 拒絕。正常順序與先100再097的隔離回歸各6/6通過；後者使用 `--directory-only --directory-after-point`，避免跨站共用 fixture 已先套100時被誤當來源漂移。兩輪只刷新這項受影響驗證，未取代28人HTTP／畫面或正式入口證據。
- 工作區24項聚焦測試通過。101版本隔離PG每輪1 SQL，冷101全文236.49 ms，暖0全文40.49 ms，單文件修改且目錄SHA相同時1全文10.44 ms，再暖0全文11.12 ms。EXPLAIN 102 rows、6.712 ms、26 shared hit blocks。冷啟動須完整驗既存文件一次，後續依修訂重用驗證摘要。雙窗正常UI四案通過，詳本文件DEV-020段落。

補充整組讀取驗證9案通過，包含正式session schema相容／活動時間限頻、未知身分與App、ProJED舊新等價與撤回、跨consumer ACL、實際workload角色、ProJED 0eac33bd 原生consumer、FMS僅管理員放行與更換期限、其他App摘要獨立。

102 油脂現役 v1／v2 reader 改用本人範圍，同行審查已逐項對照：legacy user／administrator 與 direct admin 合併後，assignment version 仍取 max，任一角色無到期時仍保留無上限，v2 的管理員有效期仍依原 LEAST 限制；帳號型態及身份別名集合不變。審查發現 NULL Employee 原本會由通用管理員 helper 解讀為不篩選，已將私有 roles helper 設為 STRICT，維持 NULL Principal／Employee 零列。主控的最新隔離10/10通過，包含純 legacy user 版本7、generic admin 撤回後 `application_admin=false`、到期／未來生效／retired 與原 view 零列對照。此處是同行 source review 與主控 RD 隔離結果，不是正式自然流量驗收。

103 保留背景刷新第一個有效失敗：088 的快照鍵只有 trigger depth，`observations INSERT ... ON CONFLICT DO UPDATE` 會在相同深度執行兩組 statement trigger，UPDATE 的 AFTER 清除 INSERT 使用的鍵後，INSERT 的 AFTER 報 `PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING`。103 只將鍵改為 relation OID＋TG_OP＋depth，未改 applied 088，也不放寬 missing-fence。`scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --relationship-fence-only`（同上 ProJED／PDM checkout 環境，以 tsx 執行）在自建 PG **7/7** 通過：修前重現原 observations upsert、修後同案、完整 function body 除鍵外等價且 owner／ACL／SECURITY DEFINER／search_path 保持、mixed INSERT／UPDATE、同 relation／operation 巢狀 UPDATE、跨 relation 巢狀 upsert、實際缺少 BEFORE 時仍拒絕並回滾。完整原生 claim／complete 的提交結果另見本文件 managed-refresh 段；兩份結果各支持自己的驗證範圍。

104 新增 `orgmaster_contract.read_portal_principal_visibility_v1(p_principal text,p_issuer text,p_subject text)`，沿原五欄 `application_id, principal_issuer, principal_subject, assignment_version bigint, visibility_state`，只授權 Platform runtime；舊完整 view／reader 不變。本人清單保留各 provider alias 的原計數與角色規則，Ordinary PDM 明確沿 **V4**、FMS 沿 **V2**。隔離資料實證 PDM 本地 suspended 時 V6 登入資格為零，但舊 V4 Portal 仍有列；104 保留該既有清單行為，沒有以 launch reader 的 V6／V5 偷換顯示語義。root、各 App direct admin、legacy 油脂 user 版本7、期限與撤回均與原完整清單同資料逐欄一致。

104 初版的「只取 before-ERP＋固定五 App」會遺漏已接 093 ERP-HCM 的既有顯示，主控審查後已修正。定版依現有 Portal 組成保留 ERP 分支；有 ERP 契約時，複用現有 `read_erp_session_authority_v1` 的完整資格／角色／時效／版本規則，只將其 account、profile 及 admin 輸入改為本人範圍。無 ERP 契約不建立 ERP 分支；104 不建立 ERP runtime、schema、lifecycle hook，也不發布 ERP 服務或追加094／095。

`scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --portal-principal-only`（同上 checkout 環境，以 tsx 執行）**8/8**；再加 `--portal-with-erp` 的獨立 fixture **9/9**，合計17案。ERP fixture 只安排既有讀契約及093組成，獲准為1列、本人版本99；未任用者、到期、未來生效與撤回均0列，舊新整份集合相同。底層 typed-account／mapping 呼叫探針分別18／26次，皆僅1個 Principal、全員讀取0次；未知／NULL／錯 provider pair 零列，其他 consumer 及 Platform 直呼私有 helper 被42501拒絕。少量同資料 `EXPLAIN ANALYZE`：無ERP舊232.335 ms→新95.603 ms；有ERP舊236.341 ms→新121.298 ms，皆2列、temp讀寫0。正式500人與跨站正常入口仍由 Platform／OrgMaster 共用 fixture 配對，不能以此取代正式樣本。

104 定版 source SHA-256 為 `546111fb8ace799658a31e12f4f590f7bf9146e277d95c016310a7b67d3bff3d`；已交 release 綁定及 Platform／workspace 配對。舊 `6a4b4779…` 五App版本作廢；共用 fixture 的實際套用以 workspace／主控讀回紀錄為準。

正式發布尚未執行。以上隔離結果使用合成資料，正式自然流量樣本待 owner 發布後觀察。


### 正式治理追加入口

本切片沿受保護 master 的 Production Source QC 成功後執行 `npm run rotate:production:tools -- --check`，讀回 READY_FOR_IMAGE_BUILD。沿同 source 的 `--apply` 取得 APPLIED receipt，該階段 DDL 為0。其 receipt 位於原 bucket 的 `receipts/tool-rotations/<mergedSHA>/app-infra.json`，後續傳給 `npm run deploy:production -- --dev057-governance-read-append --tool-image-rotation-ref=URI#sha256=HASH`。正式 profile 只追加本切片，ERP094/095沿獨立lane。

append metadata、來源hash、ledger及工具映像均由原owner驗證；若基底已有新infra，沿既有 `--applied-infra-baseline-source` 驗證歷史bridge。正式service／migration仍限原profile target。發布前須完成相關consumer整鏈，migration-only沿既有封存三階段與same-source續行。


### 清單真實 HTTP 與畫面追加驗證

28人同資料，包含中央員工、個人與停用帳號，四路併發各8請求。baseline中位460.612 ms／最長751.201 ms，scoped中位153.282 ms／最長164.324 ms，兩組非200皆0。當輪原all計畫240.943 ms，AI-PDM102.096 ms，兩者temp讀寫各1 block；batch employee 25列、3.834 ms、temp0。

使用實際 GovernanceUsers React component、production HTTP middleware及隔離PG，合成verified session，11案通過。畫面可用時間為首次996 ms，AI-PDM457 ms／25列、ProJED185 ms／27列、全部423 ms／28列；快速切換舊回應不覆寫、來源失敗及登入失效清舊列、390px手機無橫向溢出。證據 `output/playwright/dev057-scoped-directory/result.json` 與同目錄畫面，測試port57033已釋放、browser已關閉。此處未完成Platform／OrgMaster OAuth入口驗收，待跨站配對；亦不足以推定正式兩筆503已消失。

### 跨站正常入口配對進度（隔離合成資料）

`scripts/test-dev057-target-login-normal-entry.ts` 使用 Platform 保留的 `65080/dev014_27aa94b27c3c4f018245`、原生 Portal login／authorize／換碼及 OrgMaster production auth／session repositories，只有 logical Portal 的本機 TLS transport 與 synthetic service token 是 fixture adapter。2026-12-11 11:43 UTC 的 OrgMaster-origin 正常入口實際完成 callback 303（3299.11 ms）與 `/api/auth/me` 200（2046.16／2348.17 ms），Principal／Employee 均與 fixture binding 相同。這不是治理清單通過；後續正常 UI 顯示「目前無法確認操作權限」。[本輪原始失敗及已完成步驟](../../output/dev057-normal-entry/failure-2026-12-11T11-43-57-980Z.json)

前置工作區只有 minimal manifest／Employee list，已沿真 SSO session context 的正常 v3 CAS writer 補足 App envelope／UI 必要集合；506 筆原 Employee 欄位逐筆相同，未改 active policy。client 在 COMMIT 等候時失去回應，保留失敗且未重送；provider 後續讀回 authority version 9、預期 actor／reason、兩個新 canonical revision，確認實際提交，ProJED／油脂 deferred queues 均為 0。[實際提交讀回](../../output/dev057-normal-entry/ui-fixture-repair-diff.json)。正常 callback 成功後，缺少 `ai_pdm_contract.v_application_role_catalog_v2`（v3 probe 不存在；SQLSTATE 42P01）使 active catalog registry 拒絕；financial bundled source 可讀。另原治理 draft 缺 id／admission fingerprint／期限 null／assignment snapshot 等 UI 必要欄位，owned audit-bound catalogs 為 null，精簡問題見 [validation summary](../../output/dev057-normal-entry/owned-governance-validation-summary.json)。需 producer owner 補原生 catalog 後，以正常 writer 修復 draft metadata 並證明 published policy／資格未改，再續治理 UI；不加入 fallback 或跳過 validator。

本輪自有 14880 runtime、TLS forwarder、無視窗 Edge 均已關閉並確認 port 釋放，Platform PG／broker 保留給同組 owner。Platform 首頁入口及兩入口完整治理清單仍未通過，正式真人入口／自然樣本亦未取得。

後續 Platform owner 已按 AI-PDM owner 包安裝原生 v2 catalog，收據為 `38a4/Jenfu-Platform/output/dev-015/target-login/pdm-catalog-installed.json`。OrgMaster runtime 對同一共享庫的 **LIVE PLAN_ONLY** 已通過：9 個 PDM v7 角色、SHA `4d624b16…`，以及 financial v5／7 角色；正常完整 validator 為 0 issues。[候選驗證](../../output/dev057-normal-entry/ui-governance-plan.json) 明示 `VALIDATED_ONLY_NO_WRITE`，published policy、Employee、原身份欄位及任用對象／角色／範圍／狀態相同。這是 draft metadata 候選驗證，尚未以此宣稱正常 writer 或治理 UI 通過。

107 套用後，沿真 SSO context 的正常 v3 writer 已提交 draft metadata，並精確 provider 讀回，[收據](../../output/dev057-normal-entry/ui-governance-commit-readback.json) 記錄 active id／全部 published versions／audit、Employee revision、本人 point 資格及 epoch 在同交易相等；三 App 授權摘要由 owner 連線在獨占窗口前後的**不同 snapshot** 比較相等。未改歷史發布資料。兩條真入口均完成 callback／session／`me`，但 500 人共享 fixture 的正常全部及 AI-PDM 清單都在原 30 秒 SQL timeout 取消，API 503；[Platform 原始失敗](../../output/dev057-normal-entry/platform-failure-2026-12-11T12-03-25-348Z.json) 與同目錄 OrgMaster failure 各自保留，清單驗收仍未通過。

這輪另發現 runtime 接受的歷史 `gov-old` 沒有 `organizationSnapshot`，GET 治理摘要直接 dereference 造成 500。修正僅將歷史摘要欄位回 `organizationVersionId: null`，相應 summary 型別可為 null；不補造歷史 snapshot，也不改新發布必要欄位或 validator。真 HTTP regression 同時驗回 200、現行摘要不變、原始檔 bytes 未改，以及損壞 draft 仍拒絕。`server/orgmasterGovernanceApi.test.ts` **25/25**、`tsc --noEmit` 通過；正常 UI 待清單 reader 修正與 FMS 獨占窗口結束後續驗。正常 governance GET 既有 `ensureGovernanceStore` 可能同步 system catalog，後續驗收會按可能寫入的入口安排共享窗口。

108／109 及 FMS native catalog／control owner 提交後，兩入口的正常 AI-PDM／全部清單皆回 200、各顯示508人；逐筆保留原30秒503對照。Platform 單次 AI-PDM 3899.53／4321.94ms、全部10592.28／12446.09ms、ProJED685.78ms。兩入口的資格篩選均為具資格2／不具資格506／已停用0／全部508，空搜尋顯示0筆；這些是正常UI篩選結果，不宣稱原始API資料集為零筆。

同一真 SSO session、同508筆資料，在原 SQL 30 秒期限下另外完成 AI-PDM／全部各4路一輪，**8／8 HTTP200、0次503**。AI-PDM 四筆4544.28–4743.06ms，全部13117.58–13251.83ms；各組回傳508人、同App完整資料摘要一致（只排除每次查詢本來更新的 `employeeRelationship.observedAt`）。[不可覆寫的獨立結果](../../output/dev057-normal-entry/independent-results-before110.json) 綁定執行腳本／integration bundle、108／109共享收據及固定 eeb17fa server reference SHA，並保留整體 `INCOMPLETE_WITH_RETAINED_FAILURES`：6人Email／其中4人顯示名稱的真實跨分頁差異未放寬。角色頁已實際導入，但當輪runner缺接既有油脂資格middleware造成404；會補用 production service／middleware，再續角色與快切，不以假回應遮蔽。各分頁已成功讀取及8路結果沿用，不重跑完整併發輪；110僅補展示等價與兩入口視覺。以上均為隔離合成500人樣本，非正式自然流量。

**110 後最終兩入口 PASS。** [完整結果](../../output/dev057-normal-entry/result-both.json) 綁定 source `42d068ed7545d2f5de71af544f2bf7d9dee29c61`、110 owner receipt、執行 integration bundle SHA `7a0c13c68e479330b745762a5b52027c3979b69a26833bde3046319a1446319d`；同時獨立核對固定 eeb17fa server reference SHA `60c2edea…`。實際執行為 production modules 加具名隔離 transport 的 integration bundle，沒有宣稱直接啟動該 reference server 檔。Platform／OrgMaster callback 均303、session／me均200；兩入口508筆名單、資格、分類、姓名、Email與員工關係逐欄相等，唯一排除上述 observedAt。兩份正規化完整集合 SHA 均為 `a050ce2d9e5644f7f4b079fb3e30fce45efb987157a6c363afddda8a04c20a3d`。

原搜尋沿 UI 實測姓名1筆、Email2筆、無符合搜尋0筆。經使用者明細的「查看角色」進正常角色頁，實際 production 油脂資格 service／middleware 回200、沒有角色頁錯誤。兩入口均先保留真實PDM回應、完成ProJED及較新的PDM請求，再放行舊回應；實際舊回應 fulfilled 後仍停在AI-PDM／508列。未登入清單401。代表 AI-PDM API 為2050.18／1966.57ms、正常全部4809.83–5182.52ms；沒有提高SQL30秒期限。已有8／8併發、資格篩選及重載結果以不可覆寫的 before110 收據SHA `07ea05cc…` 明確重用，不再整輪重跑。原503、6人展示差異、runner定位及漏middleware的各次失敗均保留；最終PASS只補關閉其受影響範圍。

HTTP driver直接證明所送 `applicationId=ai-pdm` 及實際回應；它不觀測SQL函式內層calls。「其他App資格0次」是定版097／110單App資格分流與110隔離probe的組合證據：110只增加一次ProJED既有versioned raw顯示metadata batch，不讀取其登入資格，也未將姓名／Email排除比較。瀏覽器已檢視正常AI-PDM與角色頁截圖。自有14880、TLS50298、無視窗Edge與臨時cert均完成清理並讀回；共享PG／Portal由原owner保留。[清理讀回](../../output/dev057-normal-entry/cleanup-readback.json)。正式真人／自然流量仍未取得，這是RD隔離整鏈驗收。


### PDM 原生恢復任用與管理命令單人帳號相依

AI-PDM DEV-121 的原生恢復任用曾在 20 秒被 PG 取消並回滾。105 將 `ai_pdm_role_policy_manager_eligible_v2` 的外層全員 typed account 改為同一 canonical evaluator 的 Principal／provider pair 範圍，保留 v5 內層資格、Employee、direct/global 任用、catalog 與到期條件。一次性 PG 中 literal 舊函式與新函式逐案相等，包含有效任用、逐項身分不符、空值／未知人、未來／到期、root-only 及正常撤任；小型 fixture 的實際計畫 56.952→51.055 ms、shared hits 560→373，不推定正式效能。

106 處理同一命令的 prepare／commit 已知人員查詢：server Store／Owner 與 private targetFacts、080 的 verified session account 查核均先限本人，保留原有唯一性、session、epoch、Employee、CAS、preview hash 及 audit。只向原本可讀完整帳號 view 的 OrgMaster runtime 授予既有 versioned point reader EXECUTE。105／106 隔離 PG 共 11 案通過，server Store／Owner 共 11 項測試通過；typecheck 與 DB boundary 通過。共用 `65080/dev014_27aa94b27c3c4f018245` 的 schema-only 套用及 ACL／函式內容讀回位於 `output/dev057-shared-point-readers/105-106.json`，未改業務資料。此時尚待主控／PDM 以同一人沿 actor.command→commit→drain 回執確認原始最外層耗時，不能以這些聚焦結果宣稱原生恢復整鏈已完成。


### 延後管理員 fence 與租約更新（107）

正常 v3 工作區 writer 已通過 session／同交易比較，但 COMMIT 曾超過 client 等待時間；provider 最終確認提交，未重送。排查顯示 083 ProJED 與 076 油脂的 deferred reconciliation 在候選列舉及每人快照仍讀全員來源。107 僅將候選改為原生 administration appointment 的 superset，加上原有 qualification／既有 fence 聯集，將快照改為既有 096／102 本人 reader；原比較、advisory lock、鎖後重查、原生 consumer 撤權、fence 寫入與 queue 函式保持不變。候選包含未來、到期、撤回資料，但有效資格仍由原 reader 判定，不以候選直接放行。

兩個 App fence 的 lifecycle delivery trigger 保留 INSERT／DELETE statement 路由；UPDATE 僅在 event_id 或 completed 布林改變時排入。原生 claim、lease generation／期限／重試與 pending↔processing 不改這兩份快照，故不排 App queue。089 與 101 的 trigger／保守 session generation 保持原樣。

`--governance-readers --reconciliation-fences-only` 於 task-owned disposable PostgreSQL **11/11** 通過（107 七案及共用入口四案）：literal 舊函式完整 snapshot 等價、owner／ACL／security／queue 函式及其他 trigger 保持；current／future／expired／removed 候選；同資料重查不改 xmin、consumer generation 或 session；真 runtime SESSION_USER 執行 native claim 及租約更新時兩 App queue 均 0，completed 兩方向各排入一次；正常 grant／replace／revoke 維持 legacy user 入口並撤回 admin；缺少任一原生 consumer 時正常管理命令整筆回滾且不留 queue。第一輪錯用 admin 連線觸發 workload 身分拒絕，以及錯將無期限 legacy user 下 admin 期限更換視為必須撤 session 的 fixture oracle，均保留原失敗後按既有語義修正，未修改 gate 或107。

107 定版 source SHA-256 `c97854a884168884bbbc9066795a9b098aaf0d27a581d73b7ac1be9681d67285`，applied SHA-256 `c77bc9da414c836947f62ec58b229e0cd086363b2a324eaca2da94ba8b7d6bfa`；shared schema-only 套用由主流程完成並讀回至 `output/dev057-shared-point-readers/107.json`，本案例未寫 shared 業務資料。這是小型合成資料的正確性／路由驗證，不是正式 CPU 或500人原生 COMMIT 耗時結論。

正式 profile 現為原 **90** 筆歷史基底加 **12** 筆096–107，總 **102** 筆，未夾帶 ERP094／095。104 使用最後 ERP 相容修正 `546111fb…`；全部12筆 source／applied hash 已逐檔核對且無占位。受影響 metadata／CLI／ledger 四案、local owner 23案、migration Job／tool rotation 24案與 DB boundary 通過（僅既有036 warning）。正式發布仍由受保護合併、必要 CI、原 owner rotation／deploy workflow 及跨站整鏈驗收繼續，不以此紀錄代替正式 readback。


### FMS 原生目錄採納前置（隔離庫）

FMS owner 以真 verified actor 正常發布的原生 artifact 已由 OrgMaster 嚴格 normalizer 驗證，publisher 與既存真 SSO callback session 相同；content SHA `63692b9f8a507671b03b6f3f8d52a6929a6b6e5b806564bee57d40b64107a867`、artifact SHA `35640c917419f897cda7ec4b2a4ef9aaadaeb5a48e4870c4fe7e6b9937665462`。原生 receiver 的未知 event readback 亦沿 owner transport 回精確 `FMS_REVOCATION_RECEIPT_NOT_FOUND`，並非只測通埠。這些只證明採納前置，未宣稱 catalog 已在中央發布或 control 已開。

正常 `publishFinancialCatalog` 發現 validator 已接受的最舊 `gov-old` 缺 `externalRoleCatalogs`，原歷史枚舉 TypeError 在 writer intent 前中止；runtime 最小修正只把 undefined 視為無歷史目錄，null／真正衝突與 malformed 仍保留原拒絕，不改歷史 payload、writer、ACL 或 gate。兩檔 focused（含正常 catalog publish 整鏈）13/13、typecheck 通過。

後續正常命令的兩個獨立失敗分別為等待 `persistence_authority FOR UPDATE` 逾時，以及 `withAdministrativePrincipalSource` 對全員 typed account 展開而 30 秒取消；第二次在無其他在途作業的有界重試捕捉。provider 讀回原 commandId 不在 audit、治理 revision 保持該輪輸入、無在途 backend；FMS control 仍 false／revision0，ready false。未盲目重送、未直接 UPDATE control，也未整包覆寫共享 fixture。需先修來源讀取前提，再續同一正常 native 命令、ready 與 owner CAS transition；這不是正式發布或真人自然樣本。

### 500 人正常清單與批次資格計數（108）

保留原真 Platform SSO 後的 500 人清單首敗：`output/dev057-normal-entry/platform-failure-2026-12-11T12-03-25-348Z.json`，全部與 AI-PDM `read_user_directory_v2` 各 30 秒 SQLSTATE `57014`／HTTP503。先前 28 人通過不取代這個分母。共享隔離庫的唯讀分段計畫（新連線、預設 JIT、auto_explain 關閉）為 profiles 392.863ms、batch mapping 401.699ms、OrgMaster 全體 1726.075ms、管理 gate 196.720ms；PDM 全體 v6 單獨在有界 12 秒被取消。直接計畫證實 504 次 Principal 映射計數，每次約14.793ms、共8025.997ms，並非小表 sequential scan 的微小成本。

090 建立共用 live／timeline evaluator 時替換掉 073 的全體 mapping count，恢復成對每個 typed Principal 重讀同來源。108 僅將 `p_all=true` 的計數恢復為一次 MATERIALIZED `read_employee_mappings_at_v1(NULL,p_at,p_publication)` 分組，完整保留相同來源、時點、publication、唯一性、帳號、Employee、scope、catalog、到期與撤回判定；`p_all=false` 維持原 scalar 計數，不加上限、不裁減全體授權來源。未知 predecessor 仍以明確例外拒絕。SQL source LF SHA-256：`d9c1c9a53c29fe5fd0a94f84a1438f5f6c904fabeffebd7f51b0d5b21881f794`。

同一 task-owned disposable PostgreSQL 加入500個獨立 Employee／Principal，每人一個 Google 治理連結和一個原生 managed Firebase 別名，共1000個新增 native account tuple；全體既有基線另保留。`--governance-readers --scaled-directory-only` 共 **11/11** 通過（108六案＋109五案）。108 比對完整 live、2024／2036 timeline、正常單人、未知 Principal、錯誤 Employee tuple；未知 target 仍保留全域 malformed publication 與跨 App catalog 錯誤；原生 PDM suspended 仍清空資格。真 OrgMaster runtime 角色、預設 `jit=on`／`jit_above_cost=100000`／`work_mem=4MB`，同 backend 先8次本人 account 查詢，再正常 AI-PDM 清單 **3113.795ms／501列**、全部清單 **6647.231ms／504列**，500個新增 Principal 完整存在。這是正常 SQL 路徑的合成資料結果，HTTP／畫面仍需回到原 SSO fixture 驗收。

同資料、同時點的實際 source 計畫：原 **501 loops／6392.714ms**，批次 **1 loop／2311.202ms**。完整 plans 與結果位於 `output/dev057-scaled-directory/before-mapping-plan.json`、`after-mapping-plan.json`、`result.json`。此數字僅支持所測環境，不推定正式耗時。109 另處理共享實測的 point-warmed generic plan 問題；本次500人合成樣本 baseline auto 944.480ms，未重現共享的30秒取消，如實記錄，未強制把 PostgreSQL 自動選計畫必慢當成產品 oracle。兩輪先前 `Missing expected rejection` 保留在該次執行結果，改為紀錄實際成功且核完整 tuple或精確57014後才完成同資料驗證；未第三次調資料求慢。109後預設auto的混用、完整名單、局部設定覆蓋／還原、continuity及ACL另由對應五案通過。

命令：設定 `ORGMASTER_DEV057_PLATFORM_ROOT=C:/Users/user/.codex/worktrees/38a4/Jenfu-Platform`、`ORGMASTER_DEV057_PROJED_ROOT=C:/Users/user/.codex/worktrees/a04f/ProJED`、`ORGMASTER_DEV057_PDM_ROOT=C:/Users/user/.codex/worktrees/57bd/AI_PDM`，執行 `C:/VIBE CODING/ProJED/ProJED/node_modules/.bin/tsx.cmd scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --scaled-directory-only`。成功程序 exit0，隔離 fixture 沿既有 finally 收尾；未向共享或正式業務來源寫入。108 source 為 `db/migrations/108_dev057_bulk_pdm_mapping_cardinality.sql`，案例為 `scripts/lib/dev057-scaled-directory-cases.mjs`；主流程接線、109與正式 metadata 由各 owner 維護。DB boundary 通過，僅既有036警告。


### 混合本人／全部帳號查詢的函式計畫快取（109）

同一共享資料及真 OrgMaster runtime 的純讀取對照顯示：新 backend 直接執行原 `withAdministrativePrincipalSource` 聚合為504列／811.738 ms，jit off為850.700 ms；同 backend 先呼叫本人 account reader 八次後，再執行完全相同聚合，30,009 ms 被57014取消。只在該診斷交易改 `plan_cache_mode=force_custom_plan` 後，同前序聚合為504列／661.097 ms。JIT／statement timeout與actor來源均有保存，沒有據此縮減 eligible 名單或替換成另一份資格來源。

109 只對 `orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)` 設定 function-local `plan_cache_mode=force_custom_plan`。保留原 body、owner、ACL、security-definer、volatility及既有 search_path；runtime連線與全域設定不變。前置檢查拒絕未知 owner／語言／security／既有計畫覆寫，原 migration／release gate 保持。

一次性 PG 固定500 managed＋各一Google alias、500獨立 Employee 的代表資料，109五案通過。此樣本的原 auto暖機聚合944 ms、未重現逾時；保留這個結果，不要求PG heuristic一定選慢計畫，也未第三次改種子求慢。109後預設 auto同 backend三輪 mixed為847／1465／1295 ms，全部1001筆account tuple及501位可任用人員逐欄一致；未知Principal仍零列，私有evaluator仍42501。caller明確採force_generic時，109的函式內設定仍生效，返回後caller仍是generic；再還原auto並核對。`read_administration_state_v1`／continuity同暖機前序三輪93／83／116 ms、結果相同，私有owner continuity assertion亦通過。完整函式定義只多該設定、owner／ACL／其他proconfig保持，重套遇前置漂移仍拒絕。

109 source SHA-256 `2e309cd6009aaeba311c2e2573c68a1365ccae650bd41805f61653b97ff32d97`，applied SHA-256 `df2d420db7227093bbc60af7241577a4e5da16896c956bb9ee1d4724537c826c`。入口為同 `--governance-readers --scaled-directory-only`，共用108的500人fixture；測試模組 `scripts/lib/dev057-accounts-plan-cache-cases.mjs`。這是隔離正確性與計畫設定回歸；正式或共享FMS重新發布的結果須待主控排回窗口另讀回，未以本機測試宣稱FMS已ready或啟用。


108／109 正式追加綁定已完成：原90筆基底加14筆096–109，總104筆；原前12筆來源未改。108 applied SHA `1f8c3a6d1ec56924b83098b1cf5605e04bbdcf176b5bb14674f033226c48e81c`，109 applied SHA同上；全部14筆source／applied以原normalizer逐檔一致且無占位，ERP094／095未加入。受影響metadata／local owner27案、planner／transport6案、migration Job／rotation24案均通過；實際本機owner source生成105筆（含唯一local091）、66個需讀migration檔，未另改localowner語義。這些是發布輸入及執行器驗證，並非正式schema或服務已發布。


### 108／109共享配對與FMS原生目錄實際提交

主流程在共享隔離庫套108／109後，真Org runtime、預設外部auto／jit on／30s／READ COMMITTED READ ONLY，三輪八次本人讀取後的exact全員聚合為1584.610／1026.561／989.046 ms；504位完整可任用人員、1004筆原始帳號逐欄及摘要與冷oracle一致。行政state三輪777.479／584.714／629.554 ms、owner continuity通過。外部plan mode仍auto，batch／policy／generation91／governance revision／pending0前後一致，未寫業務資料。收據 [109 shared read-only](../../output/dev057-shared-point-readers/109-readonly.json)。此樣本在FMS發布前取得；正式自然流量尚未取得。

2026-12-11 12:32:21 UTC，既有真SSO actor沿正常 `publishFinancialCatalog`／verified-session v3 writer提交同一原生目錄command，治理revision讀回 `4fdf86fc758fdc4ed28b4ea665a1313f80631b5aeda59f928a5b0def780873ed`、ready=true。非治理artifacts、AI-PDM／油脂有效授權摘要、Principal epoch、published policy、既有editable draft與非FMS catalog均保留；未整包重建fixture。接著重新驗原生receiver授權讀回，12:33:03 UTC沿 `transition_fms_session_publication_v1` CAS由revision0啟用到1，operation SHA `c218e152a675883e4d99ab44a18f07a424332b1bd3b8d22270150b6c5ee0d452`，未直接UPDATE控制表。

12:34:54 UTC只讀封存：enabled=true／revision1／ready=true，真正SESSION_USER `fms_runtime` 透過 `read_fms_session_publication_epoch_v1()` 讀回文字 `1`；當前native catalog版本、兩個hash及publisher Principal／Employee與owner artifact、共享binding逐項一致。收據於 [FMS catalog readback](../../output/dev057-fms-native-catalog/readback.json)、[normal publication](../../output/dev057-fms-native-catalog/publication.json)、[owner CAS transition](../../output/dev057-fms-native-catalog/transition.json)、[authenticated receiver](../../output/dev057-fms-native-catalog/receiver-readiness.json)。寫入窗口已交回workspace，後續未再共享寫入、未操作Platform core。這些證據不代替FMS真client完整SSO、native session及業務頁驗收；該範圍由main owner續行，也不代表正式服務已發布。

### 分頁與全部清單共同顯示 metadata（110）

108／109後的原生500人 UI 已無503，但同資料、逐欄的 Platform 清單 oracle 找到097顯示回歸：AI-PDM／全部皆508人，資格與Employee關係相等，仍有6筆email及4筆displayName不一致。首個完整差異保留於 `output/dev057-normal-entry/pdm-all-semantic-diff.json`，原snapshot為 `platform-directory-snapshots.json`，未把姓名／email排除比較。

110只補selected非ProJED頁的共同顯示資料，沿既有 `projed_contract.read_user_directory_v1()` 原始profile契約，OrgMaster admissions先限同一批Principal；不讀ProJED發布任用、外部申請、login eligibility或Employee link資格，不需ProJED新介面或發布。按既有complete directory的 `lower(COALESCE(email,google_subject))` 第一帳號取值，含inactive／disabled／admission-only；中央Employee姓名優先，其他採原raw `display_name`與email，不另發明email作姓名fallback。all／ProJED路徑、使用者集合、資格及排序未改。目標批次無任何admission時先由own-table EXISTS短路，不plan或讀raw來源；缺schema／view／function、EXECUTE／SELECT拒絕時保留既有selected nullable metadata及全部用戶，明確涵蓋3F000。helper僅owner私用，runtime直接呼叫仍42501。

`--governance-readers --directory-metadata-only` 在task-owned disposable PG **7/7** 通過：精確重現並修正6email／4display差異；all與ProJED完整JSON保持；中央姓名優先；disabled、admission-only、raw多列第一帳號排序一致；500個新增INELIGIBLE用戶完整保留；實際raw metadata **1批**、ProJED資格與Employee-link reader **0次**；缺schema／view／function及權限拒絕fallback、private ACL與unknown target均符合。新增案例以P0001探針驗unknown／實際owner但無admission／null／empty／混合targets均不呼叫raw，known admission反向驗探針確實生效；另在真schema rename後驗namespace不存在、known／unknown helper回空及selected完整snapshot不變。500個目標的metadata計畫 **1.349ms**，輸出位於 `output/dev057-directory-metadata/result.json`／`metadata-plan.json`。第一輪探針錯將raw的SECURITY INVOKER改成DEFINER，造成原owner缺probe INSERT權而被正常fallback，保留該失敗；只修探針保留原INVOKER並加完整metadata比較後通過，產品SQL未因探針改動。原6案初輪通過後，root review指出無任用仍plan partner來源與3F000相容角落，於共享套用前補齊並回歸7案，舊110 hash不再使用。

來源：`db/migrations/110_dev057_directory_display_metadata.sql`（LF SHA-256 `168047cbbef063d9fc0d6b17e85171fd7ce3272dc7932465948a8d77a4b1a507`）、`scripts/lib/dev057-directory-metadata-cases.mjs`。沿108相同三個明確checkout環境變數，以 `tsx.cmd scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --directory-metadata-only` 執行；exit0並由fixture finally收尾。DB boundary、node syntax及diff whitespace通過。此輪不寫共享或正式資料，原508人真SSO／畫面完整欄位再驗與共享schema-only套用由主流程接續，未以合成PG結果替代。


### 110 正式追加 metadata 封存

正式 profile 追加110至order105／`dev057-orgmaster-110`：原90筆歷史基底加15筆096–110，總105筆；前14筆entry逐欄保持，ERP094／095未加入。110使用上列最終source SHA `168047cbbef063d9fc0d6b17e85171fd7ce3272dc7932465948a8d77a4b1a507`，依既有normalizer計算applied SHA `a7f5fc6e06852ff8cbc43fec253b2c140fe475e07d808fd18f0f6e23a98f3219`；全部15筆source／applied逐檔核對一致且無占位。

受影響metadata／local owner27案、planner／transport6案、105筆migration Job count gate4案、rotation精確prefix／ERP互斥count gate1案，共38案通過；其他不受影響的rotation證據沿用108／109已完成結果，沒有重跑整組。實際`readLocalOwnerSource`讀回106筆（唯一local091）、67個需讀migration檔，tail110及全部hash符合。測試紀錄為`.codex-tmp/dev057-final-{metadata,planner,count-gate,rotation-count,local-source}-110.log`，完整封存檢查為`.codex-tmp/dev057-final-15-entry-hash-bindings.json`。只更新release profile／metadata／精確suffix測試；未改110 SQL、localowner語義、runtime或共享資料。正式合併及發布仍由主流程待UI／owner整鏈後統一執行。


### 油脂一般 user writer 的原30秒首敗與定向回驗

Grease owner原命令`537bf910-a2e7-4ce0-ad93-eb01795a09de`於108／109套用前被30秒取消；原PG context精確落在`manage_grease_trap_qualification_v1`的active target EXISTS，沿全員typed accounts進`evaluate_pdm_accounts_v1`，尚未到完整directory回傳。原owner保留grant409、command receipt不存在、一般qualification0、open transaction0，cleanup另報USER_QUALIFICATION_MISSING；未重送舊command。與109已證實的mixed point→all計畫敏感屬同一canonical callsite，不據此新增111。

現役共享只讀拆測仍完整504人：user目錄2199.845 ms、administrator目錄3637.509 ms、完整兩組6523.826 ms。inner plan的display LATERAL各504 loops、每次約1.1–1.3 ms；帳號全列每角色兩次、各約0.85–1.11秒。這是此500人樣本及30秒限制下的量測，未宣稱普通業務API無條件快速。[現役函式及拆測](../../output/dev057-grease-writer-gate/readonly-probe.json)

自有PG重用固定500 managed／1000 aliases種子，僅套此gate，不重跑已驗108／109十一案。六個相關現役函式只規一CRLF／LF後body與設定完全相同；原default auto／30s、每次八次本人前序，正常grant5.884秒、replay5.487秒、retire3.997秒、restore6.335秒，完整501 users與501 administrators未截斷。四案驗正常verified-session任免、once-only request／stored result、0→1→2→3 CAS、舊CAS／unknown target／錯epoch拒絕、其他tuple及排序／administrator集合保持、原result immutable、治理revision不變及兩queue0。第一輪僅函式換行比對失敗保留；產品SQL未因測試而改。入口`--governance-readers --scaled-directory-only --grease-user-writer-only`，正常finally清理自有PG。[自有writer gate](../../output/dev057-grease-writer-gate/own-postgres-user-writer.json)

主控交由Grease owner14862單一grant-user後，本流程只讀封存：新命令`48096d03-1f3d-4c9b-9124-655a94221078` HTTP200、只有一筆收據、request逐欄與owner相同，stored result保留users504／administrators504。request SHA `e1797ddf3f7099d79bd3d6855e4945391d4cfd3067655cbdbe92e3f7b2f19069`，result SHA `aa1e46e6028167991774ede37bb40b62ba63e0e79aab726cf6867b68b3e043ef`。controller產生validFrom至receipt時間為8029 ms，並非獨立SQL計時。owner既有自然到期report為LIVE_CODE_DIGEST_CHANGE_PASS；後續cleanup命令亦一筆收據，user現retired／version2，永久admin仍active／無期限。原537仍零收據，未由此流程另grant、replay或碰Grease core；真client結果沿owner原始report，不以ownPG四案替代。[Native owner只讀核對](../../output/dev057-grease-writer-gate/native-owner-readback.json)

### 正式發布讀回（2026-12-11）

[PR #346](https://github.com/jedchang0308-jenfu/OrgMaster/pull/346) 沿 branch protection 正常合併，來源 `973d6a3737215161609c3395742cdc1511d66f8c`；PR 與 merged-master 的 required Production Source QC 分別為 `48790825867`、`48792045535`，均成功。未使用 bypass、force-push 或修改保護。原始工作目錄及其他人的修改保留；正式 CLI 從共享既有 objects／dependencies 的 clean literal-master checkout 執行。

正常 tool rotation 後，`npm run deploy:production -- --dev057-governance-read-append --tool-image-rotation-ref=…` 由 owner [workflow 48794141373](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/48794141373) 完成 prepare、build、migrate、candidate、entrypoint、verify、decision、activate、canonical、finalize。台北時間 **21:51:33** terminal 為 `RELEASED`／remainingHumanAction=0。現役 provider 讀回 `orgmaster-prod-674c47b1289a`、100% 流量、無候選 tag；image digest `sha256:0d49cbe5d72336e580d81f27bd130d05fd7b9701649c09e2f714d99dac9f2796`。未調整 runtime sizing、IAM／Secret、共享 foundation 或其他 App。

正式 `orgmaster_core.schema_migrations` **105筆**：90筆 replay、096–110共15筆 forward applied，boundary PASS、`jenfu_dev`／`jenfu_stg` 拒絕皆成立。manifest SHA `9c0e76bfcd74954218e1c7c835a12b4dbf2c2d8bf1f54866db3693314e1cbd9b`；ERP094／095及local091未加入。096 source／applied SHA 分別為 `79d6c73d308005528a19a53869ee6c2bb0670e1967f94573786012157e552454`／`c393f2a9d4d0d73a6d5a1789b01ba897c7dd6def8c7e2b253207d0c3d4d64382`；100為 `d4c5137b06d043abe88ae0b974ea9b07362cef0b5de97ea55d3653a20c0ef58e`／`91aef6ad2970046b4490dd9031e50b842f68125bdeb334ada0b45762dc97f4ab`。不可變 bundle逐項綁定原始檔及套用內容，manifest與stage前序位元組checksum另讀回一致；這不是另開正式DB查pg_proc／ACL。

封存根為 `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20261211133827121-973D6A3/cb58a9fae47d553d7e0d001a200b2b511700c36c760316ea1b355c5bcde232f4/`；`terminal.json`、`canonical.json`、`verify.json`、`migrate.json` 及 manifest 的本機副本／引用見 [production readback](../../output/dev057-production-release/readback.json)。provider receipt 的 byte hash 與其內部 `receiptSha256` 是不同摘要，鏈結依前者核實。

正式 candidate 沿既有煙測 Principal 通過 Platform SSO、OrgMaster callback、session reload、authenticated probe、governance session、managed identity讀取及未登入／撤銷401。100%切流後 canonical 再通過真 Platform SSO、session reload、資料庫preferences GET200、未登入與撤銷401。這些是正式既有測試身分的正常授權入口，未新增或提高正式帳號權限；它們沒有執行原超管的508人分頁或工作區雙窗，不能取代前述原始案例。

切流後目前自然請求可辨認同revision的治理頁HTML200與`/api/auth/me`200，尚不足以辨認該人的超管角色、Platform／OrgMaster入口或AI-PDM分頁。背景`/api/internal/managed-identity-lifecycle/v2`每分鐘HTTP200，只證明route成功；沒有claim／complete／publication持久化結果的讀回，不宣稱已取得正式刷新完成或下週期拒絕率改善。正式原始分頁、workspace摘要／跨窗及一般API上游次數的可比自然樣本仍不足；隔離完整驗收與正式發布完成分別成立。Platform／ProJED的新reader實際consumer readback沿各owner正常流程接續，不新增gate或正式DB入口。

### 12/12 自然週期與 owner 唯讀刷新終態

現役仍為 `orgmaster-prod-674c47b1289a`／100%。台北12/11 21:51:33至12/12 00:44:54的既有日誌窗，背景路由170次200、3次503；原`projed_employee_links_v1` permission denied／42501為0。相同CloudSQL查詢在原12/11 08:33:00–13:08:59正控制可找到344筆錯誤（此明確窗比原342筆紀錄多含邊界，未改寫原分母）。三筆503為23:51、23:52、23:53，其後23:54至00:44共51次200。對應Platform正式`dev038-hold` revision於同三分鐘的`/api/internal/pdm-session-revocation/v1/reconcile`也回503；OrgMaster cycle等待此reconciliation，支持相依服務維護的解釋，但未以時間重疊宣稱三輪refresh已提交或已知其完整response code。Scheduler只回UNAVAILABLE／upstream503，未封存cycle response body。

同窗workspace摘要GET **45/45 HTTP200**，中位215.32ms、範圍159.91–3270.17ms；分三段18／18／9次，request-start間距中位約1.745／1.773／1.750秒，扣前次latency後約1.53秒，符合現役可見頁面完成讀取後1500ms再排程。版本全文GET3次。這是route及時間觀察，不能從access log識別同一session、兩個視窗、版本revision、SQL全文解析次數或未儲存衝突；本輪不製造寫入補案例。[自然觀察](../../output/dev057-production-release/2026-12-12-observation/summary.json)／[週期與503](../../output/dev057-production-release/2026-12-12-observation/periods.json)。

既有`dev014-production-lifecycle-readback.mjs`的migrator完整snapshot在讀refresh前硬限64筆ledger；正式105筆故不直接重跑必敗模式。新增同檔`refresh-window`模式及原migration Job入口的封閉`--managed-refresh-readback`，固定原`jenfu_prod`、真migrator SESSION_USER／role、repeatable-read READ ONLY與10秒SQL期限；只聚合owner既存refresh outbox，不讀無關ledger、不執行claim／enqueue／complete或Directory。`--created-after`綁既有release terminal時間，保守排除切流至terminal間的樣本；completed_at判定窗內完成，current last_error_code只代表更新列目前最後錯誤，明示不是歷史每次錯誤數。pending／過期lease另取目前全體合計，applied／superseded／dead分開，不因HTTP200推定成功。輸出沿原GCS不可變發布，只接受source綁定的`DEV014-LIFECYCLE-READBACK/refresh-window/<source>/`；原工具Docker recipe補入現有builder傳入的SOURCE_REVISION，讓入口驗證映像內的來源值。不新增IAM／Secret、DB路由、SQL override或release gate。

95項相關Node／包裝測試通過（含原migration／v2邊界）；自有PG18.4實際驗105筆ledger不可讀但不相依、舊完成排除、過期pending保留、applied與其他終態分開、未COMMIT完成列不可見而COMMIT後才增加、唯讀前後資料摘要不變與錯SESSION_USER拒絕。首輪sandbox loopback拒絕已自動清理，次輪測試cleanup方法名稱錯誤已核實唯一PID／port後清理；修正後PG與port均釋放，未碰共享65080。包裝首輪的Git fixture sandbox拒絕及缺精確pg閉包亦保留，沿既有lockfile14個小型依賴安裝後同案例通過。[原生SQL結果](../../output/dev057-refresh-readback/postgres.json)。正式工具產物仍需受保護來源、required CI與既有owner工具rotation後才可執行；這段測試本身不是正式refresh完成證據。

供持有正式Edge的人依正常session只讀：`GET /api/orgmaster/governance/session`看既有permissions／management.workspaceAccess；`GET /api/orgmaster/workspace`看manifestRevision、currentVersionId與versions摘要；需要已選版正文時才`GET /api/orgmaster/workspace/versions/:id`。員工明細「員工編號與登入身分」沿`GET /api/orgmaster/employees/:employeeId/managed-identity`，實際service以`orgmaster.identity.view`或manage權限把關，回`identity.state/directoryState/freshness`及capabilities；不回completedAt／applied合計，fresh不能證明這次release後刷新。這些GET不執行刷新；UI的「重新整理狀態」實際是POST enqueue，本次不點。現役HTTP/API沒有可讀refresh request終態合計的管理入口，合計沿上述owner READ ONLY模式。

### 12/12 原超管兩入口正式 UI 讀回

Platform owner持有的同一正式Google身分，台北00:44:55從Portal地圖進OrgMaster使用者管理、切AI-PDM，**7筆／1.863秒**；00:46:00由OrgMaster正常首頁進相同分頁，**7筆／4.574秒**，兩次均已選AI-PDM、無中央映射不可用警示。兩個計時起點不同，各一個樣本且含自動化開銷，不互相比成改善倍率或p95；正式7人與隔離508人各保留原分母。本流程未占用Edge、未要求重登、改權或重跑已通過案例。

主控原收據為`38a4/Jenfu-Platform/output/dev-015/formal-owner-readbacks/shared-edge-ui-readback-20261212.json`（SHA-256 `360a4a397738c4aebc13858a5697678bded70f41875787402ba62731c3d31345`）。同輪request metadata（SHA-256 `6dd0d9537470adf6ce349466eef8e73b612b10a7a094aa4b56cf1168ee58d7e4`）逐筆綁定OrgMaster現役`orgmaster-prod-674c47b1289a`：AI-PDM GET兩次200、1.447／2.590秒；其前全部清單GET亦200、5.351／5.930秒。只取本專案行為，不以其他App補充案的結果覆蓋OrgMaster已通過的入口。[UI交接](../../output/dev057-production-release/2026-12-12-observation/formal-ui-handoff.json)／[對應request metadata](../../output/dev057-production-release/2026-12-12-observation/formal-ui-network-handoff.json)。

這份正式結果關閉先前「原超管兩入口分頁未驗」；工作區目前已證正常摘要週期，仍未在正式環境製造跨窗修改／未儲存衝突。正式一般API的上游／重型SQL次數也未由access log直接量測，沿原隔離同API計數證據及正式session煙測，不擴張為正式全流量結論。紀錄回填不另做runtime發布。

### 12/12 正式自然刷新持久終態讀回

上述只讀工具 [PR #348](https://github.com/jedchang0308-jenfu/OrgMaster/pull/348) 正常合併為`257c62b99ad9122d5c09b0084b1c5cde45148aac`；PR required QC `48831071518`及merged-source QC `48832071718`皆成功。既有`rotate:production:tools -- --check`為READY_FOR_IMAGE_BUILD，`--apply`為APPLIED／DDL0；build `c8c85abf-c6df-4e48-8606-457c1795f883`成功，原migration Job映像為`sha256:04d811ca817cf083b3d8ac959fcd9912bdab0af6fab1d6b9a7ae006cb6d4e140`。tool rotation receipt為`gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/257c62b99ad9122d5c09b0084b1c5cde45148aac/app-infra.json`，bytes SHA `058d465af9eed3e42d2b17a3779b1006597aec147bcad26e8a7dbe9eba1b14d0`。

只派發一次原`orgmaster-prod-migration-runner`的封閉`--managed-refresh-readback`執行，來源參數與映像SOURCE_REVISION同為257c62b，沒有Job command／env override。execution **`orgmaster-prod-migration-runner-9zwcb`**成功；真正SQL SESSION_USER與初始effective user均為原migrator IAM login、固定`jenfu_prod`，交易READ ONLY=on，role切換前後均核實。來源257c62b是診斷工具來源；業務服務仍是來源973d6a3的`orgmaster-prod-674c47b1289a`／100%，未重跑runtime release。執行override未改寫Job預設`--bundle-ref-required`或原service account。

持久快照窗為台北 **12/11 21:51:33–12/12 01:12:51.991**：**96筆periodic，全為completed／applied**；首筆完成22:06:07.977、末筆翌日01:05:07.799。窗內applied=96，目前open=0、expired lease=0，窗內更新列的current last-error分類為空；maxAttempts=2，故不將目前last-error空解讀為所有歷史attempt皆無失敗。這是SELECT可見的已提交outbox列，未以HTTP200推定；該次診斷DB writes=0、Directory reads=0，沒有製造refresh、改權或外部事件。收據保留`fullDev014Complete=false`，代表這個定向讀回不宣稱整個DEV-014範圍完成，不是本次96筆讀回失敗。

不可變結果：`gs://jenfu-platform-prod-orgmaster-release/receipts/releases/DEV014-LIFECYCLE-READBACK/refresh-window/257c62b99ad9122d5c09b0084b1c5cde45148aac/dev057-release-973d6a3-20261212-r1.json`，bytes SHA **`bc6b8643945f1f33b9fa733fd956a292e1019632d3f55bcd34596e45572791fe`**。[原快照](../../output/dev057-refresh-readback/production/snapshot.json)／[來源、execution、Job與服務對照](../../output/dev057-refresh-readback/production/readback.json)。這項結果關閉先前正式自然刷新完成樣本不足；原42501及`projed_employee_links_v1` permission denied在原始觀察及補齊至01:12:51的尾窗均**0筆**，[尾窗](../../output/dev057-production-release/2026-12-12-observation/permission-tail.json)。三筆23:51–23:53 HTTP503仍保留，與Platform holding reconcile503及現役client分類的對照見[相依服務觀察](../../output/dev057-production-release/2026-12-12-observation/platform-503-correlation.json)；沒有用自然完成96筆反推那三輪沒有其他失敗或改寫首敗。

### 12/12 登入至完整預設清單的後續效能切片（111／112，已發布）

使用者回報正常登入仍需14–15秒。本次沿同DEV處理；不隱藏完整清單、不省略權限、不移除RecoveryGate，也不改全域DB容量或正式資料。主控封存的兩次正式樣本中，從SSO開始到首次全部清單response為14.153／15.050秒，清單HTTP自身為6.152／5.351秒；首次`/api/auth/me`自身2.654／2.585秒。Query Insights同分鐘僅一次`read_user_directory_v2`為5.1666秒；身分資格與session INSERT亦各約1.7–1.8秒，三者沒有量到disk miss或鎖等待。這是相關時間窗，不能當逐請求trace，亦不能把每一個正式INSERT都判成同因。

同原owner最終dump SHA `129005d41608985db18176d0178ff54bd43f833926e4002c5e14e8ea9f56b5f1`恢復到獨立一次性PG；保留全部原生跨App契約與資料，當前完整目錄為510筆（先前508筆是較早fixture）。24個連線容量與統計在前後phase前一次固定；不借用已停止的65080。以現役973d6a3固定來源、相同前端資產，走原生Platform broker→OrgMaster callback→`/me`→工作區→預設全部清單→DOM可操作。冷／同pool暖機後各一輪：完整510筆、每一顯示欄位與授權欄位hash相同（僅排除跨次觀測必然不同的EmployeeRelationship.observedAt）；DOM為27.029／36.133秒，清單SQL為12.639／17.356秒，首次`/me` admission為4.578／6.469秒，email原生readmodel為7.90／7.93毫秒，因此此fixture的email不是主要瓶頸。本機資料／硬體與正式不同，僅後續相同條件比較能支持改善，不將本機秒數外推正式。每輪原生`/me`恰一次，未登入仍401；前端既有工作區輪詢與管理gate均保留。收據在`output/dev057-login-performance/benchmark/before-capacity24/result.json`。

候選111把已驗證issuer／subject的資格來源限縮到可能對應的所有Principal，再沿原canonical v2任免與映射判定，保留同pair歧義、legacy policy-only與相依錯誤；首次snapshot miss及既有session INSERT非空事件fence重用同入口。075的completed／issued-at條件、101撤權世代與external AI-only不快取語意保留。候選112僅在完整目錄OrgMaster資格分支共用同一statement的映射與有效任免來源；完整目錄、管理gate、PDM／FMS及姓名email顯示來源保留。兩個新reader均與canonical逐欄／拒絕結果比對，沿現有受控原生PG CI；未來canonical定義新增而fixture未採用會明確失敗。後續同入口比較、完整回歸、受保護合併與owner正常發布的結果見本節末段。


111／112首次完整HTTP after與同一before比較：冷／暖DOM可操作為 **19.193／21.186秒**（原27.029／36.133秒），完整清單SQL為 **8.830／10.303秒**（原12.639／17.356秒）。四次皆510筆、fullRowHash `f6073dc30536f8fddd5a2c7b9858d0472eb73d500f36fcd4afb066846e4ba413`，上述觀測時間欄位以外全欄保留。首次callback的Principal SELECT各一次1.861／2.034秒，首次`/me`的snapshot各一次2.774／2.895秒；原生session INSERT各一次5.60／3.35毫秒，本機未重現正式分鐘窗1.7秒的INSERT，不將其宣稱已逐請求證明同因。email原生readmodel前後約8毫秒。callback／首次me／全清單均保留，anonymous仍401，無SQL錯誤。

原生13案差分同時證實全部與各App完整清單、普通／root-only／App-only／撤回／future／expired、native typed empty、管理gate、UNAVAILABLE／全域錯誤與ACL一致。測試輸入未做授權資料DML，policy／revision／generation172及510個owner前後相同；來源探針同source下publication讀取16→8、mapping3→1、point12→6。owner-context ABBA全清單11.461／13.914秒（before）與12.695／10.268秒（after）本身不穩，保留不單獨用以宣稱穩定改善；HTTP兩輪才是本次實際相同入口的比較。各類SQL只計driver已觀測邊界，不是PG總statement或函式內層呼叫合計，前後背景workspace輪詢次數也不同。

後測 [比較摘要](../../output/dev057-login-performance/benchmark/comparison-capacity24.json)、[完整HTTP after](../../output/dev057-login-performance/benchmark/after-candidate111112/result.json)、[同交易ABBA](../../output/dev057-directory-qualification/same-transaction-timing.json)；冷／暖各一輪、前後新runtime pool並非清空PG shared buffers，不能外推正式p95。這份首輪HTTP紀錄是受保護合併前工作樹候選，不是當時已發布的正式效果；最終固定來源及發布見下文。對缺少public source view但底層仍在的拒絕差分另做針對性檢查，未將健康來源下PASS擴張為所有降級語意已通過。

候選111來源審查另外抓到一個實際拒絕回歸：僅rename public `v_active_principal_mappings_v1`、底層fixture仍在時，已知pair在canonical為42P01，新clone卻仍回一筆。第一個有效失敗保存在`.codex-tmp/dev057-pair-public-dependency-before.log`，該隔離PG已finally清理；未套正式。修正方向是在新pair入口先以LIMIT0驗原v2及其mapping／App-admin／root public來源存在與SELECT權限，不執行重型資格；以三來源missing／ACL及known／unknown／null／empty差分確認，再刷新最終111雜湊與HTTP after。健康來源的既有速度與逐欄結果可作先前候選證據，最終版本另綁修正後讀回。

上述public來源反例修後，原生component **18/18 PASS**：三個public來源各missing／ACL，已知普通、App-admin、root及unknown／null／empty pair皆與canonical逐欄或固定SQLSTATE／message相同，既有12案仍保留。111最終source SHA `8a2e530d8e3768b572ec1c907b298d81ea9fe0dcc6f3b6cb9213d3baf17d91f2`、applied SHA `149605612d8eae5204f4d3ffe2fe811b1ce429960c81efdf3accaa79e11a4ad9`；112source SHA `1f2b6481525769cfd66aa62b75d9aa3fe634f3bc717fdce67a9e6d496f85d347`、applied SHA `bf24b59372c0e1db60f5fa4e2690749da779306490e72d28c6f71fe3b55890fa`。最終caller與展示路徑未再改；下段HTTP最終after已綁該guard同步後讀回。CI的canonical來源覆蓋也補常用ALTER及literal deparse→EXECUTE變更偵測，直接CREATE、動態改寫正例與普通read反例皆在既有metadata測試通過；不宣稱可解析任意計算出的SQL字串。


最終guard已在同一隔離庫按產品精確body同步（owner／ACL／OID／config、private helper、075及101均不變，未改業務資料）；[同步收據](../../output/dev057-login-performance/restored-native-after/111-public-guard-sync.json)。修正後以相同before、前端、原生入口重驗，冷／暖DOM為 **10.914／14.636秒**，完整目錄SQL **5.144／8.346秒**；仍510筆同hash、native me各一次、anonymous401、SQL錯誤0。callback Principal SELECT各一次1.220／1.080秒，首次me snapshot各一次1.735／1.627秒。[最終比較](../../output/dev057-login-performance/benchmark/comparison-final-public-guards.json)保留先前after19.193／21.186秒，不能把guard本身當額外加速原因；這些小樣本也顯示主機負載／執行變異，均非正式延遲分布。

另用同24槽、相同統計與同一RR交易，OrgMaster分支A/B/B/A的原canonical為4301／4304毫秒，新共用輸入為2646／2781毫秒，平均減少36.9%；每次均3個完整tuple，temp935 blocks不變。FMS約2523、PDM約2224毫秒的分支未改，不把這兩段耗時宣稱已優化。plain runtime全清單9702毫秒／510，native完整JSON摘要與before一致。最終所有HTTP、broker與Edge皆關閉；自有PG64367／postmaster34280沿自身control正常停止，keeper exit0，clientsClosed／clusterStopped／portReleased／tempRemoved均true（清理128,291,038 bytes），未停止其他owner服務。


### 12/12 登入效能正式發布與後測界限

[PR #350](https://github.com/jedchang0308-jenfu/OrgMaster/pull/350) 候選`ed16143e62a74877bf77c81892ae75993baa041d`正常合併為`1f2f3224032a55976495a3ff6af0997f91d69ead`，Git tree皆為`f0905eb5bb745115659b8ab63394db935e1026a4`；上述隔離驗證重用同一產品來源，不因merge SHA再造測試。PR required QC `48924133018`及merged-source QC `48924625056`皆SUCCESS，包含既有受控PG canonical差分與完整owner suite。本機production build亦PASS，前端JS SHA仍`d65db9555f2df0acf086d55f81d1f4e59d8d1db8b1bfa55b631107846958633b`，沒有靠改spinner、裁切清單或移除前置授權取得改善。

正式工具初次唯讀check因服務baseline之後已有257c62b的獨立唯讀工具rotation而拒絕`TOOL_ROTATION_STATE_BASELINE_CHANGED`；尚未改正式資源。沿既有`--applied-infra-baseline-source=257c62b99ad9122d5c09b0084b1c5cde45148aac`封閉接續，重驗原收據、live Job及完整after-state後正常APPLIED，沒有改gate或手改state。tool build `a3785073-2e34-4d5c-b32d-dfc8efdd9318`成功，工具digest `sha256:be6dc10fb08b3ed3e6d07bf63583a64cab99d23183e09860a52d7d96f84ded4a`；owner receipt為`gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/1f2f3224032a55976495a3ff6af0997f91d69ead/app-infra.json`，bytes SHA `655409b061bf06b38b1fb276ad11af3aa59852b5760802d66c05ea0399b746af`，DDL0。`deploy:production --check --dev057-login-performance-append`為READY／精確pending2，之後由同一普通入口派發full_release。

正式release為`ORGMASTER-REL-20261212033254187-1F2F322`，capsule SHA `dee2a3366032a258f331816627f72c93728016e5aab695416a2c7ba65e4b1881`；[owner workflow 48925771697](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/48925771697)各階段SUCCESS，台北 **12/12 11:45:28.199**終態RELEASED、remainingHumanAction0。正式帳本 **107筆，applied2／replayed105**；下載的新bundle與相同已驗來源重新構建完全一致，原105個entry與前版GCS bundle逐筆相等，111／112 source及applied hash均同上，不含ERP094／095或local091。manifest SHA `dd449d20c2c2cc31bd77922d00632b698424bb2fc08c7cd6a956ec1e7c25fede`，bundle bytes SHA `dbd163cce8c7d5888426e3431eaed577e742c4d641e5a899d82fc5587b02615b`，migration receipt bytes SHA `868621d140fe277fc454695386cb1f86c7f7d5dac789b6a2b94850704b500ce6`。[正式migration讀回](../../output/dev057-login-production-release/migration-readback.json)。

獨立provider GET確認 **`orgmaster-prod-f038356ad5ba`／100%**、Ready=true，映像digest `sha256:ae3e05c1879897154e4987079fa70a38735a392f1a596552250b77ca856915de`與terminal／canonical一致，原674c47b1289a為此次previous revision。[完整發布讀回](../../output/dev057-login-production-release/readback.json)、[provider](../../output/dev057-login-production-release/provider-final.json)、[revision](../../output/dev057-login-production-release/revision-final.json)。候選正常驗證另有governance session與本人managed identity GET200；正式canonical為正常Platform SSO→OrgMaster callback→me200→偏好設定GET200、匿名401、登出後舊session401。這證明本次實際部署的登入reader與快照caller可運作；權限撤回／到期的更多分支沿18／13案隔離證據，沒有製造正式改權。

正式新revision的唯讀日誌窗 **11:44:11.792–11:50:38.186**：callback303／3.653秒、首次me200／2.167秒各一筆；偏好設定GET200約6.865毫秒，登出後me401。該窗無`users/v1`，沒有可辨認的完整清單筆數或UI可操作時間，亦未由access log辨認人員；沒有新revision ERROR／42501／42883／42P01紀錄。這是有界單窗，不宣稱正式全流量無錯，亦不把背景路由HTTP200當刷新已提交。[唯讀觀察](../../output/dev057-login-production-release/request-observations.json)。

既有全清單正常入口仍是`GET /api/orgmaster/users/v1`（不帶application參數）。目前owner canonical profile只設偏好設定一個authenticated probe；其既有憑證僅在workflow中，本機兩個對應credential環境值均不存在，收據不含可重用cookie，也不能由governance-session200推定完整目錄管理權限。因此此聊天未額外呼叫正式全清單，沒有新增帳號、任用、IAM／Secret或另造憑證取得方式；同一正式超管的全流程時間／筆數留待主控既有正常入口獨立讀回。不可把本機510人27.03／36.13→10.91／14.64秒，或上述不同身分的正式smoke，宣稱成正式7人整個登入已同條件改善到該秒數。文件回填不另重跑runtime發布。

## 1213 共用登入查詢去重

DEV-057 候選 113，基底 9f1e9de。12/10 08:00 起至 12/13 取樣時的 Cloud Run request log 按 revision 分組，Platform c155ce318d17 的 authorize 與 token 各 12 筆，中位 448／490 ms，me 成功 8 筆中位 2336 ms。OrgMaster f038356ad5ba callback 及 me 各 2 筆，中位 3667／2138 ms。AI-PDM b6543ba0fdc9 callback 3 筆中位 5346 ms。油脂 logout-1d33d08 callback 1 筆 865 ms。JF-FMS dev068-9b042516 未取得同版成功 callback，不能借用 dev071 數值。這些是路由級基線，未配對全程。

OrgMaster 針對同一人依每筆任命重讀 native account，App 與平台管理分支又各做一次。用 12/12 相同 SHA 129005d4…6b5f1 的合成備份恢復到獨立 PG、補 111／112、ANALYZE。在單次合法身分讀取中，pg_stat_xact_user_functions 的有效管理資格呼叫 2→1，帳號 10→1，員工對應 13→2。113 在查詢內共用映射、管理資格及帳號。PDM 只重用同一函式內相同 Principal＋Employee 的 native eligibility，所有候選仍逐一查 catalog。FMS 與油脂沿原 target 版本雜湊與資格條件，private helper 僅接收該次已讀完整 native rows。沒有跨請求快取、權限期限或 session 變更。

同交易、原生 runtime 角色、改前／改後交替 3 組，逐組比對完整有序 JSON 相等。以下單位 ms，target 數字為單次查詢，authorize 和 token 保留各自重新讀取。

|查詢|前|後|
|---|---|---|
|OrgMaster 身分|1188 / 1003 / 995|335 / 355 / 328|
|Platform 可見清單|1829 / 1814 / 1674|1078 / 966 / 948|
|AI-PDM session authority|420 / 454 / 398|257 / 233 / 226|
|AI-PDM target|386 / 452 / 369|257 / 220 / 206|
|JF-FMS target|173 / 192 / 151|121 / 106 / 103|
|油脂 target|159 / 171 / 145|94 / 93 / 91|

沿 scripts/test-dev057-login-performance.ts 同前端、同合成帳號、同原生 Platform broker，冷／暖各一次，暖組先做 8 次 me 再重新走 SSO。從發起到實際操作確認，冷 15561→9364 ms，暖 14031→9103 ms。改後 callback 1202／1071 ms、me 942／1054 ms、users 5465／5307 ms。全部 510 筆去掉 observedAt 後逐欄摘要一致，未登入 401。兩次測試啟動時 broker 均有 auth_server_not_configured 診斷，四次受測流程均成功。參見本機 output/dev057-login-performance/benchmark 下 before-base113 與 after-new113 的 result.json。單輪受機器負載影響，不能把全程差值全歸給 113，亦不代表首次 Google 或正式全程。後續優先分析完整清單。

發布沿 DEV-040 --dev057-login-performance-append，原 107 筆逐筆不變，僅加 113 到第 108 筆，既有 108 筆允許校驗重播。保持工具映像輪替與受保護來源檢查。首輪測試誤將原 107 當截斷，已補明確 predecessor 重建及拒絕 106，migration_only 不允許僅靠舊 hash 選取。隔離 PG 五項通過，另在恢復庫比對 canonical 4 組含拒絕與兩種管理投影。已釋放本次資料庫與連接埠。待合併與另行正式發布後，以同一入口與帳號類型配對每站可操作時間，區分重走 Google 和既有工作階段，保留成功率、樣本數及尾端延遲。

## 1213 第二輪完整清單與登入

沿 PR #352 的 f6432ed，維持 113 原始位元組，新增 114。對同一組 510 筆合成資料，原查詢逐一為 501 個身分展開相同的 505 人工作區，並重複展開生命週期事件、治理身分任用及同一人的管理員帳號。114 在查詢內共用員工與待處理事件，依同一版本序號配對身分及任用，依 Principal 彙整原生帳號後回接原授權。保留原始資料列、security_barrier、任用期限、關聯、撤權與 catalog 判定。登入與清單用 092 的版本選擇器，不跨請求保存任何權限資料。

合成 PG 沿 12/12 備份復原、套用 111–113、ANALYZE。114 前後同交易比對 19 組，含全部與各分頁的 systems、完整 users、帳號、映射、兩種管理任命、登入與 Portal／App 結果，全部相同。全清單 SQL 4184→2092 ms。另以原生 PG 測試 113／114 前後相同、缺少授權時拒絕、private helper ACL 等 5 項通過。元件測試初次重建已存在的 092 函式失敗，移除重複建立後，既有 111／112 及 114 管理帳號與版本區塊通過身分歧義、撤權、到期、尚未生效與相依物件缺失等測試。完整映射及帳號區塊另由原生 PG 與恢復庫驗證。

同前端與同一個 Platform 合成 broker，使用 scripts/test-dev057-login-performance.ts，兩回合各冷／暖，暖組先做 8 次 me，再進行 SSO。取 interactionConfirmedMs，包含實際操作確認，單位 ms。510 筆逐欄比對排除 observedAt，四組摘要一致。匿名檢查 401，未縮減清單。沿用 broker 的啟動診斷，受測登入全數通過。

|回合|113 操作|114 操作|113 清單 HTTP|114 清單 HTTP|
|---|---:|---:|---:|---:|
|1 冷|9568|5292|5348|2479|
|1 暖|9354|4947|5654|2669|
|2 冷|8862|5140|5049|2495|
|2 暖|8755|4828|5059|2583|

本機收據 output/dev057-login-performance/benchmark/{before-reuse114,after-first114}/result.json。基底與前端一致，後組資料庫另套 114。完整互動中位數 9.11→5.04 秒，清單仍占約 2.5 秒。樣本限這組既有 Platform 工作階段與合成身分，無法推估 Google 首登、正式 p95 或其他站的全程。正式環境仍需各站分組後測。

本節取代上一節的單筆發布計數。沿原受控登入 append，原 107 筆封存不動，新 108／109 分別是 113／114。runner 允許完整原前綴 107、驗證後接續 108 或重播 109，未授權變更或 checksum 漂移仍拒絕。本輪僅開發驗證。
