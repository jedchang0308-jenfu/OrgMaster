# OrgMaster / DEV-059｜各改權入口的 FMS 撤銷回執

**FMS P1 的相依項，隨 P1 驗收；獨立優先序 P2。架構定案，正式入口覆蓋待核對。** OrgMaster 決定哪些任用有效及何時發布，Jenfu-Platform 驗證與轉送事件，JF-FMS 負責撤銷、財務寫入及回執。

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

## 接手與驗收

先以現役發布控制版本與 owner 收據對照上表各入口，標出有正式證據、僅在隔離環境驗過及缺證據的項目。已在隔離 PostgreSQL 走過「撤銷 FMS 管理權 → Platform 轉送 → FMS 回執 → OrgMaster 提交 → FMS 終態讀回」，服務身分使用合成憑證。[OrgMaster / DEV-059 驗證紀錄](../dev_task.md#fms-revocation-coverage)

缺項隨 JF-FMS / DEV-068 共用同批候選與操作 ID。選代表性正常改權及無有效差異對照，核對發布前已封住舊登入及寫入、中央只發布一次、終態讀回後新登入成功、未受影響人員可繼續使用。加入回應遺失、取消及舊終態晚到，確認不會解除另一筆操作的阻擋。正式狀態以既有 owner 收據唯讀核對；付款與並行提交由 JF-FMS 驗收。
