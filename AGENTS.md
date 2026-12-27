# OrgMaster 工作指引

- 任務與契約由 [dev_task](ai-doc/dev_task.md)／[文件地圖](ai-doc/documentation_map.md) 進入；沿原隔離分支，保留既有修改與資料。
- 新增或修改業務功能時，遵循 [Jenfu-Platform AI 操作設計原則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/contracts/ai-app/v1/README.md#design-principles-for-ai-operations)，確保資訊充分、結果可靠、設計精簡，沿用原生業務規則與權限，避免重複控制。
- 遵循 [Platform 雲端原生維運規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#雲端原生維運)，優先沿用原生工具，避免重複驗證及業務對發布工具的非必要依賴。
- 依[七站最高架構原則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#architecture-principles)落實唯一權威、最小相依、獨立自治及安全一致。見[本站任務](ai-doc/specs/DEV-075-identity-acceptance.md#autonomy-p0)。
- 開發、合併與發布依 [Platform 共同驗收規則（方案 D）](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#risk-based-acceptance)選測，依 [STG 與 PROD 功能等效規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#stg-prod-parity)核對受影響行為。本站任務見 [DEV-075](ai-doc/specs/DEV-075-identity-acceptance.md)，沿用本站發布與回復流程。
- 人決定任用與例外，系統提醒；授權與資料完整性仍須系統把關。驗證按影響選用，結果只回填原 QA；重用有效證據，不因新 SHA／回合／文件重跑，不另建任務、簽核或證據格式。

## 資料與授權 — DEV010_DB_RULESET_V1

- 只擁有 `orgmaster_core`／`orgmaster_contract`。DDL 走 `db/migrations` forward-only；已套用檔案不改刪，不手改共享正式 DB、不在 `public` 建物件。改 SQL／DB boundary 才跑 `npm run check:db-boundary`。
- 跨系統只讀 versioned `*_contract`，禁止 sibling `*_core`；breaking contract 另版並留相容窗口。runtime 無 owner／DDL／migrator 權限。
- 人類寫入沿 verified Principal；DEV-070／045 後使用帶 verified session context 的 v3 identity-fenced writer，舊 v1/v2 runtime 不可繞入。保留 session／epoch、scope／期限／撤權、CAS、防重送與同交易 audit。業務權限依 Employee 明示任用；新 root/app-admin 只認 administration exact-Principal direct grant，既有 legacy 能力沿 DEV-070 相容窗口保留，不繼承或繞過資格。
- workload 依實際 PostgreSQL `SESSION_USER` 的 typed owner／purpose／provider，禁 actor label、UID／email fallback 或 v1 worker；lifecycle 凍結 Principal／provider-pair，Scheduler 沿 owner 命令。完整身份與回復限制見 [DEV-057](ai-doc/specs/DEV-057-identity-and-grant-contract-boundary.md)。

## 正式發布與回復 — DEV040_R2_RELEASE_V3_DIRECT_RUN_APP

- 須有人類對正式環境與動作的既有授權；本文件不授權正式 migration、部署、資料、IAM／Secret 或跨專案操作。
- 只限 `orgmaster-prod` 自有 schema／release 資源；DB=`jenfu-platform-prod / asia-east1 / jenfu-platform-prod-pg / jenfu_prod`，runtime／migrator 分離，不碰 sibling／共享 foundation。入口用 provider 驗證的 `run.app`，保留未用 edge 資產。
- 唯一普通入口 `npm run deploy:production`（`-- --check` 只讀）；保留 clean exact `master` PR merge、review／QC、required `Production Source QC` 與 provider branch protection（admin enforced、零 bypass、禁 force-push／刪除）。沿 immutable capsule、concurrency 與先前 RELEASED baseline；普通發布 `UNCHANGED_VERIFIED`，零 DDL／import／bootstrap。
- 原 owner workflow 只接受 immutable `releaseCapsuleRef` 與封閉 `executionMode=full_release|migration_only`；後者只收窄為 prepare→build→migrate，不授予自由 stage／SQL／target override，不執行 candidate、runtime／traffic、control／terminal 或 rollback。正常 CLI `--migration-only` 保留全部來源與既有 append gate。`--resume-capsule-ref=URI#sha256=HASH` 只續行同 source 的已封存三階段，重新驗 official merged source、exact-head latest `Production Source QC` SUCCESS、原 expiry／baseline／source／manifest 與完整 sealed refs，再 dispatch 原 full workflow；不延長 capsule、不重建或重跑已封存 build／migration。MIGRATION_APPLIED 不是 RELEASED。詳 [DEV-040 normal migration-only amendment](ai-doc/specs/DEV-040-jenfu-platform-entitlement-user-integration.md#dev040-normal-migration-only)。
- 未知寫入先 readback；回復限自身 traffic → candidate tag → entry baseline，維持 Principal-only，不 down migration／改寫正式資料。特殊 migration／工具 rotation／復原沿 [DEV-040](ai-doc/specs/DEV-040-jenfu-platform-entitlement-user-integration.md)、[profile](config/release/dev040-orgmaster-independent-production-v3.json) 與 [回復參考](ai-doc/specs/DEV-040-release-recovery-reference.md)，不略過既有執行器。release executor 改變才補相關測試；required CI 的純文件分支只查 diff，其餘沿原 QC，不加第二人核准或等待。


角色與任用依 [七站共同規則](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/main/ai-doc/specs/jenfu-system-architecture-rules.md#role-authority) 及 [本站驗收](ai-doc/specs/DEV-075-identity-acceptance.md)，已生效角色不重複採用。
