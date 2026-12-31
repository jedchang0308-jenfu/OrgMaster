# DEV-057：Principal 身分與角色發布（現行契約）

<a id="login-eligibility"></a>

## Platform DEV-023 P1-1 本人登入資格（隔離候選）

[143](../../db/migrations/143_dev057_principal_login_eligibility.sql) 供 Platform 後端用已驗證的 `issuer`、`subject` 呼叫 `orgmaster_contract.read_principal_login_eligibility_v1(text,text)`。只開放既有 Platform runtime，保留原始查詢 ACL 與舊契約。不可由前端傳入任意查詢對象，不接受 email 或員工編號替代。

- 唯一列的 `contract_version` 固定為 `orgmaster.principal-login-eligibility.v1`。逐字核對 `principal_issuer`、`principal_subject`，用 `principal_id` 綁定本人。`principal_kind` 表示永久歸屬，舊版僅員工映射沿 employee。已連結員工的 personal 仍為 personal。
- `employee_id` 和 `mapping_version` 同時存在才有該登入對的有效員工映射。依 `observed_at` 及 `employee_valid_until` 限制期限。空截止表示來源未提供排定的下一個邊界，仍須檢核原工作階段期限、撤銷與版本。`projed_revision` 只表示原有 ProJet 准入仍有效。任一資格不可替代另一項，私人登入對不可繼承另一登入對的員工關係。
- 未知、主體衝突或無有效資格回零列。錯誤、異常多列或格式不合時停止授權，不降級到個人登入。登入及恢復由 Platform 另核對 Principal 狀態、授權版本及同意範圍。各站仍依原生規則逐次判權，逐邀請核對外部資格與到期，不以登入、入口可見性或員工關係授予業務權限。
- `npm run test:dev-057:login-eligibility:postgres` 用獨立 PostgreSQL，組合合成輸入、原始映射與資格判定 SQL 及完整 143。Platform 可重用 [withLoginEligibilityFixture](../../scripts/lib/dev057-login-eligibility-fixture.mjs)。已接入既有 Production Source QC 的隔離資料庫。完整發布序列、正式資料及真人跨站驗收另計。143 尚未納入正式發布包，先保留舊讀取路徑，未套用或啟用新契約。

<a id="unified-pdm-qualification"></a>

## 中央員工關係與 PDM 資格統一（2026-12-08，實作中）

同一資格事實只保留一個可寫權威，同一資格只保留一套有效判定。OrgMaster 擁有員工關係、角色指派與有效期；AI-PDM 擁有角色能力定義及 PDM-only 帳號生命週期。後者是獨立停用能力，不能由中央角色恢復或忽略；它透過唯一 owner 投影納入共用資格結果。只讀契約適配及登入 Session 快照不是另一份可編輯資格，不能自行放寬或重算中央角色。

090 以有效中央 publication／managed identity 與既有已確認關係組成同一份精確 Principal／Employee 映射；原 immutable owner、provider pair、UUID 與原始資料不改寫，不以 Email 合併。已確認關係延用原 personal Principal，PDM 不再要求另一套 employee owner reservation。不同 Employee 衝突拒絕；原生帳號的明示 admission、完整 alias、帳號類型、在職、時效與 lifecycle fence 保留。

登入、使用者管理及 publication timeline 共用 accounts／grants evaluator。V5／V6 與既有 mapping／typed account view 保留 ABI，改為同一 evaluator 的適配入口；舊獨立 temporal mapping evaluator 移除。管理清單改讀與 Session authority 相同的 V6。PDM 本機停用狀態只由 PDM 113 的 `ai-pdm.principal-login-state.v1` 提供，OrgMaster 不讀 PDM core；查不到契約代表無法取得，不得當作無權限或允許。

ProJED 單一 App 停用不再撤銷中央員工關係。實際員工／Directory 失效保留原本單向停用與稽核；關係異動接既有 PDM revoke-before-publish，未完成撤銷不得提交，managed refresh 的影響範圍包含原 personal Principal。日常業務沿用 Session 快照與本地撤銷判定，並受下一個已知生效／到期界線限制。

