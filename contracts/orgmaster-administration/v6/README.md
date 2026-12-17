# ProJet DEV-148 · OrgMaster 候選契約

已接入原 HTTP 入口，預設維持舊版。Platform 與 ProJet 協調後才啟用新版請求。網址、資料庫、環境設定、既有名稱對應的 ID 與收據全部保留。新程式前綴 PROJET_。

| 面向 | v4／v5 現行 | v6 候選 |
|---|---|---|
| 行政 | projed，單筆 v1、批次 v2、政策 v1 | projet，單筆 v2、批次 v3、政策 v2 |
| 定義 | v4 完整權限定義，v5 加 ERP | 沿用同一 profile、版本及 digest，禁止把別名當新 catalog 寫入 |
| 發布 | orgmaster.projed-principal.v1 | orgmaster.projet-principal.v2，僅換版本 |
| 目錄 | orgmaster.users.v1 | orgmaster.users.v2，applicationId 與同列 projed 欄轉為 projet，其他欄位原樣 |

每次只選一版。單筆及批次由 parseProjetCommand 轉回原 writer 輸入後才算 preview、request hash、CAS 與重送。混碼、重複應用拒絕。既有收據按原版讀回。政策、目錄與發布只向外投影，不能反向寫回或合併權限。

## 權責及相依

- 065／066 發布及狀態讀取，067 員工私人帳號，068 中央撤權，069 外部資格，070／071／072 使用者及全站目錄。
- 082 兩項員工連結及管理員相容、083／087 准入、088 關係、089 生命週期撤權、090／092 資格與精確身分。保留 v_projed_principal_admissions_v1 與 projed_contract.invalidate_google_sessions_v1。
- 095–097、099–101、103、107、110、115、117、118、120 涉及目錄、管理、登入、刷新與關係。123 通知讀回、125 ERP 入口、local 051／057／059／060 與 staging 002／004–008 仍引用舊碼。均保留原 migration。

兩代共用同一已驗證 session 及即時准入讀取。員工、私人、合格外部、管理員僅於原准入允許時通過。管理權另需有效 exact Principal 任用。停權、外部撤回、無資格、session 失效、Principal 不符、mappingRevision 或 authEpoch 改變均拒絕。讀取錯誤應中止，不以另一名稱重試。authEpoch 由可信狀態讀取，sessionValid 須涵蓋 revoked_before 與原 session 檢查。目錄 revision、發布版本與撤權序號不可互代。

## 隔離重播與回退

由專案根目錄執行 node scripts/projet148-contracts.mjs --check 及 vitest run server/projetCompatibility server/orgmasterProjed src/governance/administration.test.ts。batch.sample.json 與 contracts/projet-principal/v2/samples.json 均為合成資料，案例 override 套在 session 加三個有效旗標的樣本上。隔離 PostgreSQL 使用合成身分，正式工作階段與跨站切換仍待主控驗收。

回退時停止候選輸出，沿原 v4／v5、Principal v1、users v1 與同一即時撤權來源。未知命令先查原 commandId，不重送、不複製授權、不還原舊 epoch 或資料。

## 主控切換順序

1. 先保留 ProJet 的 projed_contract 和原 runtime 身分。OrgMaster 直接依賴 0045 invalidate_google_sessions_v1(text)、0052 read_user_directory_v1() 與 set_user_active_v1(uuid,bigint,boolean)、0057／0058 invalidate_principal_sessions_v1(text)。不讀 sibling core。若另建 schema，應由 ProJet 先保留具同等限制與同一資料來源的相容入口。請勿先改名或移除舊契約。
2. OrgMaster 先上雙版入口。Platform 尚未改設定時，POST /api/internal/projed-principals/v1 繼續使用 orgmaster.projed-principal.v1。新請求 body 的 contractVersion 改成 orgmaster.projet-principal.v2 才以新版回傳。兩版共用原驗證、requestId、寫入、稽核與 replay。Platform SQL 仍讀 orgmaster_contract.v_projed_principal_admissions_v1 的 v1 版本。
3. Platform 確認雙版可讀後才設 PORTAL_SSO_PROJET_PRINCIPAL_VERSION=v2。先驗證主入口、Quick、私人及外部准入、停權後兩入口皆失效，再由主控決定後續。回退先還原 Platform v1，再考慮回退 OrgMaster。不可因 v2 失敗自動重送 v1。
4. 管理端 GET 可選 X-Orgmaster-Contract 為 orgmaster.users.v2 或 orgmaster.administration-workspace.v2。目錄選取 applicationId=projet。新版命令依 body 版本辨識，預覽回 orgmaster.administration-preview.v2，commit 與 readback 仍使用原收據。舊 UI 保留既有 ID，顯示 ProJet。

平台聯測指定 ORGMASTER_DEV057_PLATFORM_ROOT 後執行 tsx scripts/test-projet148-platform.mjs，使用真實 client 與本機 HTTP、合成驗證及 repository。隔離員工連結測試另指定 ORGMASTER_DEV057_PROJED_ROOT 及 ORGMASTER_DEV148_PDM_ROOT（AI_PDM 的 SQL 來源），執行 npm run test:dev-057:projed-employee-links:postgres。行政 HTTP PostgreSQL 測試以 DEV070_RUN_POSTGRES=1 及 DEV070_PLATFORM_FIXTURE_MODULE 指向 Platform 的 scripts/lib/dev022-administration-lifecycle-fixture.mjs。
