# DEV-074 跨系統 AI 原生接線

Cross-reference: JENFU/DEV-023。正式 wire 為 jenfu.ai-app.v1，沿 verified Principal、Employee 明示任用、原生 handler 與 v3 writer，不新增 AI 角色或資料白名單。

公開候選自現行 master 建立；原開發歷史及個別驗收資料留本機，不納入公開提交。純合成 fixture 僅用於隔離測試，不能當真人或正式任用證據。

## 介面與邊界

/api/ai/v1/sessions、describe、invoke、invoke-checked、operations/readback、connections/revoke 由 Platform workload OIDC 驗證後使用。正式 origin、Platform audience 與 caller tuple 固定於 config/ai-app/production-v1.json；反向 exchange 使用既有 OrgMaster workload。不得傳入使用者 OAuth token、以 email 或 actor label 建立身分；local Ed25519 transport 只接受 development loopback，不在正式環境啟用。

可探索分母：80 available（49 query、31 command），3 pending：舊邀請讀／寫 native-disabled，DEV073 未交付相依。available 是接入清單，不代表逐項完整真人驗收。原生資料涵蓋 current/draft/history、關聯與附件、分頁與穩定來源。首題 duties.current.mine 僅查本人現行有效職掌。一般 AI 操作不重新查 Platform grants/epoch，保留本地 native revoked、mapping、期限與連線 tombstone。

命令沿原 operationId、CAS、preview 與原生權限。資料庫業務效果與 AI receipt 同交易；檔案偏好沿原 atomic-file receipt，結果未知先 readback，不重複寫入。外部工具 context 不使用公司推薦模型。

## Platform DEV-023 P1-3 按需探索（隔離候選）

`GET /api/ai/v1/describe` 以 `checkedInvoke: true` 宣告支援。非空的 `descriptorVersion` 包含操作清單、類型、結構與待接入清單的摘要。只共用靜態結構，每次探索在連線保護下以同一次原生授權判定產生本人可見集合。版本相同仍可能因人或時間看到不同操作。

`POST /api/ai/v1/invoke-checked` 使用原 invoke 欄位，若分派語義改變但結構不變，須提升版本前綴。請求另需 `expectedDescriptorVersion`（1 至 128 字元） 與 `expectedKind`（query、attachment 或 command）。版本或類型不符時，已驗證的本人若無權仍依原規則拒絕。其餘不符在原生操作、發布及回執寫入前回 HTTP 409 `descriptor_changed`，不可自動重送命令。版本符合仍須通過本人可見性、原生物件權限及原有命令檢查。原 invoke 保持原欄位，兩入口共用 operationId 及回執。舊站未宣告時由 Platform 沿原探索流程處理。

本機驗收入口為 `npm run test:dev-074`，含 HTTP 成功、過期版本、錯誤類型、權限撤回、異常輸入、無副作用及跨入口回執。跨站版本與整合結果由 Platform 統整。未正式發布。

## Migration 與相容

122 建立 AI 持久 sessions／連線 tombstone／operation receipt，並加入 guard_transaction_id xid8。SECDEF begin_ai_connection_guard_v1 先取原 connection/generation transaction lock，再核 exact native binding 與 tombstone、stamp currentXID。assert 只驗同 transaction proof 與 exact lock，不在末端取鎖。runtime 不可 INSERT/UPDATE proof column。非 AI 既有 Platform state 驗證、FOR SHARE、identity／expiry／assurance fences 不變。123 是 ProJED 原通知 ACK 的 additive reader，保留正式 OIDC 與 once-bind／withdraw 歷史語意。

正式封閉 append：--dev074-ai-connection-append，只接受原 121 generation 的 116 筆完整 baseline → 118 筆（122／123），正常 checksum／ledger／capsule／required QC 與 owner workflow 不變。舊 DEV057 mode 仍固定到 121，不把新 SQL 混入舊封包。新增 runner 模組需要原受控 tool image rotation，並非 IAM 或 Secret 變更。

必須 matched AI runtime：migration 後舊 AI artifact 只取 advisory lock，缺 currentXID proof，將 fail closed；不能宣稱可 rolling 回復至舊 AI artifact。正式採正常維護窗口 stop/drain→forward→新版 coldstart。此前非 AI artifact 與原 native session ABI 保留；回復只沿原 traffic／candidate／entry baseline，禁止 down migration 或重寫原資料。

## 候選啟用前終止後的復原

若候選因正式測試帳號驗證失敗而終止，原 terminal 保持封存。只有原生共享憑證同步與 workflow 輪換另獲授權並完成後，才可用新 master 建立新 capsule。沿 `deploy:production` 同時指定 `--dev074-ai-connection-append`、`--tool-image-rotation-ref` 與 `--smoke-rotation-ref`。輪換收據須來自新 master，工具前版須與失敗候選相同，且工具可執行輸入不變。原發布器仍驗證完整 provider、來源、計畫及兩份共享身分收據。

prepare 依輪換當時的控制快照核對原 PRE_ACTIVATION_ABORTED、已發布基底、原 prepare 與遷移收據。新舊 SQL 輸入須完全一致。migrate 重新核對原生 Job 與工具映像，只接受 applied=0、replayed=118 的原生收據。拒絕沿用舊應用映像或重新開啟已終止的 capsule。一般直接引用工具的發布路徑保持原判定。

## 本輪 RD 自查與待驗

隔離 owner 初始化已在新 disposable marker 核對原生合成兩人及 normal administration lifecycle；不使用真人 provider。AI HTTP handler/schema/production配置 focused 36 項通過，typecheck 通過。發布核心回歸 81 項通過；擴大受影響 executor 首輪 318/320，兩項舊 login planner fixture 已改為固定原 baseline，受影響兩項單獨重驗 2/2。新 v1 generation 正安全整數與 handler/config 回歸 26 項通過（和前述有重疊，不累加），DB boundary、typecheck、client/server build 通過。跨 owner HTTP 仍由主控讀回。正式 Google OIDC、原登入接續、正式有效任用、實際工具與真人讀寫仍需主控窗口；目前不 merge、不正式 migration／部署。
