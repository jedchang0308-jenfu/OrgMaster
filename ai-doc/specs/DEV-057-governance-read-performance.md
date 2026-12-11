# OrgMaster　工作區同步、治理清單與身分刷新

2026-12-11 開發交接。工作區沿 ORGMASTER/DEV-020，治理、身分及發布沿 ORGMASTER/DEV-057。原始操作是從 Platform 或 OrgMaster 登入，再由超級管理員開啟「角色治理 → 使用者管理 → AI-PDM」。目標是登入後能操作、分頁能讀出正確清單，頁面閒置時只產生必要的版本查詢。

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
- 099 將背景影響對象的 SQL 移入 owner SECURITY DEFINER，依 SESSION_USER 綁定 workload，保留可信 Directory key、遞迴委派、別名及確認連結。隔離角色通過具名對象、未知來源回完整判定、foreign role 拒絕。實際排程完整刷新提交及正式自然週期仍待驗。
- 100 對已確認員工連結先 materialize 本人有效 link，供 JENFU/DEV-007 的 505 人同資料計畫配對。此版仍待該計畫讀回及三識別／衝突回歸。
- Session repository 在正式未套本機091欄位時可 create/read/revoke。一般查詢的 last_seen_at 每分鐘最多寫一次，兩次連讀的 updated_at 相同且 revoke 讀回有效。身分與 epoch 查核併行，74項 auth/SSO測試通過。一般API省除重型重查已由101完成上述聚焦與八案隔離驗證。已整合受保護master 6ee27d9的正式schema修復，並重驗107項session/writer/auth/SSO。
- 清單聚焦 Vitest 41/41。四人隔離PG六案通過，新舊名單／資格等價，AI-PDM 其他App資格0次。舊all 468.922 ms，新AI-PDM 244.921 ms，batch employee 8.783 ms。正式負載與兩次歷史503的逐筆比較仍待取得。
- 097 支援兩個明確前置：原直接 `projed_employee_links_v1 link` 與本任務100的 `selected_links` 本人來源，兩者互斥辨認，未知 body 仍以 predecessor drift 拒絕。正常順序與先100再097的隔離回歸各6/6通過；後者使用 `--directory-only --directory-after-point`，避免跨站共用 fixture 已先套100時被誤當來源漂移。兩輪只刷新這項受影響驗證，未取代28人HTTP／畫面或正式入口證據。
- 工作區24項聚焦測試通過。101版本隔離PG每輪1 SQL，冷101全文236.49 ms，暖0全文40.49 ms，單文件修改且目錄SHA相同時1全文10.44 ms，再暖0全文11.12 ms。EXPLAIN 102 rows、6.712 ms、26 shared hit blocks。冷啟動須完整驗既存文件一次，後續依修訂重用驗證摘要。雙窗正常UI四案通過，詳本文件DEV-020段落。

補充整組讀取驗證9案通過，包含正式session schema相容／活動時間限頻、未知身分與App、ProJED舊新等價與撤回、跨consumer ACL、實際workload角色、ProJED 0eac33bd 原生consumer、FMS僅管理員放行與更換期限、其他App摘要獨立。

102 油脂現役 v1／v2 reader 改用本人範圍，同行審查已逐項對照：legacy user／administrator 與 direct admin 合併後，assignment version 仍取 max，任一角色無到期時仍保留無上限，v2 的管理員有效期仍依原 LEAST 限制；帳號型態及身份別名集合不變。審查發現 NULL Employee 原本會由通用管理員 helper 解讀為不篩選，已將私有 roles helper 設為 STRICT，維持 NULL Principal／Employee 零列。主控的最新隔離10/10通過，包含純 legacy user 版本7、generic admin 撤回後 `application_admin=false`、到期／未來生效／retired 與原 view 零列對照。此處是同行 source review 與主控 RD 隔離結果，不是正式自然流量驗收。

103 保留背景刷新第一個有效失敗：088 的快照鍵只有 trigger depth，`observations INSERT ... ON CONFLICT DO UPDATE` 會在相同深度執行兩組 statement trigger，UPDATE 的 AFTER 清除 INSERT 使用的鍵後，INSERT 的 AFTER 報 `PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING`。103 只將鍵改為 relation OID＋TG_OP＋depth，未改 applied 088，也不放寬 missing-fence。`scripts/test-dev057-projed-employee-links-postgres.mjs --governance-readers --relationship-fence-only`（同上 ProJED／PDM checkout 環境，以 tsx 執行）在自建 PG **7/7** 通過：修前重現原 observations upsert、修後同案、完整 function body 除鍵外等價且 owner／ACL／SECURITY DEFINER／search_path 保持、mixed INSERT／UPDATE、同 relation／operation 巢狀 UPDATE、跨 relation 巢狀 upsert、實際缺少 BEFORE 時仍拒絕並回滾。完整原生 claim／complete 的提交結果另見本文件 managed-refresh 段；兩份結果各支持自己的驗證範圍。

正式發布尚未執行。以上隔離結果使用合成資料，正式自然流量樣本待 owner 發布後觀察。


### 正式治理追加入口

本切片沿受保護 master 的 Production Source QC 成功後執行 `npm run rotate:production:tools -- --check`，讀回 READY_FOR_IMAGE_BUILD。沿同 source 的 `--apply` 取得 APPLIED receipt，該階段 DDL 為0。其 receipt 位於原 bucket 的 `receipts/tool-rotations/<mergedSHA>/app-infra.json`，後續傳給 `npm run deploy:production -- --dev057-governance-read-append --tool-image-rotation-ref=URI#sha256=HASH`。正式 profile 只追加本切片，ERP094/095沿獨立lane。

append metadata、來源hash、ledger及工具映像均由原owner驗證；若基底已有新infra，沿既有 `--applied-infra-baseline-source` 驗證歷史bridge。正式service／migration仍限原profile target。發布前須完成相關consumer整鏈，migration-only沿既有封存三階段與same-source續行。


### 清單真實 HTTP 與畫面追加驗證

28人同資料，包含中央員工、個人與停用帳號，四路併發各8請求。baseline中位460.612 ms／最長751.201 ms，scoped中位153.282 ms／最長164.324 ms，兩組非200皆0。當輪原all計畫240.943 ms，AI-PDM102.096 ms，兩者temp讀寫各1 block；batch employee 25列、3.834 ms、temp0。

使用實際 GovernanceUsers React component、production HTTP middleware及隔離PG，合成verified session，11案通過。畫面可用時間為首次996 ms，AI-PDM457 ms／25列、ProJED185 ms／27列、全部423 ms／28列；快速切換舊回應不覆寫、來源失敗及登入失效清舊列、390px手機無橫向溢出。證據 `output/playwright/dev057-scoped-directory/result.json` 與同目錄畫面，測試port57033已釋放、browser已關閉。此處未完成Platform／OrgMaster OAuth入口驗收，待跨站配對；亦不足以推定正式兩筆503已消失。
