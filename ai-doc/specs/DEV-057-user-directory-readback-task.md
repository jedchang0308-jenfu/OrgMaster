# OrgMaster / DEV-057｜所有使用者清單逾時修正讀回

**P2 · 本次架構對齊已結案（2026-11-30）。** OrgMaster 負責管理入口及清單查詢。ProJED 發布最小帳號資料，各系統負責自己的授權。

## 結案紀錄

- **驗收**　072 隔離資料的輸出等價檢查及 14 項既有允許／拒絕、隔離與恢復案例通過。正式「所有使用者」畫面讀回全部 10 筆、AI-PDM 7 筆、ProJED 8 筆，均呈現資料且無來源錯誤。ProJED 篩選重新載入約 614 ms。[正式管理畫面讀回](#2026-11-30-正式管理畫面讀回) · [OrgMaster 驗收紀錄](https://github.com/jedchang0308-jenfu/OrgMaster/pull/290)
- **正式發布**　管理畫面讀回的正式版本 `db0a59c`（`ORGMASTER-REL-20261130013848734-DB0A59C`）終態為 `FINALIZED / RELEASED`，承接 100% 流量，沿用含 072～074 的 71 筆遷移收據。後續 075 發布至 `68f3d70d`，新套用 075 並重播既有 71 筆，讀回 72 筆。072～074 的檔案在這次發布間一致。[原 71 筆收據關聯](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/33071534/ai-doc/reports/pm/DEV-015-single-action-login-production-acceptance-2026-11-25.md) · [075 正式 workflow](https://github.com/jedchang0308-jenfu/OrgMaster/actions/runs/46363495602) · [OrgMaster / DEV-059 終態收據](DEV-059-fms-revocation-coverage-task.md#結案紀錄)

後續清單查詢、來源或篩選行為有變動時，沿正式管理入口補驗受影響的篩選。

## 架構定案

管理員從治理中心開啟「所有使用者」，畫面以現行 Session 呼叫唯讀、禁止快取的 `GET /api/orgmaster/users/v1`。後端核對確切 Principal 的直接管理權及 Session 世代，以限本次請求的連線執行自有 `read_user_directory_v1(jsonb)`。一般使用者、已失效的管理工作階段或缺少請求身分時拒絕讀取。[OrgMaster / DEV-057 清單契約](DEV-057-identity-and-grant-contract-boundary.md#projed-user-directory)

| 讀取面 | 已定案的選擇 |
| --- | --- |
| 資格來源 | 使用 OrgMaster 已發布的身分及各應用資格契約，ProJED 只提供版本化帳號與資格資料。清單可在 PDM／FMS 服務未啟動時查閱。來源無法取得時在對應系統顯示未知，其他可讀來源仍可查閱。 |
| 身分彙整 | 用同一 Principal 合併各系統資格，保留尚未首登、仍無映射的 ProJED 帳號。相同 Email 的不同帳號分列。員工／非員工依有效員工關聯判斷。回應只含管理所需欄位，私人工作區、看板及任務內容留在 ProJED。 |
| 逾時修正 | 072 在原查詢函式中直接向既有最佳化 v5 函式取合格 Principal ID，避免掃描舊全量 view。073 將全量映射計數一次彙總，074 讓同一查詢共用現行身分發布版本。沿用原資料庫查詢、管理權及篩選語意，無需另建快取或放寬逾時。 |

[OrgMaster / DEV-057 查詢修正 072](../../db/migrations/072_dev057_user_directory_optimized_grants.sql) · [OrgMaster / DEV-057 全量查詢 073](../../db/migrations/073_dev057_bulk_principal_mapping_counts.sql) · [OrgMaster / DEV-057 版本投影 074](../../db/migrations/074_dev057_materialize_active_principal_publication.sql)

## 接手與驗收

1. **沿用已知結果。** 072 在相同隔離資料上維持輸出等價，原 14 項允許／拒絕、隔離與恢復案例已通過。073 正式部署後，同一 API 三次回應 200，約 9.1、24.3、19.3 秒。11 月 25 日 OrgMaster 版本 `061052fd` 的正式發布收據記錄 71 筆遷移；該版清單的第 68、69、70 筆依序為此處的 072、073、074。後續先核對現役版本是否承接這份結果，只補畫面或版本差額。073 的量測保留在其受測版本。[OrgMaster / DEV-057 效能紀錄](DEV-057-identity-and-grant-contract-boundary.md#projed-user-directory) · [OrgMaster 當版遷移清單](../../config/release/dev040-orgmaster-independent-production-v3.json) · [Jenfu-Platform / DEV-015 四方正式發布收據](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/33071534/ai-doc/reports/pm/DEV-015-single-action-login-production-acceptance-2026-11-25.md)
2. **從使用者入口判斷完成。** 重用同版本或已證明等價的管理畫面讀回。若缺資料，由有權管理員唯讀開啟「全部」，再切換 AI-PDM 與 ProJED，確認清單實際呈現、身分／資格分列正確，並記錄版本、篩選及可取得的請求耗時。HTTP 200 只證明 API 回應；空白畫面、錯誤提示與真正空清單要分辨。
3. **故障回到原讀取路徑。** 再次逾時時，保留同一請求的錯誤、篩選、資料庫查詢或既有量測，再針對出問題的來源複驗。非管理員、失效工作階段、單一來源不可用及私人資料隔離的拒絕案例沿用隔離資料。清單查閱不需停用或恢復正式帳號。

## 2026-11-30 正式管理畫面讀回

OrgMaster owner 收據 `ORGMASTER-REL-20261130013848734-DB0A59C` 為 FINALIZED／RELEASED，Cloud Run `orgmaster-prod-253241041dbc` 承接 100% 流量。從 11 月 25 日收據來源 `061052fd` 到現役 `db0a59c`，清單元件、後端讀取與 072～074 SQL 相同。沿用原 71 筆 ledger 收據。

獨立查核以 Edge「AI測試」經既有 Google SSO 回到正式角色治理，從「所有使用者」讀回下表。三項均呈現資料列，畫面未出現來源錯誤。耗時是 ProJED 分頁觸發重新載入後的畫面量測。

| 篩選 | 可見資料 |
| --- | --- |
| 全部 | 10 筆，員工 5、非員工 5。同一帳號顯示多個應用資格，另有同名非員工帳號分列。 |
| AI-PDM | 7 筆，具資格 4、不具資格 3。 |
| ProJED | 8 筆，員工 3、非員工 5，均具資格。可見外部協作資格審核入口，重新載入約 614 ms。 |
