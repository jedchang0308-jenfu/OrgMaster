# OrgMaster 開發任務

查操作與驗收條件用[文件地圖](documentation_map.md)。以下結果限各列的來源與環境，舊收據不能證明目前正式站版本。查原始分母、失敗與歷史版本見[紀錄](archived/README.md)。

## 跨站驗收與缺口

<a id="acceptance-dev-075"></a>

### DEV-075　身分、外部核准與撤權

[Platform DEV-026 聯測](specs/DEV-075-identity-acceptance.md#autonomy-p0)涵蓋唯一任用、代理、停復職、撤權、外部核准及重送。登入查詢 v1／v2 已在隔離 PostgreSQL 18.4 比對，ProJet 收據兩路各 8 項通過，不能推定 STG 或正式套用。保留 [TEST-02 首次換證缺工具及 403](specs/DEV-075-identity-acceptance.md#本人任職與職掌)。指定任用的[職掌實測與回收](specs/DEV-075-identity-acceptance.md#stg-prod-parity)、[同庫驗收](specs/DEV-075-identity-acceptance.md#a7-啟用及回復相依)及雲端結果分列。尚須按受測版本核實多人 PDM 重登、附件撤權與拒絕案例。

### DEV-074　跨系統 AI 接線

[本站自查](specs/DEV-074-platform-ai-connections.md#本輪-rd-自查與待驗)含發布器首輪 318/320、兩項修正後 2/2。Platform DEV-023 的跨站 HTTP、正式登入接續、有效任用與真人操作另驗。舊「暫停合併」只屬[當次候選](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L13)，後續中止沿[原復原條件](specs/DEV-074-platform-ai-connections.md#候選啟用前終止後的復原)。

<a id="dev-070-platform-administration"></a><a id="dev-070平台超級管理員權威與首次初始化"></a>

### DEV-070　平台超級管理員

[Platform DEV-022 統一權限](specs/DEV-070-platform-super-admin-authority-contract.md#platform-super-admin)記載 138～140 候選。平台繼承、直接任用及撤任隔離須按主控受測版查各站結果。保留[登入逾時、首次任命、本人重驗、取消與復原](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L174-L205)。前版正式收據僅證明該版，七站正式狀態待核。

<a id="governance-read-performance"></a><a id="dev-020dev-057工作區同步治理清單與身分刷新"></a>

### DEV-020／DEV-057　工作區同步與治理清單

[121 完整操作](specs/DEV-057-governance-read-performance.md#dev057-121-final) 180/180，144 筆計時、36 筆暖機。原 38 項成長率有 7 項超標，退出 1。[資格欄調整後](specs/DEV-057-governance-read-performance.md#dev057-121-ui) 32/38，五倍人數仍有 6 項超標。[容量與併發](specs/DEV-057-governance-read-performance.md#dev057-seven-capacity)待核七站來源及多人結果。保留[逾時、耐久退出 1、前版發布與候選差異](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L15-L26)。

<a id="dev-060-frontend-permission-projection"></a><a id="dev-060orgmaster-應用內單一前端權限投影"></a>

### DEV-060　本機登入及前端權限投影

[Platform DEV-021](specs/DEV-060-app-scoped-frontend-permission-projection.md#dev021-owner-handoff) 無參數啟動走 solo，joint 明示。保留[模式修正與受限失敗](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L34-L36)。[投影與本機證據](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L211-L256)含 #306 合併、原始 POST 500 與草稿已提交的重播、未入圖職掌修補及先前 CI 首敗。原 JF-FMS DEV-065／DEV-068 異常矩陣與跨模式正常 UI 仍待對應來源重驗，未據此驗收正式發布。

<a id="dev-058-federated-role-catalog-central-assignment"></a><a id="dev-058b-方案動態角色目錄與集中人員指派"></a><a id="dev-058-b-方案動態角色與集中指派"></a>

### DEV-058　動態角色與集中指派

本站配人，AI-PDM DEV-123 管角色能力。[原 24 項、PDM 52 QA／17 AC 與 CG123-01/02](qa/DEV-058-dynamic-role-assignment-validation-plan.md)保留各自分母。[R14～R19](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L464)為本機結果，正式讀寫未完成，原範圍不含正式遷移、部署或業務寫入。

## 組織與職掌

<a id="dev-073-organization-scenario-drafts"></a>

### DEV-073　組織草稿與管理辦法聯合試排

[1A、2B、3A、4B、5A](specs/DEV-073-organization-scenario-drafts.md#開發與驗證紀錄) 已完成本機 1010 試排及比較走讀，交付限本機。

<a id="dev-072-local-orgmaster-test-data"></a><a id="dev-072orgmaster-專用-1010-正式來源衍生測試資料"></a>

### DEV-072　1010 測試資料

[獨立環境](specs/DEV-072-local-production-derived-orgmaster-test-data.md)本機實作及 API 驗收完成。原 shared-daily 未改。組織樣本、合成身分與示例辦法分列於[來源及核驗](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L65-L68)，執行中版本依程序與回讀判定。

<a id="dev-071-duty-chapter-mind-map"></a><a id="dev-071-驗收逐項核對"></a>

### DEV-071　部門職掌與管理辦法心智圖

[26 項驗收](specs/DEV-071-duty-chapter-mind-map.md#8-驗收條件)的示例流程與隔離驗收完成。[A01～A26 逐項結果](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L103-L134)保留 A05／A14 的閱讀權與 A17 端點證據。六部門、33 大項、116 細項。A08 仍待真實公司辦法核對，A03／A20 待真實模型品質。另查[1010 配置、飛輪與畫布走讀](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L77-L90)及[首敗、補驗與 CI](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L92-L101)。原發布要求與實際正式收據分開，該批正式生效範圍待核。

<a id="dev-057-current-contract"></a><a id="dev-057-現行續接"></a><a id="dev-057身分與權限發布契約邊界"></a>

## DEV-057　身分與角色發布

[現行契約](specs/DEV-057-identity-and-grant-contract-boundary.md)承接 Platform DEV-015 與 AI-PDM DEV-121。[Principal-only 原出口](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L311-L323)已完成，保留 F01～F10、O01～O07 與 AI-PDM DEV-122 業務及附件延期 NOT_PASS。

<a id="dev-057-dev014-principal-lifecycle-v2"></a>

- **生命週期**　[DEV-014 R7 正式讀回](specs/DEV-057-identity-and-grant-contract-boundary.md#architecture-final)僅結案本站工作程序，原收據保留 productionL4=false、fullDev014Complete=false。[登入資格 143](specs/DEV-057-identity-and-grant-contract-boundary.md#login-eligibility) 22/22、外部資格 11/11 是隔離結果，後續查 [DEV-075](#acceptance-dev-075)。

<a id="dev-057所有使用者與子系統資格清單2026-11-25"></a><a id="dev-057-員工-google-連結矯正2026-10-05"></a>

- **使用者與帳號**　[使用者清單](specs/DEV-057-user-directory-readback-task.md#結案紀錄)於 11/30 核對 072～074 與正式畫面，保留[兩輪 CI 失敗及修正](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L138-L147)。[Google 連結修正](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L283-L289)只驗正式 API，當時未重驗瀏覽器畫面。

<a id="pdm-session-revocation"></a><a id="dev-057pdm-有效權限異動先撤銷再發布"></a>

- **PDM**　[11/15 三方發布與驗收](specs/DEV-057-identity-and-grant-contract-boundary.md#dev-057-pdm-session-revocation-formal-evidence-2026-11-15)已完成。正式未改員工權限、未重跑業務送審。後續資格變更另查[讀取與發布失敗](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L22-L49)。

<a id="dev-057-projed-principal-publication-2026-10-28"></a><a id="dev-057-projed-最小-principal-publication2026-10-28本機-db-slice"></a>

- **ProJet DEV-139**　[068 與原有身分登錄](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L299-L309)及[069 外部申請](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L468-L469)分批驗證。原生登錄 18/18 限本機，外部核准接續 DEV-075。
- **油脂截留器及 ERP／HCM**　[油脂使用資格 076](specs/DEV-057-identity-and-grant-contract-boundary.md#grease-trap-dev038)有正式收據。[ERP 接入切片](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L11)隔離 13/13，正式環境另查當次收據。

<a id="dev-057-smoke-credential-continuation2026-10-11"></a><a id="dev-057-ai-pdm-rd-v7-compatible-reader2026-10-11"></a>

- **相容與回復**　[目錄 v7、憑證與先前正式核對](archived/README.md#identity)依當次範圍追溯。

<a id="dev-059-fms-principal-assignment"></a><a id="fms-activation"></a><a id="fms-revocation-coverage"></a>

## DEV-059　財務撤權回執

[075 正式發布與回執](specs/DEV-059-fms-revocation-coverage-task.md#結案紀錄)已結案。[啟停及未涵蓋的財務驗收](release/README.md#fms-activation)依 JF-FMS DEV-068、DEV-073 及本站 DEV-075 逐案核對。

<a id="dev040-production-release-20261019"></a><a id="dev-040-production-tool-設定解耦2026-10-18"></a><a id="dev-040鉦富平台角色生效與-ai-pdm-既有使用者整合"></a>

## DEV-040　平台整合、發布及回復

[原交付與限制](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L392-L393)及[發布收據](archived/README.md#identity)按各次來源查閱。操作沿[發布手冊](release/README.md)，後續撤權依 DEV-075。

<a id="專案最高產品原則"></a>

## 專案操作邊界

[手機唯讀與桌面編輯](documentation_map.md#專案最高產品原則)適用舊任務。早期完成狀態不推定其他版本或正式站驗收。

<a id="總任務清單"></a>

## 既有交付與未結範圍

<a id="dev-050員工編號或公司-email-單一-google-身分登入"></a><a id="產品與架構摘要"></a><a id="接手條件與驗收"></a><a id="spec-impact後續與紀錄"></a><a id="dev-049既有-google-主帳號連結與員工編號登入"></a><a id="human-decision-與驗收成果"></a><a id="實作成果與下一步"></a><a id="spec-impact-與本輪證據"></a><a id="future-phase-capsule"></a>

- **DEV-049、DEV-050**　主帳號與工號登入已分批發布。原 [LOGIN 六案](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L530-L569)及[雙識別登入](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L479-L529)的 Free、無 Gmail、拒絕、速率、競態與 PDM 目標格仍按[實測範圍](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L364-L379)查核，不重啟未要求的帳號自動建立。
- **DEV-051、DEV-052、DEV-053、DEV-054、DEV-055、DEV-056**　[單員切換與生命週期](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L345-L362)的已交付範圍各自獨立。053 原 provider L4 待驗，[054 啟用](specs/DEV-054-employee-activation-contract.md)保留 42883 及版本衝突，055／056 原本機驗收與後續正式效果分開查核。

<a id="dev-048dev-013-013-s4-l3-orgmaster-env-managed-staging-owner-package"></a>

- **DEV-043、DEV-044、DEV-045、DEV-046、DEV-047、DEV-048**　[身分與工作台](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L380-L386)保留 045／047 正式限制、046 正式互動未驗、048 僅 L3 環境。048 對應跨站 DEV-013，本站 DEV-013 是節點寬度。

<a id="dev-042單層功能工作台與可收合清單明細"></a><a id="dev-041跨面板關係拖曳互動一致化"></a><a id="dev-039可組合規劃桌面與跨面板關聯配置"></a><a id="dev-038流程職掌責任聯動規劃工作台"></a>

- **DEV-038、DEV-039、DEV-041、DEV-042**　[工作台及關係拖曳](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L387-L397)已合併的範圍見原紀錄，038 保留領域基線。

<a id="dev-037外部角色目錄與角色指派權責重整"></a><a id="2026-10-12-已撤銷指派操作切片"></a><a id="2026-10-07-發布版本辨識-ui-修正"></a><a id="同日續修草稿與版本內的指派可見性"></a><a id="2026-10-07-角色與系統矩陣-ui"></a><a id="同日續修智慧推薦員工"></a><a id="2026-10-08-production-release-receipt完成"></a>

- **DEV-037**　[任用矩陣、推薦與撤銷](archived/README.md#identity)依各切片查驗。[10/08 發布](qa/DEV-037-production-release-2026-10-08.md)僅適用該次範圍。

<a id="dev-036雙視角責任規劃完整工作台"></a><a id="dev-034組織圖內嵌工作事項責任配置模式"></a><a id="dev-032精簡自由管理辦法系統"></a><a id="dev-031同頁待處理來源欄與全職位展開式職掌編輯器"></a><a id="dev-030異常職掌卡片精簡與點擊長按互動"></a><a id="dev-029工作執掌責任配置工作台"></a><a id="dev-028工作執掌責任關係與永久移轉"></a><a id="dev-027orgmaster-權限與審核治理中心"></a><a id="dev-026職位拖曳命中磁吸退出與渲染穩定性"></a>

- **DEV-025、DEV-026、DEV-027、DEV-028、DEV-029、DEV-030、DEV-031、DEV-032、DEV-033、DEV-034、DEV-035、DEV-036**　[工作台、治理及職掌](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L407-L430)保留 032／036 本機發布限制與 034 責任移轉規則。現用操作見 DEV-071。

<a id="dev-017正式組織圖職位樹與部門分組整合"></a><a id="dev-019職務兼任風險視覺監控"></a><a id="dev-020組織架構多草稿與版本比較"></a><a id="dev-024右上角版本模式狀態顯示"></a>

- **DEV-017 至 DEV-024**　[逐項交付與原始編號](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L431-L458)含 DEV-017 組織圖、DEV-018 部門轉移刪除、DEV-019 兼任、DEV-020 多草稿、DEV-021 主管路徑、DEV-022 快捷鍵、DEV-023 刪除防護及 DEV-024 版本顯示。行政核准維持暫緩。
- **DEV-001 至 DEV-016**　[已完成的初版功能](https://github.com/jedchang0308-jenfu/OrgMaster/blob/96185fdb46298aa1b2975b2084fef53cb11d6f6b/ai-doc/dev_task.md#L431-L446)涵蓋 DEV-001 畫布、DEV-002 任職、DEV-003 職位複製、DEV-004 清單、DEV-005 新增與刪除、DEV-006 編輯、DEV-007 右鍵選單、DEV-008 主資料、DEV-009 互動、DEV-010 關聯、DEV-011 多人任職、DEV-012 部門調整、DEV-013 節點寬度、DEV-014 方向圖示、DEV-015 文件及 DEV-016 刪除警示。
