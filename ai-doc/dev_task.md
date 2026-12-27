# OrgMaster 開發任務

<a id="acceptance-dev-075"></a>

- **[DEV-075　通用身分、任用與撤權](specs/DEV-075-identity-acceptance.md#autonomy-p0)**　一般登入與專站分離，驗現行角色改權前全域登出。 · [Git 歷史索引](https://github.com/jedchang0308-jenfu/OrgMaster/blob/188d55af5c487d9a7e905b404ca06f4dcee50612/ai-doc/dev_task.md)

- **DEV-057 / Platform DEV-023 P1-1**　[本人登入資格](specs/DEV-057-identity-and-grant-contract-boundary.md#login-eligibility) 候選 143。PG 18.4 合成輸入的登入與拒絕 22/22、外部資格隔離回歸 11/11、DEV-074 39+3 通過。Platform 統籌候選整合，未正式發布。

- **2026-12-21 · DEV-070 / Platform DEV-022**　[平台超管全系統全部權限](specs/DEV-070-platform-super-admin-authority-contract.md)。候選 138、139、140 號沿 137 基線前向追加。跨站隔離驗收由 Platform 主控，未發布。

- **2026-12-16 · DEV-057**　[ERP 於登入版之後接入](specs/DEV-057-identity-and-grant-contract-boundary.md#erp-after-login-1214) 依賴 master 8f8db471 的 118 筆基線（含 DEV-074 122、123）。隔離 PG17.10 通過 13/13。隔離候選追加 124 → 094 → 095 → 125 → 126，正式未執行。

- [DEV-074 跨系統 AI 原生接線](specs/DEV-074-platform-ai-connections.md)：正式候選接線與隔離驗證中；JENFU/DEV-023，跨系統窗口前暫停 merge／正式寫入。

- **2026-12-14 · P0**　[DEV-057 現行資料、登入與超管清單](specs/DEV-057-governance-read-performance.md#current-data-and-login)。[121 雙站完整操作與補驗](specs/DEV-057-governance-read-performance.md#dev057-121-final) 180／180 成功，144 筆計時、36 筆暖機，身分與兩份名單逐筆符合 [120](specs/DEV-057-governance-read-performance.md#dev057-120-compat)。38 項中十倍歷史 3 項、五倍人數 4 項成長率超標，`OVER_LIMIT` 退出 1。五倍組經 Platform／直接搜尋 p95 為 1407／1274 ms，AI-PDM 切頁與篩選 p50 為 472／460 ms。[資格欄簡化](specs/DEV-057-governance-read-performance.md#dev057-121-ui)合成元件 2,550 人中位數 853.0 → 785.5 ms，元件 27 項通過。新建置原驗收 32／38，五倍人數 6 項超標。[七站容量與證據](specs/DEV-057-governance-read-performance.md#dev057-seven-capacity)正式讀回 1 個接流量修訂、1 實例上限、池 6。候選補正式池防護，隔離 PG18 尖峰 6、關閉後 0，七站來源綁定與多人獨立驗證待主控核對。僅 Platform 超管的原生新增命令另行補驗通過，保留[先前逾時及配對](specs/DEV-057-governance-read-performance.md#dev057-121-inputs)。保留 [117 首次完整量測](specs/DEV-057-governance-read-performance.md#dev057-journeys)與併發 10／10、116 三方 14 項及 115 六小時 663 輪操作失敗 0、收尾退出 1 的原紀錄。v2 預設關閉，#353、#355 已合併，未發布。[六站首站准入](specs/DEV-057-governance-read-performance.md#dev057-first-owner-proof)分開核對現役、建置與驗證主線，待正式來源及收據重新綁定。

- **2026-12-13 / DEV-057 [第二輪完整清單與登入](specs/DEV-057-governance-read-performance.md#1213-第二輪完整清單與登入)**：PR #352 追加 114，保留 113。510 筆清單從 SSO 至操作確認中位 9.11 → 5.04 秒，兩輪冷暖各一筆，內容一致。發布前綴 107 → 109。待正式發布與各站後測。
- **2026-12-12 / DEV-057 登入與完整清單後續改善已正式發布**：[PR #350](https://github.com/jedchang0308-jenfu/OrgMaster/pull/350)來源`1f2f322`／workflow`48925771697` RELEASED，現役`orgmaster-prod-f038356ad5ba`／100%，帳本107筆、本次111／112共2筆且原105逐筆不變。同資料510筆逐欄相等，最終隔離冷／暖可操作27.029／36.133→10.914／14.636秒（先前after19.193／21.186亦保留變異），OrgMaster資格分支同交易約減36.9%。正式canonical SSO／me／資料讀取與登出拒絕PASS；新revision正式全清單時間與筆數尚無樣本，不以煙測代替。詳[原DEV正式讀回及界限](specs/DEV-057-governance-read-performance.md#1212-登入效能正式發布與後測界限)。

- **2026-12-12 / DEV-057、DEV-070、DEV-020 前版讀取改善已正式發布並補自然讀回**。[PR #346](https://github.com/jedchang0308-jenfu/OrgMaster/pull/346) 來源`973d6a3`／workflow`48794141373` RELEASED，當次現役`orgmaster-prod-674c47b1289a`／100%，帳本105筆、本次096–110共15筆。隔離兩入口508人、併發8/8、雙窗及刷新整鏈通過；正式原超管兩入口AI-PDM均7筆、workspace摘要45/45 HTTP200。原owner只讀工具[PR #348](https://github.com/jedchang0308-jenfu/OrgMaster/pull/348)及正常tool rotation後，正式持久讀回發布後96筆periodic completed/applied、目前open/過期lease0；至12/12 01:12:51原42501再現0。三筆相依維護503、正式跨窗修改及一般API重型SQL次數的界限沿[同一交接](specs/DEV-057-governance-read-performance.md#1212-正式自然刷新持久終態讀回)，未為紀錄重跑runtime發布。

- **2026-12-10 / DEV-057 正式封裝續接**：PDM #664 已正式 RELEASED、OrgMaster #336 已合併；正式 baseline 仍為完整 86 筆（088），090 原 87→88 gate 在寫入前拒絕。修正既有封裝以精確 86→88（089＋090）或 87→88 續接，保留歷史 hash／順序、ledger 及按計畫綁定的 applied 上限。未改帳號／UUID／角色或業務 SQL；正式 090 尚未執行。

- **2026-12-08 / DEV-057 與 AI-PDM DEV-121 共用有效資格**：統一中央員工 mapping／accounts／grants evaluator；治理目錄與 PDM 登入共用 V6，PDM-only 停用沿單一 owner 投影。保留原 Principal、UUID、角色與資料；關係異動沿 PDM revoke-before-publish。來源含受控 OrgMaster 090（完整87→88）及前置 PDM 113，沿[現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md#unified-pdm-qualification)。隔離原生驗證與來源封裝進行中，未正式發布，未宣稱 Han 本人登入。

- **2026-12-07 / DEV-057 中央有效員工登入修復**：088 共用 authoritative relationship 供治理分類及 ProJED Main／Quick／Calendar 登入；中央有效者自動套用，不再逐人確認。保留 082 Han 關係、immutable owner／provider pair、原 UUID／membership／角色與資料。來源變動同交易撤權，失敗整筆回復，已知下一生效／到期時間限制 Session。完整 85→86 遷移與工具封裝沿正常受控入口，無手動正式資料改寫。契約見[中央員工關係](specs/DEV-057-identity-and-grant-contract-boundary.md#central-employee-classification)。三人原 UUID、五個可見看板角色的 Main／Quick 真 Session／RLS／重登入與完整性等 32 項 task-owned PostgreSQL 通過；Google／SSO 證明為合成，不是本人正式登入。交付 [OrgMaster #316](https://github.com/jedchang0308-jenfu/OrgMaster/pull/316) 與 [ProJED #93](https://github.com/jedchang0308-jenfu/ProJED/pull/93)，精確 head CI 及證據見主專案 `output/central-employee-login-20261207/`；新版本尚未正式發布。保留本機 full QC 工具測試75項通過後於暫存 Git fixture 清理的 Windows EPERM，未宣稱本機整輪 PASS；遠端同版 required QC 成功，效期邊界修正後再驗最新來源。保留 future-boundary 首敗後，普通／remembered Session 皆受下一已發布關係生效時間限制。

<a id="governance-read-performance"></a>

## DEV-020／DEV-057　工作區同步、治理清單與身分刷新

- 2026-12-11　[開發切片與原始案例](specs/DEV-057-governance-read-performance.md)已交接。優先修 [DEV-057 超管治理清單 503](specs/DEV-057-governance-read-performance.md#governance-503)，與 [DEV-070 ProJED 管理員查詢逾時](specs/DEV-070-platform-super-admin-authority-contract.md#projed-admin-timeout) 並行。工作區摘要、背景刷新與一般請求減負可獨立交付。僅普通 PDM 改權切換相依 JENFU/DEV-015、AIPDM/DEV-121。各切片實作與正式成效分別記錄。

- 2026-12-09 / Platform DEV-021 入口退場：無參數 `dev:local` 統一原生 solo，BAT 明示模式；移除 `local-sandbox-client.mjs` 及工程入口對相鄰 Platform 的隱性回退。新增本工作樹／模式／精確程序指紋的正常停止與狀態通道、同時啟動互斥及登入模式就緒檢查；舊 sandbox HTTP 200 不再視為 solo 就緒。沿既有共用資料，無 schema／業務資料變更。12 項入口／控制／模式回歸、20 項 Windows 程序與工程啟動回歸通過；首次受限沙盒的 CIM／socket 失敗保留，改於原生允許環境通過，不宣稱原失敗為產品通過。1011 在 1000／1001 關閉時正常登入、116 職掌／34 大項／6 部門讀取、重整一致、登出及舊會話 401 均通過；同模式狀態／停止／重啟通過。中央結果沿 Platform DEV-021 統整。

- 2026-12-07 DEV-021：新增 `npm run dev:local solo`／`joint` 直達既有 local:host；無模式沿舊入口。模式與私有設定分開驗證，不啟動 DB／runtime、不發布。

- **2026-12-06 / DEV-057 #313 發布必要安全修補**：#313 已合併為 `784ef73`，首次正常發布 `ORGMASTER-REL-20261206153529273-784EF73` 在 build 的 `ARTIFACT_POLICY_FAILED` 啟用前中止；terminal 為 `PRE_ACTIVATION_ABORTED`／DB `NOT_APPLIED`，未建立 candidate 或切流，原 `orgmaster-prod-84fc04c00ee6` 保留。provider 掃描定位既有 Firebase 傳遞依賴 websocket-driver 0.8.2 的 CVE-2026-144302／144303，依[上游公告一](https://github.com/advisories/GHSA-pgmr-8h6h-x8vv)／[公告二](https://github.com/advisories/GHSA-mxfr-rg9v-vp3c)及 npm registry SHA-512，只將既有 override／lock 固定到 0.8.3；依賴、Node 範圍及授權條款未改。未調整安全門檻、員工判定、帳號／UUID、App 授權、schema 或資料。原中止與掃描證據保存於本次發布證據，後續正常 CI、映像掃描與正式驗證仍須通過。
  - 此安全修補 RD 自查：精確 lock `npm ci`、154 項員工分類／整合／Auth／SSO 回歸、型別與前後端 build 通過；`npm audit --omit=dev` 高／重大風險均為 0（11 項 moderate 留原門檻）。既有 SQL／資料不變條件證據沿用，不把本機稽核代替正式映像掃描或正式畫面驗收。

- **2026-12-06 / DEV-057 中央員工分類一致性**：`users/v1` 與獨立 `projed-users/v1` 在既有管理員驗證後，共用唯讀的中央關係投影；沿現有有效 Principal mapping 與已確認 ProJED Employee contract，保留 Han 的 personal Principal。回傳 additive `employeeRelationship`，列表、明細及篩選統一採用，ProJED 連結／登入資格分開顯示。未知或衝突不推定非員工；切回其他分頁會淘汰尚未完成的 ProJED 回應。不新增 migration、改寫 Principal／UUID、擴張 App 授權或變更業務資料。規格與驗證沿[原 DEV-057 員工關係](specs/DEV-057-identity-and-grant-contract-boundary.md#central-employee-classification)。
  - 交付 [PR #313](https://github.com/jedchang0308-jenfu/OrgMaster/pull/313)。最後補強：Google subject 由中央既有 admission 契約依精確 Principal 取得；即使目錄沒有 ProJED metadata，也能保留 Han 已確認的員工分類。此版 56 項受影響 owner／HTTP／元件回歸與 18 項真實 PG 通過，其餘未受影響證據沿用下列結果；required CI 以 PR exact head 為準。
  - 保留 CI 47665113352 的原始失敗：a09d5a8 應用測試 2084 通過、1 個 GovernanceCenter 整合 oracle 仍期待設定文案「有效」。同步為「設定狀態啟用」，並確認僅有 draft 綁定設定時中央身分仍為待確認；保留原保護綁定／停用命令驗證，將該整合呼叫端納入既有 focused 入口後 76 項通過，未放寬 required gate。
  - RD 自查：應用 Vitest 2085 通過、11 既有條件式跳過，local sandbox Node 契約 69 通過；18 項 task-owned 真實 PostgreSQL（含 runtime ACL、草稿／未生效／到期／停用／衝突與原帳號／內容逐列一致性），1440／390px 無頭 Edge 切頁／重載及連結操作、型別／build／DB boundary 通過。首輪 7 項本機 HTTP 受沙箱 EACCES 阻塞、1 項舊篩選選項 oracle 未包含「待確認」；已修正執行前提與 oracle 後通過，未把首輪記成 PASS。資料為合成 fixture，未發布、未修改正式帳號或資料，並非獨立 QC／正式本人驗收。證據保存於主專案 `output/employee-classification-20261206/`；沿用原隔離工作樹 `C:/VIBE CODING/ProJED/ProJED/outputs/han-employee-link/orgmaster`，保留供 PR 審查／修正，交付後依安全收尾條件處理。

- **2026-12-04 / DEV-057 ProJED 員工關係修復**：082 additive owner contract、verified Directory 管理命令、原使用者明細入口與跨 owner 隔離驗證已實作；保留 personal Principal、原 UUID／成員角色／業務資料，不以 Email 重新建帳。契約及驗證入口見[員工關係修訂](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-employee-link)。2026-12-04 依使用者正式發布授權，補入 78→79 exact append 封裝；正常 CLI／planner／runner／tool image closure 與原模式相容性已驗證。正式執行與個案驗收結果待本次收據回填。
  - #307 已合併；正式 `ORGMASTER-REL-20261204061634250-52FD89E` terminal PASS／RELEASED，082 applied 1、replayed 78、ledger 79。個案連結前，整合使用者清單在既有 FMS admission／authority 查詢發生 statement timeout（HTTP 503），尚未送出連結命令。本輪讓 ProJED 分頁可獨立使用既有 verified 管理讀取端點；其他子系統仍標示未知，不推定資格，不改 writer／CAS／DB。30 項介面回歸與型別檢查通過；正式個案驗證仍待完成，han 本人登入依使用者選擇稍後驗收。
  - #308 已合併但兩次正常候選發布均在 SSO callback 的 20 秒 smoke 期限前失敗，已封存 `PRE_ACTIVATION_ABORTED`，正式流量未切換。根因修復：Directory 單筆 refresh 在既有全域鎖內進行全公司 PDM／FMS impact 計算，資料庫反覆 30 秒逾時；改以 owner immutable Directory key 解析員工、原生 Principal、全部別名及未來／遞迴委派收受者，沿既有 SQL scope 參數，在各交易鎖內固定 before／after 範圍。無法證明範圍仍完整檢查，其他 writer 保持原路徑；不停用 publication、撤權、CAS 或 audit。60 項 focused 回歸、既有真實 PG publication／Directory 撤權與委派範圍案例、型別／build／DB boundary 通過。正式只讀預檢的兩筆 metadata 查詢約 0.1–0.2 秒，PDM impact 約 0.01–1 秒；這不是已部署或本人登入驗收。
  - 本機 RD 自查：npm ci、82 項 owner／介面／登入回歸（含遺失回應重送後依現行關係回饋）、最新 073–081 owner 前綴加 082 的 15 項跨系統 PG、1440px／390px 實際元件互動、build 與 DB boundary 均通過；consumer 601 項與 server build 通過。原始失敗與環境／fixture 修正紀錄保留於本任務本機 logs；不是正式使用者或獨立 QC 驗收。

<a id="dev-073-organization-scenario-drafts"></a>

## DEV-073：組織草稿與管理辦法聯合試排

- **狀態**　2026-12-02 已完成本機開發，1010 草稿試排與比較走讀通過。交付範圍為本機測試環境。
- **交付**　現行版可直接維護。建立具名草稿後可一起試排組織分工、辦法正文與職掌連結。既有辦法可標示或取消擬停用，在比較清單查看剩餘引用並定位到關係圖。
- **驗證**　[DEV-073 開發規格與驗收紀錄](specs/DEV-073-organization-scenario-drafts.md)記錄 1A、2B、3A、4B、5A 的操作、隔離測試與本機 1010 驗證範圍。

- **2026-12-01 Grease-Trap DEV-038 owner 已發布**：076 正式 ledger73／applied1／replayed72、跨DB拒絕雙PASS；normal full workflow 46494989215 已 RELEASED，source `8a35e55`／image `b3385472`／revision `orgmaster-prod-50789d4af12d` 100%無tag。canonical SSO、重載、DB read及未登入／撤銷拒絕均PASS，原DB revisions全退役；未授予實際人員資格。metadata-only IAM reader與holding CPU／零流量Ready provider修正留原task紀錄；此後續ops-only來源不改已發布app或076。詳 [DEV-057 接入段落](specs/DEV-057-identity-and-grant-contract-boundary.md#grease-trap-dev038)。

<a id="dev-072-local-orgmaster-test-data"></a>

## DEV-072：OrgMaster 專用 1010 正式來源衍生測試資料

- **目標**　建立獨立 OrgMaster 1010 profile，以唯讀正式環境 V7 匯出的組織結構取代該專用副本的合成業務資料，並加入 DEV-071 六部門職掌與管理辦法示例。原四系統共用 shared-daily profile 保留不動。
- **狀態**　已完成 DEV-072 本機實作與 API 驗收。1010 的即時程式來源應以啟動程序與回讀為準，2026-11-27 的 profile 漂移及查證見開發規格。
- **來源／範圍**　OrgMaster backup SHA-256 `5273c89214f77ae0d410812fc68778e246360f3ed87aa0510e8f45ac8697a078`；6 部門、14 位來源員工、30 職位、42 任用，另有 16 位無部門／職位／任用且明確標示為本機權限測試 fixture 的員工列；33 職掌大項、116 細項、0 職掌職位指派；4 份示例辦法與 1 份明確標示、未連結的來源測試文件。原 shared-daily 資料保留未改，正式 backup 認證與 Secret 未匯入。
- **契約／入口**　[DEV-072 規格與驗收](specs/DEV-072-local-production-derived-orgmaster-test-data.md) · [受限匯入器](../scripts/dev072-test-data-import.mjs)。

- 2026-11-25 Platform DEV-015 consumer source candidate：[SSO 拒絕／取消返回及原目的頁恢復](specs/DEV-013-orgmaster-sso-consumer.md#dev015-sso-error-return)。新增[DEV070 FMS 行政投影073 forward](specs/DEV-070-platform-super-admin-authority-contract.md#fms-行政投影-current-function-forward2026-11-25platform-dev-015-candidate)，修正常app-admin已ack卻因050 rename後舊OID而無Portal入口；24真PG＋71focused通過，current71（merge master 的DEV057073/074後）與歷史68／FMS69 generation分開；原620 native073 receipt保留。原登入／首敗證據保留，候選整鏈與CI待主控記錄，未正式發布。
- 同日來源同步：以 merge `c78adb4` 納入 `origin/master@de4009cb`，保留原候選／失敗紀錄；受影響 SSO HTTP＋AuthApi 補驗 71/71 與型別 PASS，未變的 AuthGate 13 項沿用，詳上列契約。無 rebase／force push／provider／發布。

<a id="dev-071-duty-chapter-mind-map"></a>

## DEV-071：部門職掌與管理辦法心智圖

- **2026-11-30 職位配置整併（1010）**　細部職掌右鍵或明細可在授權草稿中配置四類責任。現行版顯示承接職位，可由同一項職掌接續建立草稿；盤點職掌、規劃狀態與舊配置連結皆可回到關係圖。隔離草稿驗證涵蓋未分組職掌、全螢幕、復原與儲存重開。相關測試 414 項及無頭 Edge 畫布 40 組通過。

- **2026-11-30 飛輪關係右鍵選單（1010）**　選取關係時維持單行短標籤。草稿中的線和標籤共用「編輯交付說明、重設曲線、刪除關係」選單。41 項相關元件測試及 6 組隔離草稿操作通過，涵蓋右鍵操作、復原與儲存重開。證據見 `output/dev071/flywheel-context-menu/result.json`。
- **2026-11-30 飛輪文字貼線（1010）**　拖文字會拉動曲線，調整線形時文字跟隨同一條線的中點。舊版已分離的文字會貼回原手動曲線。63 項相關測試通過，隔離草稿以無頭 Edge 核對雙向拖曳、復原、重做和儲存重開的位置。驗證結果見 `output/dev071/attached-flywheel/result.json`。
- **2026-11-30 飛輪短標籤（1010）**　依使用者方案改為預設一行短標籤、點選一次展開一條完整說明，點其他位置／Escape 收起；篩選新增「飛輪文字」，關閉保留原色線條／箭頭及選取編輯入口，URL／重開保留顯示選擇。部門內循環同樣以短標籤展開步驟，完整交付原文及手動幾何未縮寫寫回。修正長說明捲動帶動畫布，以及相同幾何的自動儲存回讀中斷拖曳；真正幾何／版本／資格改變仍取消。RD 相關領域、路由及元件 63 項通過（受影響項目重驗、其餘有效證據沿用），型別及前端 build 通過；6 組隔離無頭 Edge 操作核對三色九條有向關係、兩部門循環、文字開關、編輯、拖曳／復原／重做、曲線控制點／端點與保存重開，證據 `output/dev071/flywheel-labels/result.json` 及同目錄畫面。保留首個拖曳失敗與後續修正證據；1010 已提供新功能，正式版未發布、未改 1010／正式業務資料。
- **2026-11-30 工具列遮擋修正（1010）**　依使用者 1246px 截圖，將篩選收合從固定 1080px 改為實測篩選、分頁及右側動作所需寬度；「清除」獨立固定在工具列、動作文字不換行，空間不足時將篩選放入可換行浮層。保留 36px 單列、關係圖入口及桌面草稿編輯，窄版沿既有唯讀規則。25 項元件測試、型別及前端 build 通過；隔離無頭 Edge 核對草稿 1246／1440／1920px 與現行版 320／390／768／1024／1246／1440／1920px，確認清除可點、桌面草稿入口不遮擋、篩選浮層可用及工具列皆 36px。證據 `output/dev071/toolbar-layout/result.json` 與同目錄畫面；1010 唯讀回查已提供新排版。正式版未發布、未改業務資料。
- **2026-11-30 縮放手感再調整（1010）**　使用者認為 1% 過細，要求改為當時的 300%；本項取代下列 1% 設定。按鈕及 Ctrl/Cmd +/- 每次 3 個百分點，Ctrl/Cmd 滾輪幅度同步乘 3（每 120 CSS pixel 為 3 個百分點、每事件上限 9 個百分點），保留小幅輸入、游標定點、原倍率範圍及顯示精度。17 項縮放／viewport 測試、7 組隔離無頭 Edge 定向操作、型別及前端 build 通過，證據 `output/dev071/canvas-300-percent/result.json`；1010 唯讀回查已提供 0.03 設定。未變的其他畫布驗收沿用下列證據；正式版未發布、未改業務資料。
- **2026-11-30 縮放細調（1010）**　依使用者確認「縮放級距更細、控制更精準」，按鈕及 Ctrl/Cmd +/- 統一為 1 個百分點，Ctrl/Cmd 滾輪依輸入幅度細調、每事件上限 3 個百分點並正規化 pixel/line/page 單位。倍率精度 0.0001，標示最多兩位百分比小數；維持游標定點、5%～400% 範圍及 36px 工具列。RD 自查：42 項相關單元／元件測試、30 組隔離無頭 Edge 畫布操作、型別與前後端 build 通過；證據沿 `output/dev071/canvas/result.json` 及 `fine-zoom-100-11-percent.png`。既有 1010 程序唯讀回查提供新級距；本次未更新正式版、未改業務資料。
- **2026-11-30 發布授權與本次整合**　使用者要求將畫布編輯、拖曳、管理辦法篩選與標記開關提交並合併至本機主分支及正式發布。沿既有 PR 與正式發布入口執行，發布結果以工作流及 provider 回讀為準。本次包含草稿入口、名稱／說明編輯、插入落點、公司中心穩定、實際換行高度與局部更新。155 節點的隔離 Edge 重測，24 字元輸入的程式執行時間中位數約 189→10ms，48 落點預覽約 331→37ms。既有 29 項畫布操作驗收通過，保留原始證據範圍。

- **2026-11-26 畫布重構（本機完成）**　依使用者要求重用 ProJED `edd88b1` 心智圖程式：七份座標／縮放／平移／rAF／鍵盤／選取／框選核心直接移植或必要適配，另適配子樹剪貼、導航、實字高排版與關聯線互動。已整合單擊與獨立收合、游標定點縮放、中鍵／Space／工具平移、觸控、Ctrl／Shift 多選及框選、搜尋、快速輸入／F2、Tab／Enter、Alt 排序、批次拖曳、分支複製／剪下／Tab 文字貼上、原子刪除及原歷程復原保存。飛輪關聯可改文字、拖標籤／控制點／端點、改接、新增、刪除及重設；原有五色與有向 ID 保留。操作契約見 [§6.2.1](specs/DEV-071-duty-chapter-mind-map.md#621-2026-11-26-畫布互動重構)，來源雜湊與重用邊界見 `src/components/mindMap/README.md`。
- **畫布重構證據**　`output/dev071/canvas/result.json` 的 27 組隔離無頭 Edge 情境在最終前端 `/assets/index-B9b_yf9L.js` 通過，頁面錯誤 0；4 次版本保存回覆均 200，保存以本次 PUT 回覆與精確讀回比對後重開，不以舊幾何存在作為成功。覆蓋 155 節點無重疊／全圖容納、多選與整批剪貼／復原、文字階層匯入、部門改側、關聯控制點與端點、取消、篩選與保存重開、窄版。剪貼情境使用瀏覽器 ClipboardEvent／DataTransfer，不改使用者系統剪貼簿。原辦法／AI 正常入口 12 組於本輪整合後通過，未變的閱讀／AI 路徑沿用有效證據。畫布元件 24、layout 18、關聯層 12 及初輪 clipboard／reducer 68（同一 focused command 合計 122）通過；補強既有職掌契約後，clipboard／reducer 77 項、scoped TypeScript 通過，原畫布核心 16 項重用。最終完整前後端 build、型別與 `git diff --check` 通過。均為 RD 本機自查，不宣稱正式環境／真實模型驗收。
- **畫布重構矯正與交付**　修正 CJK 換行重疊、新節點選取／展開被舊資料清除、點選與收合混用、不同節點選取跳鏡頭。統一檢查原 Duty 與部門契約，121 字細項原子拒絕，120 字細項及 500 字大項可往返文件保存。
- **2026-11-27 本機整合驗收**　36px 單列工具列保留關係圖、職掌配置與責任盤點。窄版篩選以浮層呈現，舊責任分布連結開啟責任盤點。用同一份前後端建置通過 153 項相關測試與 40 組隔離無頭 Edge 操作，包含 320px 窄版、職掌拖曳、復原與儲存重開。另通過 2 項 DEV-072 匯入規則測試。

- **分類／目標**　OrgMaster 產品交付點。在既有職掌工作台，以單張可篩選心智圖查閱部門職掌、管理辦法對應、成長飛輪及主管按需發起的 AI 盤點。
- **有效契約**　[開發規格](specs/DEV-071-duty-chapter-mind-map.md) 保存首版範圍、資料與權限、API、四個工作切片及 A01～A26。2026-11-26 使用者已選 A：沿用整份版本閱讀權限，部門選單只作畫面篩選；已同步定案 A05、A14，保留其餘 24 項文字、完整 26 項分母與六部門／33 大項／116 細項基準。
- **現況**　開發實作與隔離環境驗收完成，權限決策及 A17 畫面證據缺口均已解除。本機整合包含 `origin/master@061052f` 的既有基底；前輪遠端審查紀錄見 [PR #288](https://github.com/jedchang0308-jenfu/OrgMaster/pull/288)。本機整合與遠端 CI、正式發布分別記錄。
- **自查與 CI 證據**　`a6c5d00` 的 [Source QC](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/45657826197)及驗收補強後 `7c549b5` 的 [Source QC](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/45663081634)均成功，含 runtime／tool images、PG18 與來源 QC。本機整合套件 1741 PASS／9 skip、sandbox 64 PASS；兩項新增 opt-in PG 案例另以真實 v3 writer/fence 實跑 2/2，涵蓋發布前、department scope、撤權、偽造 admin grant、錯誤 epoch 及原 admin definition/hash 保留。UI 19 項包含具名採購跨版本、三種盤點結果、付款歸章及精確 60 秒逾時。最後的身分重驗 HTTP／API／Auth 66 項與投影資料 8 項、TypeScript 及前後端 build 通過；身分 repository、sandbox verifier 與模型仍使用隔離替身，來源與限制見 `output/dev071/identity-revalidation/rd-evidence.json`。
- **證據重用**　最後產品程式 `fdf8b15` 的 [完整 Source QC](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/45665322500)已成功。本次 A 定案只改規格、任務與驗收程式，未改產品執行碼；原生走讀再次核對前後端產物 hash 相符，既有型別、build、PG writer 與身分撤權證據仍適用。本輪新增元件篩選 1 項與工作區授權 2 項亦通過，不將定向執行時未選取的其他案例計為失敗或通過。
- **正常入口證據**　`output/dev071/browser/result.json` 與同目錄畫面記錄 12 組隔離 Edge 操作，包含功能導覽進入、UI 建草稿、6／33／116、四份示例辦法及五筆連結、共通／專項／其他細項的繼承差異、付款兩部門反查、規劃標記、完整模型輸入、無效引用、檢視還原、窄螢幕與唯讀零業務寫入。A17 再依次點選兩個原分支細項，確認選取與 AI 標記、兩端完整路徑及同一理由可讀，證據為 `a17EndpointChecks`、`a17-production-endpoint.png`、`a17-research-endpoint.png`。記錄前端檔案及 server bundle hash；屬 RD 合成資料自查。走讀先用正常 API 準備既有空工作區，不涵蓋併發 legacy 初始化。未用真實模型評估品質，未匯入正式資料或正式發布。
- **已修正的失敗**　保留首輪兩個反查失敗、bootstrap drift 與走讀失敗紀錄於工具輸出及 `output/dev071/`。已修正回應版本核對、ordinary business action 與 frozen 15 項 admin／前端 V1 分離、無變更保存造成的 revision 漂移、改名後 seed 重試、窄畫面清除篩選後的空白視野。盤點送出前及釋出前另重驗原身分，拒絕等待期間登出、停用或 session／epoch 改變；投影明列必要欄位，避免舊資料夾帶人員／職位。source seed checker 與最後正常入口 12 組均通過。
- **本輪驗收補強**　一般讀者可由財務切到研發再還原六部門，資料未改、無重新讀取與 AI 呼叫的元件案例通過。另以實際 `authorizeWorkspace` callback、已發布 global reader 任用與持久層替身驗證兩列：無盤點任用／僅 department scope 盤點任用者皆可讀 6／33／116、反查生產與研發兩部門，但 review 為 403、模型零呼叫；撤銷 global reader 後，圖形／反查／盤點皆在版本與辦法讀取前回 403。新增 2 項及其 TypeScript 檢查通過，非真 PostgreSQL 或正式身分驗證。
- **後續範圍**　本輪依已確認的「先用示例」完成開發與流程驗收。真實公司辦法核對及真實模型建議品質留待試用，不把隔離流程驗收宣稱為正式環境或真實模型驗收；正式發布尚未授權。PR 審查、合併與正式發布狀態分開記錄。
- **關聯契約**　DEV-020 組織版本、DEV-032 管理辦法、DEV-039 工作台、DEV-056／070 權限目錄與行政能力。ProJED 幾何與 Platform 章目為重用來源。首版不分配職位、人員或工作量。

### DEV-071 驗收逐項核對

本表記錄實際覆蓋，規格保留完整 26 項條件並依使用者 A 定案調整 A05、A14。證據入口為[原生走讀](../scripts/qc-dev071-browser.mjs)、[圖形元件](../src/components/DutyMindMap.test.tsx)、[排版](../src/dutyMapLayout.test.ts)、[資料與 seed](../src/dutyMap.test.ts)、[草稿](../src/dutyMapDraft.test.ts)、[API](../server/dutyMapApi.test.ts)、[模型服務](../server/dutyMapReviewService.test.ts)、[真實 HTTP](../server/dutyMapServer.test.ts)、[身分重驗 HTTP](../server/dutyMapIdentityRevalidation.test.ts)、[工作區授權整合](../server/dutyMapWorkspaceAuthorization.test.ts)、[反查面板](../src/components/managementMethods/ManagementMethodDutyDrawer.test.tsx)及[隔離 PG writer](../server/orgmasterBusinessPermission.postgres.test.ts)。下列通過結論限於所列合成資料、來源與測試層。

| 案例 | 已核對的結果 | 剩餘範圍 |
| --- | --- | --- |
| A01 | 原生功能導覽進入；6 部門、33 大項、116 不重複細項與 12 章。 | 無。 |
| A02 | UI 建同一規劃草稿、重開資料保留；現行版未改、零新增職位與人員指派；seed 重試與 CAS 拒絕均已測。 | 無。 |
| A03 | 原生明細標記、另一項留白、完整模型輸入及待確認理由可核對；總覽不添規劃標記。 | 真實模型品質另驗。 |
| A04 | 原生開公司閱讀版；未提供的新草稿不顯示；API 隱藏無權或停止閱讀文件。 | 無。 |
| A05 | 零職位的跨部門反查已走讀；API 移除連結後兩端同步。依使用者 A 定案，持 global reader 的一般讀者可反查生產與研發兩端，另有部門 scope 盤點任用也不縮減版本閱讀範圍。 | 無。 |
| A06 | 共通辦法反查只列一筆大項，專項只列一筆細項，路徑含部門。 | 無。 |
| A07 | 原生核對專項＋上層共通兩組；切至同大項另一細項只保留共通，持久連結仍為 5 筆。 | 無。 |
| A08 | 依第 22 題先以示例，三部門可沿發包、驗收、對帳付款查到原文或承接。 | 真實公司辦法未核對，留試用。 |
| A09 | 四份示例、五筆連結，零職位與人員指派；重開仍保留。 | 無。 |
| A10 | 零職位職掌可見；元件驗證多大項展開與隱藏章節不清除分支。 | 無。 |
| A11 | 原生第 04 章呈現四部門；排版測試覆蓋交集、無結果與清除。 | 無。 |
| A12 | 讀圖及篩選時模型呼叫為零；明確手動啟動才送出。 | 無。 |
| A13 | 財務篩選下仍送 6／33／116 與 12 章，跨部門引用可定位。 | 無。 |
| A14 | 普通主管盤點角色須登錄、全域任用及發布，PG 驗證撤權。實際 callback 另驗普通讀者／只有部門盤點任用者皆能讀整份版本但 review 拒絕、模型零呼叫；版本閱讀任用撤銷後三端點皆拒絕。元件可跨部門篩選及清除還原。HTTP 驗證等待期間登出、Principal 停用、epoch／session 改變均不回傳結果，缺少可信重驗函式則不呼叫模型。 | 無。 |
| A15 | API 具名採購在現行版與草稿分屬管理／生產，模型輸入與 metadata 各自綁定；UI 切版取消與晚回隔離。 | 無。 |
| A16 | 原生換讀者與重開無舊標記；API 比對文件及檔案不持久保存結果；無專用複製或截圖功能。 | 無。 |
| A17 | 原生及元件定位維修、技術文件兩端；正常畫布各點一次後，確認該端原分支可見／已選取／有標記，理由欄同時可讀兩端完整路徑及同一發現、理由。兩張聚焦截圖及文字可視區判定保存在原生證據。 | 無。 |
| A18 | 結果成功暫用全圖、關閉恢復篩選／展開；UI 精確 60 秒逾時與晚回保留原檢視。 | 無。 |
| A19 | 元件以同次結果逐一查待歸章、僅協作與無對應章，顯示交接對象及全公司判讀範圍，不改原關聯。 | 無。 |
| A20 | 付款第 11 章原關係與補第 04 章建議並列，待確認、無效引用及逾時均已測；原生核對無效模型為 502。 | 真實模型建議品質另驗。 |
| A21 | 原生藍／橘／綠 4／2／3 條有向關係，紫／青綠各一分支內循環。 | 無。 |
| A22 | 橘色往返方向與交付分開，排版測試確認標籤不重合，底層九筆交接保留。 | 無。 |
| A23 | 排版測試保留側別、順序、壓縮空間及還原；原生清除後公司節點仍可見。 | 無。 |
| A24 | 原生 320／390／768px 鍵盤操作、頁籤不截斷，元件預覽章名可讀，清除篩選後畫布可達。 | 無。 |
| A25 | 改名沿 ID 定位與重試、版本隔離、讀取失敗／無資料及原權限拒絕均已測；真實隔離檔案驗證有權封存草稿可讀／反查／盤點而不改狀態與內容，缺權 403、不存在 404。投影白名單測試排除舊資料內的額外人員／職位欄位。 | 無。 |
| A26 | 一般讀者及可編輯者的看圖狀態只改 context；原生觀察零職掌／歸章／飛輪業務寫入。 | 無。 |

## DEV-057：所有使用者與子系統資格清單（2026-11-25）

- **2026-11-30 已結案。** [OrgMaster / DEV-057 所有使用者清單逾時修正讀回](specs/DEV-057-user-directory-readback-task.md#結案紀錄)已核對正式 072～074 收據及管理畫面。全部、AI-PDM、ProJED 分別讀回 10、7、8 筆，均無來源錯誤。

- 本機候選補齊：正常 sandbox 登入後的新 API 接 verified request-scoped DB，無 scope 拒絕；組織文件唯讀不再誤擋 ProJED 帳號管理。34 項服務／Auth、12 項治理容器自查通過；獨立候選已走真登入、清單與畫面停用／恢復，僅三筆合成帳號，正式與既有1010未改。候選的登入與 OrgMaster runtime 保留供人類確認；確認結束後由本任務清理。

- 狀態：依人類確認改為「所有使用者」，分類全部／OrgMaster／AI-PDM／JF-FMS／ProJED，身分只分員工／非員工。同 Principal 合併、相同 Email 不誤合併；保留未首登 ProJED 帳號、外部協作資格、原停用／恢復及其他 App 角色管理入口，不讀私人內容、不改註冊或准入政策。已於 #283 正式發布；實際清單因 PDM 舊全域 view 逾時，072 改用既有最佳化 v5()，同資料等價與原 14 項隔離回歸通過；正式修正版待發布。
- 對應 ProJED/DEV-139 metadata contract 0052；OrgMaster 070 保持原 bytes，新增唯讀 071、072、073、074，正常來源發布維持 exact 65／66／67／68／69→70 append 與既有 required CI。驗證及操作邊界見[本切片契約](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-user-directory)。
- RD 自查：應用與 API focused 51 PASS、隔離跨 owner PostgreSQL 9 組 PASS（含有效非 admin 拒絕）、桌面與390px真元件／合成API操作 PASS、型別與前後端 build PASS。來源 CI 結果另依 PR；不將本機證據計為正式使用者驗收。
- 統一清單追加自查：應用／HTTP／Auth／治理容器 85 項已通過（最後導覽相容修正重驗22項，其餘輸入不變沿用）、實際兩方 SQL 的隔離 PostgreSQL 13 組 PASS，涵蓋非 admin／錯誤 epoch／sibling 拒絕、同 Principal 合併與重複 Email 不合併、缺 ProJED reader 時其餘清單可讀；原 CAS／撤權／回復保護仍通過。原生本機正常登入、四系統資格讀取、分頁／非員工篩選、畫面停用／恢復與 server readback、外部審核及390px手機唯讀通過。型別、前後端 build、DB boundary 通過；發布接線最後86項 PASS，沿用未受影響的28項工具輪替結果。僅本機合成資料；正式未發布。
- 首輪完整 CI `45542388010`：映像建置與PG18契約通過；532項來源契約中530通過、1既有skip、1失敗，唯一失敗是 routine-release fixture 仍預期65→66的一筆追加。已改為65→67兩筆追加，針對性2項通過；沿原PR接續 required CI，未略過關卡或重做本機登入／資料庫驗證。
- 後續 `45543044537` 的來源契約已過，DEV-070本機ledger測試另有兩處舊suffix漏列071，已同步完整已核准migration清單，不放寬unknown ledger拒絕。本機完整來源531 PASS／1既有skip、DEV-070 49 PASS、工具輪替通過；工具封裝首次因共用pg版本未吻合鎖檔而失敗，在本工作樹工具專用目錄安裝原鎖檔14項依賴後通過。其餘獨立檢查接續執行：應用1603 PASS／7既有skip／1預設5秒逾時，逾時檔以單worker、30秒上限原樣重驗6 PASS；sandbox 64 PASS、abort／DB boundary／型別／前後端build通過。合成seed已清除，候選runtime與隔離資料庫續留供人類確認；本機結果不冒充required CI或正式驗收。

<a id="pdm-session-revocation"></a>

## DEV-057：PDM 有效權限異動先撤銷再發布

- 狀態：`正式發布完成／三方驗收完成`（2026-11-15）。
- 主控：Jenfu-Platform 專案 session（`JENFU/DEV-015#pdm-session-revocation`）。
- 候選分支 `codex/orgmaster-pdm-session-revocation`，基底已同步 `9c78a13`；工作樹 `C:/Users/user/.codex/visualizations/2026/11/14/01a1d9a5-b432-78f1-a3c8-1acb1acef017/OrgMaster-pdm-revocation`。
- 登入前置 `056_dev057_ai_pdm_session_authority.sql` 提供 `orgmaster_contract.read_ai_pdm_session_authority_v1(text,text)`。從同一交易快照回傳 `contract_version`（`orgmaster.ai-pdm-session-authority.v1`）、`source_version`（OrgMaster 持久批次世代十進位字串）、`evaluated_at`、`next_boundary`、`accounts` 及 `grants`（沿 V6 SQL 欄名與形狀）。即使沒有授權列也會回傳版本與時間邊界。每個陣列保留現有超限偵測（帳號上限哨兵 3，授權上限哨兵 33）。隔離入口 `node scripts/qc-dev057-pdm-session-authority-postgres.mjs` 已通過 V6 等價、目前／空授權、預定生效、委派來源提前到期與執行角色隔離。
- 發布候選 `057_dev057_pdm_session_publication.sql` 提供 `orgmaster_contract.read_ai_pdm_session_publication_v1(uuid,text)`。PDM 以 operation ID 與十進位 publication version 讀回精確提交證據，即使 OrgMaster 已有後續批次。OrgMaster 以 `ORGMASTER_PDM_SESSION_REVOCATION_ENABLED=true` 接通相同 v1 wire，預設關閉；隔離環境沿受驗證的 localhost Platform 身分。正常候選涵蓋治理發布／active 切換、PDM legacy privileged、DEV-070 行政任用與現行工作區維護。既有 Scheduler 入口負責到期取消及發布回執補送。
- `node scripts/qc-dev057-pdm-session-publication-postgres.mjs` 在隔離 PostgreSQL 測到無回執不發布、重疊防護、重送同事件、原子發布證明、終態補送與無差異不派送。同腳本走正常 DEV-070 行政命令 HTTP 與 PostgreSQL 寫入，驗證無 PDM 回執不會提交行政收據，以及回執後同命令重送只保留一份收據。傳輸使用模擬 PDM 回執。隔離 PostgreSQL 另以實際 worker repository 驗證 Directory 停用先保留 active，收到回執後同交易改成 conflict、發布新世代，重送不再改版。三方正常登入和改權驗收結果與正式回讀分層記於下列驗收證據。
- Owner 維護沿 `dev049-production-admission-runner.mjs` 的封存操作及既有 migration Job。停用 managed admission 與單 Principal quarantine 都由 Job 保存意圖，現有 lifecycle Scheduler 以原服務身分派送 prepare 並保存回執，重跑同一封存命令才提交；Scheduler 補送終態。隔離重跑 `node scripts/qc-dev057-pdm-session-publication-postgres.mjs`，已證明兩支 owner 命令缺回執不提交、重送只套用一次、新舊入口切換及終態補送。原生歷史治理、工作區、受管身分與 DEV-070 路徑盤點見契約。
- 發布控制預設為 `false`／revision `0`。既有 `npm run deploy:production -- --dev070-administration-append` 以來源綁定的 runner rotation 帶入關閉狀態。單一 owner 入口 `npm run pdm-publication:production` 支援 `enable`、`disable`、`--check`，沿同源 migration Job、三方 release 與既有 Scheduler 讀回，並以 DB CAS 保護切換和終態排空。完整參數、主控證據及回復順序見[正式切換與回復](specs/DEV-057-identity-and-grant-contract-boundary.md#正式切換與回復)。正式啟用結果與收據見下列正式發布證據。
- OrgMaster PR #270 受保護合併至 `263d4bb4683526d2bc29a6bd5c6cfbd4d2771ec6`；正式 owner run [43603769821](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/43603769821) 完成，release `ORGMASTER-REL-20261114141335001-263D4BB` 為 `FINALIZED / RELEASED`，revision `orgmaster-prod-92e871c4a0c8` 承接 100% 流量。
- 正式 migration manifest `87f1b944d112d531ccb833b2f5198a7af23e0e16d9519cf13334c1eb8bcf3ed1` 共 53 筆；本次套用 056／057 各一筆，既有 51 筆重播核對，ledger count 53、boundary PASS，`jenfu_dev`／`jenfu_stg` 跨資料庫拒絕均為 true。056／057 的來源與 applied checksum、migration receipt 見[本節契約的正式發布證據](specs/DEV-057-identity-and-grant-contract-boundary.md#dev-057-pdm-session-revocation-formal-evidence-2026-11-15)。
- 正式權限發布控制由 `enabled=false / revision=0` 啟用為 `enabled=true / revision=1`。啟用收據為 `gs://jenfu-platform-prod-orgmaster-release/receipts/pdm-publication-control/263d4bb4683526d2bc29a6bd5c6cfbd4d2771ec6/e9d4ae85f062b062a74894c4de0bff46e1e4cacb082ce0ca0e283b615e51b6c9.json`，SHA-256 `75b7feecf3b6ed26c89e22ea3085275868de228cb0b6d21e1931a59ad8437f3c`。主控三方驗收收據與 hash 亦記於契約證據節。
- 驗收分層：撤權順序、並行／重送、雙裝置舊工作階段拒絕、登入只計算一次權限及日常切頁／API／送審決策零上游查詢，來自隔離環境證據。正式環境讀回三方 owner 收據、100% revision、OrgMaster 啟用收據、Scheduler 200、PDM reviewer 初載來源版本 302，以及切流後 SSO／工作台／登出檢查。AI-PDM 快照另由 PR #616 發布，`ai-pdm-prod-c922471168f0` 承接 100% 流量。正式資料未修改員工權限，亦未重跑業務送審；完整範圍見[本節契約的正式發布證據](specs/DEV-057-identity-and-grant-contract-boundary.md#dev-057-pdm-session-revocation-formal-evidence-2026-11-15)。
- [本專案開發契約](specs/DEV-057-identity-and-grant-contract-boundary.md#pdm-session-revocation)
- PDM 首次開通 SQL 由 `jenfu_ai_pdm_migrator` 擁有，其 `SECURITY DEFINER` 共用登入權威函式。056 只授予既有 PDM runtime／migrator 該函式的 `EXECUTE`，驗證其他 owner runtime、Platform migrator、FMS 與 verifier 均被拒絕。
- 既有 Scheduler 的 Platform 全域登出補送已獨立於 OrgMaster 改權發布控制，須隨預設關閉的 OrgMaster runtime 部署，早於 Platform 產生全域待送事件。隔離 HTTP 驗證發布關閉時舊 Platform 路由缺席／relay 明示關閉維持排程 200，部分完成回 503，下一輪取得成功後復原。自有控制讀取失敗也會嘗試補送 Platform。重跑 `npx vitest run server/orgmasterManagedIdentityLifecycleApi.test.ts`。另以 Platform 三方元件腳本的隔離副本接真實 owner 交易與 OrgMaster Scheduler HTTP，注入終態派送中斷，確認舊 session 已撤銷、新登入被擋，下一輪排程保存原操作的持久回執、新登入恢復，中央 epoch 只前進一次。此輪使用合成 OIDC。
- 審核候選 ABI 依 Platform `a2cf8698` 實作兩個 versioned SQL 讀取。隔離 PostgreSQL 由實際 PDM runtime 角色驗初載分頁、微秒錨點、過期游標與版號、未來 scope、委派、精確終態重播與撤銷空區間。只有 PDM runtime 具兩個新函式的執行權。真正的行政授權會封存提交後區間，PDM 終態由既有補送等待原生 lifecycle 回執後完成。正式控制已依三方驗收結果啟用，讀回 enabled=true、revision=1。

<a id="dev-070-platform-administration"></a>

## DEV-070：平台超級管理員權威與首次初始化

- 12/11 健檢：[ProJED 登入的 11 筆管理員查詢逾時](specs/DEV-070-platform-super-admin-authority-contract.md#projed-admin-timeout)。先驗單人查詢計畫及相容性，回到 ProJED 登入讀看板驗收。

- **2026-12-04 DEV-021 ProJED owner admission 候選**：087 新增 exact-Principal／固定 ProJED 的只讀 pending metadata；合法別 App pending 不阻 bind，global／ProJED／未知 scope 拒絕，僅既有 owner migrator 可執行，runtime 無新上游權限。沿原 PR306、DEV012 精確六筆 append 與原生 nonce PG 回歸；不改已套用 082～086、原 hook 或 catalog hash。契約與實際收據位置見 [DEV-070 owner bind](specs/DEV-070-platform-super-admin-authority-contract.md#dev-021projed-owner-bind-的-pending-admission087發布前候選)。共用庫／CI 仍須讀各自結果，正式發布暫停。
- **2026-12-04 DEV-021 正常實鏈／base 同步**：ProJED policy20撤回／21恢復、Grease R2 policy22撤回／23恢復，typed ACK／pending0及獨立來源舊intent、舊session拒絕／新登入讀寫成功均有兩側收據。PDM合法caller對R3取消receipt讀回200／2269ms後，R4正常RD撤回／恢復policy24→25、prepare／terminal ACK閉合、pending0／舊intent及session拒絕／恢復新登入讀寫PASS；原失敗與取消收據保留。同步master的獨立dev057-082與候選dev070-082～087原bytes全部保留，profile79→85；真task nonce副本驗候選84→85＋replay、原84ledger與業務artifact不變並已清理。現役12010仍f401312，正式發布與PR merge暫停。詳[同DEV070紀錄](specs/DEV-070-platform-super-admin-authority-contract.md)。

- 2026-12-03 DEV-021 同候選追加[正式／本機 App 管理員全權與 082～085 交接](specs/DEV-070-platform-super-admin-authority-contract.md#app-admin-full-access)。五 App 精確定義、legacy 相容投影、具名 78→82 exact append、ProJED scoped ACL／同交易 fence、油脂全權／fence、FMS v5 metadata pin 與 reviewer v2 reader已落 source。083／084 修正全域 pending 誤擋及 transition 無法 claim，085 補實際Platform native init nested owner的精確EXECUTE，保留已套用 bytes。主控53461可丟棄庫已套至085並保留原pending；同Principal九組五站scope與malformed拒絕、Org新session仍拒絕、nested init成功/core拒絕、131 source／56契約／50產品授權已驗。ProJED純App撤session hook、Platform五站scope parser、正常HTTP整鏈／真人Google／required CI尚待，不合併或發布。

- 2026-12-01｜角色指派頁已在本機加入三系統固定的「管理員」首列，依現行發布版本的直接任用顯示人選，缺額只做就地提醒。各系統後端全權判定仍待實作與驗收。

- 2026-12-01｜[各系統管理員全權規格](specs/DEV-070-platform-super-admin-authority-contract.md#app-admin-full-access)。三張表固定管理員首列，缺額示警；平台超級管理員可在三表全空時獨立進入任免頁並補派。舊版系統管理員可預覽並明示升級。隔離 PostgreSQL 已驗證行政任免、JF-FMS v5 授權及候選清單、核准人快照與撤權。各系統負責自身業務權限。

- 2026-11-10 final：PR #258 已 protected merge 為 `master@7d2f7db36fe0491ab4c9a77a0a7aa38b793bee3c`，merge-head Source QC run `42829308854` 成功。本批差異僅修正地端 bootstrap／fresh migration 044，沒有 production app executable delta，因此正式 `orgmaster-prod-e7a22862cc3f` 維持服務、不重建或切換 revision。exact candidate authenticated cold start 與 producer→consumer disposable PostgreSQL 驗證已通過；既有真人 AAL1、中文姓名、app projection／UI 證據在輸入未漂移下重用，不再要求相同登入或重跑完整 A01–A08。本批不新增財務業務權限、IAM、Secret 或正式資料寫入。
- 2026-11-09 current：受保護來源 `master@320a93c421a997e62641aa219bad6dd43324e1cc` 已發布至 `orgmaster-prod-e7a22862cc3f` 並承接 100% 流量。指定本人張仕杰／JFS0005 的正式 batch grant command 已回 HTTP 200；該未知副作用邊界已由 provider readback 確認，**不得重送**。此結果只證明命令已受理，不等於本人 session、各 app projection 或正常 UI 已驗收；後續讀回等待已合併的 [Platform PR #198](https://github.com/jedchang0308-jenfu/Jenfu-Platform/pull/198) same-tab Google redirect 正式發布與 fresh session。維持 AAL1、中文姓名，且本批次不新增 FMS 財務業務角色。
- 2026-11-09 governance simplification implementation：Platform 仍是唯一人類核身及 smoke credential issuance authority；每次跨 owner 核發／續接只做一次 AAL1 password／Google 核身。OrgMaster 的 release evidence path 已把 exact candidate-smoke source transition 收斂為單一共享權威；當 tool COPY inputs 未變且唯一 infra delta 是封存的 managed-login Workflow blob transition 時，直接沿用既有 immutable migration-tool receipt，由 smoke-credential rotation 單獨更新 Workflow／numeric Secret binding，不再為同一事實重建或輪替 migration-runner image。未知／反向 blob、profile、其他 infra 或 tool input drift 仍拒絕。focused 68＋26、routine 124、smoke 39、independent 23 均 PASS；protected CI／provider apply／formal release 尚待。未新增 IAM、財務業務權限；中文姓名不變。詳 [DEV-070 §0](specs/DEV-070-platform-super-admin-authority-contract.md#0-行政權限-v2-producer-契約2026-11-08優先於本文舊流程) 與 [DEV-057 receipt 契約](specs/DEV-057-identity-and-grant-contract-boundary.md#platform-only-human-proof-and-own-secret-synchronization-2026-11-09)。
- 2026-11-09 shared receipt consumer：OrgMaster smoke rotation 可直接驗證 Platform 單次核身 credential receipt 與同次 `shared-sync` identity/readback receipt，將兩個 immutable refs 綁入 prepare／plan／apply／owner receipt；不再產生重複 OrgMaster credential receipt，也不再開 loopback 要求第二次密碼。legacy own receipt 仍相容。只接受張仕杰既有 Principal／`employee-shijie`、AAL1、三 owner numeric Secret／GitHub metadata exact readback及 self-hash；不新增 Secret version、IAM、角色或財務業務權限。
- 2026-11-10 candidate smoke 修正（PR #253，待 protected CI／正式發布）：目前 OrgMaster candidate Secret 的 Firebase refresh token 明確是既有 `password` provider；Platform `/api/auth/firebase/session` 的 managed intent 分支明確只接受 `google.com`，因此將該 token 加上 intent／CSRF 會在 `platform_session` 以 `login_token_invalid` 安全中止。PR #253 將自動 smoke 恢復為既有 bare session exchange，正常人類 Google popup／intent／CSRF 流程不變；不新增 Secret、IAM、角色、資料或流量變更。上一個 failed capsule `ORGMASTER-REL-20261110012021621-5CBE0CF` 不重用，待新 source 經 protected Source QC 後另建 capsule。
- 2026-11-09 cancelled-release recovery：正式 owner run 在 candidate 已驗證、尚未切流量時被人工取消，GitHub 將後續 job 標成 `cancelled`，原本只接受 `failure` 的 rollback job 不會執行。復原入口併入原本受 WIF 信任的 production owner workflow，不新增 workflow trust／IAM；同一 immutable capsule dispatch 會先辨識已停止的原 owner run、已過期 lease 與尚未 finalized 的 control head，符合時只呼叫既有 `rollback` stage並結束該次執行，封存 `PRE_ACTIVATION_ABORTED`、移除 candidate tag及復原 entrypoint，不得 build、migrate、decision、activate或canonical。rollback terminal control 依既有 executor 改綁執行復原的 owner run；同capsule已finalized時只做readback、不再rollback或進normal release。詳契約 §33。
- 2026-11-08 architecture checkpoint：改採[行政權限 v2 producer](specs/DEV-070-platform-super-admin-authority-contract.md#0-行政權限-v2-producer-契約2026-11-08優先於本文舊流程)。OrgMaster 以固定 app administrative definition tuple 發行 exact Principal app-admin grants，新增單一 batch preview/commit/readback；不再依賴 FMS dynamic catalog adoption 或 app 內 Google popup。現況以上述 2026-11-09 current 為準。
- 2026-11-07 歷史正式接續：`master@9621f29f3689980e592782d738c79496467c6bc6` 已由 owner run `42376362230` 完成十階段 `RELEASED`，revision `orgmaster-prod-14a059783cff` 承接 100% 流量；候選驗證與 canonical/finalize 均成功。FMS 本人回讀顯示固定管理角色已發布；OrgMaster 預覽只新增 `role-system-admin`、保留既有角色與四筆任用。首次中央採用暴露「同一 root 另具一般 catalog grants 時誤走 checkpoint 流程」缺陷，原操作未取得 FMS 回覆且 receipt readback 為不存在，未重送。修正分支 `codex/dev070-initialization-adoption-priority-20261107` 以明示 `initializationOperationId` 優先走 owner-bound root adoption，普通／partial grants 路徑不變；相關 61／61、DEV-070 contracts 48／48及 build 已通過。此段只保留歷史 attempt；現行 source／revision／grant command 狀態以上述 current 為準。詳 §30。

047 delivery 歷史 checkpoint：core已交PR217／f41；追加原workflow closed migration-only／same-capsule resume executor source，保留full10stage與exact-head Source QC。047／R5不變，無正式寫入，完整Node required套件466/466＋contracts34/34已通過；見[DEV070 §26](specs/DEV-070-platform-super-admin-authority-contract.md#dev070-migration-only-continuation)。

047 scoped Principal reader 歷史 checkpoint：source已實作；保留舊42-row收據與全部applied bytes。24-case PG18.4差分380＋NULL4通過，效能為隔離樣本，未取得正式CPU／capacity PASS。現行 protected source／release 以上述 current 為準。詳[DEV070 §25](specs/DEV-070-platform-super-admin-authority-contract.md#dev070-scoped-principal-readers)。

- 狀態：`SOURCE_MERGED / LOCAL_ACCEPTED / PRODUCTION_NOT_AFFECTED`。正式 `orgmaster-prod-e7a22862cc3f` 沿用既有已發布 producer／grant 行為；HTTP 200 grant command 不重送。PR #258 只影響地端 bootstrap，無須 owner production release。指定同一 Google personal 張仕杰 JFS0005，最低 AAL1、接受真 AAL2、只顯示中文姓名；未變的真人與 UI 證據依契約重用。
- [實作契約](specs/DEV-070-platform-super-admin-authority-contract.md) §13 相容窗口、§14 exact 042／044／045 append、§17–19 A／B／C、§21–22 local composition／owner bridge／intent、§23 catalog dual-reader修復、§24 local bootstrap ACL合併修復；[既有 QA 計畫§18](qa/DEV-040-R2-independent-production-release-validation-plan.md#18-dev-070-administration-formal-closure)保留完整 source／隔離／環境驗收分母。
- PR #213 已受保護合併：head `66c0c9e57dacff15c99edac8fa2e4d0cbe926f7f` required CI [42124604384](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/42124604384) SUCCESS；merge master `26d691c572f34ab42e24819c6b1ab5a816c9d719` CI [42130394177](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/42130394177) SUCCESS。15 Node／33 contracts、原完整 required CI 與 PostgreSQL 18 真 046 component 通過；FMS ABI stubs 不是真實整鏈。78076616／CI42121234195 及更早 first-fail 均保留為歷史 checkpoint。
- P2 receipt binding 已修正：`status --plan` 不再只以 `commandId` 認 receipt，改用 `readLocalOwnerBridgeReceipt` 驗 plan SHA／target／source／046 response 等完整 binding；review CLOSED，無剩餘必修 P1／P2。
- 工具／migration最新事實：a669正常rotation已APPLIED、migration-runner digest73c25bcc；正式release `ORGMASTER-REL-20261106014712921-A669925`／[run42146303437](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/42146303437) 已套39＋042／044／045共42rows。candidate／entrypoint完成，verify因governance_session `ORGMASTER_SOURCE_UNAVAILABLE`失敗，terminal為FORWARD_APPLIED／PRE_ACTIVATION_ABORTED；045後舊writer持續拒絕，不作SQL rollback。provider servicegen398、舊e459 revision100%、candidate93aa0%、無tags。原26d／a669 check首敗及工具provenance均保留，詳spec§22–23。
- source修復：原current reader直接查尚未部署096的PDM v3、無v2相容窗口。新增固定`to_regclass` probe：v3存在只讀v3，缺v3才讀v2；probe／ACL／內容／protected-role失效拒絕、不降版，sourcePath綁真正view，history不變。unit red及真PG18 read-only transaction `42P01→25P02`已重現；修後完整app1409＋Node61／release493、build／DBboundary／packaging通過，required CI與正式再驗待交付，詳spec§23。
- 最新local slice：保持070 raw040cdcc原檔不變，新增exact071 v2；expected ACL依真正owner change替換grantor／grantee後按privilege合併、grantable OR，與actual精確等價，body／hash／definer／config、target／CAS／receipt原規則保留。normal caller只選071、新source必fresh plan；Node16／contracts34／TypeScript／boundary PASS，13案native驗證交既有requiredPG18 service，CI待驗。詳spec§24；原失敗plan不覆寫、不重送primary。
- local044／045／046、首位intent／root／app grants、本人Google核身／native ack／正常UI仍未完成；主控正式Org RELEASED不等於完整本人驗收，正式42-row append不得回寫NOT_RUN。沿同任務forward-only修復，不縮原acceptance denominator。

<a id="dev-060-frontend-permission-projection"></a>

## DEV-060：OrgMaster 應用內單一前端權限投影

- 2026-12-04 合併後必要 follow-up：Platform 正常 UI 的單次 create POST500／草稿已提交，在 disposable 同資料 native session／SQL／API 重現，例外位於 COMMIT 等待。保留 SQL5秒限制，本機 client 等待改10秒；原生重播201、一筆草稿、current不變。未知建立只用本次 nonce＋原 sourceVersion＋server verified actor＋精確 draft ID 唯讀回復，不重送 POST；401／403／409與不唯一結果仍拒絕。既有半初始化草稿可明確重開接續。首敗與隔離證據見[DEV021交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#workspace-draft-commit-response)，尚待正常 UI 補驗；正式執行等整體驗收技術閉合。
- 2026-12-04 原草稿正常重開後追加修復：未編入圖的既有 duty 可被搜尋與開啟，但 describe-duty 誤以缺 membership 當成不存在。改以同版本 duty 存在為準，不新增關係／換 fixture；保留模型、權限與 CAS。首敗及回歸沿同 DEV-060 交接，正常跨模式 UI 仍待新來源續驗。

- 2026-12-04 PR306 已正常合併 `3b22497`，master required QC `47292124479` SUCCESS。合併後五 App 準備發現：既有本機 Google 人員預授權未建立 ProJED native admission；另開同任務最小 follow-up，見[Google ProJED 本機 admission](specs/DEV-060-app-scoped-frontend-permission-projection.md#google-projed-local-admission)。local059 只消費 immutable local058 provider record，固定 task53461／既有人物，零新角色與 global epoch 變動。12 組 nonce 真 PG 正反及 alias 相容性、實際 Platform state／consumer parser 已驗；共享 apply 與 Google Org／ProJED 正常資格等待跨模式職位 UI 窗口閉合，尚非五 App 真登入完成。不正式發布。

- 2026-12-03 同PR續修：`0ac1e65`恢復frontend projection.v1既有15欄，業務server全權保留，正常API／前端validator57項及無頭Edge登入讀取通過。086以正常grant／typed ACK重現並修正grease資格manager仍讀v1的缺口，7組原生正反／專用副本native apply-replay／192 source／56契約／19 Windows啟停通過；共用庫086待grease窗口。原CI失敗與本機秘密誤輸出、真人核准限定輪換／DB舊拒新成功及必要runtime收尾均沿[同輪交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff)保存，未冒充整鏈結案。Google接入與三站／fullsuite窗口續主控排程，不merge／不正式發布。

- 2026-12-03 後續 source：PDM 私有40秒觀測點與正常任免 preview 已備妥，等 owner watcher READY 才開始 grant。local057 尚未持久套用，新增互斥的 ProJED 三人／full-suite 單人初始化，每組專用副本 rollback 9 PASS；全套人物後續正常任用五 App 管理員，不授平台超管。OrgMaster 同職位 Duty.description 跨模式案例已保存原值待短窗口，原未連結職掌不冒充跨模式成功。53461 有界 track_functions=all 窗口 active（台北21:26～23:26），只reload，原none/default；本 owner 負責測量後 RESET／reload 還原。精確入口、證據與未驗範圍見[同輪交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff)。不合併、不正式發布。

- 2026-12-03 同 PR #306 後續：父 fork IPC等待子樹／lease release、local056 additive operator/super-only初始化與原生ACK閉合。主控改用可正常恢復的staff新target，C由真prepare→舊session/write拒絕＋舊版新登入拒絕→published純超管無財務資格拒絕→正常RESTORE／新session/read/save200完成，原local-active退休任用及session非干擾PASS。code `4ac3380` required CI `47106436203` SUCCESS；owner12010已正常IPC停機交中央，53461／12111保留。精確API／版本／事件／收據與首敗見[同輪交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff)。central-test實證不冒充真人Google；PR保持draft／禁止正式發布。

- 2026-12-03 DEV-021 雙入口開發與整合候選見[獨立開發與中央任用交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff)。`codex/dev021-orgmaster-local-host` 已有自有 local:host、單機 native session／產品權限／v3 writer、central v1 單次 callback、relay、native 測試超管初始化與 workload bootstrap。103 項 Vitest、22 項 Node、隔離 HTTP 儲存／唯讀拒絕／最後 root 員工停用 rollback、無視窗 Edge 登入重整已驗。中央初始化 applied 的 activation 尚待 lifecycle ack，雙模式／各 App 撤權與真人 Google 仍待主控驗收。基線 `754dcae`，跨系統驗收前保留候選，不合併或發布。

- 2026-11-17 日常地端環境由 Jenfu Platform 主控，固定工作樹為 `C:\VIBE CODING\Jenfu-Platform`、`C:\VIBE CODING\OrgMaster`、`C:\VIBE CODING\AI_PDM`、`C:\VIBE CODING\JF-FMS-daily`。Platform `npm run dev:local` 啟動 1000／1010／1020／1030，四個應用共用 `jenfu_local_shared_daily`，各 owner 保留自己的 schema、migration、runtime role 與資料責任。原 1030 內容納入一般地端測試資料；正常 Portal SSO、重啟後資料讀回與實際受測版本由 Platform 主控紀錄。

- 2026-11-16 1010 日常整合與固定路徑的 owner 交接見[日常地端測試與固定路徑](specs/DEV-060-app-scoped-frontend-permission-projection.md#daily-local-test-binding)。

- 2026-11-01 R12／R13 本機原生進展：外部 Chrome 經正常 Platform SSO，FMS 已發布版本交接 OrgMaster preview／activate，再由 FMS 透過 041 typed owner view 查原 operation `7cfd0bcf-5213-474a-bc2d-bf15bcd694fd`，回覆 confirmed／active。隔離 PG 讀回一筆 OrgMaster applied receipt、兩筆 FMS issued（保留第一筆 422）與一筆 immutable confirmation；未停用寫入／不可變 guard。首次啟用因兩筆 revoked assignment 舊目錄快照被驗證器誤拒，已改為核對受 audit 約束的歷史 catalog，原撤銷列不改寫、恢復任用仍驗現行目錄。之後 local fixture metadata pin 造成權限刷新拒絕，已同步 Platform／OrgMaster canonical owner-publication：僅 exact immutable fixture grant 可隨較新 FMS publication 前進目錄 metadata，role hash／company／scope／效期／撤權仍固定。相關 32 項治理回歸、17 項 Node 契約及 TypeScript 通過；新 SSO 可讀新任用版本，revoked 身分的 FMS 入口仍拒絕。這是隔離 synthetic／native／Chrome 證據；正式 041、完整異常矩陣、其餘 DEV-068／DEV-065 與正式發布仍未完成。

- 2026-11-01 catalog activation開發中：新owner workspace／preview／activate／commands API已接正常verified session。preview只讀，綁governance與organization revisions、release/publisher/hashes，顯示角色與既有任用影響；移除仍任用角色拒絕。啟用分別驗import/publish/activate三權、CAS、同交易publication/audit/唯一收據，replay先驗當下權限，收據proof綁audit hash並只從原Principal protected endpoint回傳。既有release publish HTTP別名也須preview proof，內部compat writer補三權與replay前查驗。新client保留unknown/not-observed不重送。此為source／mounted HTTP／隔離file-store進度，正常跨App UI、FMS immutable intent/typed owner readback、PG與正式發布尚未完成，不能填完整DEV-068 PASS。

- CI首敗保留：#194 head `7c050a0` 的required run `41236594236`，1230項Vitest通過，但shared owner-publication新增向後相容helper後漏更新兩個conformance pin而失敗（Node 58/60）。已核對Platform canonical與OrgMaster consumer bytes相同並更新兩筆pin；PDM／FMS只vendor未變的protocol/client，不帶owner-publication，不為此改動兩repo。修復後重跑原native conformance，provider新head仍待，不繞過required CI。

- 2026-11-01 auth責任邊界續修：auth mode僅驗配置，不遍歷所有scenario的任用；每次session保留native身分／epoch／lifecycle與owner publication／中央introspection，業務權限仍讀原生current owner projection。中央401／403僅使該session失效。無grant與disabled Principal兩項mode回歸通過，尚未以原生UI另造Org/PDM授權變動案例。

- 2026-11-01 owner workspace原生整合：同一R5 PG18已驗正常Portal→FMS→Org SSO、canonical目錄、明確選角、新增與撤銷各一筆applied、現行資料刷新及返回FMS本人權限。首筆提交後因publication v1→v2使未變權限被fixture版本誤拒，保留首敗並改runtime語意比對；strict bootstrap仍精確，role definition／外部catalog／scope／期限／撤權不放寬。v3撤銷後成功讀回，未重送新增。日期改本機時間並驗跨UTC午夜。證據：[R5](qa/evidence/DEV060-FMS-OWNER-WORKSPACE-20261101-R5.json)。這是合成地端RD整合，真實Google／正式發布與完整任務驗收仍待，F69-16維持DEFERRED。

- 2026-11-01 native管理fixture增量：原工作區#192已protected merge，Chrome已證Portal→Org own-session SSO與finance-manager拒絕管理（APP_MANAGEMENT_GRANT_REQUIRED）；原fixtures管理授權空，新增顯式fmsManagement source選項以驗允許案例。owner／公司／scope／身分／期限與capability allowlist由OrgMaster materializer檢查，輸入進同一policy／audit／source hash。相關materializer／native-seed／audit-provenance共20項及TypeScript通過；本增量的native正向Chrome仍待執行，不宣稱正式授權／發布通過。見§14。

- 2026-11-01 FMS owner workspace來源完成：固定 `/fms/role-assignments` 經正常SSO保留OrgMaster own-session writer；canonical員工最小搜尋／分頁、既有任用workspace的roles與publish決策、固定返回Platform FMS入口已接source。撤銷綁定既有任用Employee／scope／role，native隔離file-store已驗停用員工既有任用撤銷commit／收據／重播去重；不開放其新增任用。收據沿既有FMS管理權限並過濾App namespace，cached publish仍驗當下權限。UI保留未知命令的Principal-bound sessionStorage、重新載入後查原收據、409未觀測命令不重送、native CAS衝突重新載入／預覽、明確選角及row-bound撤銷。6個相關測試檔共77項與TypeScript通過；這是RD來源自查，尚無本輪Chrome／SSO／正式PASS，不重開已人類DEFERRED的managed lifecycle。完整契約見[§14](specs/DEV-060-app-scoped-frontend-permission-projection.md#14-fms-人員任用的-owner-workspace)，跨repo正式財務設定APPLIED與M2維護狀態見JF-FMS R42／R43。

- 現行狀態：`IN_PROGRESS / Bounded PG + Chrome PASS / Source Merged + PR #198 local SSO ADC hardening merged / Release Not Accepted`。[主控 reset R2](<C:/VIBE CODING/.worktrees/Jenfu-Platform/dev021-local-principal-sandbox-20261029/ai-doc/qa/evidence/DEV021-LOCAL-RESET-20261030-R2.json>)記錄兩輪真 PG 重置與四 App 新登入；OrgMaster persistence guard 修正後，API `/api/orgmaster/governance/session` 回 200，既有 focused 35/35、persistence guard 6/6、TypeScript 結果保留。[PR #189](https://github.com/jedchang0308-jenfu/OrgMaster/pull/189) 已合併 `master@20912132c76e9bac13e6e203fd03b7f6ab8cd7d7`，writer `140694a7` tracked tree 相同；exact-head Production Source QC [40970124214](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/40970124214) 及合併來源 CI `40975933690` 均 SUCCESS。先前主控回報 non-production fixture initializer audit 完成後 projection 200；該回報仍沒有本 repo 專屬 runtime receipt，不當作 authenticated human-owner publication 證據。未驗範圍仍包括完整 LS／lifecycle／allow-deny、真實 managed-identity lifecycle（DEFERRED / NOT_RUN）、人類互動 Google 登入證明及正式發布。
- 2026-11-02 PR #198／合併後 QC 補記：HEAD=`315f3c66bbde9bffb591642e9d8e425d5bef8e4e` 已合併至 `master@67614442f9c9655881bb9b8ff479535993563868`；required [PR-head Production Source QC 41329993525](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/41329993525) 與 [merge-head QC 41330289834](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/41330289834) 均 SUCCESS。PR 僅補地端 SSO ADC 綁定與相對 ADC 路徑拒絕，不改 DEV-060 驗收結論：維持 `IN_PROGRESS`；真實人類 Google managed login、normal human-owner publication、完整 allow/deny、真實 App 撤權／catalog change 尚未完成；managed Principal lifecycle revoke 維持 `DEFERRED / NOT_RUN`。R12/R13 僅為隔離 synthetic/native/Chrome 證據，不升格正式驗收。

- 真實非正式有界增量：[FMS R12](https://github.com/jedchang0308-jenfu/JF-FMS/blob/f3a2a2236c5449e28c18f53ac92ec6ca9da8b8db/ai-doc/qa/evidence/DEV069-REAL-NONPROD-FOUR-APP-20261030-R12.json) 綁定本 repo `140694a`，記錄 Firebase password A/B＋真實 Google service identity 的四 App session 200、正常全域登出後四個舊 session 401、B 不受影響及重新登入恢復。只引用該收據的環境／身分／行為；公司 Google interactive managed login、normal human owner publication、此 real profile 的 App 撤權／catalog change 未執行，不將之改列 PASS 或正式驗收。

- 2026-10-31 DEV060 managed-identity route 接線補記：產品來源 `0146fb3986d888bc3bc3de62909cf67ec8c954f3` focused 67/67、TypeScript PASS。同一非正式 C 的正常員工編號→真 Directory candidate→confirm API 均 200，identity 為 `directory_linked_pending_auth`；該時點 admission 關閉，私有 `google-normal-enrollment-r3.json` 為主控證據。四 App 中央 epoch 實測與 source-bound capsule 驗證後，僅隔離資料庫的 Org／Platform admission 已開啟，沒有正式變更。首次正常 Google 登入尚未通過：Platform 寫入 `managed_login_intents` 時回 PostgreSQL 23514，現行 migration 007 的 HTTPS-only origin constraint 拒絕 owner-config 已允許的 HTTP loopback；由 Platform 新 forward migration 修正，Org 0146fb3 不涉及此限制。本結果不代表 managed lifecycle／完整 DEV060 驗收或正式發布通過。

- 前次限定切片紀錄（以下最新整合證據更新前）：`IN_PROGRESS / Local Principal Sandbox`；writer=`C:\VIBE CODING\.worktrees\OrgMaster\dev060-local-principal-sandbox-20261029`，基線 `origin/master@325ade49a7376a5046ffc090b55b2550d66485e3`。§13 native materializer 已產生帶 hash-chain audit binding 的 publication。主責回報真 PostgreSQL forward batch=`5425902e-efca-4e9f-b8ec-f3a8d1364963`、source revision=`99682eed…35a458`、fixture hash 不變、舊批次保留為 retired、`audit_bound=true`（audit=`edaf6576-c0a1-4f7e-8458-b2ae9a3e1305`）；local `/api/orgmaster/governance/session` 回應 200。Chrome 組織圖／員工／職位各取一次 permission projection，均回應 200 且無 permission error。另有[Platform DEV-021 R1隔離合成profile lifecycle證據](<C:/VIBE CODING/.worktrees/Jenfu-Platform/dev021-local-principal-sandbox-20261029/ai-doc/qa/evidence/DEV021-LOCAL-PROFILE-LIFECYCLE-20261030-R1.json>)：profile_changed event=`5f7a9290-7ae1-42ea-8a62-ed6d594e5d75`、auth epoch 3、舊session均401、首輪fresh PDM失敗保留、修復後四個App readback均200且exact replay未重複變更。source另新增external-specialist fixture v2（90天期限、內部sponsor及到期前30天review）；既有v1 hash `a4d2ab8fa27246339d8bed2a7a5bc5cd5b27fcb8fc4f4007248f55d87905505f`與generated data不變。Fixture／native／profile及OrgMaster callback focused tests 27/27通過；callback使用mock client／pool，僅驗證v2 fixtureVersion／hash送入token-proof API，非live API／DB驗證。本輪未執行DB／runtime／cloud操作。reset／generation案例、完整allow/deny、PR／required CI與release仍待完成；真實managed-identity lifecycle撤權維持`DEFERRED / NOT_RUN`，不以局部證據結案。
- 前階段成果：`Source / Local + Live SSO Acceptance Complete`；單一 projection、真實 non-production SSO、三視圖只取一次 projection、全域登出及直接入口比對已通過。Principal 撤權依使用者決定保留 `DEFERRED / NOT_RUN`，不列 PASS；詳見契約§12。
- 來源：`JENFU/DEV-021`；交付 1010／12010 local profile、v2 SSO 與 app-scoped provider。前述 source 子切片範圍為 DEV-060 source／tests／docs 及推送至既有 PR #189；本輪不執行 DB／runtime／cloud 操作，亦未授權 production release／資料／IAM／Secret 變更。
- 核心邊界：OrgMaster 繼續擁有 Principal／Employee／有效 role assignment／scope／期限／撤權；Position 與組織圖不自動等於權限，App capability 仍由各 App 擁有。
- 唯一契約：[DEV-060 OrgMaster 前端權限投影契約](specs/DEV-060-app-scoped-frontend-permission-projection.md)。
- 前階段自查（§12）：全 app suite 1090 PASS／5 skipped；focused 110 PASS、negatives／module 56 PASS（重疊不相加），auth 35 PASS、launcher 10 PASS。UI feedback 修正後 targeted 24 PASS、typecheck／client/server build PASS；1010 與 12010 各 10/10 browser cases PASS，原第 9.1 節逐項對照見 spec。§13 source focused tests 50 PASS、strict TypeScript PASS；forward publisher child 的 7 項 fake-SQL tests 只代表合成測試，不與主責真 PG 證據混算。均不宣稱獨立 QC。
- 前階段交付（§12）：沿 [PR #186](https://github.com/jedchang0308-jenfu/OrgMaster/pull/186) 的 source review、exact-HEAD required CI 與原分支保護交付；provider 是合併狀態權威。113 項 SSO/dev-identity 回歸與 46 項 owner-transform 回歸依各自輸入有效。§13 的 source／required CI 已由上述 #189 完成；完整驗收與 release 尚未完成，source 合併不等於 production release。
- 前階段資源／交接（§12）：專用工作樹與證據保留；當時已依 native fingerprint 停止 OrgMaster 14592 的自有程序樹，12010 已釋放。協調者的 Chrome、另兩個 App、PG15432、capacity lease 與 runtime registry 均已結束；隔離資料／私密 ADC 設定留在 task-owned temp，未入 Git，後續由本任務協調者處理。

[來源 AI_PDM / CAPA-002](../../AI_PDM/.ai-doc/capa-register.md#capa-002)（2026-10-15 歷史紀錄：OPEN）：當時僅精簡 AGENTS 的歷史安裝與發布狀態，未執行產品修改或正式操作。2026-10-19 補記 OrgMaster 範圍：規範精簡已由 [PR #133](https://github.com/jedchang0308-jenfu/OrgMaster/pull/133) 合併；CA-3 沿 DEV-057／040 的本次正式發布、原始失敗、受控 rotation 與發布後驗證見[既有 owner 出口](#dev040-production-release-20261019)，收尾文件已由 [PR #144](https://github.com/jedchang0308-jenfu/OrgMaster/pull/144) 合併。PA 文件驗證與 CA-3 實際結果分開記錄；本段只補本專案追蹤，不更新其他專案或原案件狀態，不宣稱三專案 CAPA 整案結案，無新 native DEV；整案狀態仍以 AI_PDM owner 案件為準。

<a id="dev-059-fms-principal-assignment"></a>

<a id="fms-activation"></a>
**FMS 啟停。** 依 `scripts/dev057-pdm-publication-owner.mjs --fms` 核對三方正式收據、流量、相容模式與資料庫綁定，由既有 Job 驗 058–063 後啟停。資料庫控制預設關閉。回應不明先讀原事件回執，PDM 與 FMS 分開核對。DEV-059 的 075 結案只涵蓋改權回執，登入、終態、審核資格、財務路徑、維護回復、中央撤權與全域登出依 JF-FMS DEV-068、DEV-073 和本站 DEV-075 驗收。

<a id="dev040-production-release-20261019"></a>

<a id="dev-040-production-tool-設定解耦2026-10-18"></a>
[DEV-040／057 原正式發布及讀回](#總任務清單)已結案，後續改權依 [DEV-075](specs/DEV-075-identity-acceptance.md)。

## DEV-058 B 方案動態角色與集中指派

入口：[規格](specs/DEV-058-federated-role-catalog-central-assignment.md)／[唯一驗收表、證據與待辦](qa/DEV-058-dynamic-role-assignment-validation-plan.md)。OrgMaster 配人、AI-PDM DEV-123 管角色能力；按變更選驗、共用有效證據，不重複列關卡。r14／r15支持本機24目的PASS，r16完成代理來源資格修正；R17完成公司Google正常代理／PDM判權與legacy planning讀回，臨時IAM、localhost、私有ADC與runtime均已撤回或清理。R18以合法SLDPRT＋STEP完成QA50 multipleBindings；R19再把model-basis及baseline create／release接上Principal，25個隔離HTTP案例PASS，QA50本機工程判定PASS。正式操作仍禁止；正式reader／writer保留，DEV-058為RD Implementation Complete／Local QA PASS／Not Released。

<a id="dev-057-smoke-credential-continuation2026-10-11"></a>
<a id="dev-057-ai-pdm-rd-v7-compatible-reader2026-10-11"></a>

<a id="dev-057-current-contract"></a>

<a id="dev-057-dev014-principal-lifecycle-v2"></a>

DEV-057 已交付的生命週期與角色讀取依[現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md)維護。

## DEV-057 員工 Google 連結矯正（2026-10-05）

**目前交付（2026-10-05 03:58Z）：正式修正版已發布，Production API 已驗證，現有瀏覽器渲染未重驗。** protected source `c65dd31acb8d2c1895d0e9e8d2a93186dc28ef35`、owner run `37260139999` 十階段 SUCCESS／RELEASED；`orgmaster-prod-367d239442e2` 100%／零 tag。Jed 正常 Principal SSO 與治理／managed-identity 200，保存連結 `manageLink=false`；未登入／已撤銷 session 401，正式 client asset 已更新。未重綁 Employee／更改角色／新增 migration。PR104／105、必需 CI、sealed terminal、約 11 分鐘觀察及清理見[最新正式交付 checkpoint](qa/DEV-057-managed-identity-link-correction-2026-10-05.md#最新正式交付-checkpoint2026-10-05-0358z)。本段取代下兩段施工時「待發布」的進度，原始失敗因果保留；不宣稱完整 rendered browser L4 PASS。

沿 `ORGMASTER/DEV-057#identity-grants`，本批僅 OrgMaster source／UI／錯誤分類修正；既有共同 Principal-only 正式結案紀錄保持原層級。正式 user SSO 已成功，但 Directory registration pending 被顯示為待連結且可重複 candidate；已保存的連結不得因 UI 操作重綁。現行同根因修復及 stage 見 [矯正證據](qa/DEV-057-managed-identity-link-correction-2026-10-05.md)。本批本機聚焦已通過，完整回歸／protected PR／owner release／正式 UI 驗證依各自證據推進，不由本機 PASS 宣稱 Production 修復。

本批發布續行發現同root的smoke新版本接續缺口：版本9已由原生reauth與受控plan/apply完成，R38 cross-source reuse選擇不適用同source，R39 direct check遇歷史reuse baseline拒絕。均停在prepare之前，未dispatch或切流。沿同DEV-057集中修正續接驗證器及完整正反測試；不重做員工綁定、不增加主任務。現行規則見[ordinary release契約](specs/DEV-057-identity-and-grant-contract-boundary.md#ordinary-release-的-own-smoke-rotation-續接)，本次stage及原native失敗證據見[同一矯正紀錄](qa/DEV-057-managed-identity-link-correction-2026-10-05.md)。

## DEV-057 現行續接

Principal-only 身分／授權仍以 [current contract](specs/DEV-057-identity-and-grant-contract-boundary.md) 為施工入口並維持原驗收分母；DEV-014 有效員工編號義務沿 OrgMaster/DEV-057 的 [employee-number 030 historical prerequisite](specs/DEV-057-identity-and-grant-contract-boundary.md#employee-number-command-v2-current) 收束，不新增任務或改寫 Principal-only 完成結論。DEV-014 lifecycle v2 是另一個 DEV-057 source slice，尚未發布，見 [current lifecycle section](#dev-057-dev014-principal-lifecycle-v2)。歷史原文／階段在 [HISTORY_ONLY任務快照](dev_task-history-2026-10-03.md)，不讀為當前命令。各層證據只證明本機／整合／正式實測流程，不以文件成熟度或總 PASS 數改算完成率。

<a id="dev-057-projed-principal-publication-2026-10-28"></a>

### DEV-057 ProJED 最小 Principal publication（2026-10-28；本機 DB slice）

2026-11-20 目前：新增068，在admission變更同交易同步推進ProJED原UUID的guard；重播／rollback／啟用不復活舊Session，無sibling core grants。現行64-entry profile與60–64 exact-prefix append／receipt已對齊；不改原60-entry prefix。程式6190897 required Source QC44671976947與三方native44670325280均SUCCESS，原Employee／私人使用及既有PDM／FMS保護保留。正式owner發布／Session及資料移轉仍計入ProJED DEV-139；下方W23／041–043為原來源歷史，不作目前未完成結論。

沿[現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-minimum-principal-publication-2026-10-28)，新增 `orgmaster.projed-principal.v1` publisher：`POST /api/internal/projed-principals/v1`。personal Principal 使用 `employeeId=null`，不建立假 Employee、不授予 business grant；既有 Employee v1 mapping／writer 保持相容。Server 只採用驗證後的 Firebase issuer/subject、Google subject 與 authentication time；資料庫 writer 綁定實際 `SESSION_USER`、既有 OrgMaster workload identity 及 enabled typed purpose，owner/provider-pair ownership 不可重綁。相同 request/proof 可重播原 receipt，改 proof 拒絕；admission revision 變更會使舊 receipt 失效。

原生入口 `npm run test:dev-057:projed-principal:postgres` 的最新本機結果為 [18/18 PASS](../output/qa/dev-057/projed-principal/2026-10-28T16-39-12-377Z-3b64190a/result.json)，disposable PG／port／temp cleanup 全部成功。先用既有 31 OrgMaster + 11 Platform fixture，再套用未修改的 OrgMaster 032–040 與新 041；目前已覆蓋 OrgMaster 完整 001–040 baseline，未聲稱 Platform 012–013、真實 Firebase／OIDC／Session 或正式 ledger 已驗證。非 sibling 工作樹以 `ORGMASTER_DEV057_PLATFORM_ROOT` 指定已登錄的 Platform root；舊 [17-check run](../output/qa/dev-057/projed-principal/2026-10-28T16-23-46-139Z-dd452805/result.json) 保留原較窄分母。前兩次失敗均保留：[第一次 migration 001 byte-source drift](../output/qa/dev-057/projed-principal/2026-10-28T16-20-39-564Z-daed5d18/result.json)，fixture 對齊已驗證的 worktree/package/Git root 後重跑；[第二次 runtime 直接查 core binding 遭 42501](../output/qa/dev-057/projed-principal/2026-10-28T16-22-34-342Z-a068699d/result.json)，runner 改讀既有 `v_workload_principals_v1`，未擴張 core table ACL。Root 自查：`test:dev-057:projed-principal` 54/54、fixture helper 14/14、TypeScript 與 client/server build PASS（既有 chunk-size warning 保留）。此處記錄建立時，041 尚未接入 formal migration manifest／tool capsule，未部署；本紀錄不新增 required gate，亦不改寫 DEV-057 整體結案狀態。

042 是供 Platform-owned SECURITY DEFINER state reader 使用的前向 grant，只授予既有 `jenfu_platform_migrator` 對 `orgmaster_contract.v_projed_principal_admissions_v1` 的 SELECT；不增加 runtime／core ACL、workload identity、IAM 或業務授權。042 目前只有 source，尚未套用或納入正式 release package；上列 18/18 證據仍只涵蓋 041。

W23 current source candidate（2026-11-19）：整合 master `a8830e9`，既有 60-entry formal prefix 與 SQL 不變。未發布 ProJED draft 僅改名為065／066／067，SQL bytes 不變，以 order61–63 exact append；專用 runner mode 接受60–63 verified ledger prefixes，普通發布仍UNCHANGED_VERIFIED。TypeScript 與 Principal HTTP／service／repository 自查63/63 PASS；首次 loopback EACCES 已保留，取得 sandbox 執行核准後同案例通過。release 回歸與 required CI、最新完整基線原生 PG 證據待回填；歷史來源證據保留，不能宣稱正式套用。current source、PR／required CI與native邊界見 [DEV-057 source candidate contract](specs/DEV-057-identity-and-grant-contract-boundary.md#dev057-projed-append-source-candidate)。

043 Employee private-admission correction（source candidate）：Employee 已 inactive 時，只要 immutable Google provider pair 已解析至同一 Employee Principal，且當次 server-verified proof 相符，即可首次建立最小 ProJED admission 並由 typed publisher 綁定既存／新 Firebase alias；不要求先前 ProJED receipt。無 Google-owner pair 的 inactive reservation、既有 ProJED admission disabled、provider／owner pair 衝突或 proof 不符仍拒絕，不 re-enable；舊 v1／公司 grant projection 不變。native runner 已增「未曾 ProJED 的 inactive Employee」與「已 admission 後 inactive」隔離案例，但本輪未啟 PostgreSQL，故沒有 043 PASS 或新 migration-package／formal-release 證據；原 18/18 僅證明 041。Platform 014 目前仍以 active Employee account 作登入初始化前置，因此此 OrgMaster source candidate 尚未證明 inactive Employee 可完成 end-to-end Session login。依[現行 DEV-057 契約](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-minimum-principal-publication-2026-10-28)續接，正式 profile／release recipe 需另由 owner flow 評估，不在本次修改範圍。

共同根因、F01–F10狀態及下一可驗交付依 [JENFU既有盤點](../../Jenfu-Platform/ai-doc/qa/DEV-015-principal-only-authorization-inventory-2026-09-29.md)；下方舊DEV-012／013與其他native任務保留原追溯，不重開其發布队列。

**DEV-057 current checkpoint（2026-10-05，Principal-only正式授權出口完成／文件收尾）：** 本輪範圍依 `JENFU/DEV-015#identity-grants`，原生owner為 `ORGMASTER/DEV-057`；[owner安全結案投影](qa/DEV-057-principal-authorization-production-closure-2026-10-05.json)固定[共同安全結案](../../Jenfu-Platform/ai-doc/qa/DEV-015-principal-authorization-production-closure-2026-10-05.json) raw SHA `c0121bde7b1fabfad4aa1b27158d9890a7dbd32f50ab7202ec1061ba291e882d`。共同production authorization accepted=true，當時root goalComplete=false僅待文件QC／protected documentation PR；不由文件自行增加驗收分母或重做Production操作。

正式Org source `5840bbc5b7195d33f7c0e3a998bbed3725a1626c`、owner run `37240015601` 十階段SUCCESS／RELEASED；revision `orgmaster-prod-2e665c16ba0b`、image `d2e9f777d096952f75a867115927e889d9c35e052272d0bd6dc35b5e485acdb0`、generation226、100% traffic／零tag。R35B新source-bound reuse實際通過連續鏈及正式prepare，沿原rotation／numeric8、75完整地址及零DDL／import；先前R35的prepare誤拒保留歷史，未繞current baseline。

正常管理UI assign→publish後，既有fixture走正常Portal SSO，以可信P／E／AAL1且無JSON identity link取得management read／write200；normal validate／PATCH及persisted audit使用可信Principal。正常管理者revoke→publish後，同原cached enabled UI再提交publish得到POST403 `principal_not_active`；沒有新version、denied command audit或document額外效果，其他policy原hash保留。temporary有效Org角色回到原0，revoked history與新的可信Principal audit保留；整份原document未exact還原，正常PATCH的write policy content也不是原hash。

global logout三份old me均401，正常Google／Portal回復後三owner me200／AAL1；raw click CLI transport UNKNOWN與POST未capture原結論保留，未盲目第二次logout。retained Org source `70d3bf336bb92cb17a62d2687c2427d7eb43a3fb` 只證Principal-compatible recovery，不聲稱含新R35治理race guard；未重做三owner rollback traffic。native PG24／D57-21／D57-22及五項cleanup沿原delivery，原task-owned三UI已關閉、user-owned UI未碰。

本輪Principal-only授權整合與owner正式出口已完成，剩餘是文件QC／protected doc PR。F01–F10／O01–O07原出口、真PG與Production不同層級、DEV014／DEV118歷史原結論保留；不把每個route／resource未實跑的Production positive算PASS。AI-PDM/DEV-122一般業務lifecycle／附件、42P08與held workload仍DEFERRED_NOT_PASS，不阻擋此授權scope，不因結案退休資產。shared grant counter不增；dirty PBDS raw SHA `b4c43cbc9c2a5c0fed27b59c8d43d5c7bd10fccbe4d28b3376200a27f7a319c3`保留。

[DEV-057 早期驗收與 R33 本機結果](https://github.com/jedchang0308-jenfu/OrgMaster/blob/8037cfee7f9265fddce284e1b733b1e337b8f788/ai-doc/dev_task.md#L517-L575)

## 專案最高產品原則

- `Human Confirmed / 2026-08-23`：OrgMaster 手機版只提供唯讀閱讀與導覽，不提供任何建立、修改、刪除、排序、拖放、配置、移轉、核准、發布或其他資料寫入能力。
- 手機版可閱讀組織架構、工作事項／職掌、責任配置及管理辦法，並使用搜尋、篩選、切換與明細導覽；寫入控制不呈現，直接進入既有編輯 URL 也只能取得唯讀內容。
- 桌面／筆電仍依 organization workspace mode、version status、治理權限及既有 validation 決定能否編輯；手機唯讀是額外的產品能力邊界，不取代安全授權，也不得只靠隱藏 CSS 控制。
- 平板與全系統手機／桌面能力判定已由 DEV-033 收斂為 deterministic default-deny gate：只有至少 1024px、hover＋fine pointer 同時成立才開放 mutation，其餘先唯讀。這不取代正式 Auth、role、permission 或 server validation。
- 本原則優先於 DEV-028、DEV-029、DEV-031 及其他既有文件中允許手機／窄 viewport 編輯的舊契約；既有測試與截圖仍是當時完成狀態的歷史證據。DEV-033 現已將同一 boundary 落實到全系統 mutation entry、command guard 與版本／工作台 UI，不得將局部舊證據反向解讀為手機可編輯。

- 文件成熟度：DEV-047為`RD Implementation Complete / Local QA-QC Passed / CAPA Closed / Production Release Gated`。2026-09-16 已完成 task-owned PostgreSQL 001～012 與 A17～A22、target／cleanup 安全及結果可信修復；Google Admin仍擁有外部帳號生命週期，OrgMaster零provider write。

## 總任務清單

- ◐ DEV-060 [P1] [Local Principal Sandbox IN_PROGRESS；完整發布待驗] OrgMaster 地端 SSO 與應用內單一前端權限投影（狀態見 [DEV-060](#dev-060-frontend-permission-projection)）
<a id="fms-revocation-coverage"></a>
- ✅ DEV-059 [P1] FMS-specific typed Principal／effective assignment／protected grant／candidate catalog import producer。架構對齊的[各改權入口 FMS 撤銷回執](#fms-revocation-coverage)已結案，075 已正式發布。 · [規格](specs/DEV-059-fms-revocation-coverage-task.md) · [啟停與撤權](#fms-activation)

- ◐ DEV-058 [P1] B方案動態角色與集中配人（狀態見QA）
  - [驗收、證據與待辦](qa/DEV-058-dynamic-role-assignment-validation-plan.md)；[規格](specs/DEV-058-federated-role-catalog-central-assignment.md)。
- ✅ DEV-057 [本輪Principal-only授權出口完成] [P0] [原native scope／歷史證據保留] [既有Production Authorization PASS／員工連結矯正中] 身分與權限發布契約邊界 · [規格](specs/DEV-057-identity-and-grant-contract-boundary.md)

- ◐ DEV-056 [修復點] [P0] [Architecture Finalized／RD Implementation Complete／Local QA-QC Passed／Release In Progress] System permission catalog compatible sync
  - 來源 ID：`Jenfu-Platform / DEV-014 / zero-paid-seat Production login fixtures`；本地以DEV-056承接OrgMaster治理目錄缺口。
    - 只對V3草稿補齊穩定permissions與`orgmaster_admin` allow grants；唯一且語意相容的歷史permission code沿用既有ID，真正ID/code、status、kind/risk或deny衝突才fail closed；重播no-op，既有發布快照與所有Employee assignments不改寫。
  - 驗證與release：[DEV-056 spec](specs/DEV-056-orgmaster-system-permission-catalog-sync.md)。

- ◐ DEV-055 [修復點] [P0] [Architecture Finalized／RD Implementation Complete／Local QA-QC Passed／Production Release In Progress] Current projection contract補正
  - 來源 ID：`Jenfu-Platform / DEV-014 / zero-paid-seat fixture projection correction`；本地以DEV-055承接OrgMaster current projection缺口。
  - 只追加migration 020並替換三個`orgmaster_contract` read-only views；不修改歷史compatibility schema、資料、ACL、IAM、Secret或其他Employee。
  - 驗證與release gate：[DEV-055 spec](specs/DEV-055-current-projection-contract.md)。

- ◐ DEV-053 [修復點] [P0] [Production Migration + Admission Complete／Production L4 Pending] Managed identity invalidation application registration補正
  - 來源 ID：`Jenfu-Platform / DEV-014 / 014-APPLICATION-REGISTRATION`；本地以DEV-053承接OrgMaster registry契約缺口。
  - 結果：migration 017接受active governance的`applicationId／id`雙欄並強制`platform／orgmaster` mandatory consumers；新row pending revision 1，existing evidence不重置。
  - 發布：exact 001–016→017與source-matched runner已套用及重播；receipt固定17 rows，後續ordinary release只允許完整001–017 unchanged。
  - 驗證：[DEV-053 spec](specs/DEV-053-invalidation-application-registration.md)；D53-01～03 PASS、release gates 77／77、abort 6／6、full regression 875 PASS／1 skipped、client／server build及DB boundary PASS。
  - 計入交付：是（migration 017與雙admission交付完成；DEV-014整體仍待provider L4）。
- ✓ DEV-052 [修復點] [P0] [RD／QA-QC／Production Complete] Managed identity lifecycle producer contract補正 · [規格](specs/DEV-052-managed-identity-lifecycle-producer-contract.md)
- ✓ DEV-051 [開發點] [Production authority switch + AI-PDM L4 Complete] [P0] [RD／QA-QC／Production Complete] AI-PDM 單一員工權限來源切換控制面 · [規格](specs/DEV-051-single-employee-entitlement-authority-switch.md)

- ◐ DEV-050 [交付點] [Production Released／Canonical-first Correction Released／Workspace L4 Partial] [RD Implementation Complete／Architecture Finalized R2＋Release Amendment／Local QA-QC Passed] 員工編號或公司 Email 單一 Google 身分登入
  - 摘要：Google 驗證後以 stable key 核對本人 current JFS／exact primary Email；新增 private 同快照讀取與 OrgMaster 專用 session view，不改共用 identity view 或 owner 公開契約，不新增帳號、attempt、搜尋 resolver。
  - 來源 ID：`USER-2026-09-17-CLOUD-IDENTITY-FREE-DUAL-IDENTIFIER-LOGIN-BRIEF`、`USER-2026-09-17-DEV050-DEVELOPMENT-DOCUMENT`、`USER-2026-09-17-DEV050-ARCHITECTURE-CONFIRMATION`、`USER-2026-09-17-DEV050-RD-TECH-LEAD-OPTIMIZATION`
  - 父任務：DEV-049；僅替換 app-local 登入設計，stable identity、admission、zero-provider-write 與 SSO owner 公開契約不變。
  - 下一步：owner release、migration、DWD、admission、managed link與canonical-first correction皆已完成；Workspace工號callback及AI-PDM `PDM-W-E`亦已關閉，只補Free-only／無Gmail fixture、negative／rate／race及AI-PDM兩個Free target cells。
  - 阻塞 / 恢復條件：OrgMaster current revision=`orgmaster-prod-fda3dbbe8347`且Workspace Google-first／工號起手→AI-PDM、reload、權限與global logout均有current evidence；仍缺既有核准的Free-only／無Gmail fixture與完整negative／rate／race矩陣，不重做未漂移migration、link或admission。
  - 證據：`npm run test:dev-050` 39／39、`qc:dev-050:contract` 6／6、隔離 PostgreSQL 18.4 D50-01～04、正常建置入口瀏覽器 1440／390 viewport、`qc:dev-047:contract`、`qc:dev-049:contract`、`test:dev-013`、`test:dev-047`、`npm test` 209 files／863 passed／1 skipped、build與DB boundary PASS；fresh manifest 分別見 `qa/dev-050/contract/manifest.json`、`dev-050/postgres/manifest.json`、`qa/dev-050/browser/manifest.json`。無 provider／production write，臨時 runtime 均清理。
  - 計入交付：是（Production source已發布；provider L4 pending）

- ◐ DEV-049 [交付點] [Production Released／DWD + Admission + Single-employee Link + Canonical-first Correction Complete] [P1] [RD Implementation Complete／Local QA-QC Passed] 既有 Google 主帳號連結與員工編號登入
  - 摘要：員工已有公司 Workspace 帳號時，不再建立重複的 `jfs####@jenfu.com.tw`；JFS 固定為 OrgMaster login alias，管理者以 exact primary Email 將 Employee 連結至既有 Directory stable principal。
  - 來源 ID：`USER-2026-09-17-EXISTING-WORKSPACE-ACCOUNT-MAPPING-BRIEF`、`USER-2026-09-17-DEV049-ARCHITECTURE-FINALIZATION`
  - 父任務：DEV-047；ADR-007 已新增 2026-09-17 intentional replacement，Google Admin 外部生命週期與 OrgMaster zero-provider-write 邊界不變。
  - 下一步：DWD、provider、migrations、activation、managed link與canonical-first correction owner release皆已完成；只補LOGIN六案及AI-PDM C01／C02尚缺的Free、工號與negative／race cells。
  - 證據：`test:dev-049` 50／50、PostgreSQL D49-01～06、三 viewport browser、full regression 853 PASS／1 skipped、build與DB boundary PASS；owner receipt=`qa/dev-049/producer/owner-receipt.json`。
  - 計入交付：是
<a id="dev-048dev-013-013-s4-l3-orgmaster-env-managed-staging-owner-package"></a>
- ✓ DEV-048 [開發點] [L3 managed staging complete] [P0] [OWNER_READY_FOR_L3_BROWSER／releaseAuthority=false] DEV-013 `013-S4-L3-ORGMASTER-ENV` OrgMaster managed staging runtime與owner release package · [關聯規格](specs/DEV-013-orgmaster-sso-consumer.md)
- ✓ DEV-047 [交付點] [local完成／QA-QC通過／production release gated] [P1] [RD Implementation Complete／CAPA Closed 2026-09-16／Production Gated] 員工編號公司身分連結與登入別名 · [規格](specs/DEV-047-permanent-managed-identity-link-and-login-alias.md)
- ✓ DEV-046 [交付點] [Production Released／Scoped Local Browser QC Passed／Production Interactive UI Not Verified] [P1] [2026-10-07 Local Automated Gates Passed／Scoped Browser QC Passed] 統一清單明細工作台與可擴充關係拖曳框架 · [規格](specs/DEV-046-unified-list-detail-workbench-framework.md)
- ✓ DEV-045 [交付點] [local完成／回歸追蹤] [P1] [RD Implementation Complete／Browser QC Passed／Production Provisioning Gated] 員工帳號邀請與登入身分設定 · [規格](specs/DEV-045-employee-account-enrollment.md)
- ✓ DEV-044 [開發點] [local完成] [P1] [Local development only] 地端測試角色一鍵登入 · [規格](specs/DEV-044-local-test-role-one-click-login.md)
- ✓ DEV-043 [交付點] [local完成／回歸追蹤] [P1] [RD Implementation Complete／Browser QA-QC Passed] 員工明細登入身分與帳號治理入口 · [規格](specs/DEV-043-employee-identity-link-management.md)
<a id="dev-042單層功能工作台與可收合清單明細"></a>
- ✓ DEV-042 [交付點] [完成] [P1] [RD Implementation Complete／Browser QA-QC Passed／Merged to master] 單層功能工作台與可收合清單明細 · [規格](specs/DEV-042-single-layer-workspace-contract.md)
<a id="dev-041跨面板關係拖曳互動一致化"></a>
- ✓ DEV-041 [開發點] [完成] [P1] [RD Implementation Complete／Browser Native QA-QC Passed／Merged to master] 跨面板關係拖曳互動一致化 · [規格](specs/DEV-041-relation-drag-interaction-contract.md)
<a id="dev-040鉦富平台角色生效與-ai-pdm-既有使用者整合"></a>
- ✓ DEV-040 [開發點] [040-R2 production release完成] [P0] [R60 LIVE_VERIFIED／R78 RETAINED_LIVE／ordinary release boundary independent] 鉦富平台角色生效與 AI-PDM 既有使用者整合 · [規格](specs/DEV-040-jenfu-platform-entitlement-user-integration.md)
  - 阻塞 / 恢復條件：ID1A／ID1B皆無文件blocker；舊`ready=0 / missing_employee=4`只是歷史快照。production仍需owner-approved`human ready=3／3`、`legacy shared=1／login enabled=0`、`unresolved=0`、production issuer aligned與active policy，並另進release gate。
<a id="dev-039可組合規劃桌面與跨面板關聯配置"></a>
- ✓ DEV-039 [交付點] [完成] [P1] [Implementation Complete／QA-QC Passed／Merged to master／Current workspace baseline] 可組合規劃桌面與跨面板關聯配置 · [規格](specs/DEV-039-composable-planning-workspace.md)
<a id="dev-038流程職掌責任聯動規劃工作台"></a>
- ✓ DEV-038 [交付點] [完成] [P1] [Domain baseline complete／UI composition superseded／QA-QC consolidated into DEV-039／042] 流程－職掌－責任聯動規劃工作台 · [規格](specs/DEV-038-process-duty-responsibility-planning-workbench.md)

<a id="dev-037外部角色目錄與角色指派權責重整"></a>
<a id="2026-10-12-已撤銷指派操作切片"></a>
<a id="2026-10-07-發布版本辨識-ui-修正"></a>
<a id="同日續修草稿與版本內的指派可見性"></a>
<a id="2026-10-07-角色與系統矩陣-ui"></a>
<a id="同日續修智慧推薦員工"></a>
<a id="2026-10-08-production-release-receipt完成"></a>
- ✓ DEV-037 [開發點] [完成] [P0] [RD Implementation Complete／QA-QC Passed／Local Release Gate Pending／OrgMaster Only] 外部角色目錄與角色指派權責重整 · [規格](specs/DEV-037-external-role-catalog-assignment-governance.md) · [驗收](qa/DEV-037-production-release-2026-10-08.md)
<a id="dev-036雙視角責任規劃完整工作台"></a>
- ✓ DEV-036 [交付點] [完成] [P1] [RD Implementation Complete／QA-QC Passed／Local Release Gate Pending] 雙視角責任規劃完整工作台 · [規格](specs/DEV-036-duty-dual-perspective-workbench.md)
  - 阻塞 / 恢復條件：Current Phase 無產品 blocker；尚未授權 deploy／release。若後續需要工作台 mutation、schema／API／server／permission／persistence 修改，或要加入工作量、進階篩選及 drilldown，另開 DEV／回 PM，不得回寫本輪最小範圍。
- ✓ DEV-035 [開發點] [完成] [P0] [QA-QC Passed／Historical Local V1] 治理角色指派與安全發布閉環 · [規格](specs/DEV-035-governance-safe-management-loop.md)
<a id="dev-034組織圖內嵌工作事項責任配置模式"></a>
- ✓ DEV-034 [交付點] [完成] [P1] [R2 semantics retained／UI and DnD superseded by DEV-039／041／042] 左側主資料職掌清單與組織圖拖曳配置 · [規格](specs/DEV-034-org-chart-inline-duty-configuration.md)
  - 阻塞 / 恢復條件：既有Duty relation、primary transfer、pending same-ID、Undo／autosave／CAS仍是不可回歸domain基線；若要改變其語意，另開DEV並做ADR-008／009 impact review。
- ✓ DEV-033 [交付點] [完成] [P0] [RD Implementation Complete／Automated Gate Passed／Browser QA-QC Passed／Local Release Gate Pending] 手機唯讀與桌面編輯的產品能力邊界 · [規格](specs/DEV-033-mobile-readonly-desktop-mutation-boundary.md)
<a id="dev-032精簡自由管理辦法系統"></a>
- ✓ DEV-032 [交付點] [完成] [P0] [RD Implementation Complete / QA-QC Passed / Local Release Gate Pending] 精簡自由管理辦法系統 · [規格](specs/DEV-032-management-method-system.md)
<a id="dev-031同頁待處理來源欄與全職位展開式職掌編輯器"></a>
- ✓ DEV-031 [交付點] [完成] [P1] [RD Implementation Complete / QA-QC Passed / Mobile Editing Contract Superseded] 同頁待處理來源欄與全職位展開式職掌編輯器 · [規格](specs/DEV-031-duty-master-detail-editor.md)
<a id="dev-030異常職掌卡片精簡與點擊長按互動"></a>
- ✓ DEV-030 [交付點] [完成] [P1] [RD Implementation Complete / QA-QC Passed] 異常職掌卡片精簡與點擊／長按互動 · [規格](specs/DEV-030-duty-anomaly-card-press-interaction.md)
<a id="dev-029工作執掌責任配置工作台"></a>
- ✓ DEV-029 [交付點] [完成] [P1] [RD Implementation Complete / QA-QC Passed / Human Confirmed] 工作執掌責任配置工作台 · [規格](specs/DEV-029-duty-allocation-workbench.md)
<a id="dev-028工作執掌責任關係與永久移轉"></a>
- ✓ DEV-028 [交付點] [完成] [P1] [RD Implementation Complete / QA-QC Passed] 工作執掌責任關係與永久移轉 · [規格](specs/DEV-028-duty-responsibility-planning.md)
<a id="dev-027orgmaster-權限與審核治理中心"></a>
- ✓ DEV-027 [交付點] [完成] [P0] [Historical Local MVP] OrgMaster 權限與審核治理中心 · [規格](specs/DEV-027-orgmaster-access-approval-governance.md)
  - 阻塞 / 恢復條件：DEV-027 歷史 local MVP 無未結 blocker；DEV-037 OrgMaster-only 實作無文件 blocker。需要修改 AI-PDM、正式 IAM／DB／credential／deploy、超出 allowlist 或偏離 ADR-007／2A 時立即停止。
<a id="dev-026職位拖曳命中磁吸退出與渲染穩定性"></a>
- ✓ DEV-026 [開發點] [完成] [P0] [Intentional replacement 已完成] 職位拖曳命中、磁吸退出與渲染穩定性 · [規格](specs/DEV-026-position-drag-interaction-stability.md)
- ✓ DEV-025 [交付點] [完成] [P0] [本輪已完成] 組織層級與垂直層帶排版 · [規格](specs/DEV-025-organization-level-bands.md)
- ✓ DEV-001 [交付點] [完成] [P0] [本輪已完成] 組織架構圖畫布 MVP · `USER-2026-08-10-ORG-CANVAS`
- ✓ DEV-002 [交付點] [完成] [P0] [本輪已完成] 員工清單與多職指派 · `USER-2026-08-10-EMPLOYEE-ASSIGNMENT`
- ✓ DEV-003 [交付點] [完成] [P0] [本輪已完成] 職位右鍵選單與複製 · `USER-2026-08-10-POSITION-CONTEXT-MENU`
- ✓ DEV-004 [交付點] [完成] [P0] [本輪已完成] 三類主資料清單與獨立收合 · `USER-2026-08-10-DIRECTORY-LISTS`
- ✓ DEV-005 [交付點] [完成] [P0] [本輪已完成] 三類主資料新增與安全刪除 · `USER-2026-08-11-DIRECTORY-CRUD`
- ✓ DEV-006 [交付點] [完成] [P0] [本輪已完成] 三類主資料編輯 · `USER-2026-08-11-DIRECTORY-EDIT`
- ✓ DEV-007 [交付點] [完成] [P1] [本輪已完成] 三清單操作收進右鍵選單 · `USER-2026-08-11-DIRECTORY-CONTEXT-MENU`
- ✓ DEV-013 [交付點] [完成] [P2] [本輪已完成] 樹狀圖節點寬度縮至 60% · [規格](specs/DEV-013-orgmaster-sso-consumer.md)
- ✓ DEV-014 [交付點] [完成] [P2] [本輪已完成] 移除節點內下層方向圖示 · `USER-2026-08-11-ORG-NODE-DIRECTION-ICON`
- ✓ DEV-015 [交付點] [完成] [P1] [本輪已完成] 組織圖本機文件操作 · `USER-2026-08-11-ORG-DOCUMENT-ACTIONS`
- ✓ DEV-008 [交付點] [完成] [P0] [本輪已完成] 員工、職位、部門資料模型收斂 · `USER-2026-08-11-ORG-DATA-MODEL`
- ✓ DEV-009 [交付點] [完成] [P1] [本輪已完成] 三清單 UI/UX 互動一致性 · `USER-2026-08-11-DIRECTORY-UX-CONSISTENCY`
- ✓ DEV-010 [交付點] [完成] [P1] [本輪已完成] 三清單唯一主檔與關聯細節層 · `USER-2026-08-11-DIRECTORY-MASTER-DETAIL`
- ✓ DEV-011 [交付點] [完成] [P0] [本輪已完成] 同一職位多人任職與任職細節層 · `USER-2026-08-11-MULTI-ASSIGNEE-POSITION`
- ✓ DEV-012 [交付點] [完成] [P1] [本輪已完成] 既有職位手動改部門 · `USER-2026-08-11-POSITION-DEPARTMENT-EDIT`
- ✓ DEV-016 [交付點] [完成] [P1] [本輪已完成] 部門刪除改為警示可執行 · `USER-2026-08-12-DEPARTMENT-DELETE-WARNING`
<a id="dev-017正式組織圖職位樹與部門分組整合"></a>
- ✓ DEV-017 [交付點] [完成] [P0] [本輪已完成 RD] 正式組織圖：職位樹與部門分組整合 · [規格](specs/DEV-017-position-tree-department-groups.md)
- ✓ DEV-018 [交付點] [完成] [P1] [本輪已完成] 部門轉移刪除按鈕可執行與錯誤回饋 · `USER-2026-08-12-DEPARTMENT-TRANSFER-DELETE-NOOP`
<a id="dev-019職務兼任風險視覺監控"></a>
- ✓ DEV-019 [交付點] [完成] [P1] [本輪已完成] 職務兼任風險視覺監控 · [規格](specs/DEV-019-dual-role-risk-visual-monitoring.md)
<a id="dev-020組織架構多草稿與版本比較"></a>
- ✓ DEV-020 [交付點] [完成] [P1] [本輪已完成] 組織架構多草稿與版本比較 · [規格](specs/DEV-020-organization-version-workspace.md)
- ✓ DEV-021 [交付點] [完成] [P0] [本輪已完成] 主職、兼任與直屬主管路徑（行政核准暫緩） · [規格](specs/DEV-021-primary-role-administrative-approval-route.md)
- ✓ DEV-022 [交付點] [完成] [P1] [本輪已完成] 左右側欄關閉與快捷鍵一致性 · [規格](specs/DEV-022-panel-dismissal-shortcut-consistency.md)
- ✓ DEV-023 [開發點] [完成] [P1] [本輪已完成] 取消組織圖職位 Delete 快捷鍵 · `USER-2026-08-16-CANVAS-DELETE-GUARD`
<a id="dev-024右上角版本模式狀態顯示"></a>
- ✓ DEV-024 [開發點] [完成] [P1] [本輪已完成] 右上角版本模式狀態顯示 · `USER-2026-08-16-WORKSPACE-MODE-STATUS`

<a id="dev-058-federated-role-catalog-central-assignment"></a>

## DEV-058：B 方案動態角色目錄與集中人員指派

[規格與雙方責任](specs/DEV-058-federated-role-catalog-central-assignment.md)／[24項目的、狀態與證據](qa/DEV-058-dynamic-role-assignment-validation-plan.md)。任用人控、系統提醒；授權／資料安全／回復控制保留。r14／r15組合支持本機24目的PASS；r16完成代理來源資格修正；R17完成公司Google正常代理、PDM判權及legacy planning讀回，臨時IAM／localhost／私有ADC／runtime均清理。R18由AI-PDM以合法SLDPRT＋STEP完成QA50 multipleBindings；R19補齊model-basis及baseline create／release的Principal、必要能力AND、company fence與同交易audit，25個隔離HTTP案例PASS，QA50本機工程判定PASS。DEV-058為RD Implementation Complete／Local QA PASS／Not Released；正式reader／writer未完成，正式migration、部署及正式業務資料寫入仍排除。

## DEV-057：身分與權限發布契約邊界

- 2026-11-24 / ProJED DEV-139 scope 1 source preparation：owner v3 profile binds the exact `projed-prod-runtime` caller email／UID for the existing OIDC verifier; audience remains the OrgMaster public origin. Source only; no runtime deployment, IAM／Secret, role, private-content access, or mapping change.
- 2026-11-20 / ProJED DEV-139 §4.2.1：069 外部申請、先審核後 provider-pair 綁定、管理頁核准／拒絕／停用恢復、版本化只讀 consumer 與獨立64→65發布recipe，沿[現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-dev-139-external-qualification-producer--2026-11-20)。本輪為 source／isolated 交付，未正式啟用。

- 主責／來源：ORGMASTER/DEV-057；來源JENFU/DEV-015；consumer AIPDM/DEV-121。
- 節點：既有DEV-057本輪Principal-only授權出口已完成；架構／高風險交易責任維持原契約，業務延期由AIPDM/DEV-122獨立追溯。
- 施工及驗收：[唯一現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md)；正常授權不保留bridge、雙軌、legacy authority、本機ACL或逐人marker。人類與管理員依真實AAL1及有效grant/scope工作。
- 階段／下一步／證據：以上方 Principal-only 現行續接及 JENFU/DEV-015 盤點為準；舊本機、已發布、失敗與未完成證據保持當輪結論，不以文件更新改寫。AI-PDM 一般業務 lifecycle／附件延至 AI-PDM/DEV-122且NOT_PASS，不阻擋已依頂部結案投影完成的本輪OrgMaster正式授權出口；剩餘文件收尾不新增Production驗證。
- DEV-014 lifecycle v2 owner exit (2026-10-06): OrgMaster has completed the protected-source default-off release and full 31-row checksum replay (applied=0), separate runtime-only enablement (UNCHANGED_VERIFIED / zero DDL), exact-minute Scheduler provider readback, and inactive / completed-receipt stability / restore, epoch and session checks through the normal verified Principal path. This closes only the OrgMaster lifecycle-worker owner slice; both owner receipts explicitly retain productionL4=false and fullDev014Complete=false. JFS9014 PDM denial is the expected missing application profile; DEV-015 remains completed. JENFU DEV-014 final documentation/CI/merge delivery is tracked in the Platform closure matrix. Do not infer whole DEV-014 / DEV-015 completion or a historical all-cases PASS. See the [OrgMaster owner-exit QA](qa/DEV-057-lifecycle-enabled-startup-correction-2026-10-06.md) and its [receipt/hash projection](qa/evidence/DEV014-ORGMASTER-OWNER-LIFECYCLE-EXIT-20261006.json).
- 原詳細段落及決策：[HISTORY_ONLY任務快照](dev_task-history-2026-10-03.md)；不使用其中舊七步、雙版或AAL2強制作新指令。
- CA／PA：2026-10-03已將current契約與歷史分離，同步map及dev-pm文件治理；只算文件／skill措施實作，不計Principal-only產品PASS。

## DEV-050：員工編號或公司 Email 單一 Google 身分登入

狀態：`Production Released / Canonical-first Correction Pending / Workspace Target Partial Evidence`
文件成熟度：`RD Implementation Complete / Architecture Contract Implemented 2026-09-18`
架構審查：`Architecture Finalized — R2 / Implemented and Verified / 2026-09-18`
節點類型：交付點；優先級：P1；風險：High（首次身分綁定及登入授權）
父交付點：DEV-049；相容基線：DEV-047／ADR-007
計入產品交付完成：是（本機實作及 QA／QC 已通過；正式環境 activation 仍不計入）。
來源：`USER-2026-09-17-CLOUD-IDENTITY-FREE-DUAL-IDENTIFIER-LOGIN-BRIEF`、`USER-2026-09-17-DEV050-DEVELOPMENT-DOCUMENT`、`USER-2026-09-17-DEV050-ARCHITECTURE-CONFIRMATION`、`USER-2026-09-17-DEV050-RD-TECH-LEAD-OPTIMIZATION`。

### 產品與架構摘要

單一權威契約：[DEV-050-dual-identifier-managed-login.md](specs/DEV-050-dual-identifier-managed-login.md)。本段只作任務索引，不複製 API／驗收全文。

- 使用者輸入 current JFS 或已連結公司 primary Email，最後驗證同一 Google principal；員編不另設密碼、OrgMaster 不建立帳號或購買 license。
- 採 token-first：Browser 直接開 Google，既有 session exchange 攜帶輸入；server 以已驗證的 stable key 找本人後核對，不能以輸入搜尋他人。
- 不採 HMAC attempt、60 秒 app TTL、Email／員編 resolver、optional shared core 或 production test port。補 private snapshot 核對 token＝live＝stored Email，沿用既有鎖／receipt，以最多一次受控重讀重試處理 revision conflict。
- forward migration 014 新增 OrgMaster 專用 session view 與最小 SELECT grant；不 replace 共用 view、不改 001～013 或 owner 公開契約。principal repository 接線涵蓋新／既有 session 及本 app SSO callback。
- 有 identifier 的 request 即使 principal 已 active，也必須核對；不符不能退回 legacy。無 identifier 僅維持既有 canonical 登入，不得首次 bind。
- managed UI 一個輸入欄／Google CTA，legacy password 收合但不刪；SSO handoff 仍優先，不改平台 owner contract。
- Google Admin／licensing／provider write仍不在本輪範圍；正式migration／activation／deploy依DEV-040 §36與fresh exact Production L4 authorization執行。

### 接手條件與驗收

- [x] 文件 G1：父 receipt 16 個 controlled source＋3 個 evidence hashes 相符；保留 receipt 原 source，不冒充目前 HEAD 或 DEV-050 測試。
- [x] 文件 G2：private 同快照 read、mandatory app-local guards、SQL revision-before-receipt 的有限 retry／post-read 契約已固定。
- [x] 文件 G3：正常 App 入口 browser、test-build-only Firebase 替身、真 HTTP／PG 證據分層及舊 gate 更新範圍已固定。
- [x] 文件 G4：新 app-only view 八欄／version／ACL 與 principal repository 接線已固定，保留 shared rows／ACL；撤回前版 replace-view 方案。
- [x] RD 依 spec §8 S0～S4 實作；targeted／相容 contract、PG、正常入口 browser、full regression、build及 boundary fresh PASS。
- [x] 本機產品 QA／QC evidence 已產生並核對 cleanup。
- [ ] 發布OrgMaster canonical-first correction，確認new revision／100% canonical traffic，再完成Google／工號、Free、deny-path、OrgMaster target及global logout的full Production browser matrix。

文件已完成 R2 架構修訂與產品落地；上述勾選代表本機產品與自動化 QA／QC gate PASS，不代表正式 Google provider、production migration、activation、deploy 或 release 已執行。

### Spec Impact、後續與紀錄

`Intentional replacement / Local Implementation Complete`：DEV-050 已替換 DEV-047 A9／DEV-049 §9 的 app-local public alias lookup，不修改 owner 公開契約；production 上線仍受 release gate 約束。

Future capsule：Google Admin 授權營運、primary Email 更名的受控恢復、legacy password 移除均 `Future Phase Captured / Not Requested`。既有 refresh 不等於更名修復；另需設計與操作範圍，詳見 spec §10。

- 2026-09-17 技術主管優化：撤回前版過早的 Architecture Closure PASS／P0-P1=0，校正為 RD Contract Ready；以 stable-key 本人核對取代 attempt／新 resolver，補足安全分支、相容與驗收。
- 2026-09-17 前版定案（已取代）：曾規劃 replace shared view／shared core／UI port，並宣告 P0-P1=0；R2 查出 Email 相等鏈、SQL 重試順序與 shared consumer 邊界有實質缺口，不再沿用其 PASS 結論。
- 2026-09-17 R2：改 private 同快照 read、mandatory app-local verifier／有限 retry、新 app-only view；補 repository／舊 gate allowlist 與正常入口 evidence。狀態為 Architecture Finalized R2／Design Review Only，產品未實作。
- 2026-09-18 RD implementation：完成 private 同快照 read、mandatory verifier／一次 revision retry、014 app-only view、Auth API double-epoch、dual-identifier UI 與 legacy disclosure；targeted／contract／PG／browser／full regression／build／DB boundary 均 PASS，production 仍 gated。
- 2026-09-18 Production L4 G2 recovery：run `35307497175`已套012–014；candidate session因`app_sessions` runtime ACL缺失安全停止。DEV-040 §37新增forward-only 015與exact 012–015 recovery。舊v1 source-bound root／failed capsule只保留歷史且不可重用；現行human authorization v2只綁production target、resources、allowed／forbidden actions、risk與expiry，fresh source與release provenance由machine receipts精確綁定。
- 2026-09-18 release correction local gate：DEV-040 owner 62／62、abort 6／6、DEV-050 39／39＋contract 6／6、full regression 863 passed／1 skipped、DB boundary、雙build與diff check PASS；owner report=`output/dev-040-r2/s1b/DEV040-R2-S1B-20260918T030624987Z-13CD50E6/owner-report.json`。正式provider evidence仍待有效production-scope authorization與fresh machine evidence；source SHA改變本身不要求新人類授權。
- 2026-09-17 先前版本：由 Brief 補成架構文件；其成熟度與 attempt／014 決策已被本次修訂取代，歷史文字不再作直接實作依據。
- 下一步：不新建重複DEV；完成migration 015 review／push後，在有效production-scope authorization下重建新OrgMaster revision的source／runner／migration／artifact／candidate provenance，再依001～015 exact ledger執行owner-native migration／candidate／activation／驗證。

使用思考習慣：#第一性原理、#多層次分析、#驗收閉環

## DEV-049：既有 Google 主帳號連結與員工編號登入

狀態：`Production Released / DWD + Admission + Single-employee Link Complete / Canonical-first Correction Ready`
文件成熟度：`RD Implementation Complete / Architecture Contract Implemented 2026-09-17`
節點類型：交付點；優先級：P1；風險：High
父交付點：DEV-047；責任邊界：ADR-007
是否計入產品交付完成：是（本機開發完成；production activation 不計入）
權威文件：[DEV-049 spec](specs/DEV-049-existing-google-primary-account-link.md)
來源：`USER-2026-09-17-EXISTING-WORKSPACE-ACCOUNT-MAPPING-BRIEF`、`USER-2026-09-17-DEV049-ARCHITECTURE-FINALIZATION`、`USER-2026-09-17-DEV049-RD-TECH-LEAD-DOC-OPTIMIZATION`
查證基準：`codex/dev-049-existing-google-account@b839003c4f0bcebb282d02d927a0fb5e5c5f065b`＋controlled tree `3d04c52fc648e2b061a13286b606e0f74a22e0c13fc07b15e3659aab18e8ba1a`

### Human Decision 與驗收成果

- 員工已有公司 managed account 時重用既有 principal；例：`JFS0005 → jedchang0308@jenfu.com.tw`，不另建 JFS 衍生 Google 帳號。
- JFS 是 OrgMaster login alias；Google primary Email 是可變名稱；Directory customer＋user ID 與 Firebase issuer＋subject 各自為 stable key。
- Google Admin 負責帳號、密碼、MFA 與 license。OrgMaster 僅 exact read、關聯與稽核，provider write=0；只接受同 configured customer 的公司 daily managed user。
- 一般 Employee UI 可完成 lookup／preview／confirm；首次 JFS 登入能經 verified Google token／canonical admission 建 session。錯 actor、衝突、provider facts 改變、版本變動與失效帳號均 fail closed。

### 實作成果與下一步

- 前版 Architecture Closure PASS 漏列的 local revision 自衝突、PG row／DTO 不相容、receipt replay 次序、pending 首次登入循環及 migration release 邊界，已依 spec §2 A1–A6 完成修復。
- 架構定案：assignment revision 與 file CAS 分離；typed repository DTO；receipt-first／actor-bound／stable-key readback；交易 current-state fence；pending hint→live bind→canonical principal 重查。
- 不增 provider service、generic repository framework 或新 table；共用 DEV-047 QC runtime lifecycle。正式 migration／activation 只可依 DEV-040 §36～37 的受控012～015 transition；一般 app release維持001～015 unchanged、零DDL。
- spec §11 S0→S5 已完成；新增 owner-only `jenfu.managed-login.v1` route、migration 013 routines、CAS receipt與lifecycle barrier，確切契約仍只在權威 spec 維護。
- 2026-09-21 DEV-014 re-entry 已修正正式 Directory credential：canonical five-key config、runtime ADC→專用 signer IAM Credentials `signJwt`→read-only OAuth token，並加入只擁有 signer 與 signer-level Token Creator 的 app-owned Terraform；不建立或保存 service-account key。Google Admin read-only核對固定customer ID=`C015t4buc`及有效超級管理員delegated subject=`jedchang0308@jenfu.com.tw`；signer、唯一read-only DWD grant、runtime config與base deploy均已完成provider readback。
- 2026-09-21 DEV-049 production admission operator已完成own-bucket evidence amendment：Production fail-seeking execution `orgmaster-prod-migration-runner-ct65x`在DB mutation前以`MIGRATION_GCS_METADATA_FAILED`停止，證明migrator不可跨owner bucket讀receipt，Job已回復baseline。現改由受控operator先驗origin raw SHA，再以create-only建立OrgMaster own-bucket byte-identical mirror；operation固定origin＋mirror＋source／artifact／SHA，runner只讀own bucket並重驗完整conformance，DB evidence仍保存origin ref＋SHA。禁止新增跨bucket IAM、人工SQL、新Job、runtime DDL與sibling core access；targeted admission tests 5／5 PASS，待fresh immutable runner image及Production apply／replay。
- 2026-09-21 DEV-014 protected release補強：DWD Terraform加入source／foundation／operator provenance；machine plan gate固定四地址configuration、runtime `prior_state` exact enabled readback與三個managed change地址，避免把plan-time已完成的data read誤當`resource_changes`。owner finalize發布`jenfu.dev014.consumer-conformance.v1`，admission runner在DB前驗三份raw-object SHA、schema、source、artifact及content hash。focused gate目前17／17 PASS；production apply須使用merged clean source及provider-readback saved plan。
- P0／P1 設計待決項=0；一般產品、managed-link operator apply＋replay與base release已完成。2026-09-22 canonical-first correction已通過local gate；Platform correction已發布並取得Workspace→AI-PDM partial evidence，OrgMaster correction仍待owner dispatch。

### Spec Impact 與本輪證據

`Intentional replacement / Local Implementation Complete`：ADR-007 2026-09-17 amendment 與 DEV-047 replacement note 同步；取代 JFS-derived Email／lexical mismatch，補齊 candidate、confirm、首次登入與 Platform owner producer契約。DEV-047 stable-key、cardinality、tombstone、lifecycle、sync、role admission 與 production gate 維持。

本輪歷史 evidence：targeted 50／50、contract 6／6、task-owned PostgreSQL 18.4 D49-01～06、real Chromium local fixture三viewport、full regression 853 PASS／1 skipped、build及DB boundary皆PASS；fresh PG重驗修正QC fixture同timestamp約束後重發owner receipt，SHA-256=`79a489833141d7773f845ba1e8cb608d1be9faf4276be9e344e1e102ee5b23b7`、controlled tree=`3d04c52fc648e2b061a13286b606e0f74a22e0c13fc07b15e3659aab18e8ba1a`。2026-09-21 keyless DWD correction重驗：targeted 55／55、contract 7／7、full regression 875 PASS／1 skipped、TypeScript／build／DB boundary／Terraform validate皆PASS；release profile及admission operator補正後DEV-040 owner tests 68／68、abort 6／6與雙build再通過。2026-09-22 managed-link correction另通過operator 5／5、DEV-040 release tests 82／82、abort 6／6、full regression 875 PASS／1 skipped、DB boundary及production build；Production apply＋replay及baseline restore均已完成。Canonical-first correction另通過DEV-049 56 tests、full 876 tests、DEV-049／050 contract、DB boundary與production build。

### Future Phase Capsule

`Future Phase Captured / Not Requested`：自動建立 Cloud Identity 帳號、Workspace license 配置、一般 unlink／rebind 皆需另立 DEV 與人類決策；此處不展開或授權。

使用思考習慣：#第一性原理、#證據基礎、#驗收閉環
