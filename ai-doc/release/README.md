# OrgMaster 發布與回復

由[本站工作指引](../../AGENTS.md)確認操作範圍。發布前核對本次來源、環境、執行模式、已套用前綴和原始收據。歷史批次的命令、授權及環境狀態僅適用該次執行。

| 需要查什麼 | 維護位置 |
| --- | --- |
| 一般發布、來源保護與驗收 | [來源決策](../decisions/ADR-001-small-team-production-source-authority.md) · [DEV-040 發布規格](../specs/DEV-040-jenfu-platform-entitlement-user-integration.md) · [驗證計畫](../qa/DEV-040-R2-independent-production-release-validation-plan.md) |
| 僅遷移、同次續行 | [執行模式與續行條件](../specs/DEV-040-jenfu-platform-entitlement-user-integration.md#dev040-normal-migration-only) · [遷移前綴](../../db/migrations/README.md) |
| 登入資格與環境差異 | [DEV-075 按需查核](../specs/DEV-040-jenfu-platform-entitlement-user-integration.md#dev075-scoped-login) · [環境比對](../specs/DEV-075-identity-acceptance.md#stg-prod-parity) |
| 候選失敗與回復 | [DEV-040 回復參考](../specs/DEV-040-release-recovery-reference.md) · [AI 候選啟用前中止](../specs/DEV-074-platform-ai-connections.md#候選啟用前終止後的復原) |
| 原始驗證與事故 | [QA 及證據](../qa/) · [按任務查結果](../dev_task.md) · [歷次發布](../archived/README.md#identity) |

<a id="fms-activation"></a>

## 財務權限啟停

**FMS 啟停。** 依 `scripts/dev057-pdm-publication-owner.mjs --fms` 核對三方正式收據、流量、相容模式與資料庫綁定，由既有 Job 驗 058–063 後啟停。資料庫控制預設關閉。回應不明先讀原事件回執，PDM 與 FMS 分開核對。DEV-059 的 075 結案只涵蓋改權回執，登入、終態、審核資格、財務路徑、維護回復、中央撤權與全域登出依 JF-FMS DEV-068、DEV-073 和本站 DEV-075 驗收。

[撤權回執及故障重送](../specs/DEV-059-fms-revocation-coverage-task.md#驗收條件) · [本站撤權驗收](../specs/DEV-075-identity-acceptance.md#autonomy-p0)

[DEV-040 發布檢查](../../scripts/qc-dev-040-r2-independent-release.mjs)仍讀取兩份入口及原回復參考。保留原檔位置，日後讀取者與來源綁定一併改版並驗過後才可遷移。
