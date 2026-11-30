# OrgMaster / DEV-059｜各改權入口的 FMS 撤銷回執

**已結案（2026-11-30）。** 本項為 JF-FMS / DEV-068 的 P1 相依工作，獨立優先序 P2。OrgMaster 已完成撤權回執驗收與 075 正式發布。

## 結案紀錄

- **隔離驗收**　在 PostgreSQL 17 從正常管理入口撤回 FMS 管理權。準備回應遺失時，OrgMaster 依原事件讀回 FMS 回執，再提交一次。終態來源可查後，以同一操作 `7077ac25-03cb-451c-8401-7d0d0b1ca5c8` 完成補送。另驗撤回 OrgMaster 管理權後，Portal 目錄及啟動入口均拒絕，原 OrgMaster 工作階段失效，同一人的 FMS、ProJED 工作階段仍可使用。[Jenfu-Platform / DEV-015 同批驗收與原始收據](https://github.com/jedchang0308-jenfu/Jenfu-Platform/pull/255#issuecomment-7269849120)
- **正式發布**　Jenfu-Platform / DEV-015 的 026 套用後，OrgMaster / DEV-059 的 [PR #290](https://github.com/jedchang0308-jenfu/OrgMaster/pull/290) 合併至 `master`，來源 `68f3d70`。發布 `ORGMASTER-REL-20261130060124707-68F3D70` 在 `jenfu_prod` 新增 075 一筆、重播 71 筆，遷移紀錄共 72 筆，資料庫邊界檢查通過。`orgmaster-prod-c83413d02902` 承接 100% 流量，正式入口檢查通過。終態為 `PASS / RELEASED`，資料庫結果為 `FORWARD_APPLIED`，待人工處理 0 項。終態收據的 `receiptSha256` 為 `e382957b389cec3fbd09a8bdc332834def9749ec9e103f6412d394bf66039051`。[發布流程](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/46363495602) · [遷移收據](https://console.cloud.google.com/storage/browser/_details/jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20261130060124707-68F3D70/ea50559863b8ce4ddc3b88a8758f98ae30a645ac6104cc509247ac3e22ec994e/migrate.json) · [正式發布收據](https://console.cloud.google.com/storage/browser/_details/jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-REL-20261130060124707-68F3D70/ea50559863b8ce4ddc3b88a8758f98ae30a645ac6104cc509247ac3e22ec994e/terminal.json)

## 架構定案

判定是否撤銷的依據，是同一基線下變更前後的 FMS 有效權限與排程差異。用精確的 Principal 集合承接發布。共享角色或政策可影響多人，草稿及無有效差異的提交不觸發。FMS 定義角色能力，OrgMaster 管任用與有效期間。[OrgMaster / DEV-059 權威契約與入口](../dev_task.md#dev-059-fms-principal-assignment)

| 事件來源 | 從哪裡核對、看什麼結果 |
| --- | --- |
| 治理版本發布、切換或回復 | 從既有版本發布與啟用入口，核對任用、期限、共享角色／目錄與公司範圍的實際差異。已有排程由資格來源提供下一個異動時間，供 FMS 限制 Session 效期。 |
| FMS 行政任用、管理權授予或移除 | 從現行行政任用命令核對 Principal、作用範圍與基線。FMS 與 AI-PDM 都受影響時分別取得各自回執。 |
| 員工狀態、帳號隔離／恢復及准入維護 | 依原管理入口或維護命令追到同一發布操作。涉及中央身分世代時由 Jenfu-Platform / DEV-015 接續。由 Platform 發起的全域登出由 Platform 自己負責。 |

1. **準備。** OrgMaster 保存操作 ID、基線、目標版本、影響對象與事件識別，經 Platform 送往 FMS。收到匹配的持久準備回執，才可進入發布交易。派送回應遺失時，先用原事件讀回。
2. **發布。** 在原 owner 交易核對基線、範圍及每個受影響應用的準備回執，再提交一次並封存決策。若基線已改變，先釐清原操作終態，再按新基線準備。FMS 與 PDM 各自保存回執。
3. **完成或取消。** 終態沿原操作及準備回執送達。FMS 讀回 OrgMaster 已提交的相同版本，核對每位受影響者的候選資格或明確無資格後，才開放新登入與選人。確認取消且未發布才可解除該操作的阻擋。終態未知時保持阻擋，重送重用既有結果。[OrgMaster 發布與終態處理](../../scripts/lib/orgmaster-fms-publication.mts) · [JF-FMS / DEV-068 接收契約](https://github.com/jedchang0308-jenfu/JF-FMS/blob/7b83df5a/ai-doc/specs/DEV-068-platform-authorization-onboarding.md)

## 驗收條件

發布控制版本與啟用狀態以正式收據為準。已在隔離 PostgreSQL 走過「撤銷 FMS 管理權 → Platform 轉送 → FMS 回執 → OrgMaster 提交 → FMS 終態讀回」，服務身分使用合成憑證。[OrgMaster / DEV-059 驗證紀錄](../dev_task.md#fms-revocation-coverage)

與 JF-FMS / DEV-068 共用同批候選與操作 ID。驗收條件涵蓋代表性正常改權及無有效差異對照，核對發布前已封住舊登入及寫入、中央只發布一次、終態讀回後新登入成功、未受影響人員可繼續使用。加入回應遺失、取消及舊終態晚到，確認不會解除另一筆操作的阻擋。正式狀態以既有 owner 收據唯讀核對；付款與並行提交由 JF-FMS 驗收。

## 2026-11-30 行政管理權的應用範圍

075 發布前的 `orgmaster-prod-253241041dbc` 設定了 `ORGMASTER_FMS_SESSION_REVOCATION_ENABLED=true`。OrgMaster 在 `receipts/fms-publication-control/fbb850fb36d105ad5e7144d056a758df4de39026/1924b555ef412a898d43ad37b7a58627e41206a79b061edb8f506e7d3af310ab.json` 的啟用收據記錄 enable、PASS、revision 1。原 FMS 行政任用、角色任用、管理權、初始授權、目錄和治理版本入口共用有效權限比較。DEV-049 隔離與准入維護由原 Job 準備、Scheduler 補送。

Platform 隔離測試發現，行政命令另發的 `administration_changed` 舊事件缺少應用範圍，可能撤銷同一 Principal 的無關 FMS 工作階段。075 在原 owner 寫入交易中比對行政授權前後值，於凍結的 `principals[].affectedApplicationIds` 記錄排序、去重的應用集合。批次命令只納入實際異動，平台級管理權或對應應用撤銷控制關閉時，沿用原 Principal 級事件。原 event ID、雜湊與已封存事件維持原義。OrgMaster 的 FMS 准入點查也採用該範圍。

Platform 026 消費者以同一事件及快照雜湊完成派送。應用級結果含 `principalId`、`result=application_scoped` 及 `affectedApplicationIds`。OrgMaster 讀回工具以封存目標比對該集合，仍支援舊 `invalidated` 及 `no_issued_security_state`。同批隔離驗收後先讓相容消費者就緒，再透過 `npm run deploy:production -- --dev059-administration-scope-append` 沿既有精確 tool rotation 流程套用 71→72。真正全域登出仍沿 Platform 原入口。正式畫面證據與此候選的改權驗收分別追蹤。

隔離 PostgreSQL 套用 075 與 Platform 026 後，Platform 先保存 AI-PDM 的應用級結果，OrgMaster 留有待處理事件。沿發布前 `db0a59c` 同版的 Scheduler 及 HTTP 回應解析器重送，OrgMaster 以原 receipt ID 完成佇列。舊 revision 承流或切回時同樣使用這條路徑。每人結果由 DEV-014 唯讀診斷 Job 另行檢查，讀取新結果須使用本次封存的 migration-runner 工具映像；切回 runtime 時保留該映像及 Platform 026。隔離驗證入口是 `scripts/qc-dev070-fms-authority-point-postgres.mjs --scoped-platform`，`DEV070_PLATFORM_ROOT` 指向相容 Platform 候選。

同人的 OrgMaster 管理權也須能從 Portal 進入。050 的授權命令已採用固定的 `role-orgmaster-admin` 定義，075 套用前的 Portal 清單與 051 啟動查詢只認舊目錄。075 讓這兩條 OrgMaster 讀取契約共用授權端既有的目錄判定。隔離測試用正常命令授予、撤回同一人的管理權，兩條契約依序讀到零筆、一筆、零筆；同 subject 配錯 issuer 仍為零筆。Platform 沿原本的讀取權限查詢。[DEV-070 行政權限契約](DEV-070-platform-super-admin-authority-contract.md)

凍結範圍含 OrgMaster 時，發布交易以原生 `app_sessions.revoked_at` 撤銷受影響 Principal 的現存 OrgMaster 會話。原版 HTTP 與 SQL 管理寫入端都會讀取這個欄位。相同 Principal 的登入與發布共用一列鎖，避免並行插入漏撤；新登入須待事件完成、具現行入口資格，且簽發時間晚於改權。SSO callback 沿用較早的交接簽發時間。隔離原例已驗過舊管理會話、正在提交的登入與未受影響的操作者，本次未觀察到舊會話成功執行管理操作。
