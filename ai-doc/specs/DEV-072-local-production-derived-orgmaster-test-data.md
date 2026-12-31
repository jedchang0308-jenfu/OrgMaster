# DEV-072：OrgMaster 1010 正式來源衍生測試資料

## 目標與界線

在 Platform 管理的本機服務中建立 OrgMaster 專用 1010 profile，將原先合成組織業務資料替換為正式環境唯讀匯出的組織快照，並加入 DEV-071 已確認的六部門職掌心智圖及管理辦法示例。此工作只改本機測試 profile 與本專案程式；不寫入正式環境、不發布，也不覆寫四系統原有 shared-daily profile。

原 shared-daily profile 是其他本機系統共用的來源，完整保留。1010 改由獨立 profile 與獨立 PostgreSQL cluster 啟動；同一時間不可啟動會佔用相同 localhost ports 的原 profile。

## 資料與來源

- 組織來源為 2026-11-26 下載的 OrgMaster V7 backup，SHA-256：`5273c89214f77ae0d410812fc68778e246360f3ed87aa0510e8f45ac8697a078`。只讀取組織結構，不複製登入憑證或正式身分資料。
- 匯入正式來源的 6 部門、14 員工、30 職位、42 任用；另保留 16 筆明確標示的 1010 合成本機權限測試身分（含登入身分），全數無部門、無職位、無任用，只供既有隔離登入／治理 fixture 對應，不屬正式組織來源。新增 33 個職掌大項與 116 個細部職掌，職掌不分配職位或人員。
- 新增四份標示「示例」的管理辦法，按 DEV-071 定案建立五條職掌關聯。
- 保留一份來源標記為 fake 的「合成採購管理辦法」，名稱與正文標示「來源測試文件」，只用於驗證清楚揭露文件來源；不建立職掌關聯，不代表鉦富核定或有效辦法。
- 本機 Principal／授權 fixture 保留供測試登入；為使既有治理快照仍能通過員工參照完整性，16 個合成測試身分以清楚標記的無任用列保留在測試工作區。正式 backup 內的認證與 Secret 不匯入。
- 測試 profile sidecar 記錄來源雜湊、備份時間、筆數、目標 profile、worktree 與測試用途；資料清單不記個人資料。

## 實作契約

`scripts/dev072-test-data-import.mjs` 僅在明確 `ORGMASTER_PERSISTENCE_MODE=local-json`、沒有 `ORGMASTER_POSTGRES_URL` 時，使用 OrgMaster 現有解析及 domain helper 產生、回讀測試資料包；sandbox PostgreSQL URL 僅用於確認 profile binding，不會由此匯入器連線。將資料送入 1010 PostgreSQL 時，必須由已驗證的 OrgMaster 本機 Principal，透過版本 API 以目前版本 revision 做 CAS 寫入；匯入器的 local-json 檔案回讀不等同 1010 PostgreSQL 寫入證明。若管理辦法 artifact 尚不存在，只能由具 `create` 權限的已驗證新增辦法請求建立空 store，採 expectedRevision=null；不可因匿名或讀取請求建立。寫入前核對來源 SHA、專用 profile／worktree、五條辦法關聯及登入測試身分；寫入後以已驗證本機 session 從 API 回讀。

重試需核對版本 ID、revision、職掌與辦法筆數後才回報已完成。未標記資料、異來源資料或非本機 persistence mode 均拒絕覆寫。採購來源測試文件只存在辦法庫，不計入五條職掌關聯。

## 1010 profile

- 專用 profile：`C:\VIBE CODING\.local\orgmaster-1010-production-derived-test\profile`
- 專用 PostgreSQL cluster：`C:\VIBE CODING\.local\orgmaster-1010-production-derived-test\postgres`
- OrgMaster worktree 綁定本 DEV-072 worktree，origin 為 `http://localhost:1010`。
- Platform 使用現有 owner launcher 重新綁定與啟停；不得手動改其他服務、停止未知 PID 或清除原 shared-daily profile。
- 此專用副本沿用 `shared-daily` 資料庫身分；Platform 本機綁定須明示 `sourcePolicy: "bound"`，讓整合模式依 profile 指定的 DEV-072 工作樹啟動，避免一般日常來源規則將 1010 改回主目錄的舊版。日常環境預設 `primary` 保留。
- 本機 suite 由 Platform owner launcher 維持啟動，保留專用 profile、匯入資料與來源 provenance，供使用者直接在 1010 測試；不啟動會佔用原 shared-daily ports 的服務。

## 驗收狀態

- [x] 正式匯出只讀解析及來源 SHA／profile binding 驗證。
- [x] 專用 profile 建立，原 shared-daily 資料保留。
- [x] 六部門、14 位正式來源員工、30 職位、42 任用，以及 16 位明確標示、無部門／職位／任用的本機權限測試身分；另有 33 大項、116 細項及零職掌職位指派。
- [x] 四份示例辦法及一份明確標示的來源測試文件建立。
- [x] API 回讀確認 DEV-071 定案五條職掌關聯均指向示例文件，來源測試文件未連結。
- [x] Platform owner launcher 啟動 OrgMaster 專用 suite；本機 SSO 登入及治理 session API 回應 200，workspace／職掌／辦法資料由 1010 API 回讀正確。
- [x] 專用 PostgreSQL clone、Platform 1000 與 OrgMaster 1010 維持啟動，供使用者直接操作；原 shared-daily PostgreSQL source 保留未改。
- [x] API 回讀辦法庫共有五份可讀文件（四份示例、一份來源測試文件），五條關聯均指向示例文件。
- [x] 匯入包重跑檢查回報 `ALREADY_PREPARED_FOR_API_IMPORT`，來源 SHA 及 profile binding 相符。
- [x] 針對性匯入測試 2/2、辦法 store 測試 2/2、`npm run build` 及 `git diff --check` 通過；本機 Platform 1000 與 OrgMaster 1010 HTTP 回應 200。

本次驗收包含隔離本機環境的 authenticated API readback；未做瀏覽器畫面截圖檢視（本機 Playwright Chromium 執行檔不可用），也未執行正式資料核對、正式權限驗收、部署或發布。

### 2026-11-27 本機來源與畫布入口修復

實際發現 1010 由主目錄 `C:\VIBE CODING\OrgMaster` 啟動，責任盤點頁只顯示舊的兩個頁籤。原 DEV-072 工作樹已有四個共用入口；修復 Platform 的明示 profile 來源選擇，經 owner 入口停止及重啟專用套件，原 PostgreSQL 與測試資料沿用。來源選擇與控制測試 13/13 通過；1010 的程序來源及 HTTP 模組回讀均確認已使用 DEV-072 工作樹。

已在使用者目前的 1010 瀏覽器工作階段，從原責任盤點頁點擊「關係圖」，確認 URL 切至 `dutyView=map`，畫布載入 6 部門、33 大項，入口及原職掌資料均可見。[畫面證據]（本機產物未隨庫 `../../output/dev072/canvas-entry-restored.jpg`）。本次為 RD 本機查證，未正式發布、未寫入正式資料。

同日稍後，Platform 的本機綁定改指共用 profile，仍使用原 1010 專用 PostgreSQL cluster；啟動紀錄與 HTTP 前端模組均證實 1010 轉由 OrgMaster 主工作樹供應。當時主工作樹尚無新版畫布，功能因而消失。專用 profile 仍保留 DEV-072 工作樹綁定。本機合併只整合程式與文件，機器專用的啟動綁定及資料仍由原本機配置管理。
