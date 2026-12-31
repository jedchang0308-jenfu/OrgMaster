# OrgMaster 文件地圖

按操作查規則。查交付、缺口或證據從[開發任務](dev_task.md)進入。舊決策與過往驗收見[歷史索引](archived/README.md)。

## 組織、職掌與管理辦法

| 操作 | 規格與適用範圍 |
| --- | --- |
| 部門職掌、職掌明細與配置職位 | [DEV-071 關係圖與責任盤點](specs/DEV-071-duty-chapter-mind-map.md#22-明細原文與盤點) · [章節與辦法反查](specs/DEV-071-duty-chapter-mind-map.md#4-管理辦法雙向查閱) · [AI 盤點](specs/DEV-071-duty-chapter-mind-map.md#5-按需-ai-盤點) |
| 成長飛輪與交付關係 | [DEV-071 業務情境](specs/DEV-071-duty-chapter-mind-map.md#7-業務情境與成長飛輪) · [畫布編輯](specs/DEV-071-duty-chapter-mind-map.md#62-projed-幾何重用與後續編輯) |
| 組織草稿、聯合試排與比較 | [DEV-073 試排操作](specs/DEV-073-organization-scenario-drafts.md#已選定的互動) · [辦法版本與擬停用](specs/DEV-073-organization-scenario-drafts.md#管理辦法的版本規則) · [DEV-020 多草稿與版本比較](specs/DEV-020-organization-version-workspace.md) |
| 建立及閱讀管理辦法 | [DEV-032 正文與文件清單](specs/DEV-032-management-method-system.md) · [DEV-073 比較入口](specs/DEV-073-organization-scenario-drafts.md#比較入口) |
| 部門分組、組織圖與職位拖曳 | [DEV-017 職位樹](specs/DEV-017-position-tree-department-groups.md) · [DEV-025 層帶排版](specs/DEV-025-organization-level-bands.md) · [DEV-026 拖曳與磁吸](specs/DEV-026-position-drag-interaction-stability.md) |
| 主職、兼任及主管 | [DEV-021 主管路徑](specs/DEV-021-primary-role-administrative-approval-route.md) · [DEV-019 兼任風險](specs/DEV-019-dual-role-risk-visual-monitoring.md) · [DEV-075 本人任職與職掌](specs/DEV-075-identity-acceptance.md#本人任職與職掌) |

## 身分、任用與撤權

| 操作 | 規格與適用範圍 |
| --- | --- |
| 身分與角色發布 | [DEV-057 責任範圍](specs/DEV-057-identity-and-grant-contract-boundary.md#architecture-final) · [中央員工與 PDM 資格](specs/DEV-057-identity-and-grant-contract-boundary.md#unified-pdm-qualification) · [所有使用者清單](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-user-directory) |
| 平台超級管理員 | [DEV-070 平台任用與跨站權限](specs/DEV-070-platform-super-admin-authority-contract.md#platform-super-admin) · [個別系統管理員](specs/DEV-070-platform-super-admin-authority-contract.md#app-admin-full-access) |
| 本人登入資格、代理、停復職、外部核准及撤權 | [DEV-075 任用與拒絕條件](specs/DEV-075-identity-acceptance.md#autonomy-p0) · [環境差異](specs/DEV-075-identity-acceptance.md#stg-prod-parity) · [DEV-057 本人登入資格](specs/DEV-057-identity-and-grant-contract-boundary.md#login-eligibility) |
| 角色目錄與人員指派 | [DEV-058 角色與配人分工](specs/DEV-058-federated-role-catalog-central-assignment.md) · [DEV-037 外部目錄與指派](specs/DEV-037-external-role-catalog-assignment-governance.md) · [DEV-056 本站權限目錄](specs/DEV-056-orgmaster-system-permission-catalog-sync.md) |
| 權限異動與工作階段 | [DEV-057 PDM 先撤銷再發布](specs/DEV-057-identity-and-grant-contract-boundary.md#pdm-session-revocation) · [DEV-059 財務撤權回執](specs/DEV-059-fms-revocation-coverage-task.md#架構定案) · [財務啟停與回復](release/README.md#fms-activation) |
| 跨系統身分與資格 | [DEV-057 ProJet 登錄](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-minimum-principal-publication-2026-10-28) · [中央員工關聯](specs/DEV-057-identity-and-grant-contract-boundary.md#central-employee-classification) · [既有連結相容](specs/DEV-057-identity-and-grant-contract-boundary.md#projed-employee-link) · [油脂截留器](specs/DEV-057-identity-and-grant-contract-boundary.md#grease-trap-dev038) · [ERP／HCM](specs/DEV-057-identity-and-grant-contract-boundary.md#erp-after-login-1214) |
| 清單逾時、效能與容量 | [DEV-057 登入與清單](specs/DEV-057-governance-read-performance.md#current-data-and-login) · [DEV-020 工作區摘要](specs/DEV-057-governance-read-performance.md#workspace-summary) · [清單逾時讀回](specs/DEV-057-user-directory-readback-task.md) · [連線上限](specs/DEV-057-governance-read-performance.md#dev057-seven-capacity) |
| 前端判權與 AI | [DEV-060 本站權限投影](specs/DEV-060-app-scoped-frontend-permission-projection.md#4-api-contract) · [DEV-074 AI 接線](specs/DEV-074-platform-ai-connections.md#介面與邊界) · [DEV-075 本人資料限制](specs/DEV-075-identity-acceptance.md#本人任職與職掌) |

## 員工帳號與版本相容

舊登入方案僅供對照其適用版本。一般授權沿 [DEV-057](specs/DEV-057-identity-and-grant-contract-boundary.md) 與 [DEV-075](specs/DEV-075-identity-acceptance.md#autonomy-p0)，勿從早期流程推定現行准入資格。

- 員工帳號與邀請 · [DEV-043 明細入口](specs/DEV-043-employee-identity-link-management.md) · [DEV-045 邀請與設定](specs/DEV-045-employee-account-enrollment.md) · [DEV-047 永久身分與登入別名](specs/DEV-047-permanent-managed-identity-link-and-login-alias.md)（[實作切片](specs/DEV-047-implementation-slice.md)）
- 既有 Google 帳號 · [DEV-049 主帳號連結](specs/DEV-049-existing-google-primary-account-link.md) · [DEV-050 工號與公司信箱](specs/DEV-050-dual-identifier-managed-login.md)
- 生命週期 · [DEV-052 身分異動](specs/DEV-052-managed-identity-lifecycle-producer-contract.md) · [DEV-053 失效通知登錄](specs/DEV-053-invalidation-application-registration.md) · [DEV-054 員工啟用](specs/DEV-054-employee-activation-contract.md) · [DEV-055 現行版投影](specs/DEV-055-current-projection-contract.md)
- 治理演進 · [DEV-027 初版審核政策](specs/DEV-027-orgmaster-access-approval-governance.md) · [DEV-035 本機治理](specs/DEV-035-governance-safe-management-loop.md) · [DEV-051 PDM 員工資格切換](specs/DEV-051-single-employee-entitlement-authority-switch.md)

## 工作台與操作共通規則

<a id="專案最高產品原則"></a>

**手機唯讀與桌面編輯**沿 [DEV-033](specs/DEV-033-mobile-readonly-desktop-mutation-boundary.md)。舊工作台的窄版編輯說明已被取代。職掌操作從 [DEV-071](specs/DEV-071-duty-chapter-mind-map.md#22-明細原文與盤點) 進入。

- 工作台 · [DEV-042 單層工作台](specs/DEV-042-single-layer-workspace-contract.md) · [DEV-046 清單與明細](specs/DEV-046-unified-list-detail-workbench-framework.md) · [DEV-041 關係拖曳](specs/DEV-041-relation-drag-interaction-contract.md) · [DEV-022 側欄與快捷鍵](specs/DEV-022-panel-dismissal-shortcut-consistency.md)
- 版本及責任關係 · [DEV-028 移轉](specs/DEV-028-duty-responsibility-planning.md) · [DEV-034 責任配置語意](specs/DEV-034-org-chart-inline-duty-configuration.md) · [DEV-038 流程關係](specs/DEV-038-process-duty-responsibility-planning-workbench.md) · [DEV-039 工作台邊界](specs/DEV-039-composable-planning-workspace.md)及[功能對照](specs/DEV-039-feature-parity-manifest.md)
- 舊介面相容與回歸 · [DEV-029 職掌工作台](specs/DEV-029-duty-allocation-workbench.md) · [DEV-030 異常卡片](specs/DEV-030-duty-anomaly-card-press-interaction.md) · [DEV-031 同頁編輯](specs/DEV-031-duty-master-detail-editor.md) · [DEV-036 雙視角](specs/DEV-036-duty-dual-perspective-workbench.md)

## 開發及維運

- 本機登入 · [DEV-060 本機啟動](specs/DEV-060-app-scoped-frontend-permission-projection.md#6-local-sso-與-runtime-profile) · [跨站交接](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff) · [DEV-072 1010 測試資料](specs/DEV-072-local-production-derived-orgmaster-test-data.md) · [DEV-044 本機測試角色](specs/DEV-044-local-test-role-one-click-login.md)
- 環境接入 · [DEV-013 跨站 SSO 與本站 DEV-048](specs/DEV-013-orgmaster-sso-consumer.md) · [DEV-040 平台整合與發布](specs/DEV-040-jenfu-platform-entitlement-user-integration.md) · [DEV-040 回復條件](specs/DEV-040-release-recovery-reference.md)
- [架構決策](decisions/README.md) · [發布與回復手冊](release/README.md) · [驗證設計及收據](qa/) · [原始紀錄](archived/README.md)

<details>
<summary>舊版章節連結</summary>

<a id="dev-057-projed-最小-principal-publication2026-10-28本機-db-slice"></a><a id="dev-040dev-057-pr134-正式發布收尾2026-10-19"></a><a id="dev-040-production-tool-設定解耦2026-10-18"></a><a id="dev-058-b-方案動態角色與集中指派"></a><a id="dev-037-已撤銷指派操作2026-10-12"></a><a id="dev-039-頂列帳號與更新選單2026-10-12"></a><a id="dev-057-smoke-credential-continuation2026-10-11"></a><a id="dev-057-ai-pdm-rd-v7-reader2026-10-11"></a>

[舊版ProJet、發布工具、指派及目錄相容](archived/README.md#map-41)

<a id="2026-10-08-dev-037-矩陣推薦與-dev-040-releaseproduction-released"></a><a id="2026-10-07-分支追加範圍與-production-delivery現行"></a><a id="dev-037-發布版本辨識-ui2026-10-07本地完成歷史snapshot"></a><a id="dev-037-角色--系統矩陣-ui2026-10-07本地"></a><a id="dev-037-智慧推薦員工2026-10-07本地"></a><a id="dev-057--jenfu-dev-014-lifecycle--orgmaster-owner-exit-2026-10-06"></a><a id="history_only--dev-057-dev-014-r7-targetstartup-and-unsealed-cleanup-correction-2026-10-06-pre-release-state"></a><a id="dev-057-dev-014-principal-lifecycle-v2--false-state-owner-release-pending-2026-10-06"></a><a id="dev-057-active-v6-reader本批正式結案"></a><a id="dev-057-目錄-v6-相容讀取2026-10-05執行中"></a>

[舊版角色矩陣、生命週期與發布收據](archived/README.md#map-85)

<a id="本輪-principal-only-唯一閱讀入口"></a><a id="其他-dev-的既有-cold-start本輪不作-dispatch"></a>

[舊版身分授權與舊任務入口](archived/README.md#map-164)

<a id="historical-cold-start-snapshots不得覆寫上方唯一現行入口"></a>

[舊版工作台與早期流程](archived/README.md#map-221)

<a id="其他-dev-的既有-active-索引本輪不作-dispatch"></a><a id="historical-snapshots狀態已被上方-cold-start-覆寫"></a>

[舊版歷次交付狀態](archived/README.md#map-383)

<a id="dev-049-production-protected-release-amendment2026-09-21"></a><a id="dev-049-production-managed-link-zero-state-correction2026-09-22"></a><a id="2026-10-06-原工作樹草稿本地保存history_only"></a><a id="dev-040-owner-artifact-維護2026-10-07待驗證未發布"></a><a id="2026-12-09-dev-021-入口修正"></a>

[舊版帳號修正、草稿、發布維護與啟動模式](archived/README.md#map-468)

</details>
