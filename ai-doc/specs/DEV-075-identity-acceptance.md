# DEV-075｜身分、外部核准與撤權驗收

2026-12-23 · [Platform DEV-026 分工與相依](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/DEV-026-risk-based-acceptance.md#sequence)／[共同規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#risk-based-acceptance)。規劃已核定，本任務實作與驗收待辦。

**責任**　OrgMaster 管身分關聯、資格版本、任用與撤權。從 [DEV-057](DEV-057-identity-and-grant-contract-boundary.md)、[原生登錄](../../server/orgmasterProjedPrincipalService.ts)及 [DEV-074](DEV-074-platform-ai-connections.md) 接手。Platform 管登入，ProJet 管看板。Google 身分、有效員工關聯和外部業務資格分別核對。

<a id="autonomy-p0"></a>

## P0　依操作縮減相依（待驗收）

依[共同架構原則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#architecture-principles)與[Platform 分工](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/DEV-026-risk-based-acceptance.md#autonomy-p0)執行。通用資格與 ProJet 專屬准入分開查詢。先交付向後相容的契約，再由 Platform 切換。隔離測試令專屬來源不可用，一般員工及合格外部仍能完成各自的通用核身，專站拒絕。錯人、停用、任用到期仍拒絕。角色只發布一次，保留歷史任用、代理與版本衝突檢查。

<a id="stg-prod-parity"></a>

### STG 與 PROD 功能等效（待落實）

依 [共同規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#stg-prod-parity)與 [Platform DEV-026](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/DEV-026-risk-based-acceptance.md#parity-p0)，本站兩個環境共用部署定義，分別注入環境參數，沿既有流程自動比對生效設定與產物。

核對同人映射、角色現行版、任用範圍、代理、期限與撤權派送。兩個環境分別核身，沿用相同版本檢查。已發布角色可直接任用，撤權或停用後舊交接及舊授權不得再用，復職不復活舊連線。缺必要派送路徑時，單靠任用寫入成功不能結案。

12/27 STG db98482 與 Platform 32375f3bb078 已驗 TEST-02 見主管覆核與跨部門交接、TEST-03 僅見交接，兩人查詢他人資料均遭拒絕，測試任用及組織已回收。此證據限指定職掌。

<a id="on-demand-ai"></a>
### 2026-12-26　身分與任用按需驗收

**候選實作**　僅在一般工作區准入找不到有效資格時，以既有有效員工檢視表比對發行者、主體、本人及員工。缺漏、重複、停用及來源故障不放行。本人範圍綁定關聯版本與登入世代，在原生交易前後核對，只列出及執行本人任職、職掌兩項查詢，不可讀取指令回執。保留工作區及資料庫撤權屏障。隔離模擬已驗，後續實測範圍見[職掌驗收](#stg-prod-parity)。

依 [Platform DEV-023 按需判定](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/DEV-023-unified-ai-access.md#on-demand-ai) 及 [AI 與真人同進同出](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#ai-follows-human)。本輪為核定工作，未舉證項維持待驗。

先向 Platform 提供同一人的有效身分、員工或外部關聯及版本。用 TEST-05 驗停用、復職、事件延遲及晚到重送，舊登入與舊 AI 全程不可讀，撤權回執完整且本人重新核身後才驗新連線。

TEST-02 在 STG 完成換證，但工具目錄缺本人任職及職掌，身分准入回 403。先查身分篩選與工作區資格的相依，再用 TEST-02、03 對照本人任用。不得為補齊工具授予工作區、他人或管理權。此項獨立於外部看板續用。

## P0 · 先提供身分基線

與 Platform 約定拋棄式庫及穩定合成人員，和私站入口並行。建超管、一般員工、外部待核准與已核准、拒絕、到期、撤權、停用，以及同名不同人的對照。記錄預期本人、發行者、員工關聯、資格版本、資源與期限。原生測試入口重置兩輪後資格相同，舊會話與交接均失效。不得引用正式任用、真實員工資料或以電郵猜測員工編號。

| 路徑 | 應通過 | 應拒絕及讀回 |
|---|---|---|
| 登入與本人職掌 | 在職員工回到正確映射，畫面與已啟用 AI 的本人職掌一致。個人身分的 employeeId 為空 | 未知、矛盾映射或失效者不能獲得員工權限。外部人員不得探索內部任用或組織資料 |
| 外部邀請 | 接 ProJet 原生申請，核准人確認指定本人、看板、角色與效期。發布資格版本供 ProJet 於本人接受時核對 | 待審、已拒、換人、過期或撤回不生效。核准不直接建立看板成員。重複送達只認一次，不擴及其他看板 |
| 改權 | 登入建立快照，日常操作沿本地快照。改權先撤受影響的舊會話再發布，重登只得新權限 | 模擬接收站回執遺失，未決不能冒稱已完成。撤銷後舊會話及舊 AI 請求均不得讀回，無關員工仍可工作 |

**交接條件**　基線先交各消費站做隔離正反驗收。合規入口可用後才做真人邀請。STG 須讀回有效版本、本人接受和失效後拒絕。缺核准、外部通路或本人證據時，對應案例保留受阻。

## P1–P2 · 自動化與發布

- P1 接原生 API、資格讀取與撤權回歸，包含同時核准／撤回、停用與在途請求。依 [DEV-040](DEV-040-release-recovery-reference.md) 比較 master 正式來源、映像、身分提供者、服務呼叫者、契約及遷移版本。STG 專用映射或初始化差異逐項補驗，不能沿用為正式任用。
- P2 回傳受影響的提供端與消費站、授權版本、失效結果、回復可讀及未決清單。用「只改職掌顯示」與「共用身分映射改變」確認選測差異。保留原生發布與查回入口，不重建中央發布器。

## A7 啟用及回復相依

OrgMaster 144 只在 ACTIVE 轉 WITHDRAWN 前檢查 ProJet 0070 的 `projed_contract.v_external_withdrawal_receipts_v1`。先確認同庫檢視與遷移角色可讀，未備妥禁止啟用。未取得同 ID 收據時拒絕提前通知，保留原資格，交 ProJet 確認本地移除已提交後重送。契約不可用須修復讀取能力，不得手動改資格、刪觸發器或放寬權限。此約束由資料庫保留，舊服務回復仍須相容。雙叢集隔離測試用唯讀連線模擬同庫檢視，未驗雲端或真人。

### 同庫權限與交易驗收

由 ProJet [DEV-151 同庫驗收](https://github.com/jedchang0308-jenfu/ProJED/blob/main/ai-doc/specs/SPEC-151-external-acceptance.md) 啟動 `npm run verify:dev-144:shared`。使用 DEV-070 拋棄式基線、外部資格至 069 與 144，直接讀 ProJet 0070 檢視。驗證僅遷移角色可透過檢視讀收據，無權讀邀請表，兩站執行角色不得直接讀收據。收據不符或交易未提交時保持 ACTIVE，缺讀取權回 503。僅涵蓋該組遷移與合成身分，未涵蓋完整雲端資料庫。

### DEV-023｜STG 撤權收據前置與重播

ProJet 0070 必須先提供已提交的撤權收據檢視及 OrgMaster 遷移角色讀權。OrgMaster STG 另走 014 → 015，沿用 17.12、資料庫標記與專用身分檢查。缺少前版、檢視、UUID 欄位或讀權即停止。015 與主線 144 共用相同行為，兩者分屬不同遷移序列。

在 ProJet 既有跨站測試環境設 DEV023_STAGING_WITHDRAWAL_QA=1 後執行 npm run verify:dev-144:shared。拋棄式同庫先確認完整 SQL 拒絕本機目標，再模擬 014 帳本執行 015 內文，核對拒絕、提交後可見及重複通知。取消旗標重跑主線 144。兩路各 8 項通過，尚未套用 STG，未驗雲端遷移執行器或真人。

### DEV-023｜014、015 非正式驗收更新

已授權的 STG 遷移來源為 28c39726de1c73da5b6f3a265e7c093d3e67734b。先核對 013 及 ProJet 0070 收據權限，於同一交易先後執行 014、015。回滾演練、提交、獨立唯讀驗證均通過。確認 15 筆帳本、管理函式、觸發器與收據 UUID 欄位。有效超管可查得，未知身分無權，執行身分無直接執行權，財務工作階段發布關閉。沒有新增任用或操作單據。真人邀請、撤回及舊連線拒絕仍待驗。

014 後原 STG 首次採用的函式不存在條件已不成立。開發版預檢與提交均改為要求該函式由遷移角色持有、SECURITY DEFINER、一般執行角色和目前登入身分都無直接執行權。保留工作階段發布關閉、指定超管 Google 重驗、鎖定六角色、無既有目錄及任用、一次性與重播拒絕。不得用此流程開放財務 AI。

以 JF-FMS a133226c 的目錄重跑 scripts/test-dev023-staging-fms-projection.mjs，有無目錄均通過。隔離測試先因舊目錄位置失效及錯用 FMS 身分讀內部 schema 失敗。已使用 OrgMaster 自身模擬身分並保留 FMS 拒絕，另驗缺函式、誤授權與收回。server/stagingFinancialCatalog.test.ts 兩項通過。此修正仍需建置及 STG 本人驗證。

### 2026-12-23 STG 首次採用回復

本人確認時 JF-FMS 已發行，OrgMaster 因 PDM_PUBLICATION_WRITER_REQUIRED 回滾，唯讀確認目錄仍缺。4ce7ce3 修正共用發布協調，STG 候選維持 0%。保留原發行，禁止另發或新增任用。

模擬確認後治理寫入失敗，驗證原文件不變、換工作階段拒絕舊預覽、重新預覽沿用原操作與摘要、只採用一次、僅一筆稽核、拒絕重播並保留任用及草稿。排除 output 副本後 8 檔 43 項通過。仍待 STG 本人採用與獨立讀回。

首次採用頁登入後回到組織架構圖已在隔離 SSO 起始及回呼重現。前端與後端只為指定 STG origin 保留完整 /?staging-first=fms，其他來源、額外或重複參數及其他值均不保留該參數。既有本人重驗與提交條件不變。登入、SSO 與採用測試 4 檔 117 項及型別檢查通過。此變更未包含在 4ce7ce3 候選，仍待 STG 真人驗證。

### 財務首次採用 500 的原生 PostgreSQL 回歸

OrgMaster ea871fd 加本次測試、Platform 9aeee0fb。STG ecceac2 已確認 PDM 撤權開啟。舊管理測試庫缺身分讀取及快照契約，補入原生 082、083、090、092、095、104 相依片段及完整 101、111。測試保留刻意變造的治理版本遭拒，未用它完成目錄採用。

以 DEV070_PLATFORM_FIXTURE_ROOT 指向同版 Platform 執行 node scripts/qc-dev057-pdm-session-publication-postgres.mjs。在隔離庫正式開啟 PDM 發布控制後，合成管理員直接未協調寫入重現 PDM_PUBLICATION_WRITER_REQUIRED。經 withGovernancePdmPublication 和 withActorWrite 重播相同編號及輸入兩次，交易中讀到預期版本和摘要，強制回滾後原版本一致。PDM 與 FMS 寫入模式分離。既有行政 HTTP、停權、維護、回復及身分對應 SQL 元件回歸通過。首次採用頁與伺服器測試、資料庫邊界通過。此為資料庫寫入保護驗證，未在 STG 重送、未證明六角色已採用。仍須原超管重新驗證、核對原發行與採用後讀回。

## 固定測試帳號驗收（待驗）

依 [Platform 五帳號共同規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#fixed-test-accounts) 與 DEV-026 交接。P0 先核對 TEST-01 無既有占用，原生建立一般員工，讀回唯一關聯與非管理資格。外部核准不建立員工。P1 TEST-05 停用與復職後舊交接仍拒絕。正式名單隔離須含財務可任用與代理候選。 回報版本、環境、代號、成功與拒絕及回收結果。正式身分未證隔離不啟用。

### STG 固定員工首次登入前核對（2026-12-24）

OrgMaster 既有工作 orgmaster-stg-migration-runner 的唯讀執行 6wgl8 確認 02～05 主帳號及編號未占用。經現行版原生建員、在職及目錄連結，未指派職位、部門、管理或財務權。TEST-04 初次查詢在停用時回 404，啟用後遇版本衝突，重新載入再查詢後保存成功。

pjncp 與 8jhbj 按主帳號和完整員工編號交叉讀回，每組各一筆。TEST-01（JFS9901）為 active，TEST-02～05（JFS9902～9905）均為 directory_linked_pending_auth。介面「已連結」只證明目錄已保存。後續須隔離登入、確認有效身分，再驗限時主管、跨部門協作、無權拒絕及停用復職後舊交接拒絕。現行組織尚無測試部門或職位，以上四項未通過驗收。

## DEV-075 正式登入與撤權遷移

ProJet 0070 就緒後，OrgMaster 以 `--dev075-ai-access-append` 搭配同版 `--tool-image-rotation-ref` 執行 full_release。僅從已發布的 140 筆基線原子追加 143_dev057、144_dev075，保留原 143_dev025。固定來源與 SQL 摘要，僅接受套用 2 筆或完整 142 筆重驗，拒絕部分套用、跨庫拒絕證據缺失及 migration_only。故障先讀回，沿用既有回復流程，不下修資料庫。此規劃不代表已發布。

## 2026-12-26　任用差異與跨部門本人查詢

依 Platform DEV-026 現行選測，TEST-02、03 的差異以職位和職掌判定。主管職稱本身不授予他人資料權。共用檢視者正例沿用 TEST-01。

OrgMaster 58cee45f 加本次 server/aiAppApi.test.ts，Platform e6e99ac0 與正式 af5eec97 同樹。合成兩位同名員工，平行呼叫 employment.current.mine、duties.current.mine。組長只見本部門及兩筆職掌。協作員看見本職和另一部門的支援兼任，沒有組長職掌。指定他人的 employeeId 被拒絕，400 且無資料。組長任期結束不影響協作員，兼任結束只剩本職與本部門。

首次合成資料覆蓋部門導致 503，改為保留原部門。首次開啟回執測試漏設 OrgMaster 根目錄，補入 DEV023_ORGMASTER_QA_ROOT、DEV023_PLATFORM_QA_ROOT 及 DEV023_LOST_FINAL_CHECK=1 後全檔 19/19，tsc --noEmit 通過。此為隔離 HTTP、合成工作階段與原生資料讀取，回執使用拋棄式 PostgreSQL。未重設 STG 任用，未以真人帳號查詢，未變更正式行為。STG 本人任職正例仍待實測。

### 本人任職與職掌查詢（DEV-074、Platform DEV-023）

OrgMaster 啟用且已通過既有登入、有效員工映射與撤權檢查時，`employment.current.mine`、`duties.current.mine` 使用 `self_current`。只由已核身工作階段選取本人，按台灣當日現行有效任用投影，不接受指定人員或版本。回傳排除工作階段與登入提供者欄位。工作區、完整版本、草稿、治理紀錄與寫入權維持原判權。描述版本升為 v5，舊描述須刷新。

TEST-02 與 TEST-03 無須取得工作區角色。比對各自主管、跨部門任用及解除結果，確認不可指定他人或取得工作區內容。未綁定員工、停用、撤權或來源不可確認時不可讀取。隔離合成結果與 STG 真實帳號分開記錄。


## [角色單次發布與驗收](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#role-authority)

一般 PDM 角色移除手動採用。顯示、推薦、預檢、任用、恢復、代理均以 PDM 有效版判定。來源任用保留原版，代理另核現版可代理資格。驗跨版新角色、舊任用代理、過時畫面拒絕、來源故障可撤權。不得跳過損壞任用或發布無關草稿。