發布依賴順序為 PDM 113 契約與 consumer，再發布 OrgMaster 090；本切片尚未正式發布。隔離入口 `scripts/test-dev057-unified-pdm-qualification-postgres.mjs` 要求明確 PDM／ProJED source checkout，資料及登入 proof 為合成，不能宣稱 Han 本人正式登入。完成條件包含實際 PDM 登入與舊 Session 撤銷、身份／UUID／資料保留、原生正反例、來源封裝與必要 CI；本機實作及隔離案例已完成，required CI 待確認；PDM 前置交付為 [AI-PDM #664](https://github.com/jedchang0308-jenfu/AI-PDM/pull/664)。

090 封裝沿 `--dev057-unified-pdm-append`，接受完整 86→88（依序追加既有 089 與 090）或 87→88（只追加 090）；既有 prefix 逐筆不變，088／089 封存格式不改。正式 readback 於 2026-12-10 確認現役 release 仍為 86 筆，因此不可假定已合併的 089 已發布。Runner 只接受精確 ledger 86／87／88，收據要求完整 88 筆，applied 上限由已驗證計畫的 pendingMigrationCount（2／1）決定；未知筆數、歷史 hash／順序漂移及超額 applied 均拒絕。不新增正式 SQL、IAM 或自由目標入口。PDM 113 為前置契約，缺少時遷移交易失敗，不啟用半套資格。

本機 task-owned PostgreSQL 最新 49 項通過：共用角色資格、同 Employee 多來源合併與不同 Employee 衝突拒絕、僅中央關係即有效、原 PDM native 首登讀回／重播保留 UUID、Google／verified Firebase pair、PDM-only 停用／到期／離職、ProJED-only 停用隔離、角色撤銷與時效界線、Directory 失效、正常撤權 prepare→publish 與缺回執拒絕，以及最終 profile／owner／UUID／看板角色／業務資料逐列不變。上游 Google／Directory 為合成證明，沒有正式寫入或本人登入證據。

<a id="central-employee-classification"></a>

### 2026-12-07 中央員工關係共用於分類與 ProJED 登入

`/api/orgmaster/users/v1` 與 `/api/orgmaster/projed-users/v1` 沿既有 verified session／管理員檢查，以目錄已取得的精確 Principal 共用 `projectUserEmployeeRelationships`。088 新增 `orgmaster.principal-employee-relationship.v1`：沿已生效中央 publication／managed identity、期限、在職及 lifecycle 的 `v_active_principal_mappings_v1`，相容 082 已確認的原 personal Principal 員工關係。多來源同 Employee 合併，不同 Employee 為 CONFLICT；不使用 immutable kind、草稿、姓名、Email 或 AVAILABLE 候選推定員工。

兩個目錄 additive 回傳 `employeeRelationship: { status: ACTIVE|NONE|UNAVAILABLE|CONFLICT, employeeId, observedAt, source?: CENTRAL|CONFIRMED_LINK }`。NONE 與無法取得／衝突分開；原兩值目錄 kind 僅作相容投影，列表／篩選／明細依中央欄位，舊回應缺欄位仍待確認。清單「員工關係」欄對兩種 ACTIVE 來源統一顯示「員工關係有效」，NONE／UNAVAILABLE／CONFLICT 分別顯示「無有效員工關係」／「無法確認」／「關係衝突」，不以舊 ProJED 連結狀態推定有效性。「查看」詳細資料才顯示來源為「中央員工關係」或「管理員確認連結」。中央 ACTIVE 時明細說明 ProJED 登入自動套用，隱藏逐人確認／停用連結按鈕；App 停用／登入資格仍獨立。沒有 native 關係而沿 082 的原帳號保留已確認關係及原管理命令。

ProJED 點查 wrapper `orgmaster.projed-employee-relationship.v1` 額外核對 active admission、immutable Google provider pair 及精確 subject，僅開既有 runtime 點查權限。Main／Quick／managed Calendar 一律使用同一 owner 判定，不以原 personal／employee kind 決定；缺少契約或衝突拒絕登入。員工資格只讓既有 membership／角色能力生效，不能自動加入看板，明確 external 邀請撤銷及資格限制保留。

088 在中央有效關係來源變動的同交易及原 ProJED mutex 中，比較變動前後有效 Employee／狀態／期限，只撤銷受影響 subject；失去撤銷 hook 時整筆回復。nested statement 使用 depth-scoped snapshot；已發布 identityLinks 下一生效／到期時間限制普通與 remembered Session，避免長效快照跨越已知的關係變更，日常使用沿登入快照。升級時撤銷既有 ACTIVE 員工快照一次，重新登入以新契約編譯；不改 owner／provider pair／UUID／成員／角色／內容。

封裝沿 `--dev057-central-employee-append`，完整 manifest 86 entries，前 85 條 SQL／hash 不變，僅新增 088。planner 只接受 85→86；runner 只接受既有 ledger 85／86；receipt 要求 ledger86／最多 applied1，保留跨 DB 拒絕與 source／CI／tool image 綁定。先發布此 owner，再發布 ProJED consumer，不手動執行正式 SQL 或逐人重綁。

驗證沿原 unit／PostgreSQL／無頭 Edge：分類切頁／直接進入／重載一致，中央有效者不送任何確認寫入；Main／Quick 首登及重登保留三人 UUID／原看板角色，未授權看板拒絕，撤權失敗原子回復及逐列資料一致。三人 UUID／Principal 與五個可見看板角色來自正式唯讀基線；實際重登入在 task-owned PostgreSQL，Google／SSO／看板 UUID 為合成資料。不能將此結果宣稱三人已完成正式 Google 登入或全部私人看板已全域盤點。

<a id="projed-employee-link"></a>

## ProJED 既有個人帳號的員工關係（2026-12-04）

原始失效：既有個人 Principal 已有共享看板成員資格，但 Directory 的 `directory_linked_pending_auth` 不會把該不可變 Principal 改為 employee；ProJED 因缺少員工／外部資格而排除共享看板。重新綁定 Email、重建帳號或改 canonical owner 均不是本修復的入口。

082 新增 `orgmaster.projed-employee-link.v1`，以原 personal Principal、Google immutable subject、既有 managed identity record 與 Employee 建立單一、可停用的關係。原 canonical owner／provider pair、SSO v4、ProJED UUID、成員角色及業務資料不重寫，不新增其他應用或行政資格。Email 僅供顯示，不能作為配對或命令依據。

管理員沿「使用者管理 → 明細 → ProJED → 確認員工關係」操作。沿用 verified human Session、exact-Principal OrgMaster admin、原 ProJED CAS、關係 revision、command UUID 與同交易 audit。伺服器先取得被授權的 Directory customer/user key，使用既有讀取配額即時確認 present，再於鎖內重驗員工、准入、managed state 與未完成 lifecycle。命令只接受 immutable identifiers 與 revisions，不接受瀏覽器傳入的 Directory 證明。重送先讀回並以相同命令去重。

關係異動與既有 `projed_contract.invalidate_google_sessions_v1` 在同交易完成；撤銷不可用時整筆回復。員工停用、Directory 停用／刪除、managed link／lifecycle 或 ProJED 准入失效均會停用關係並撤銷舊 Session；來源恢復不自動恢復關係。ProJED 在登入時只讀此 contract，仍以既有 membership／角色能力交集決定權限；Main／Quick 保存原 UUID，Calendar 重新擷取現行權利，邀請接受只採用已綁定且未撤銷 Session 的關係。

驗證入口：`npm run test:dev-057:projed-employee-links`、`npm run test:dev-057:projed-employee-links:ui`。指定 `ORGMASTER_DEV057_PROJED_ROOT` 與 `ORGMASTER_DEV057_PLATFORM_ROOT` 後執行 `npm run test:dev-057:projed-employee-links:postgres`，使用 task-owned PostgreSQL、真實兩邊 migrations／服務與 ProJED Session 交易；上游 Google／Directory 為合成證明，不能當作正式登入驗收。保留案例包含原 shared-member 失效、錯誤配對／拒絕、CAS／重送／競爭、Session 撤銷失敗回復、Main／Quick／Calendar／邀請及既有資料逐列一致性。

2026-12-04 發布封裝：沿同一 PR 接入 `DEV057_PROJED_EMPLOYEE_LINK_APPEND`，profile 為完整 79 entries；前 78 entries 的 SQL／hash 保留，唯一新 entry 為 082。正常入口 `npm run deploy:production -- --dev057-projed-employee-link-append`，必要的新 tool image 沿既有 rotation receipt 綁定。planner 僅接受 78→79，固定 runner 只接受 78／79 ledger，收據僅接受 applied 1／replayed 78 或 exact replay；原跨 DB 拒絕、exact source／CI／baseline 與控制均保留。普通零 DDL 發布不能套用新 SQL，不接受手動 SQL、其他 mode、IAM 變更或任意 bootstrap。正式執行／關係確認／資料保留與存取驗證以本次 owner release 收據及原任務記錄為準，不以封裝通過預先宣稱正式個案修復。


<a id="projed-user-directory"></a>
## 所有使用者與子系統資格管理（2026-11-25）

本切片沿 ORGMASTER/DEV-057，對應 ProJED/DEV-139。治理中心統一為「所有使用者」，頁內分「全部／OrgMaster／AI-PDM／JF-FMS／ProJED」。依 Principal 精確彙整同一身分，不以相同 Email 合併不同帳號；尚未首登的 ProJED 帳號仍有獨立列。身分僅「員工／非員工」：以 OrgMaster 的有效員工關聯判別，不依 Email 網域、ProJED personal/external 或角色名稱推導。個人與外部協作者同列非員工，外部資格保留在 ProJED 明細及原審核頁。

- `GET /api/orgmaster/users/v1` 是唯讀、no-store 的 exact-Principal OrgMaster app-admin 專用入口；使用與原管理端相同的 verified Session／epoch。自有 `read_user_directory_v1(jsonb)` 只彙整 OrgMaster 已發布身分／資格契約及 ProJED 最小帳號契約，無 sibling core、私人內容、上游即時 API 或新身份資料庫。查閱不必啟動 PDM／FMS runtime，本機重用現有隔離 SQL 與登入環境。
- 子系統資料失效／尚未提供時明示無法取得，不能顯示為停用或已取得資格。資格來源是現行 OrgMaster Session、PDM 既有最佳化 V5（資格語意與 V6 相同）、FMS V4＋准入及 ProJED 原帳號契約；清單不授予新權限，也不取代各 App 最終登入、工作區或資料授權。
- 保留左側治理選單、頁內系統分頁、搜尋／篩選與主清單；使用者側欄顯示各系統資格。ProJED 沿原 CAS 停用／恢復；其他 App 只導向既有角色管理，不建立跨系統停用開關。ProJED 分頁提供原外部審核入口，舊 `projed-users`／`external` deep link 相容。管理權、手機唯讀、未知結果先讀回再重送原命令及跨帳號清除仍有效。

- 維持現有註冊方式；本清單不新增管理員核准註冊條件。Google subject 是精確帳號鍵，Email 僅查詢顯示。個人身分與外部資格分開，登入資格不等於可存取公司／他人看板。
- 本機候選沿既有 sandbox 正常登入；新管理服務只從 middleware 已驗證的 request-scoped DB 取得連線，無 scope 直接拒絕，無正式連線 fallback。ProJED 帳號管理不依賴主組織文件的編輯／唯讀狀態；治理權限、手機唯讀及未確認命令限制仍保留。
- `GET/POST /api/orgmaster/projed-users/v1` 使用 verified OrgMaster Session；讀取與操作均限現行 exact-Principal OrgMaster app-admin direct grant。沿現有手機唯讀政策，不用 Employee／電子郵件推導管理權，無額外 IAM 或 provider API。
- 只讀 ProJED 提供的 versioned contract metadata，回傳帳號 ID、Google subject、Principal、Email、顯示名稱、啟用狀態、版本與資格狀態；不含 workspace／board／task ID、名稱或內容。公司管理員不因此取得私人內容。主站／Quick 的帳號、PWA、本機草稿和既有資料不改。
- 停用只影響 ProJED：原子更新其 account guard 並前進 revision，主站／Quick 舊 Session 立即失效；不刪資料、不全域停用其他 App。恢復前進新 revision，須重新登入；不復活舊 Session 或已停用／撤回的外部邀請。Employee／上游身分本身失效時，仍顯示不具登入資格。
- 命令採 UUID commandId、Google subject、opaque expectedRevision 與 disable/restore；verified actor 由伺服器提供。CAS、防並行覆寫、同交易 audit／receipt、防重送沿既有機制；首登與管理共用 subject lock，連尚不存在的 admission 也須序列化。未知結果先讀回，再以原 commandId 核對既有收據並回傳當前清單；不建立第二個命令或宣稱未知結果成功。

Schema 順序為 ProJED `0052_orgmaster_user_directory_v1.sql`，再 OrgMaster `070_dev057_projed_user_directory.sql`、`071_dev057_all_user_directory.sql`、`072_dev057_user_directory_optimized_grants.sql`、`073_dev057_bulk_principal_mapping_counts.sql`、`074_dev057_materialize_active_principal_publication.sql`。不改 070 已驗證 bytes；071 僅新增管理員 metadata reader。OrgMaster runtime 不得直接讀 ProJED core 或調用跨 owner contract，只能執行經 Session／admin 驗證的自有函式。既有 users append recipe 精確接受 65／66／67／68／69 → 70 筆（或完整重播），070 之前所有 entry／checksum 不變；正常入口仍為 `npm run deploy:production -- --dev057-projed-users-append --dev057-infra-ref=…`。保留舊 064／065／066 證據讀取、migration-only 相容性、required Source QC／來源保護及既有恢復。這是來源接線，不是正式執行授權。

2026-11-25 正式修復：#283 已發布，但實際管理員清單查詢在 v6()→舊完整 v5 view 逾時。072 僅 CREATE OR REPLACE 自有清單 reader，改呼叫 047 已最佳化的 v5()，只取 Principal ID；v6() 原本僅對舊 view 重標版本。所有管理員／Session、身分分類、其他子系統、私人資料與 CAS 不變，不增加權限、快取、JIT／timeout 或雲端容量。前版 bytes／ledger 不改。隔離真 PG 同資料深度相等，252→118 ms；14 項 allow/deny、隔離、CAS／replay／restore 通過。正式結果待本次正常發布後讀回。

073 將 AI-PDM 全量資格查詢內的身分映射計數按 Principal 一次彙總，保留原來的筆數比對、來源、有效期與授權條件。指定單一 Principal 的 reader 繼續以原方式查詢。Phase 結果來自同一次資料庫查詢，無跨請求快取。隔離 PostgreSQL 驗證比對完整目錄、全量與單人資格結果、函式身分與 ACL，並回歸既有非管理員拒絕、私人資料隔離及停用／恢復。正式效能依原入口登入後的實測記錄。

073 正式部署後，同一 API 三次回應 200，約 9.1、24.3、19.3 秒。較慢兩次落在 Cloud SQL CPU 約 95–100% 的時段。074 延續改善，只在原身分 view 內一次投影現行版本 ID 與發布版本陣列，供原有資格條件共用。隔離回歸比對 Principal mappings、Session 准入、目錄結果與 view 權限完全一致。

必要驗證重用現有自查：原 `npm run test:dev-057:projed-users` 保留 ProJED 契約回歸；統一清單涵蓋 `server/orgmasterUsers.test.ts`、`src/components/GovernanceUsers.test.tsx` 與治理容器測試，沿既有 Vitest／required CI 執行。`ORGMASTER_DEV057_PLATFORM_ROOT` 與 `ORGMASTER_DEV057_PROJED_ROOT` 指定受測來源後跑 `npm run test:dev-057:projed-users:postgres`，套用實際0052／070／071並驗管理員邊界、身分分類／精確合併與部分來源失效；原 CAS／撤權／回復案例保留。原 `verify-dev057-projed-users-ui.mjs` 僅是舊 ProJED 元件的相容性 fixture，不能當作統一清單 UI 證據；新介面另在保留的隔離候選走正常登入、桌面／390px、側欄停用／恢復與伺服器讀回。不宣稱正式端對端驗收，不新增 required gate。正式 migration／runtime 發布另依人類指定的環境與動作執行，本輪未部署。

> ProJED／DEV-139 同步修訂（2026-11-19）：本分支整合 `master@a8830e9fefb0c805eaa35dec2c10fa412f408f89`。master 既有 60-entry release prefix、001–064 SQL 與 PDM／FMS／行政權限流程保留；未發布的 ProJED draft 041／042／043 僅改名為 **065／066／067**，SQL bytes 未變。Git blob 已核對全部62份 master SQL、60-entry profile prefix 與三份 draft 內容不變。現行 profile 共 **63 entries**，ProJED 專用 `DEV057_PROJED_PRINCIPAL_APPEND` 僅接受 60／61／62／63 exact ledger prefix，普通發布仍零 DDL。舊段落中的 38→41 與 041–043 是歷史來源證據，不能用於本版正式套用。現階段僅 source integration，正式 migration、runtime／traffic、IAM／Secret 變更均未執行；required CI 與最新原生資料庫證據待本版跑完回填。

本輪 RD 自查：release／migration／owner-stage／tool rotation **243/243 PASS**，Principal HTTP／service／repository 與原登入 **63/63 PASS**、TypeScript、DB boundary `--base=origin/master` PASS。首次 release 207項有5項失敗：一項測試錯用錯誤碼、兩項歷史 master fixture 未切60-entry、兩項 sandbox Git讀取受限；已修正fixture／錯誤碼，取得執行核准後整批通過，未刪案例或放寬oracle。首次 HTTP loopback EACCES 後同案例取得 sandbox 核准再通過。這些是本機合成自查，未宣稱獨立 QC、真provider或正式驗收。

CI `44556790088` 的有效失敗保留：DEV-070 的行政任用／本機owner與PDM publication共用讀取仍固定60-entry，拒絕新完整63-entry。已集中為 `assertReviewedOrgmasterMigrationEntries`，只接受兩個已審核完整世代60／63；各append recipe仍維持自身exact bounds，不接受61／62部分bundle、未知追加或hash漂移。DEV-070歷史fixture明確切60份，現行local pending清單列065–067；修正後consumer相關54/54及runner18/18 PASS。未刪required案例、未放寬release來源或正式寫入授權。

CI `44557909267` 保留工具映像與isolated packaging的相同缺模組失敗：reader最初位於未封裝的完整release模組。已移到映像原有的輕量 `dev057-projed-principal-migration.mjs`，未擴張Docker依賴；既有closure測試補實際enrollment Job入口，consumer／runner65/65 PASS。本機packaging 6/7，完整import案例因本機未安裝lock指定的pg8.21.0 closure而未通過；不替換fixture或放寬版本，交現行required CI既有精確依賴安裝／image import重驗。這些修正未改動d48f435 native受測的SQL、server、fixture或lockfile，原生證據沿其原來源保留。

<a id="pdm-session-revocation"></a>

## PDM 有效權限異動先撤銷再發布

整合主控為 Jenfu-Platform 專案的 session，依 `JENFU/DEV-015#pdm-session-revocation` 定義跨系統順序與驗收。PDM 接收由 `AIPDM/DEV-121#pdm-session-revocation` 負責。[主控契約](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/99f37e82ee1c72a6c7b8525d4567c50d8b8785c0/ai-doc/specs/DEV-015-authentication-authorization-boundary-refactor.md#pdm-session-revocation)

- 沿用政策發布、active version 切換、有效指派與 lifecycle 事件／回執模式。既有行政異動派送可作參考，不能視為一般角色發布已接通 PDM。盤點並涵蓋影響 PDM 的任用新增、變更、撤銷、公司／專案範圍、委派、行政任用、身分停用及政策切換／回復。從變更前後的有效權限確定受影響 Principal，不依 email 或只依角色名稱。
- 凍結基線及預期發布版本，保存待發布事件與精確影響範圍，再通知 Platform。草稿、預覽及無有效差異的提交不觸發。加上對生效中或將來會改變快照的有效期資訊，供 PDM 登入選定上限。
- 對須消除撤權空窗的異動，依主控契約等待 PDM 的持久化撤銷回執，再在發布交易比對基線與影響範圍。若基線漂移，停止原操作的生效並重新準備；未能確定原操作結果時先按原 ID 讀回。發布成功後送出正式版本證據，供 PDM 安全恢復登入。跨服務傳送不持有長資料庫交易。
- 隔離驗收以正常產品入口走過新增／撤銷、共用政策切換、舊版本回復、無差異、到期、同範圍競爭和通知故障。證明缺 PDM 回執時待變更不生效、事件重送不再發布第二版、確認取消不留下無主登入阻擋。DEV-070 正式行政任用若影響 PDM，作為本切片的呼叫端納入，沿原 owner 契約。

| PDM 權限來源 | OrgMaster 入口與處理 |
| --- | --- |
| 發布一般任用、委派、公司／專案 scope，以及啟用或回復治理政策 | 沿用治理 `/versions` 與 `/active-version`。對照同一份 v6 原生投影與下一個時間邊界後，只有有效差異需要撤銷回執。 |
| 現行職位或員工狀態 | `current-maintenance` 沿工作區 CAS；透過 v6 投影辨識來源職位失效及受影響 Principal。 |
| 舊 PDM 系統管理員及 DEV-070 行政任用 | 各自沿既有 verified Principal 命令、預覽、稽核與回執；PDM 屏障與既有行政 lifecycle 同時保留。 |
| Directory 停用或 owner 隔離、停用 managed admission | Directory 觀察沿 lifecycle v2。Owner 維護以封存操作、既有 migrator、同一發布世代與回執進行，排程沿既有 runtime workload 驗證。 |
| 首次 bind 或首次平台管理員初始化 | 正常 bind 只消耗 pending 身分，不能把 conflict 恢復成 active。首次 Portal 初始化只給 Platform／OrgMaster 管理權。首包若帶 PDM 管理任用，須在快照正式啟用前完成，後續 PDM 管理異動走正常 DEV-070 命令。 |
| 自然生效與到期 | 登入讀取同一 SQL 快照中的 `next_boundary`，涵蓋未來任用、委派來源、職位來源、受管範圍內的身分連結與行政任用。 |

PDM 本地角色能力政策由 AI-PDM owner 負責。OrgMaster 的舊角色能力工作區寫入的是本機規劃資料，PDM 授權以正式 v6 指派投影為準。

### 審核候選來源

- 初始讀取與終態增量使用同一組 OrgMaster 授權區間。區間左閉右開，以既有 v6 的身分、授權、catalog、範圍及原生行政定義判定為基礎。交會點包含任用、委派及來源任用、職位任用、行政授權及舊身分連結。PDM 以本地已開通帳戶對應 Principal／員工，再以現行 catalog、角色優先序、拒絕、案件要求及禁止自審選人。各角色資料及其多重性須保留，避免扁平化後意外放行。
- 初始分頁須固定 OrgMaster source version 和評估時間，漂移即重建。增量以已提交的 operation ID／publication version 取得精確受影響 Principal 與完整替換區間。已確認無候選以空集合表示，缺少操作、版號不符或資料不完整維持阻擋。增量讀取可重播封存資料，取消沒有替換生效資料。沿現有 prepare／published／cancelled，派送 wire 沿用 v1。
- 對外 ABI 沿 [Platform DEV-015 審核候選投影 SQL v1](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/99f37e82ee1c72a6c7b8525d4567c50d8b8785c0/ai-doc/specs/DEV-015-authentication-authorization-boundary-refactor.md#%E5%AF%A9%E6%A0%B8%E5%80%99%E9%81%B8%E6%8A%95%E5%BD%B1-sql-v1)，由 `read_ai_pdm_reviewer_snapshot_v1(text,timestamptz,text,integer)` 和 `read_ai_pdm_reviewer_publication_v1(uuid,text)` 供既有 PDM runtime 讀取。provider pair 只留在內部異動指紋。專用讀取與原登入讀取獨立，首次登入的 PDM migrator 仍只沿原登入函式。
- 內部時間指紋會比較完整的有效區間，包括尚未生效的角色／scope。準備及套用使用同一時間錨點。完成發布時在同一交易封存完整的受影響資料，並拒絕改寫已封存區間。原生 lifecycle 待確認時，初始載入回零列，已提交的終態保留原精確讀回。OrgMaster 待受影響的原生 lifecycle 回執確認，再由既有派送／補送送出 PDM 終態。這使本地候選不會因短暫的原生封鎖永久失格，也不會提前恢復資格。

### 正式切換與回復

1. OrgMaster 以既有 DEV-040 owner 入口部署 056、057 及同源 runtime／migration runner。若先只交付 SQL，使用既有 migration-only 與同 capsule 續行。發布控制初始為關閉、revision 為 `0`。AI-PDM 接收撤銷並保留一般請求的中央檢查。Platform 接通 relay 與雙階段全域登出後，才執行 OrgMaster 啟用。
2. 主控以完整候選驗收及 owner 階段輸出準備 `jenfu.pdm-session-rollout-acceptance.v1`。同一份 JSON 只含 `schemaVersion`、`status`（`PASS`）、`action`（`enable` 或 `disable`）、`evidenceSha256`（主控驗收或回復證據的原始 SHA-256）和 `sources`。`sources` 的 `orgmaster`、`platform`、`ai-pdm` 各用 `sourceRevision` 與完整不可變 `artifactDigest` 綁定正式候選。把該摘要放入現有 OrgMaster 私有 release bucket 的 `receipts/pdm-session-acceptance/`，用原始 bytes SHA-256 傳入。只有原有受權 operator 使用該 bucket。
3. 在乾淨且已通過所需 CI 的正式 `master` 執行 `npm run pdm-publication:production -- enable --expected-revision=0 "--acceptance-ref=URI#sha256=HASH"`。可加 `--check` 唯讀檢查 provider 前置。入口核對 3 個 owner 的封存 release、canonical 100% traffic、artifact、開關及 Scheduler 綁定和 3 分鐘內在同一 revision 的 HTTP 200。以既有 migration Job 的固定模式重讀 056/057 ledger 並按 revision 做 DB CAS；SQL 持有發布 writer 已使用的鎖，切換後舊 runtime 的有效寫入會在 DB 拒絕。
4. 啟用成功收據包含 DB 控制 revision 與封存驗收 ref，交主控綁定後續 PDM 快照切換。主控先讀回相符的 receipt、Scheduler 與服務狀態再放行快照。切換期間保持三套 owner 發布序列，若發現服務或排程在提交附近漂移，入口報錯並保留已知的控制收據。未知結果沿原接受 ref、source 和 expected revision 重跑，由 DB 讀回同操作，過期輸入可更新截止時間。既有收據不會被覆寫。
5. 回復由 AI-PDM owner 先把流量切回能辨識既有撤銷紀錄、保留接收與中央檢查的相容版本。保留 Platform relay 及 OrgMaster Scheduler，等所有 OrgMaster 待交付事件取得終態回執。以該回復基線封存 `disable` evidence，再用同入口及目前控制 revision 執行 `disable`。CAS 會拒絕仍有待送事件的關閉。取得相符的關閉收據後才續行上游回復。沿原 owner 流程修復或前向部署，保留已套 migration、PDM 撤銷紀錄與 operation 回執。

現有 release runner 與產品 Scheduler 沿用原身分；跨 owner 的 release/traffic、Scheduler 與 Logging 讀回使用既有 operator 權限。OrgMaster 入口可攔住不符順序的 OrgMaster 切換，PDM／Platform 後續動作仍由各 owner 入口與主控無並行切換的發布序列執行。

相容發布就須把現有 Scheduler 接到 Platform 的全域登出補送端點，早於 Platform 開始產生待送事件。Scheduler 每輪以原 workload OIDC 呼叫 `POST /api/internal/pdm-session-revocation/v1/reconcile`，同輪依 OrgMaster 自有開關決定是否處理改權發布。既有 Platform 版本沒有該路由（404），或候選明示 `503 pdm_revocation_relay_disabled`，在 OrgMaster 發布關閉期間視為相容狀態，排程可回 200。平台部分完成、組態或認證錯誤及連線故障回 503；兩條補送和既有 lifecycle 可各自繼續。OrgMaster 關閉發布之後仍呼叫 Platform 恢復待送全域登出。啟用／回復不得讓未排空全域事件的 Platform 回到缺路由或 relay 關閉的版本。

<a id="dev-057-pdm-session-revocation-formal-evidence-2026-11-15"></a>

### 正式發布與三方驗收（2026-11-15）

OrgMaster owner PR #270 受保護合併，source `263d4bb4683526d2bc29a6bd5c6cfbd4d2771ec6`；必要 CI 與 merge-head Production Source QC 通過。正式 owner workflow [43603769821](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/43603769821) 完成十階段，release `ORGMASTER-REL-20261114141335001-263D4BB` 為 `FINALIZED / RELEASED`，正式服務 `orgmaster-prod-92e871c4a0c8` Ready 並承接 100% 流量。正式 `/api/auth/mode` 回 200，未登入的 governance session 回 401；canonical smoke 收據 PASS。

正式 migration bundle manifest SHA-256 為 `87f1b944d112d531ccb833b2f5198a7af23e0e16d9519cf13334c1eb8bcf3ed1`，共 53 筆。056 `dev057-orgmaster-056` source checksum `b4d6417ee204e46d742387890e5e4f2bda89c820512bb678d739115cbec07ccd`、applied checksum `b3b20950b25d8960a491b8dae2601b5d252909b0a39cef901eedd458b199cb32`。057 `dev057-orgmaster-057` source checksum `c58ad73d940dd1a13b50c14e09076a37d45016b0ca8c664af38a46f40cf6078e`、applied checksum `cf6483689047ff30b37ce60f91e3a3f75914794597d7bdf274a5ffe830e3571a`。正式 migration 收據 `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20261114141335001-263D4BB/6bfc03926b09bfbe598bf35b62d4e699810dba247aaaaaeefdafbc345b378400/migrate.json` 回報 `PASS`、`applied=2`、`replayed=51`、`ledgerCount=53`、`boundaryStatus=PASS`，且對 `jenfu_dev`、`jenfu_stg` 的跨資料庫存取都拒絕。057 初始化 `enabled=false`、revision `0`，隨後以既有 owner migration Job 執行 CAS 啟用。

啟用操作完成時間為 `2026-11-14T15:43:33.951455+00:00`。正式啟用回執 `gs://jenfu-platform-prod-orgmaster-release/receipts/pdm-publication-control/263d4bb4683526d2bc29a6bd5c6cfbd4d2771ec6/e9d4ae85f062b062a74894c4de0bff46e1e4cacb082ce0ca0e283b615e51b6c9.json`，SHA-256 `75b7feecf3b6ed26c89e22ea3085275868de228cb0b6d21e1931a59ad8437f3c`，回讀 `PASS / enabled=true / revision=1` 並綁定 acceptance 收據。原 OrgMaster revision 承接 100% 流量；啟用後同一 revision 的 Scheduler 請求回 HTTP 200。Scheduler 維持原 OIDC 身分、每分鐘排程與 Asia/Taipei 設定。

主控三方驗收收據位於 `gs://jenfu-platform-prod-orgmaster-release/receipts/pdm-session-acceptance/dev015-61680ed836608e0555ca41935ea9c814ad4c9b8a0b31556872e3cd7dbefb91cb.json`，SHA-256 `b317764b8e906eb8db7b640a3652265a07c1dd97a7af57e42c4f76c46602f556`，驗收 evidence SHA-256 `45fe8cb54b4a299c8c62cc707ad179e20ff438602451138b338f99f7978f4759`。該收據分別綁定 OrgMaster source `263d4bb4683526d2bc29a6bd5c6cfbd4d2771ec6`、Platform source `5c54686e113913a1c86cc3addaf3f9cb0e52f253`、AI-PDM 接收 source `69db926c3ee3b6e9c1141236fefbc5592b9efcd2` 與各自 immutable artifact。正式終態分別為 OrgMaster `orgmaster-prod-92e871c4a0c8`、Platform `jenfu-platform-prod-87adc61bf43a`、AI-PDM 接收版 `ai-pdm-prod-c92e4574ee8d`。Platform relay 與 global logout flags 讀回為 true；AI-PDM revocation、reviewer authority、permission snapshot flags 讀回為啟用。審核資格快照另由 AI-PDM PR #616 的 source `f9cecfed2eb4c64177a8d3d8e94e3e483f7f0d13` 發布，正式 revision `ai-pdm-prod-c922471168f0` 承接 100% 流量。接收版 reviewer-bootstrap 初載 HTTP 200 後，受保護唯讀診斷確認 AI-PDM 儲存版本與 OrgMaster reader 版本皆為 `302`，才接續快照切換。

**隔離環境驗證**涵蓋權限新增／撤銷與通知、等待持久撤銷回執後才發布、重送與並行登入、兩裝置舊 session 在全域登出後均遭拒、正常登入每次只計算一次權限，以及圖號／料號切頁、權限 API、已驗證送審與決策皆零上游查詢。**正式環境讀回**涵蓋三方 immutable release／terminal receipts、各自 100% 流量、OrgMaster 啟用收據與 DB revision、Scheduler 在新版上成功呼叫、PDM reviewer 初載及 302 版本一致、切流後 Portal SSO、料號工作台及登出。正式環境未修改員工權限，也未重跑業務送審；隔離 SQL 查詢計數不作正式資料庫查詢計數宣稱。AI-PDM 首次接收候選因 reviewer-bootstrap 路由漏登，在切流前以 `PRE_ACTIVATION_ABORTED` 終止，舊 revision 持續承接 100% 流量；補正後接收版完成正式發布。

<a id="architecture-final"></a>

<a id="唯一施工入口"></a>

## 身分與角色發布的責任範圍

<a id="principal-implementation-contract"></a>

身分以 Principal 為準。日常授權查有效任用與範圍，登入資格及撤權接續 [DEV-075](DEV-075-identity-acceptance.md#autonomy-p0)。DEV-049、050、055 引用的 [B 版識別、別名與寫入契約](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#principal-implementation-contract)用於追溯換版，不沿用其中已取代的登入步驟。

<a id="dev-014-有效義務收尾員工編號命令"></a>

[DEV-014 員工編號命令與驗證界線](../qa/DEV-057-employee-number-command-correction-2026-10-05.md)涵蓋有效義務與當次正式探測。歷次登入及未驗案例仍按原結果判定。

Lifecycle v2 的 current owner-exit evidence 與本 slice 唯一續接：[R7 lifecycle owner exit](../qa/DEV-057-lifecycle-enabled-startup-correction-2026-10-06.md)；機器可讀安全投影：[owner-exit receipt/hash projection](../qa/evidence/DEV014-ORGMASTER-OWNER-LIFECYCLE-EXIT-20261006.json)。沿既有 ORGMASTER/DEV-057 與 JENFU/DEV-014#lifecycle-v2，不建立新 DEV。

<a id="projed-minimum-principal-publication-2026-10-28"></a>

## ProJED 最小 Principal publication — 2026-10-28

This is a bounded OrgMaster source slice under the existing `ORGMASTER/DEV-057`; it does not reopen or complete the wider DEV-057 lifecycle, Principal-only authorization, release, or production acceptance. The internal entry is `POST /api/internal/projed-principals/v1`, contract `orgmaster.projed-principal.v1`. The request carries a unique `requestId` and Firebase ID token. OrgMaster verifies the caller bearer and Firebase token server-side, then binds the exact Firebase issuer/subject, verified `google.com` subject, and authentication time. Email is not an identity key and is never used to infer or relink an owner.

Publication calls `orgmaster_core.enroll_projed_principal_v1` in one database transaction. The function checks the actual PostgreSQL `SESSION_USER` against the existing OrgMaster workload binding and its enabled typed `projed-principal-publication` purpose permission. V1 Employee mappings remain the existing company authority and their projection is preserved. When an Employee mapping is active, that exact v1 issuer/subject remains the normal publication path. When an Employee is inactive, first ProJED publication and a new Firebase alias are permitted only when an existing immutable Google provider pair resolves to the same Employee Principal and the current server-verified proof matches it; a prior ProJED receipt is not required. The transaction records a receipt for the newly admitted exact pair. This retains the immutable `principalKind=employee` and `employeeId`; it does not create a personal fallback, reassign an existing pair, reactivate a disabled ProJED admission, change old Employee-only authorization, or add a business grant. A personal result has `principalKind=personal` and `employeeId=null`; it does not create a fake Employee or assign a business grant. V2 owner and provider-pair reservations fence both this publisher and legacy Employee writers against reassignment.

The same request ID and proof replay the same publication receipt. Reusing that request ID with changed proof is rejected. Admission status changes advance `mappingRevision`; a receipt from an older revision cannot be replayed as current. The response shape is defined by [`publication.schema.json`](../../contracts/projed-principal/v1/publication.schema.json).

Earlier 041-only local evidence remains at [`result.json`]（本機產物未隨庫 `../../output/qa/dev-057/projed-principal/2026-10-28T16-39-12-377Z-3b64190a/result.json`）: 18/18 PostgreSQL checks passed, with successful disposable cluster, port, and temporary-directory cleanup. That fixture initialized the pre-existing 31 OrgMaster and 11 Platform migrations, applied unchanged OrgMaster 032–040, then 041; it covered OrgMaster 001–040 but not Platform 012–013 or a shared production ledger. The earlier [17-check run]（本機產物未隨庫 `../../output/qa/dev-057/projed-principal/2026-10-28T16-23-46-139Z-dd452805/result.json`） retains its narrower baseline. `npm run test:dev-057:projed-principal` passed 54/54 service/repository/API/server-composition and existing auth cases; fixture helper tests passed 14/14. TypeScript and client/server `npm run build` passed (existing client chunk-size warning retained). These source-bound local checks are not real Firebase/OIDC, deployed Session flow, independent QC, or formal migration evidence. At the time of that earlier evidence, Migration 041 was not yet in the release manifest/tool capsule; current append source preparation is described below. The ordinary release's `UNCHANGED_VERIFIED` rule remains intact.

Migration 042 is a forward grant for the Platform-owned SECURITY DEFINER state reader: it gives the existing `jenfu_platform_migrator` SELECT on the exact `orgmaster_contract.v_projed_principal_admissions_v1` projection. It does not grant direct core or runtime access, add a workload identity/IAM binding, or create a business permission. An earlier Platform DEV-007 disposable integration result `output/dev-007/postgres/2026-10-28T18-06-03.014Z-6087acd7/result.json` in the Platform owner checkout applied local OrgMaster 001–042 and Platform 001–014 source baselines: 18 checks, six ProJED source-flow cases, and five legacy login transaction cases passed with owned-resource cleanup. That earlier result validated the 042 view privilege; Firebase/OIDC were simulated. No persistent database was changed.

Migration 043 is a forward-only source change to the ProJED admission view and publisher. For an inactive Employee, an existing immutable Google provider pair must resolve to the same Employee Principal; the current server-verified proof may establish the first ProJED admission and a new Firebase alias without a prior ProJED receipt. The transaction receipt binds the exact Firebase pair and Google subject for subsequent admission reads. A disabled admission, provider-pair conflict, or mismatched proof is denied and never auto-reactivated. Employee v1 facts and company grant projections remain governed by the existing active Employee mapping. The first 043 disposable native run passed 19/21 checks; the next passed 20/21 and exposed an undeclared `requestId` in the fixture assertion. The fixture now uses one generated ID for publication and receipt verification, preserving the assertions. A consumer-owned disposable native source pinned to `9cf402276689d30df120ff822341215dcf8a0ebf` then passed all 21/21 OrgMaster checks; cluster, port, temporary directory, and path cleanup succeeded. The suite is local synthetic PostgreSQL evidence, not real Firebase/OIDC or a deployed Session flow. Platform 015's matching initializer also passed its consumer-owned native checks. No formal publication or persistent database change is established here.

<a id="dev057-projed-append-source-candidate"></a>

### DEV-057 ProJED append source candidate — 2026-11-20

The existing master owner profile has a 60-entry baseline through migration 064. Migrations 032/033 remain absent from that formal profile; the full local fixture includes these historical list-width migrations separately. This candidate preserves 065, 066 and 067 at orders 61–63 and adds forward-only 068 at order 64. The first three are the never-published former ProJED drafts 041/042/043, renamed without changing SQL bytes to avoid master collisions. The first 60 entries and master SQL bytes remain unchanged. Source packaging is not a persistent database apply or formal publication.

The append path remains `DEV057_PROJED_PRINCIPAL_APPEND`, selected through `--dev057-projed-principal-append --dev057-infra-ref=ownImmutableRef`; ordinary releases remain `UNCHANGED_VERIFIED`. The Job receives this explicit fixed migration mode, independently of the preserved legacy and DEV-070 modes. Its exact 64-entry bundle accepts only verified ledger prefixes 60, 61, 62, 63 or 64, applying only their missing suffix or replaying all rows without writes. Older counts, row 65, unknown rows, changed hashes and non-prefix ledgers are rejected before writes. The owner receipt binds database, source revision and manifest, permits applied=0–4 with pending=4 for this recipe, and preserves both lifecycle connection denials and exact live tool-image readback.

#### Current 65-entry source selecting the reviewed Principal generation（2026-11-22）

The protected source profile retains all 65 entries, including 069. The existing Principal append, combined with `--migration-only`, selects exactly the reviewed 64-entry generation through 068; it does not apply 069 or expose an arbitrary prefix/count override. Before selection, the shared bundle producer validates the complete 65-entry authority and every source/applied SQL checksum, including the deferred 069. It then builds fresh canonical bundle bytes and manifest for the selected 64 entries. Ordinary/default and external releases continue to build the complete generation. Neither profile nor applied migration bytes are edited to perform the selection.

The existing source-lock v1 binds the complete Git source revision/tree/hash and the selected `migrationManifestSha256`; its schema does not change. Normal CLI source-freeze requires the existing explicit Principal flag and migration-only mode. Owner prepare/routine and build select from the bound authorization or sealed prepare recipe, and reject a source-lock/intent manifest mismatch. Build validates the selected manifest before uploading an archive or submitting a provider build. Migration still consumes that exact sealed bundle using `DEV057_PROJED_PRINCIPAL_APPEND`, the original 64-entry target and verified 60–64 ledger prefixes; its counts, checksums and isolation gates are unchanged.

The current 65-entry source also contains external application endpoints that require 069. Its selected 64-entry manifest is therefore restricted to prepare/build/migrate in `migration_only`: every normal full stage and full continuation is rejected with `DEV057_PROJED_PRINCIPAL_MIGRATION_ONLY_REQUIRED` before provider mutation, even when sealed prepare/build/migration objects already exist. Resume derives the attempted generation from the original immutable authority and manifest; it cannot silently rebuild 65, accept new flags, rerun migration, or activate the newer application against schema64. Earlier 64-entry source releases keep their original normal/full contracts. This amendment does not establish compatibility for current65 application endpoints on schema64. The existing source/QC/expiry/baseline/artifact/receipt joins remain required; these source changes and synthetic regression results are not proof of formal DDL, runtime activation, ProJED qualification or traffic changes.

Latest targeted source self-check (2026-10-29): after syncing protected master, 210/210 Node cases pass across the append helper, bundle/profile, runner, owner stage, routine release, image rotation and N1C package. Principal service/API/server cases pass 57/57 and `npx tsc --noEmit` passes. The first run retained 171/175 PASS with four outdated fixture/count expectations; their corrected shared call sites and negative cases pass in the combined run. Required `Production Source QC` passed for source `9342a7244fa6a98e21d8687b0d4d9daeaae5036c`; the current PR result and source-bound native artifacts remain authoritative for their own versions. The fixture correction has since passed in the consumer-owned disposable native source pinned above; this is not independent QC or a formal release receipt. No provider tool build, persistent DDL, IAM, Secret or traffic operation was executed.

Local source evidence is reported by its original runs, not added into a synthetic total: the existing R2 suite passed 439/439; focused reports include migration module 4, profile 22, runner 11, owner-stage 26 and tool-focus 2 cases. The first 132/134 run is retained as a failure: its two failures were legacy DEV-059 fixtures that incorrectly used the new 40-entry profile. Those fixtures now use the preserved 38-entry slice and the focused correction passed 5/5; the original failure is not rewritten. Recipe source and Docker `COPY` inputs are prepared, but the immutable migration-tool image has not been built. Draft PR 187 required CI run `40746503064` passed for package source `617eddfec37d81908ae084f0463905d851fcc249`. The subsequent runner bound was narrowed from 31–40 to 38/39/40 before release; its affected runner/module/profile/owner-stage tests passed 11/4/22/26 separately. The latest source CI must still verify that bound; the earlier CI does not prove the new policy. These are source-preparation and local test facts only: no formal tool execution, persistent DDL, Cloud operation, IAM／Secret change, or traffic change has occurred. This does not complete OrgMaster DEV-057, Platform DEV-007, or ProJED DEV-139.

The optional local entry is `npm run test:dev-057:projed-principal:postgres`. Set `ORGMASTER_DEV057_PLATFORM_ROOT` to an actual registered Platform checkout when it is not the default sibling `../Jenfu-Platform`; package identity, Git root and exact source checks remain enforced. No managed DSN is accepted. This command is not a new required gate.

The first failed fixture attempt is preserved at [`16-20 result`]（本機產物未隨庫 `../../output/qa/dev-057/projed-principal/2026-10-28T16-20-39-564Z-daed5d18/result.json`）: byte-level source comparison stopped on existing migration 001 before migration execution. The fixture was then aligned to and validated against the registered OrgMaster worktree by package identity and Git root; no historical migration SQL was edited. The second failure is preserved at [`16-22 result`]（本機產物未隨庫 `../../output/qa/dev-057/projed-principal/2026-10-28T16-22-34-342Z-a068699d/result.json`）: the runtime correctly lacked direct access to `workload_principal_bindings`. The runner now reads the existing versioned `v_workload_principals_v1` contract view, without granting runtime access to the core table; the final run passed.

### Release and evidence boundary

Protected-source PR 121 required CI run 37425080699 passed and merged exact source commit c41e3918f50257429b7eedff5ee7a2e451cc9ae4. The completed default-off owner release ORGMASTER-REL-20261006065142642-C41E391 used --dev014-principal-lifecycle-v2-remediation, a fresh source-bound --dev014-infra-ref, and proof-bound Principal-only recovery. Because the runner executable inputs changed, it used the existing APP_INFRA_IMAGE_ROTATION gate with the complete resource-address set and only the exact migration-runner image field changed; every other address and non-image field remained identical. Smoke-credential reuse, an infra-reuse receipt and plan inputs were not used as rotation provenance. The owner Job checksum-verified all 31 rows before candidate creation, with applied=0 / replayed=31 and cross-database denials for jenfu_dev and jenfu_stg. Its ten production stages completed at 100% revision orgmaster-prod-9d3be61df2d5, while the worker flag stayed false and the exact product Scheduler stayed PAUSED.

After that release was finalized and the existing OrgMaster/Platform controls, native 031/011 receipt chains, exact runtime templates and PAUSED Scheduler were read back, the separate --dev014-principal-lifecycle-enable mode ran as ORGMASTER-REL-20261006070633549-C41E391. This existing gate changed only ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED from false to true, required UNCHANGED_VERIFIED and zero DDL/import, and was not combined with runner rotation. It completed ten production stages at 100% revision orgmaster-prod-a3dcae277231. The exact product Scheduler was resumed only after this release was RELEASED and current owner readbacks passed; its fixed * * * * * / Asia/Taipei configuration and ENABLED provider readback are bound by the sealed receipt hash in the projection. The enablement gate was not changed.

The normal verified Principal fixture path now has native readbacks for the inactive event, completed-event readback retaining the same receipt and epoch 1, and restoration at epoch 2. The native read-only worker readback records distinct executor and delivery actors, zero database writes and zero service mutations; the fixture state returned to its prior SHA-256. The prior session remains rejected with HTTP 401 auth_epoch_stale after restoration, while a fresh normal Google AAL1 session returns HTTP 200 on the Platform fixture path. These records close the OrgMaster lifecycle-worker owner slice. Existing local coverage includes 23 PostgreSQL cases and 8 runtime/source dependency files for lost-response replay, idempotency and lease handling; these cases are protocol coverage, not live Production fault-injection evidence. The owner Node suite (354/354), actual-profile startup (17/17), DB-boundary check and protected required CI retain their recorded scopes.

The owner receipts explicitly retain productionL4=false and fullDev014Complete=false. They do not close full JENFU DEV-014 or DEV-015: DEV-015 closure remains complete. JFS9014 PDM normal-entry denial is expected missing-profile behavior, not an epoch defect; JENFU DEV-014 final document/CI/merge delivery is tracked separately. Do not infer a whole-task or historical all-cases PASS from this OrgMaster owner exit. The earlier R3/R4/R6/R7 failed, aborted and pre-release checkpoints remain immutable history; the current exact status and machine bindings are in the owner-exit projection. Future authorized corrections retain the same protected-source, runner rotation, complete 31-row replay, separate runtime-only enablement, and exact Scheduler readback gates; no applied migration or historical receipt is rewritten.

## AI-PDM RD catalog v7 compatible reader — 2026-10-11

Native owner: `ORGMASTER/DEV-057#catalog-v7`; source obligation: `AI-PDM/DEV-121#rd-capabilities`. The human continuation explicitly includes this compatible reader and its own protected Production release. The immutable producer artifact is `ai-pdm.role-catalog.2026-10-10.v7`, canonical hash `4d624b16a58299a78bc3bac4b7f39f261ec2ba34ae604f06ed7cdb7a078e01f9`, raw file hash `121ca7cd424b9d919cb9217516c0c5f6dcec3879ee389b0d676b9dd62cb0d94d`. Only RD's `page:numbering.drawings.view` is added; approval-decision authority and all other role definitions stay unchanged.

OrgMaster accepts v7 alongside exact v5/v6 snapshots. The live active contract publication remains the authority; complete metadata, publication order, digest and source-snapshot equality checks still fail closed. Vendoring a snapshot never changes assignments or provides a fallback for an unavailable/invalid database publication. Runtime packaging includes all three approved artifacts. The downstream governance validator pins the same v7 metadata and matching source reference. Existing exact v6 assignment identities retain their provenance through the existing full role metadata/scope comparison; unknown versions, identity conflicts and scope drift remain rejected. There is no OrgMaster migration, grant rewrite or additional account opening. The historical v5/v6 pair diagnostic is not used as v7 readback evidence. Publish the compatible OrgMaster reader before AI-PDM activates v7 through its own governed migration/release. Local synthetic readback and required CI are separate from active v7 Production readback and RD user acceptance.

Local reproduction rejected the exact valid v7 with `EXTERNAL_CATALOG_STALE`. After correction, seven focused reader/registry/governance/capability files passed 50 cases and TypeScript passed. Read-only peer source QC found the initial downstream validator blocker; the corrected active reader-to-governance path has no remaining blocking finding. Peer inspection covers file content and artifact equality, not independent Git provenance or execution. Required protected CI, own owner release and active v7 Production readback remain pending at this source checkpoint. Reuse unchanged 31-entry ledger and infrastructure evidence through the native ordinary owner path; do not rebuild unchanged tool images or edit historical receipts.

## DEV-057 completed smoke credential continuation — 2026-10-11

Native owner remains ORGMASTER/DEV-057; source obligation is AI-PDM/DEV-121 RD publication. A successful adjacent Secret update can precede a blocked Terraform Workflow rotation. The completed credential proof then expires after 300 seconds, while creating another adjacent Secret version would no longer match the Workflow's actual previous version. This is a producer continuation gap, not authority to weaken the consumer or extend freshness.

The existing own reauth CLI adds optional `--resume-receipt <own immutable URI#sha256=hash>`, together with `--commit --previous-version N --new-version N+1`. It accepts only an original own sealed PASS, validates its exact schema/self-hash and original authentication timeline, and requires its source to be an ancestor of the current clean official master source. The native producer checks clean checkout, official remote and exact remote HEAD; the operator must independently read back protected-source review/required CI before execution, and the existing owner release gate proves it again before publication. The original Secret pair stays exact and unchanged; latest must already equal the enabled new version. Reading that immutable numeric version must verify the same signed Firebase password identity and enabled/verified account. Under the 2026-11-09 cross-owner contract below, fresh human password/Google authentication occurs once through Platform; OrgMaster consumes the resulting Platform immutable multi-owner identity/readback receipt and does not prompt for a second password in its loopback CLI. The receipt must bind the same exact Principal/Employee identity readbacks, current AAL1 assurance and authentication time for this owner. The persisted refresh credential must separately create/reload/logout a normal Platform session, so current Firebase revocation and Principal/authEpoch checks cannot be replaced by signature/pair validity.

The continuation never calls Secret addVersion. It synchronizes only the persisted numeric-version bytes to this owner's existing GitHub production environment secret once, retaining pre/post latest-version checks and metadata-update readback. GitHub does not permit reading its Secret bytes back; the OrgMaster owner receipt proves the submitted own payload and metadata state, not a byte readback from GitHub. The legacy own-loopback producer may still append an exact-shape PASS and a private immutable continuation link for compatibility. The preferred cross-owner path instead consumes the Platform credential receipt together with the matching shared identity/readback receipt: exact Principal/Employee, AAL1, password authentication, identity pair, adjacent Platform version, the explicitly participating numeric Secret versions and matching GitHub Secret metadata readbacks, and both self-hashes must agree. OrgMaster then issues only its ordinary smoke-rotation owner receipt; it does not mint a duplicate credential receipt or ask the person to authenticate again. It preserves all prior receipts and stops on drift or unknown write outcome without resubmission.

Focused synthetic acceptance: original-time PASS versus stale current-time proof; wrong owner/ref/hash/version/identity/future proof rejection; Platform receipt owner/hash/Principal/Employee/AAL1/time mismatch rejection; disabled/unverified/Firebase identity and logout rejection; latest numeric-version drift and persisted credential mismatch; exactly one same-owner GitHub environment-secret sync and zero addVersion calls in continuation; partial/unknown outcome and buffer cleanup. The historical local owner Node suite passed 364/364, including 35/35 reauth cases with zero skips. Those results cover the 2026-10-11 producer behavior and do not establish the Platform-issued multi-owner receipt flow. Required protected-source CI, real continuation/rotation, compatible OrgMaster deployment and AI-PDM RD acceptance remain unverified at this source checkpoint. No SQL, role assignment, IAM, Terraform profile or application runtime is changed by this producer correction.

<a id="platform-only-human-proof-and-own-secret-synchronization-2026-11-09"></a>

### Platform-only human proof and own Secret synchronization — 2026-11-09

For each cross-owner smoke credential issuance or continuation, Platform alone performs the human AAL1 password/Google verification and issues the immutable multi-owner identity/readback receipt. OrgMaster verifies and consumes that receipt; a person does not repeat password entry in an OrgMaster loopback. OrgMaster remains responsible for its own numeric Secret, its GitHub production environment secret, its Terraform Workflow version binding and its own immutable owner receipt. The receipt carries identity/readback evidence, not password or credential bytes, and does not grant Secret access across owners. Owner identity, current numeric-version binding, the existing 300-second freshness gate and provider readback on an unknown write outcome remain required. This contract adds no IAM and creates no role assignment; it does not grant financial business permissions, and the Chinese name remains unchanged.

The native consumer accepts only the paired immutable refs produced by that single Platform operation: `receipts/identity/shared-sync-*.json` in the OrgMaster release bucket and the exact Platform `receipts/credential-reauth/*.json`. It validates the original authentication timeline once, derives OrgMaster's adjacent version from the shared readback, and binds both refs into prepared, plan, apply and final owner proofs. Legacy OrgMaster-only credential receipts remain compatible, but are not required for this shared path. No second protected-source check, second credential copy or second human confirmation is added.

The existing v1 receipt declares its synchronization scope through the exact matching keys of `smokeRefreshTokenSecretVersions` and `githubProductionEnvironmentSecrets`. OrgMaster accepts either `platform` + `orgmaster`, or the historical complete `platform` + `ai-pdm` + `orgmaster` set. Only participating owners are recorded and checked; a two-owner operation neither writes AI-PDM nor invents its version or GitHub result. Missing OrgMaster or Platform, unknown owners, different key sets, false GitHub results, invalid versions and hash or identity drift remain rejected. The original complete three-owner receipt and hash order remain compatible. Fresh password proof follows its existing authentication-time rules; a completed historical fact is checked on its original timeline rather than requiring a new password merely because time has passed.

Current shared readbacks bind the exact Platform receipt self-hash and the signed Firebase `auth_time` through `platformCredentialBinding`. OrgMaster checks both fields against the original receipt and verifies the shared receipt hash before deriving the adjacent version. Historical shared receipts without the binding retain their 180-second pairing window. Platform can re-attest an already-synchronized version by checking the existing credentials and provider metadata, then writing a new immutable receipt.

OrgMaster uses the same Platform password-provider session exchange for candidate and canonical smoke. The candidate uses the owner Workflow and the canonical check uses the released `run.app` entry. Google sign-in retains its managed intent flow. Credential rotation alone advances the numeric Secret version. The narrowly scoped [candidate Workflow recovery](DEV-040-release-recovery-reference.md#候選-smoke-來源回復) corrects the deployed recipe at the already-proven version. A reviewed successor can reuse that applied receipt when the released baseline, full infrastructure and copied executable inputs match, and the deployed Workflow and exact numeric Secret still pass readback. The ordinary release retains the candidate and canonical allow/deny observations and automatic rollback.

## 歷史引用入口（非施工指令）

<a id="production-r3-release"></a>

歷史段落：[production-r3-release](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#production-r3-release)；查明舊決策或證據時才讀取。

<a id="production-r2-correction"></a>

歷史段落：[production-r2-correction](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#production-r2-correction)；查明舊決策或證據時才讀取。

<a id="principal-producer-impact"></a>

歷史段落：[principal-producer-impact](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#principal-producer-impact)；查明舊決策或證據時才讀取。

<a id="principal-review-20260924"></a>

歷史段落：[principal-review-20260924](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#principal-review-20260924)；查明舊決策或證據時才讀取。

<a id="principal-owner-command-amendment"></a>

歷史段落：[principal-owner-command-amendment](../archived/DEV-057-identity-and-grant-contract-boundary-history-2026-10-03.md#principal-owner-command-amendment)；查明舊決策或證據時才讀取。

## Historical applied-image predecessor source — 2026-10-11

A historical raw `APP_INFRA_IMAGE_ROTATION` receipt may precede a later RELEASED application source. Its immutable source identifies the image/infrastructure apply; it does not replace the current published application source. When those source revisions differ, the native predecessor resolver requires the same own hash-verified raw receipt, exact published intent and source-lock joins, the corresponding sealed RELEASED terminal and active revision, and byte-identical complete infrastructure trees across the raw, published and current sources. Every ancestor layer retains the same checks. A different raw mutation profile, incomplete or changed bytes, a forged lock/terminal or a wrong current rotation source remains denied. This does not rewrite historical evidence, select an older production baseline, bypass current control/provider CAS, or permit a new resource, Secret, migration or data scope. Existing copied executable, full address set, foundation/image/state lineage/serial and apply-time credential checks still run.

The current same-task restore and numeric rotation remain separate sealed owner operations; this source correction cannot substitute for their provider receipts. No runner/controller COPY input changes are included. The original helper rejects the valid synthetic historical-source case with SMOKE_REUSE_CHAIN_SOURCE_INVALID (RED); the correction passes all six new cases. Local owner Node is 370/370; QC selection is 354/354, abort is 6/6, app regression is 895 PASS with four existing skips, and type/build/database-boundary checks pass. Native QC removed its synthetic data; no local result grants release authority. A separate Luna read-only diff review found no source/receipt guard gap. Protected-source CI and actual owner publication remain pending.


068 revokes local ProJED Sessions through `projed_contract.invalidate_google_sessions_v1(text)` in the admission status publication transaction. The ProJED invoker function takes the existing app mutex and account exclusive lock, then advances only the original UUID guard revision through narrow versioned metadata views. No ProJED core/private grants are added. Unchanged-status replay is a no-op; rollback undoes both source and guard; reactivation never revives an old Session or disables the personal account. Platform022 supplies the corresponding epoch/barrier trigger. ProJED0045 and the owner hooks must be present before formal Session activation; login finishes under the same lock with a final source check, while ordinary requests use only local Session and permission state.

Source6190897 [required CI44671976947](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/44671976947) is SUCCESS. [Platform native44670325280](https://github.com/jedchang0308-jenfu/Jenfu-Platform/actions/runs/44670325280) passed actual ProJED45／Platform22／OrgMaster068, including owner publication rollback, replay, reactivation, missing revoke privilege and core isolation. Its OrgMaster source be54edd differs only in later test-fixture cleanup; SQL/server/native inputs are unchanged. The two local-ledger oracles now reuse the existing reviewed ProJED suffix; independent file/hash, raw042 genesis and unknown-ledger checks remain. These are source/isolated results, not formal Session publication or business-data migration; the current cross-project authority is ProJED SPEC-139.


## ProJED DEV-139 external qualification producer — 2026-11-20

來源為 `ProJED/DEV-139`／`SPEC-139 §4.2.1`，native owner 沿 `ORGMASTER/DEV-057`。此切片新增 069，不改 001–068 或既有個人 Principal publication。管理入口為「治理 → ProJED 外部人員」，使用已核實 OrgMaster Session、現行 Principal epoch、exact Principal OrgMaster application administrator grant；私人內容與 Board 成員仍由 ProJED 控制。

`orgmaster.projed-external-qualification.v1` DTO 的唯一來源為 `src/governance/projedExternal.ts`。ProJED 後端以 exact Google workload OIDC caller 呼叫 `POST /api/internal/projed-external-requests/v1`；拒絕 browser Origin/cookie。runtime 設定 `ORGMASTER_PROJED_CALLER_EMAIL` 與 `ORGMASTER_PROJED_CALLER_SUBJECT`，audience 固定為 OrgMaster public origin；缺設定回 503。2026-11-24 DEV-139 scope 1 source preparation fixes the v3 owner profile to `projed-prod-runtime@jenfu-platform-prod.iam.gserviceaccount.com`／UID `109317730993775447820`; this is source-only and does not change runtime, IAM／Secret, or credential state.

- `submit`：`requestId` UUID、穩定 `invitationId`、`inviterPrincipalId`、`boardId`、原 `role`、ISO `expiresAt`、`contactEmail`、`company`、`note`。空聯絡／公司／備註為 `''`；`requestId` 可以等於 UUID invitationId。ProJED 先核實資源 owner 與實際待接受邀請；OrgMaster 不讀私人 Board。相同 request 重送只能回目前狀態，內容改變為 409。
- `bind`：`requestId`、`principalId`、`googleSubject`。ProJED 後端必須先核實有效 actor Session 及本次 invite possession，不能轉送 browser 自述身分。OrgMaster 自行核對 immutable Google pair 與自己的目前有效 Principal publication；不以 email 綁定、不重建已有 Principal。未建立 Principal 者沿原正常登入 publication；不要求第二次 Firebase 登入。
- 管理員可以先核准：`decision=APPROVED` 但尚未綁定者仍 `status=PENDING`；完成 bind 才 `ACTIVE`。拒絕與撤回是本次申請的終止狀態，新邀請須新 ID。`withdraw` 使用原 `requestId`；延遲 submit/bind 不得重啟。管理命令帶 `commandId`、`expectedRevision`、`requestId`、action 與 note，同交易保存 immutable command receipt，未知結果僅重送原命令。
- `disable` 依 Principal 停用所有有效外部資格與 ProJED admission，沿 068 原交易觸發 Platform／ProJED 的既有失效機制。缺 hook／權限時整筆回滾。`restore` 只恢復該 Principal 的停用資格，主／Quick 舊 Session 維持失效；ProJED 仍須重驗本地 membership 與 owner 已移除的授權。

Consumer 僅讀 `orgmaster_contract.read_projed_external_qualification_v1(invitationId text, principalId text)`：回 `contract_version text, request_id uuid, invitation_id text, principal_id text, google_subject text, board_id text, role text, status text, revision bigint, expires_at timestamptz`。status 大寫 `PENDING/ACTIVE/INACTIVE/REJECTED/WITHDRAWN`；0 rows 是未知並拒絕。ProJED 於接受交易核對 Principal／Board／role／invitation expiry，於新登入核實有效資格；已接受 membership 的存取不能持續套用 token 到期。consumer 沒有 OrgMaster core SELECT/DML。069 只在既有 `projed_runtime_disposable` role 已存在時授 schema USAGE 與此函式精確 EXECUTE，部署順序須先有 runtime role，不新增 role。

正常 owner CLI 新增 `--dev057-projed-external-append`，使用獨立 `DEV057_PROJED_EXTERNAL_APPEND`／`057-PROJED-EXTERNAL` recipe，只接受完整且 checksum 相符的 64→65，或 runner 的完整 65 replay。舊 `DEV057_PROJED_PRINCIPAL_APPEND` 仍只接受原 60→64，不能消費 069；其來源／baseline／live runner digest／immutable receipt 及 required CI 保護保留。正式執行仍須原人類正式環境授權，本切片未執行正式 migration／部署／資料寫入。

本機自查：`npm run test:dev-057:projed-external`，`npm run test:dev-057:projed-external:postgres`（task-owned disposable PostgreSQL），新舊 migration recipe／runner／owner executor／routine release regression 與 DB boundary。三方 HTTP conformance 由 Platform 的既有 `test-dev007-projed-postgres.mjs` 串接，合成 provider proof 不宣稱正式身分驗證；瀏覽器畫面與正式啟用仍各自認列。


Calendar machine bearer amendment: 069 also exports the narrow point reader `orgmaster_contract.read_projed_calendar_principal_v1(googleSubject text)` to the existing ProJED runtime only. It returns `contract_version, google_subject, principal_id, principal_kind, status`; statuses are `ACTIVE`, `INACTIVE`, `UNREGISTERED`, `UNAVAILABLE`. An explicitly unregistered owner does not create a Principal or acquire shared access. ProJED 0048 proves the bearer subscription owner and immutable local Google mapping in the same app transaction; unregistered legacy tokens retain only current UUID-owned private workspace scope, while active mapped principals also require current external qualification for external Board scope. Inactive/ambiguous/unavailable state denies. The reader does not enumerate the registry or grant core access. Native owner regression is 11/11 including unregistered/no-write, exact Google ownership, active and global inactive readback. The first 65-entry Source QC revealed three legacy fixture oracles still capped at 068; they now use the independently pinned 069 suffix, retain partial/unknown/checksum rejection, and pass the 39-case focused correction suite.

正式 caller profile 的工具映像轉換只接受 `ORGMASTER_PROJED_CALLER_EMAIL` 與 `ORGMASTER_PROJED_CALLER_SUBJECT` 的既定精確值，migration 集合及其他 profile／infra 輸入保持相同。external `migration_only` capsule 可凍結這兩欄的 candidate 目標配置；routine 仍以原 RELEASED runtime 的真實快照驗現役 env，prepare facts 記錄 `PLANNED_NOT_APPLIED` 與兩份配置 refs。完成 sealed65 後，同 source／期限／capsule 的既有 full resume 重用 prepare／build／migrate，再以完整 caller 目標建立 candidate；不重送 schema Job，普通 full／resume 的完整 runtime validator 維持原判定。


A failed full resume after the sealed 60→64→65 schema append keeps its truthful `PRE_ACTIVATION_ABORTED / FORWARD_APPLIED` terminal. The existing ordinary `--reuse-aborted-app-artifact` path may reuse that application image only after checking the original prepare/build/deployment/migrate chain, reviewed complete bundle and source identity, exact owner/project/database/ledger65, original completion timeline and recovered runtime baseline. The paired association retains the RELEASED runtime60 baseline separately from the applied schema65 fact; it never promotes migration-only evidence to RELEASED. A new full release uses the already-sealed, exact two-caller target with all other environment, Secret and provider settings unchanged, and verifies the real pre-caller revision as the serving baseline. Its ordinary migrate receipt is `UNCHANGED_VERIFIED` with zero migration/import executions and references the completed schema65 proof; it does not dispatch 069 again. The original capsule, terminal and schema receipts remain immutable, expired completed facts are evaluated on their original timeline, and ordinary releases without this complete association retain their existing rejection rules. No new CLI mode, receipt type or SQL route is introduced.


<a id="grease-trap-dev038"></a>
## Grease-Trap DEV-038：單一應用使用資格（2026-12-01 正式發布）

本節屬油脂截留器計算系統 Grease-Trap 的 DEV-038 接入工作；不是 OrgMaster 歷史 DEV-038 流程工作台。新舊油脂截留器資料獨立，不搬移 Firebase 舊資料。

OrgMaster 管理員在「角色指派」的「油脂截留器」表點選「使用者」列的「新增」，選取已存在的明確 Principal／Employee 登入身分，選填變更原因與截止後「授予並發布」；點選已指派的人名可調整截止或撤銷並發布。單一資格涵蓋新版全部共享案件操作，包含永久刪除。管理員與使用者資格的變更原因皆可選填，未填寫時由 API 記錄「未填寫變更原因」。管理員與既有員工預設均沒有此應用使用權。API 為 GET／POST `/api/orgmaster/grease-trap-qualifications/v1`，沿既有 verified request identity、本機 identity guard、資料庫 `assert_administration_session_v1` 與 OrgMaster exact-Principal administrator gate；客端不能指定 actor。POST 命令含 immutable commandId、target Principal／Employee、expectedRevision、active／retired、validFrom／validUntil 及原因。CAS、相同內容重送、異內容 commandId 衝突與 audit receipt 同交易處理。回應未知時 UI 保留原命令，先 GET 讀回，再由同一按鈕重送原命令；不新增另一個任用入口。

Forward migration `076_dev038_grease_trap_qualification.sql`（正式 manifest order 73，version `dev038-orgmaster-076`）只擁有 OrgMaster 自有 schemas。`orgmaster_contract.read_grease_trap_grant_v1(principalId text,employeeId text)` 回傳 `principal_id text,employee_id text,assignment_version bigint,valid_until timestamptz`；無資格回傳零列。它與 `v_portal_app_visibility_v1` 的 `application_id='grease-trap'` 共用同一 explicit qualification 與 live typed identity projection、同一 assignment version，不繼承任何管理角色。截止取任用及已發布 identityLinks 的最早截止，consumer 必須用它約束 session 到期；到期時 contract 與 Portal 自動不再顯示。

資格有效內容改變時，在同一 PG transaction 呼叫 consumer-owned `grease_trap_contract.invalidate_principal_sessions_v1(text)`；該契約取得與新建 session／命令相同的 per-Principal exclusive lock。未安裝或失效契約不可用則授予／變更 fail closed，不發布半套資格。qualification、workspace／governance artifact、batch、managed identity observation／admission、Principal lifecycle event／delivery 的來源 hooks 比較 effective snapshot。來源 hooks 每 statement 只向私有 xid8 queue 登記，每個原交易在 COMMIT 前只做一次最終狀態 reconcile；未改變的 snapshot 不鎖 fence row、不寫 fence。來源 hooks 依最終交易狀態執行，避免同交易換 batch 的短暫狀態撤銷未變資格；rollback 同時還原來源、資格、收據、session 刪除與 fence。無差異、重複命令及未受影響 Principal 不撤銷；不透過 sibling core 寫入。session ordinary request 的上游授權查詢零次由 consumer 驗證。

### 本機驗證及限制

`node scripts/test-dev038-grease-trap-postgres.mjs` 使用既有 disposable PG18 fixture、實際 Platform lifecycle adapter、實際 Grease-Trap 001／002 候選及各 runtime／migrator 角色。可用 `ORGMASTER_DEV038_PLATFORM_ROOT`／`ORGMASTER_DEV038_GREASE_ROOT` 指定來源；測試只建立並清理一次性 cluster。8 項已通過：預設無資格及實際 ACL、正常具名授予及 Portal 同版本、無差異／重送／改期限、撤銷／rollback／不影響另一人、到期、來源員工退休同交易撤權、最終 source 無差異不撤、consumer shared lock 完成後 publisher exclusive 撤銷。fixture 最初誤用 capacity=0、batch inactive 及 admin source 修改受既有 continuity 拒絕均已修正；首個 producer ACL 失敗為 consumer contract 缺 USAGE，由 Platform owner bootstrap 補足，不在 OrgMaster 擴張 sibling schema 權限。以上為合成資料 RD 自查，不是正式使用者驗收。

UI／API 與既有 ProJED／治理導覽 targeted 31 項及另補 verified HTTP／CSRF 案例通過；型別與前後端 build 通過。release 相關 current source 世代改為 73，歷史 64／65／70／71／72 仍各自以原 recipe 驗證。

### 發布準備（本節不記錄正式執行）

以既有 immutable release profile 固定 076 source／applied hashes；新增 `DEV038_GREASE_TRAP_QUALIFICATION_APPEND`，只接受完整已驗證 72-entry ledger → 73 的單筆 forward 或 73 replay，拒絕較舊／未知／改寫 prefix。正常 CLI 為 `npm run deploy:production -- --dev038-grease-trap-qualification-append --db-free-maintenance-ref=URI#sha256=HASH`；需要先只套 schema 時追加既有 `--migration-only`，後續仍沿同 capsule 的既有 resume 契約，不增加任意 SQL／target override。完整正式動作仍須原 clean exact merged master、最新 required Production Source QC、immutable source/tool/capsule、live baseline 與 deadline gates，不能以本機 PASS 代替。

環境 owner 先建立 `jenfu_grease_trap_runtime`，並在 consumer-owned `grease_trap_contract` 明確給 OrgMaster／Platform migrator USAGE 與失效函式 EXECUTE。此來源不執行正式 IAM、schema、traffic、provider 或業務 grant 寫入。076 初始資格表為空，部署與授予是分開動作；實際授予只從上述正常管理 UI 發起。

### 本機 1010 的角色指派與油脂截留器管理員

角色表依序顯示 OrgMaster、AI-PDM、JF-FMS、油脂截留器。每張表第一列固定為管理員，缺少有效人選時顯示提醒。可指派的角色列以「＋ 新增」選人，點已指派的人名可查看任期、調整期限或撤銷。OrgMaster、AI-PDM 一般任用先存入草稿。JF-FMS 進入財務任用頁時帶入角色及所選員工，預覽後確認發布。各系統的管理員由平台超級管理員任免。

油脂截留器自 079 起支援兩種獨立任用。管理員可使用全部新版案件功能並管理使用者資格。平台超級管理員以有效登入工作階段發布管理員任免。管理員與使用者任用各有期限和修訂號，撤銷其中一筆後，另一筆仍依自己的期限生效。指派時選取確切的員工及登入身分，沿用 076 的命令收據與消費端撤權契約。

本機 shared-daily 的設定入口為 `node --experimental-strip-types scripts/dev070-1010-initialize.mjs check-grease-trap`（交易回滾演練）及 `install-grease-trap`（套用）。工具驗證 1010 的 worktree、資料庫標記及叢集，套用油脂截留器自有 schema 與 OrgMaster 076、079。人員任命另由角色指派頁發布。


076 批次成本回歸：真實 verified-session v3 writer 沿每命令 32 筆上限，在同一交易八次發布共 256 artifacts（含各次 copy-forward），測得 257ms；私有測試 trigger 計數 final reconcile=1、無差異 fence writes=0。來源員工退役也沿 v3 writer／source CAS，改變一位只寫一個 fence，同交易 session 撤銷且 rollback 保留；現有 in-flight consumer lock 回歸通過。以上為可拋棄 PG18 的有界 RD 自查，不等同正式容量壓測。

### DB-free 短維護與正常 owner 發布接線（2026-12-01 source candidate）

OrgMaster 固定入口 `node scripts/dev038-orgmaster-maintenance.mjs --input output/dev-038/inputs/<name>.json` 只有 `prepare`、`hold`、`restore` 三個動作；固定 orgmaster-prod、既有 runtime service account、pool6、原 run.app，不接受 project、service、runtime、Secret、IAM 或 SQL override。prepare 只讀原 RELEASED sealed terminal/candidate/runtime 及 provider native serving revision，完整比較實際運行 app/proxy 映像和 runtime，封存含 UID/etag/template/traffic 的自雜湊 baseline；來源須 clean exact official merged master、最新 required Source QC、原 owner runner build/archive/provenance proof。baseline 只含 Secret refs，不讀值。

holding 使用同一已驗 immutable migration-runner image 裡獨立 native Node server；runtime template 只有該 container 及 owner 標記，沒有 DB driver import、連線設定、Secret、Cloud SQL proxy、volume 或 VPC。健康路徑回 200，其餘回 503／Retry-After，沒有登入/session 寫入。換 template／traffic 分別使用 fresh etag，移除所有舊標籤；全分頁 native revision inventory 必須證明原 DB revisions 與其他未知 revisions 已 `Active=False/Retired`，0% 本身不足。只有同次 freshly verified exact holding 可豁免，名稱像 holding 但無證明的 revision 不可豁免。

normal intent 額外可含閉合的 `dbFreeMaintenance={receiptRef,holdingRevision,holdingImageDigest,serviceUid}`，與 Principal-only recovery 互斥。正常 CLI `--db-free-maintenance-ref=gs://jenfu-platform-prod-orgmaster-release/receipts/releases/<releaseId>/db-free-maintenance.json#sha256=<hash>` 從這個閉合路徑沿用同 releaseId，其餘普通發布仍自動產生 ID。`previousRevision` 持續指原 sealed RELEASED app baseline；可先對原服務完成 prepare/build/migration-only。候選建立、入口、驗證與啟用前，重新核對 holding、完整 native retirement 與六服務 capacity admission。原 migration-only 的 full resume 仍只續同 source/capsule/期限與完整三階段 sealed chain，不能重跑已完成 SQL。

本次容量沿共用六服務 scoped source（serving/replacement 33 + operations5 = demand38，reserve30，total68，原 exclusive70 門檻），固定 Org pool6，不降低既有同仁池。owner ownbucket admission 鏡本綁 source/release，必須有隔離同規格 benchmark 的原始 provider/native/tool 證明，且每次 fresh 讀正式 PG 規格、服務映像／pool 綁定、revision 與 job execution；既有三服務 DEV012/FMS31 歷史 receipt 不能代替此次資格。isolated benchmark 與 admission 本身 `releaseAuthority=false`，不授予正式 runtime/schema 動作。

候選失敗只回到已驗 holding、移除候選 tag 並等待 candidate native retirement，不重新啟動原 pool 與失敗候選重疊。restore 在全 holding/retired 邊界重建 snapshot 原 template 為具名 restore revision，完整驗原 app/proxy/config 後切 traffic，保留原 revisions；template 已建立、traffic 已切或 receipt 寫入結果未知時都以 provider readback 續行，不覆寫舊 receipt。

本機 RD 自查包含正常 owner 完整 stage/capsule 與 rollback（never restart original pool）、閉合 proof、全分頁 inventory／未知 holding、native HTTP 及 partial restore 回歸。既有 contract 全集 612 PASS／1 historical SKIP／0 FAIL；新增 capacity callback 後 targeted 46/46、operator4/4。另以正式環境純只讀驗證目前 orgmaster-prod-c83413d02902 的 sealed runtime 與 native service/revision 完整相符，未改 traffic/schema/grant。正式時窗與 076 仍等待跨 owner 相依／實際 scoped benchmark 完成，由主流程協調後執行；未授予任何實際人員資格。

OrgMaster ownbucket 資格入口為 `node scripts/dev038-orgmaster-capacity-admission.mjs --input output/dev-038/inputs/<name>.json`，只接受 `jenfu.dev038.orgmaster-capacity-admission-input.v1`：releaseId、shared immutable qualificationRef、Org sourceLockRef、三個 ownerBindings（profilePath/baselineIntentRef/唯讀 root）、三個 pinnedBindings（applicationId/evidencePath）。shared benchmark 由 Platform 的 native job stdout／CreateJob audit／官方 runner source+archive/provenance 驗後封存；Org 只讀該已封事實。三個 owner 的原 RELEASED control/terminal/native app image 必須相符；pool factories 依固定已驗 source bytes 與 TypeScript AST 的 direct SQL import/alias/new/call/net/tls 差異檢查。FMS/ProJED/Grease 僅重用固定 source/build/archive generation/evidence-byte hash tuple，fresh provider build與GCS metadata必須仍吻合。未通過的原始物件不能取得內部品牌，不可直接組出 QUALIFIED owner receipt。

own admission 固定寫 `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/<releaseId>/six-system-capacity-admission.json`；caller 不能輸入pool值、替換owner、另選own candidate source SHA或啟動benchmark。own candidate 必須分類此精確 official source，siblings 必須分類其實際 RELEASED source。Org 原compiler維持TypeScript7；metadata CLI專用dev alias固定CompilerAPI5.9.3，正式build明確用原7入口，alias不進app／migration-runner image。AST測試拒絕同一行Date加新Pool alias與direct net連線，接受業務Error/Map/Set或comments；原先 broad-new regex 的有效失敗已由AST實作修正，未手改PASS。

實際 Org 68f3d70→b99141c：兩個 pool factory 同bytes、九個runtime變更未新增direct connection path，分類proof `b2196a0f2c95517d4c01db0277891003add1c91ba9546b96f64b1c8307a77bb0`；純只讀 provider lineage/image 與pool6 binding亦通過。共用pinned/AST回歸2/2及Org固定入口3/3通過。本機依已裝同版解析器測試，不更動使用者main node_modules；required CI使用標準locked dependency install驗完整來源。以上均不是實際benchmark或正式發布PASS，仍待Platform產生本次真資格。

DEV038 append gate 補正：`--dev038-grease-trap-qualification-append`（包含 migration-only）與受控 authority/prepare 必須有閉合 `dbFreeMaintenance`，candidate 再次拒絕缺少 binding 的舊／手工 capsule。這只限定當次 append mode，歷史其他 modes 不變；有 binding 與有效 capacity 時，original baseline 可先 prepare/build/migrate，不要求提早進 holding。候選前才查真 holding/完整 native retirement。holding runner 若是已成功的較早 official source，沿既有 `readHistoricalToolBuildSource` 核對 merged PR/latest Source QC/ancestor/exact Docker COPY inputs，再以原 build source 驗完整 archive/provenance/scan proof；不把新的操作端 source SHA偽寫為舊工具build source、不重建相同工具。本機 targeted56/56通過，076 SQL與migration hashes未改。


### 2026-12-01 正式 owner 發布與 provider 收尾

本段記錄原接入切片的正式結果；ops-only 維護工具修正不追認為另一份已發布 app，也不改已套用076。人員資格仍須管理員由正常 UI 明示授予，本次未執行任何實際人員授予命令。

- 正式 source `8a35e55cb91fb31e183d5a5dcbf229ea916c2e20`，normal Linux Cloud Build `d9506a92-f691-4f98-bd43-b31e1642098f`，image `asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster@sha256:b3385472240237691699ffef9011b7d59d32072dee0f462ab52e1a9d285294ce`，active revision `orgmaster-prod-50789d4af12d`，100%流量且candidate tag已移除。Windows預建17dc僅保留歷史證據；正常Linux封存與Windows僅gzip OS header byte9（10→3）不同，原始tar與產品來源相同；原strict recipe依法另建，不偽報跨archive exact-input reuse。
- [migration-only workflow 46490822078 attempt2](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/46490822078/attempts/2) PASS。native `orgmaster-prod-migration-runner-44p5w` 2026-11-30T19:17:05.218710Z → 2026-11-30T19:17:13.627854Z，succeeded1／failed0；ledger73、applied1、replayed72，jenfu_dev／jenfu_stg兩項denied。正式076收據 `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-20261201-SERVICES/2114cbd98cf49fec5d3a2cd8adfb85a7962f7e10d77569c6b7db71d30e099a15/migrate.json#sha256=109bd33a42554c24926a2cde18fb04991a12d3a1bc2b52f16cbd4fc0309f8bef`；SQL source／applied hashes與已審查候選不變。
- [full workflow 46494989215](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/46494989215) 全部normal stages成功，沿同一已封capsule續行，不重跑076。正式intent `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-20261201-SERVICES/release-intent.json#sha256=2114cbd98cf49fec5d3a2cd8adfb85a7962f7e10d77569c6b7db71d30e099a15`；terminal `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-20261201-SERVICES/2114cbd98cf49fec5d3a2cd8adfb85a7962f7e10d77569c6b7db71d30e099a15/terminal.json#sha256=17540543f69f26d260d42a49822ef28b37b426f8663b415c2b6c223ea7930cb1`。2026-11-30T19:33:55.857Z native／control／terminal讀回為FINALIZED／RELEASED，canonical SSO303鏈、session重載／DB read200、未登入及撤銷401均PASS。這是既有release smoke，不宣稱人類已驗收資格管理UI或已獲授應用。
- 短窗先fresh六服務38需求＋30保留＝68，沿原exclusive70，不改門檻。真正holding `orgmaster-prod-dev038-hold-0c5eb6a4cf27` 使用immutable06d3 runner、builtins-only server、無VPC／DB／Secret配置；舊DB revisions完整Retired後才fullcandidate。hold觀察 `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-20261201-SERVICES/db-free-maintenance-hold.json#sha256=9f0c242f2101bc04a9ee163248c448a82da7f6a6f3f9a5cb0a05e2486fda902c`。原f262 image及原template95076、snapshot74fb和具名restore資產保留；本次發布未觸發回復，不能把合成restore回歸寫成正式restore演練。

第一個native prepare失敗為DENIED，該DataAccess audit沒有給出逐permission拒絕明細；依caller次序及現有IAM缺項診斷為fresh metadata reader不足，未把推論寫成精確403稽核。最小補正後same run／same capsule attempt2 prepare及後續已成功，未新增impersonation、SQL登入、連線、Secret或業務存取。當次實際IAM如下（只新增conditioned bindings，CAS保留其他policy）：

- `projects/jenfu-platform-prod/roles/orgmasterDev038RunCapacityMetadata`：`run.executions.list`, `run.revisions.list`, `run.services.get`, `run.services.list`；條件 `request.time < timestamp("2026-11-30T22:40:57.563Z")`。
- `projects/jenfu-platform-prod/roles/orgmasterDev038SqlCapacityMetadata`：`cloudsql.instances.get`；條件 `resource.name == "projects/jenfu-platform-prod/instances/jenfu-platform-prod-pg" && resource.type == "sqladmin.googleapis.com/Instance" && request.time < timestamp("2026-11-30T22:40:57.563Z")`。
- 兩角色的成員均只限 `orgmaster-prod-deployer@jenfu-platform-prod.iam.gserviceaccount.com` 與 `orgmaster-prod-verifier@jenfu-platform-prod.iam.gserviceaccount.com`。到期與原capsule deadline一致，未替runtime／migrator加權限。

Holding初次provider400精確指出256Mi不支援預設unthrottled CPU；只加 `resources.cpuIdle=true` 的validateOnly已200，再經主流程review採同exact carrier修正，實際native讀回true。carrier binding `gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-DEV038-20261201-SERVICES/db-free-holding-carrier-binding.json#sha256=d5dac04b0864a24a50ed45be7969153c02b3d9d5cd058cfac00cb49e34078a97`。另一項native觀察是未引用的holding本身Ready=SUCCEEDED／Active=False(Retired)，service.latestReady仍是原app；已先fresh V2 exact-template／DB-free驗證，再fresh-etag trafficPatch，沒有偽造latestReady。來源修正將相同CPU要求及native-ready驗證寫回正常hold／restore入口，錯誤image仍在切流前拒絕；source／DB／pool／candidate權限不變。

079 正式 migration 以 `--dev038-grease-trap-administrator-append` 接入原 `deploy:production`，僅允許 75 筆已驗明 ledger 增加為 76 或完整重播。SQL 僅擴充角色結構與授權函式，正式人員任命由發布後管理介面另行執行。1010 合成身分的設定與任用僅存在於本機 shared-daily。

## ERP / HCM 請款角色發布候選

治理中心的「各系統角色指派」沿用原有員工選擇、預覽、發布、撤銷與稽核。ERP 角色目錄版本為 `erp-hcm.expenses.v1`，提供員工請款、管理部審核與財務收件。任用限定員工本人、手動指派、全域範圍，依生效及到期時間生效。付款仍由財務系統執行。

090 在既有組織與 ERP 共用的 Cloud SQL 資料庫發布專用權限讀取介面及撤權觸發器。ERP owner 須先完成業務資料結構及工作階段撤銷介面的遷移、建立 ERP runtime 角色並授予 OrgMaster migrator 兩個指定函式的執行權。缺少上述條件將使 090 整筆回復。

Owner 發布選項 `npm run deploy:production -- --dev057-erp-expense-append` 僅適用於正式核准的完整發布。它保留原 87 筆遷移，增加第 88 筆 `dev057-orgmaster-090`，接受 87 筆升級或 88 筆原樣重試。正式環境依既有 release intent、核准、工具映像、runner 收據及最終驗收執行。提交前執行 `npm run test:dev-040:r2`；角色指派畫面測試在 `src/components/GovernanceDelegationSources.test.tsx`。公司帳號、部長及財務人員應各自獲得已確認的任用後再聯測。

### DEV-024 jenfu_stg 獨立測試 migration ledger

DEV-024 在 OrgMaster 的 `db/migrations/staging/` 使用獨立、forward-only 的 staging migration 序列與 `orgmaster_core.staging_schema_migrations` ledger。此序列從 001 開始，固定限於 `jenfu-platform-nonprod / jenfu_stg / PG17.10`、marker `JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C` 與 `dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam`；每個 staging SQL 都要保留相同的 exact target fence、OrgMaster owner/schema 邊界與 DB-CHANGE header。已套用 staging migration 不修改，後續修正只新增下一個版本。

這個例外只適用 `db/migrations/staging/`，採用獨立 ledger；不改正式 migration sequence 的 011 governed floor、不授權正式環境或 release manifest，也不允許用 staging SQL 取代正式 migration。`npm run check:db-boundary` 會分別驗證正式序列 floor、staging 序列 target/owner/schema/ledger 與版本連續性。


### DEV-024 staging legacy system catalog correction（2026-12-11）

原 DEV-013 L3 fixture 將三項 `orgmaster.governance.manage/publish/simulate` 分類成 `action`；現行 frozen administration seed 將它們分類成 `system`。真人首位 root 初始化已成功，故不能重建任命、改寫 immutable publications 或放寬 DEV-056 一般讀取的 conflict 守門。

新增 staging 007，只安裝 OrgMaster 自有的單次 owner correction 與 immutable receipt。實際修復由 `scripts/dev024-staging-system-catalog-repair.mjs` 在同一 serializable transaction 安裝 migration、執行精確 CAS correction 並寫入獨立 ledger；原 main ledger、staging 001～006 與 administration grants 原樣保留。命令只接受實際 staging migrator SESSION_USER、PG17.10、jenfu_stg marker 與原 15 項凍結目錄；只把上述三個 kind 改成 system。草稿與 active policy 分別修正；不把未發布業務草稿一起發布，舊 publication／audit 不改寫。新增 publication 與 owner_workload audit 不計為真人行為。

protected catalog trigger 持續啟用，僅在同一交易、精確 before/after canonical hash 符合 owner receipt 時允許這次已定義的 correction。runtime 無 correction／receipt 讀寫或 mint 權限；receipt 不可修改或刪除，commit 後舊 transaction ID 不再授權任何寫入。一般管理任命、撤權、會話及 deny 守門不變；同 command/request 重送只讀回既有收據，不再寫入，其他 command 或 request fail closed。正式 manifest 不包含 staging 007，不授權正式資料修復。

驗證沿原任務的隔離 PG17 Job 與 `scripts/dev024-staging-system-catalog-repair.postgres.mjs`：實際舊形態、錯誤 target/SESSION_USER/source/CAS、交易回復、歷史與草稿保留、runtime 拒絕、immutable receipt、commit readback/replay 及修復後一般 guard 仍拒絕任意改目錄。持久套用後另開唯讀交易核對，再沿 Jed 既有真實 SSO session 驗證一般 API/UI。合成初始化不是真人驗收。

2026-12-11 隔離 PG17.10 native execution `erp-org-catalog-qc-1211-ec2b-4944n` succeeded=1，14/14 PASS，persistentDatabaseWrites=0、humanLoginProven=false。受測 staging 007 LF SHA-256=`93855d83673cf6961a2246d96d17fa00dec0ee732d6fac78fb52e32aa091973c`。保留前述測試載入器／CASE 語法／JSON operator precedence 三次失敗；最終先完成本機 PG18 同組 14/14（明確區分 version guard adaptation、不是 PG17 證據），再以未改 guard 的原始 SQL 在隔離 PG17 通過。本機 temporary cluster 與 port 已自動清理。DEV-013 fixture generator 同步改用正確三項 system kind，4/4 回歸包含實際 `syncOrgMasterSystemCatalog` no-op；DB boundary PASS，既有 036 warning 保留。持久執行與真人 UI 結果另外讀回，不由此推論。


### DEV-024 staging cold-start publication recovery（2026-12-11）

真人 Jed 的首個 AI-PDM 管理任命 command `e806d2ae-86f3-4a07-914b-8f80ac11573b` 預覽通過，發布回 `PDM_PUBLICATION_PENDING`、查回 `COMMAND_NOT_COMMITTED`。provider trace 顯示 Platform 與 PDM 同時從零啟動：Platform readback 503/11.505s，PDM 原生 readback 最後 404/13.234s；不是身分拒絕。原 Org transport 每請求 5s，短於這個雙跳冷啟動時間。僅 exact staging target 的固定上限調為20s；production與未配置local仍5s，既有local18～20s override guard不變。staging只容同一 frozen command 的安全readback對明確408/429/5xx、network/timeout做一次500ms後重試；不重送write、不重試caller denial/conflict/invalid receipt。

持久唯讀 Job `erp-org-pdm-state-1211-ec2b-z6xwb` 確認原 operation=`427b9342-9a0f-40e2-a835-738d47f8df87`，baseline5→6、已過期、沒有prepare/terminal receipt、decision=null，administration仍version1/root1；native publication control enabled=false/revision0。早期staging opt-in producer可建立intent，但原lifecycle reconciler只在DB control=true時處理publication，故無法收尾這筆pre-activation操作。reconciler新增只讀pending檢查，在未啟用新發布時仍沿原協定收尾既有事件；不改control、不自行授權或發布任命、不手改pending row。先reconcile原操作終態與收據，再由owner以既有transition函式核對無pending後啟用native control；重新預覽需綁定新來源／revision，不把舊失敗寫成成功。

四檔39項focused回歸PASS，涵蓋cold-start budget、安全readback重試上限、deny/conflict/receipt拒絕、unknown-write readback及pre-activation queue收尾。正常專案 typecheck `node node_modules/typescript/bin/tsc --noEmit` PASS；單獨tsconfig.node的舊target檢查不能當專案typecheck入口，無修改設定。受測來源仍須完成既有CI、build、staging candidate／native transport驗證再切換；真人任命與同單請款另行驗收。

#### DEV-024 staging publication owner configuration

872a5e2 測試映像 `sha256:4d97abd5aee233051c57d39d79aa57dc64216242ee16836e313136e480d77e46` 已建立0%候選，現役7ba37fd仍承接100%。原生Google caller／audience拒絕4項通過；雙跳readback首敗由provider確認Platform冷啟動11.978s／PDM13.274s，保留原FAIL，一次有界唯讀重驗回原生404通過。候選正常lifecycle `erp-org-reconcile-1211-ec2b-6hnmc` 200、selected1/completed1、globalLogout ready，使用實際typed runtime，收尾原expired intent，未直接改queue；提交後另由owner唯讀交易核對原operation cancelled與terminal receipt。

`scripts/dev024-staging-pdm-publication-owner.mjs` 只配置這次測試target。沿已存在的`transition_pdm_session_publication_v1`，不新增DDL或更改production operator。啟用前必須是原operation已取消且有terminal receipt、無PDM pending、control=false/revision0、原056/057 ledger相符、administration version2/root1未變。使用獨立owner OIDC audience、Google數字subject106752914849273100296、實際staging migrator SESSION_USER、PG17.10及database marker，拒絕runtime／prod／過期或超過5分鐘輸入。plan為READ ONLY；enable的CAS、鎖與pending拒絕由原生transition負責，同operation已提交只讀回PRESENT；不得重寫queue、任命、publication或ledger。8項source測試通過，覆蓋錯誤target／owner、過期／foreign source、pending、版本衝突與錯誤readback回滾。

本次owner operator與應用映像是不同執行產物：新增operator檔案不冒稱已進入872a5e2映像。持久control與traffic結果須各自讀回後才記完成；不由來源測試推論已啟用，也不由此推論真人PDM或ERP請款驗收完成。

### DEV-024 ERP Portal visibility correction（2026-12-11）

Jed 的測試 AI-PDM 管理任命沿原生 administration API 提交 command `39c3cd0d-e9c4-4af1-80c4-0b530054e887`，administrationVersion=3，已讀回生效。首次重新進入PDM時 Platform authorize 回 `portal_contract_mismatch`。Platform runtime 原生唯讀 execution `erp-pl-portal-diag-1211-ec2b-q4q5s` 證明同一身分的 ai-pdm／orgmaster 各一筆，erp-hcm 兩筆，version=5。090前身已含ERP管理資格，090又UNION ALL完整ERP授權投影，重複來自同一產生端。保留089／090；新增092只讓ERP分支使用完整ERP投影，其餘應用沿前身原結果。撤回ERP投影後不能由舊管理資格分支復活。

非正式持久目標沿 staging 008 與 `scripts/dev024-staging-erp-visibility.mjs`：固定jenfu_stg、PG17.10、marker及真實migrator SESSION_USER，plan READ ONLY，apply綁定精確090前身函式body、擴充既有staging ledger至008後套用同一份092 bytes；DDL／ledger在同一交易，不改一般ledger、任命、canonical資料或舊遷移。未知結果先讀回，不重送。此段不啟用或擴張正式migration executor／manifest；正式採用092仍依owner既有受保護append流程另行準備。

隔離原生PG17.10 execution `erp-org-visibility-qc-1211-ec2b-49sx4` 9/9 PASS，涵蓋實際重複、唯讀plan、錯誤login拒絕、owner forward修正、管理者與請款角色可見、其他應用結果不變、重播唯讀、撤權不復活及runtime無DDL。持久資料庫寫入0；這不是持久部署或真人SSO通過。Dani正常角色預覽200、提交500且命令not_observed仍待修復；新增staging-only identity-fenced writer診斷，只記閉合SQLSTATE／exception／routine，不記SQL、payload、stack或錯誤message；production不輸出。ERP immediate原始表單語意與診斷共6項focused、正常tsc通過；DB boundary通過，保留既有036警告。

### DEV-024 source alignment after ProJet 092（2026-12-11）

本輪讀回master `31b42ca3ae84cac81790977d448f9f98f83ce476`（PR340／341），沿既有ERP PR337合併。保留主線90筆普通manifest與ProJet migration-only模式，以及ERP獨立87→88 full-release模式；不混用兩種append，不擴張正式發布權限。合併衝突涉及同一組CLI／來源驗證／migration runner／tool rotation／receipt分類，已合併兩邊條件；307項相關Node測試全部通過，包含拒絕ERP與ProJet append同時指定。主線沒有改動本輪server／src登入與治理應用程式；現役測試映像仍如實記為b0bc255，不把本次來源合併冒稱為已部署。

因主線已使用092，新增093作為後續ERP visibility入口，SQL bytes與b0bc255的ERP候選092相同（source SHA `b7445a9e18fbdd36dc690523262474f0c85d689236f30e82729cb4e2c8a40bf0`）。原已提交092檔保留且不在正式manifest，已套用staging008不修改，checksum仍`67ec53388c1280b74bff671c30a72bdd6438e4c3f5fabf75e83831029d63285f`；staging owner helper只改讀取路徑至093，同一SQL定義與提交後唯讀判定不變。未執行主線ProJet092或任何正式migration。DB boundary通過，既有036警告保留。

### DEV-024 native administrator eligibility for ordinary governance writes（2026-12-11）

Dani ERP 角色的原生表單 validate200、changes500 `GOVERNANCE_READ_FAILED` 保留；最新 command `7934d216-efb0-4f45-a01d-1efeca11967b` 查回 not_observed。唯讀 runtime execution `erp-org-root-source-1211-ec2b-jfkbp` 確認 initialized=true、root grants=1、legacy identity links=0、native eligible principals=1，writeCount=0。相同 managed-only root 形態的來源回歸先重現 `LAST_PLATFORM_ADMIN`：一般治理發布只載入工作區，錯用舊 identityLinks／admissions 判斷最後一位 root；原生管理員任命已使用有效 Principal 契約，故可成功。

五個既有治理寫入入口統一沿 `loadGovernanceWriteSource`，在 verified writer 的同一交易重用 `withAdministrativePrincipalSource`／`v_active_principal_accounts_v1`。不建立另一連線，不補造 legacy link，不變更任命、DDL、IAM、session fence、撤權順序或 CAS。原生來源空集合或讀取失敗不得 fallback；真正失去最後 root 仍拒絕，並映射至既有 `GOVERNANCE_ADMIN_CONTINUITY_REQUIRED`，不再偽裝成未知500。

47項 focused 通過，涵蓋實際命令／原生 Principal 資格、錯誤 Principal 與空集合拒絕、來源失敗、既有交易要求、檔案模式及 continuity error。相關呼叫端41項通過，原生 PostgreSQL product case 因未提供隔離目標而1項明確 skipped，不算 native PASS；正常 typecheck 通過。這些是來源驗證，不表示 Dani 任命已生效；測試映像部署後仍須先查回原 command，再由已授權真人管理流程驗證，保留真實同單驗收未完成狀態。


### ERP/HCM 正式來源序列與普通發布隔離（2026-12-11）

本輪沿 PR337 合併 master `4c6423d` 的正式 092／093，保留所有舊 migration 與既有 ledger 身分。`090_dev057_erp_expense_authority.sql`、ERP 舊 092／093 visibility 候選及 staging001–008 均維持原 bytes，不把 staging owner 工具轉用正式環境。

普通 owner profile 與 master 同為 90 筆，未接入 ERP 的普通發布只建置至 093，不讀取或套用 ERP foundation。明確 `--dev057-erp-expense-append` 才選入新 094 authority／Portal visibility 與 095 原生管理目錄，形成 92 筆 bundle；接受經完整驗證的 88／89／90 筆前綴，必要時順序包含既有 ProJet092／093，計畫 pending 為 4／3／2。Runner 只收實際 ledger88–92，逐筆校驗完整 immutable prefix、拒絕未知／重排／壞 hash；收據固定完整92筆，applied 不超過該計畫 pending。選項維持 full_release，不能混用其他 append 或 migration_only。首次接入後，普通發布沿已封存92筆 baseline 保留同一 generation，不追加或降回90。

094 必須先有 ERP owner 的 runtime 角色、schema 與兩個已授權 versioned lifecycle prepare/publish 函式；缺少時整筆交易拒絕。ERP 權限讀取仍須 exact Principal／Employee／issuer／subject、有效中央員工關係、明示角色或 exact-Principal 管理任命；不存在 email 或顯示名稱 fallback。Portal ERP 分支自安裝即唯一，其他應用保留完整前身。095 沿既有原生 administration writer、CAS、同交易 audit 與 app-scoped lifecycle 擴充 ERP，不建立人員、管理任命、業務角色或測試 bootstrap。

新增 administration v5 schema／ERP definition；既有 v1–v4 定義與 hash 不變。正式表單只有在095的 versioned definition readiness 讀回 exact hash 後才提供 ERP binding，未安裝前維持普通目錄。受核准管理任命沿原生 API 發布／撤銷；ERP 與 OrgMaster runtime 都沒有彼此 core 存取或 DDL 權限。

驗證沿同一 task-owned disposable PG17.10、獨立合成人員與資料，讀取 Platform 候選、AI-PDM、ProJED 與 hash-bound ERP0.121.3 owner SQL；未使用正式 snapshot、身分、任命或資料。本機 source/QC、隔離 native PostgreSQL 與正式發布／真人驗收分別記錄，前兩者不構成正式發布證據。首敗與後續修正結果留於原任務 output，不覆寫舊收據。


本輪結果：disposable PG17.10 第12次完整61項 PASS，包括實際 ERP0.121.3 `createAuthorityReader`、正常協調 administration grant/revoke、兩個同Principal provider aliases各唯一可見、撤權立即刪除既有 ERP session、兩 alias consumer403、實際 Platform029 epoch hook及 runtime DDL／sibling core拒絕。Employee／provider proof僅為獨立合成 fixture，管理任命全部沿原生 writer，未建立真人任命。首輪及後續有效失敗保留在 `output/erp-source-production/`；修正包含 fixture原生PDM前置、owner gate、獨立cluster連線槽、合成provider pair、正常first-login初始化及publication版本oracle。沒有改寫任何正式gate或將失敗改成PASS。

Source檢查：required Node組634例（633 PASS／1既有SKIP）、DEV070 57/57、tool rotation86/86與29/29、production-tools7/7與10/10、abort、app2160 PASS／11既有SKIP（276檔PASS／6檔SKIP）、local-sandbox73/73、TypeScript、build及DB boundary PASS。完整QC曾停在本機缺少tool lock指定pg8.21.0；只在工作樹migration-runner子目錄補既有lock closure後，受影響tool與其餘獨立檢查均通過，未將該次aggregate指令寫成成功。GitHub required CI以PR最新head另行核對。094的ERP authority `$reader$`與舊090逐字相同，LF SHA256=`e71bb0e755c5bda7827467e2892e025f2e4bccc3cb5c6eb293c0fbdf7e3e1f53`；既有有效的普通請款／審核／財務判定證據可沿相同輸入重用。首敗、原生61項與tool補驗完整logs均保留；本機測試資料目錄已由原QC初始化器清理，可丟棄cluster沿既有manager停止及清理。

<a id="erp-after-login-1214"></a>
### ERP 在登入讀取優化及 DEV-074 後接入（2026-12-16，候選）

本節取代 12/11 的 ERP 追加基線。以 master 8f8db471 為準，109 筆後依序包含登入 115–121 七筆與 DEV-074 122、123 兩筆。執行前讀回完整 118 筆版本及雜湊。一般發布不自動加入 ERP。ERP owner 完成原生生命週期契約及必要 ACL，Platform 029 與對應候選就緒後，才可沿 OrgMaster 獨立完整發布流程選擇 `--dev057-erp-expense-append`。拒絕從 109 直接跳過登入版、僅遷移模式、重複追加及任何前綴漂移。ERP 生效後的一般發布沿用完整清單。

| 帳本順序 | SQL 版本 | 作用 |
| --- | --- | --- |
| 119 | 124 | 在 094 之前安裝私有函式，暫時不回傳 ERP 授權。逐筆提交中斷時，Portal 仍能讀取其他站。 |
| 120 | 094 | 原檔，發布 ERP 權限查詢與撤權規則。 |
| 121 | 095 | 原檔，發布原生管理員目錄。 |
| 122 | 125 | 為 ERP 建立專用的個人管理權查詢，採 121 的身分候選及既有權限判斷，保留其他站的查詢與 ACL。 |
| 123 | 126 | 收回業務群組的 OrgMaster 授權讀取，改由獨立唯讀角色執行單一函式。 |

**首次上線的身分前提**　DBA 先準備相互獨立的 NOLOGIN 群組 jenfu_erp_runtime 和 jenfu_erp_authority_reader。業務 IAM 登入只加入前者（5432，上限 4），授權 IAM 登入只加入後者（5433，上限 2，預設唯讀）。兩者均不得繼承對方、migrator 或管理角色。兩個代理分別指定不同的 IAM 身分。另用獨立維運登入切換至 jenfu_erp_migrator。094 至 126 完成前維持等待模式，禁止業務流量。正式放行前逐一以實際登入讀回 session_user、角色成員與有效權限，核對業務不能執行授權函式、授權不能存取業務表或切換角色、正常授權及撤權有效。若失敗，維持入口關閉，保留帳本並按前向修復程序處理。

104 在沒有 ERP 時略過個人查詢的建立。只補 094/095 會造成 Portal 個人清單失敗。只補舊查詢又會沿用 095 之前的管理員目錄，導致有任命者看不到 ERP。拒絕自行補寫帳本或修改已發布 SQL。若中斷，保持 ERP 入口關閉，讀回每筆版本及雜湊，沿原核定發布流程從相符位置續行。其他站入口異常先停止發布，依 owner 流程恢復應用並用前向修正處理資料庫。

合成驗證使用 `npm run test:dev-057:projed-employee-links:postgres -- --erp-after-login`，指定 DEV047_POSTGRES_BIN 與 ORGMASTER_DEV057_{PLATFORM,PROJED,PDM,ERP}_ROOT 對應的本機來源。隔離 PG 17.10 使用已核對的 ERP schema 與 lifecycle SQL、Portal 個人清單實作、實際 ERP authority reader。各階段保留原入口，任命與撤銷核對原生授權、兩個登入別名、錯誤身分、既有工作階段及 DDL 拒絕。這組測試不含正式雲端驗收、七站尖峰或完整 ProJED 回歸。

### DEV-057 ERP 明示員工請款（127）

正式帳本保留 118 筆共同基線與 124、094、095、125、126，ERP 後續追加只接受這 123 筆完整前綴，新增 127 一筆至 124 筆。沿用完整 ERP 發布與工具映像更新流程，核對原 SQL、目前帳本及工作階段撤銷，失敗關閉入口並回到等待版，不回退 DDL。

對應有效員工且有明示、有效、全域、手動員工請款任命的 human_privileged 帳號，可在個人 Portal 清單和 ERP 工作階段讀取 ERP_APPLICANT。不得因此繼承審核或財務權，也不得由平台特權推定員工請款權。一般員工與獨立指定的 ERP 管理員維持原契約。ERP 後端持續按本人及員工識別拒絕自審。

### ERP V0.149 R3 新契約候選（2026-12-17）

128 為待審的新增遷移，尚未列入既有 124 筆發布程序。保留原 v1，無新 EXECUTE 授權。read_erp_session_authority_v2 只接受既有精確任用及同一任用版的治理重核，未重核的管理員含兼任者均拒絕。重核表預設空白，禁止回填舊任用。新定義以 scripts/dev057-erp149-definition.json 原始位元組為準。ERP 需接受 v2 契約名、bigint 字串、最早到期與跨帳號分工限制。現有目錄未提供的職務不推定存在。

read_erp_claim_supervisor_v3 以申請員工為參數，按現行 UTC 日期取主職上一層唯一有效員工及唯一 ERP_REVIEWER，含本人或歧義即無列。保守限制至次日或更早的授權邊界。每次指派須即時重查，不得以歷史回傳作為寫入授權。

隔離測試使用 node --test scripts/dev057-erp149-contract.test.mjs 和 python scripts/erp149-test/check.py。後者需本機既有 postgres:17，合成舊版依賴與組織快照，無網路。不是正式整合證據。啟用前須完成治理重核命令與稽核、跨帳號變更撤權、主管異動在途失效、目錄覆蓋、受保護遷移包、消費端相容及精確讀權。不得直接執行本檔或人工插入重核。

#### ERP 管理員 R3.2 敏感性與重核
既有 128、129 不變，新增 130。定義檔按 UTF-8、LF、末尾單一換行原始位元組取 SHA-256。四項出勤與報修均標為敏感，保留原 25 項能力及業務限制。R3.1 任用不能作為 R3.2 證明，需經治理核定及新任用版。原庫 ERP 消費端同步核對精確版本及摘要後才允許切換。兩名不同員工分別主責與備援，禁止本人與跨帳號自審、同單審核兼財務收件及自行擴權。不得以平台超管或舊目錄替代。

#### ERP R3.2 AC12 及治理分工
131 將重核紀錄固定為只增不改。到期沿登入時最早邊界，提前撤任必須走原任用的 094 prepare、推進 assignment_version、publish 同一交易。禁止直接縮期、刪除或清空。132 對所有可見 ERP 身分比較同員工帳號集合，雙向撤銷，沒有把別名能力授給本帳號。事件失敗或回條欄位不符即全筆回滾。主管 v3 依 128 使用 UTC 日期，起日含、迄日不含，至下一 UTC 午夜或更早期限。不可直接改為台北午夜。
AC05／AC10 以 OrgMaster 原生任免、發布、稽核與 ERP 消費及拒絕案例共同驗收。ERP 一般治理委派限 erp-hcm、核定員工範圍與明列職務，禁止同員工別名自助、管理員、跨站、組織主檔與主管鏈寫入。主檔異動交人資。R3.2 另由中央治理對兩名不同員工各自精確任命與重核 25 項，不由一般委派者核准。未上線前不得依候選規則授權。

#### 133 一般改職免重核
維持現有管理任命與一般任用入口。已具全公司組織治理責任者沿用 OrgMaster 原生管理任命，無需重複設定 ERP 單站治理角色。平台超管不能自動推導此職權。11 個擬新增職務未發布前不接受指派。

原有核准紀錄不回填。新核准須由受控決策命令明示綁定同一員工與 Principal 的有效管理任命 ID、定義摘要、起迄及 R3.2 能力摘要。寫入當下核對任用版本。一般職務異動仍撤銷同員工原工作階段，重登時以最新版本重新計算權限，未改變的任命可沿用原決策。撤任、更替、期間或定義改變不得沿用。需重新核准時以新任命進行，不變更舊決策。生效前仍需接通受控寫入及拒絕案例，禁止自行核准。

#### 134 ERP 原生職務
接續 133。原三筆請款角色沿用 erp-hcm.expenses.v1。七個一般職務、兩個報修與兩個出勤角色採 erp-hcm.operations.v2。只沿原任免矩陣、手動員工指派、一般帳號與既有發布撤權機制，沒有預設任命或繼承。RD 主管不等於請款審核，財務人員不等於財務收件。管理員不進一般目錄。
先確認 ERP 消費端能解析新碼，並使用兼容三筆及十四筆的治理端。舊三筆目錄仍可作原指派。完整十四筆逐列相符且發布觸發器有效才可用新職務。不完整目錄拒絕寫入。不得在舊消費端仍服務或需回復時發布新職務任用。

### ERP R3.2 決議寫入及結果查回（135）

受控 owner 在同一交易內驗證已核准的決議原文、目標環境與任命。將決議 UUID、Principal、員工、任用版本、R3.2 摘要與當時 133 產出的完整任命證據傳給 orgmaster_core.apply_erp_admin_decision_v1。禁止接受瀏覽器自報核准或以當前任命替換簽核時的證據。只有首次提交用 apply_new=true。未收到結果時原參數搭配 false 查回，NOT_FOUND 不自動重送。RECORDED 僅證明歷史決議，當前效力另查 read_erp_session_authority_v2。原任命異動或撤銷仍走原生發布流程。此函式不授予 runtime 寫權，不自動升級既有任命。正式仍待受控決議來源與執行端接通。

### ERP R3.2 受保護發布（128 至 136）

僅明示 --dev057-erp-expense-append 的完整發布可從已核對的 124 筆前綴追加九筆至 133。普通發布保留既有帳本，不從筆數推定採用。每筆核對來源與套用摘要。失敗依既有復原程序逐筆查回，不得跳過或重寫。保留 118、124 與完整版本的既有收據重建能力。

136 延續 126 的專用讀取角色，僅在獲准後授予登入 v2、主管 v3 執行權。保留 v1。業務 runtime、一般使用者及讀取角色皆無管理決議寫入權。目錄與授權查詢上線不代表任命已發布。管理員重核須另有明示決議，舊版仍可能接流時禁止新職務任用。

### ERP R3.2 主備重核

正式 136 與 RELEASED 查回後，限本次核准之兩個受管理身分及有效原任命。專用 orgmaster-prod-erp149-decision 單一工作、零重試，採原 OrgMaster migrator 私網設定及核對過的不可變映像。預設 inspect 僅讀。兩人均為 NOT_FOUND 且身分、原任命、授權版與核准一致時才可使用 record 加上該次 binding。以單筆 SERIALIZABLE 交易呼叫 135 既有決議介面及 v2 回讀。回覆不明先 inspect，禁止盲目重送。兩人均 RECORDED 且 v2 仍有效才完成。禁止新增任命、變更舊決議、擴大財務角色或更換目標。完成清除專用 Job。

專用重核工具失敗時只輸出固定階段及允許清單內的錯誤代碼。唯讀 inspect 在候選數不符時僅判斷兩筆原目標的目錄、連結、有效帳號、任命和可見性，仍拒絕執行。record 不做替代查找，不放寬原綁定。

ERP R3.2 原任命重核依有效登入 Principal。日常帳號已連結時仍要求其原配對完全相同。若僅日常帳號尚未啟用，須由現役 ERP 管理員的 Google issuer／subject、不可轉移的 Principal 保留紀錄、唯一現役員工配對、目錄數字 ID 與 present 主信箱同時精確證明原身分。未啟用帳號本身沒有權限。衝突、別名、僅信箱或僅同員工均拒絕。將目錄紀錄及連結狀態一併綁定於交易，仍須原任命證據及 v2 讀回。不啟用、轉移或新增任何帳號或職務。

正式 Platform 的登入配對使用 Firebase issuer 和 localId。上段 Google 身分以本人 Google provider 數字 ID 對應目錄，不將 Google issuer 誤用為 Platform 的登入 issuer。兩筆均要求正式 Firebase 已驗證且未停用、唯一 Google provider 主信箱一致、兩人 localId 與 Google ID 均不同。由主控在 inspect 與 record 前以正式專案唯讀重查配對摘要，與受保護版本一致才啟動。工具只存完整配對摘要，將主信箱、正式 issuer、登入 subject、目錄 ID 四者一併綁定。原有效任命與同一員工條件不變。
