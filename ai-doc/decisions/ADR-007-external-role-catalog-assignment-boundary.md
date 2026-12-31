# ADR-007：外部應用角色目錄與角色指派治理分離

狀態：Accepted
日期：2026-08-27
修訂日期：2026-09-08（Google Admin完整Cloud Identity／Workspace生命週期＋OrgMaster零provider write／exact link／alias login continuity／stale read guard／hybrid read sync；前次含Jenfu Platform `system_admin` exact privileged-principal治理、account taxonomy與`040-ID1` one-time direct UUIDv7 rekey）
決策來源：使用者確認「各系統權限細節應由該系統設定，OrgMaster 只負責分配角色」
適用範圍：DEV-027、DEV-035、DEV-037、DEV-040 與後續 OrgMaster／外部應用權限串接
取代：`ai-doc/decisions/ADR-004-authorization-approval-policy-boundary.md` 的外部應用角色／權限／審核政策權威條款
保留：ADR-004 的共用 IAM `2A`、AI-PDM approval transaction／domain apply 邊界；ADR-005 的獨立治理 store 與不可變發布快照原則

<a id="platform-super-admin-20261105"></a>

## 2026-11-05／11-06 平台管理權威與相容窗口

本目標沿 [ORGMASTER/DEV-070](../specs/DEV-070-platform-super-admin-authority-contract.md)，總控權威為 clean Platform root `C:/VIBE CODING/.worktrees/Jenfu-Platform/dev022-platform-super-admin-20261105` 的 JENFU/DEV-022，原 `C:/VIBE CODING/Jenfu-Platform` 僅協調鏡本。使用者已明示指定 jedchang0308@jenfu.com.tw／張仕杰／JFS0005，於正式與真實地端沿同一 Google personal、最低真 AAL1（接受 AAL2）、中文姓名，完整實作至部署發布。原 Documents Only 階段不是產品已實作證明，也不限制該完整目標；前次回合聚焦開發文件，完整成果授權延續；目前已恢復同一目標的source、隔離驗證與draft PR工程，不把文件聚焦當作人類取消或持續禁止完整交付。

OrgMaster 已發布 administration 是新 exact-Principal root/app-admin 任免的唯一權威；root 不從 Employee/email/domain 或既有 Org/PDM system-admin 推導，沒有 public first-login 自授入口，亦不要求指定人員另建 privileged persona。各 app 保留其能力定義與最終 server 判權；root 不取得 Cloud IAM、DB owner、Secret 或自動業務免驗權。

既有 legacy Org admin 原業務／原管理能力暫留，唯讀消費既有指派作相容；不得新增或還原 protected legacy 指派，不視為新 administration/bootstrap/cross-app authority。不能未經遷移一次撤除既有人權。退場須每位 legacy 管理者有明確新 grant、等效允許與拒絕測試、無 caller 依賴三條件均成立。Financial Owner 只保留原 legacy compatibility，不新增給目標人；FMS 設定需 exact app-admin 與各項明示 protected operation。

目前整體為 IMPLEMENTING / RD Readiness Review：authority／consumer 切片已定案，但無 Owner FMS 首次安裝、真 local bridge 與 release gate 未閉合。source 與隔離 PG/HTTP 自查不等於合併、實際使用者核身或發布。原正式profile為39entries至041；本goal source已補精確DEV070 append042/044/045至42（不帶043）與release executor有界驗證，尚未正式apply。closed local activation bridge／worker啟用限制及剩餘owner責任見 [DEV-070 §14–§15](../specs/DEV-070-platform-super-admin-authority-contract.md#14-owner-release-source-的精確待辦)，並非所有切片已完成或正式操作。

<a id="2026-10-12-b-dev058"></a>

## 2026-10-12 B 方案與動態角色協作增補

2026-10-23修訂。人類已選B並授權依內部自用需求精簡；沿用 `ORGMASTER/DEV-058`，不另建ADR、簽核或治理流程。[唯一工程契約](../specs/DEV-058-federated-role-catalog-central-assignment.md)／[驗收與證據](../qa/DEV-058-dynamic-role-assignment-validation-plan.md)。

- AI-PDM DEV-123 管角色／能力與最終判權；OrgMaster 管任用、scope／期間、代理／撤銷與發布。調職與任用適當性由人決定、系統提醒，授權安全不因提醒而放行。
- 七日常profile、九歷史身份、採購／生管alias、exact-Principal特權與可信歷史保留；停用停止能力但保留任用，恢復不復活失效任用。ID／scope／期間／priority／原bytes不改寫。
- current/history採34欄manifest及version/hash pair；Org只驗任用需要的來源／identity／profile／hash／scope／protected，不複製PDM editor規則。日常readiness/state/generation/enablement宣告已取消；舊034/035不改，保留035 manager authority，036僅可退役未配置冷狀態，正式未套用。
- READ COMMITTED、單操作catalog context、取鎖後fresh actor、CAS／防重／同交易audit保留；新角色能力不逐版人工核准。首次／外部契約變更仍需真consumer相容，dynamic後不回static-only或舊授權路徑。
- 業務不新增Org管理HTTP依賴；Org故障暫停配人，共享DB／IdP仍是依賴，不以舊ACL保底。保留原QA目的、合併等價驗證、重用有效證據；required CI及既有發布／回復執行器保留。本輪不執行正式migration、部署或正式資料寫入。

## 2026-08-30 Jenfu Platform Amendment

分類：`Human Confirmed / Intentional Replacement / Documents Only`

使用者確認 `4A / 5A / 6B`，下一輪確認 `1B / 2A / 3A`（本 ADR 對應 `7B / 8A / 9A`）、`4A / 5A / 6A`（本 ADR 對應 `10A / 11A / 12A`），再於本輪確認 `7B / 8A / 9A`（本 ADR 對應 `13B / 14A / 15A`），因此對本 ADR 的 future live integration 語意作以下有意取代：

1. `4A`：Phase 1 允許在同一 Cloud SQL logical database 由 OrgMaster 發布 `access_governance.v_effective_role_assignments_v1`，作為版本化唯讀 pull adapter。這不是 app 直接查詢 `organization`、`orgmaster` 或 local governance store 私有 table；app 只能以 app-scoped runtime DB role 經 `EntitlementRepository` 讀取自己的有效指派，且不得跨 schema DML。
2. `5A`：人類互動式共同IAM subject必須唯一對應active OrgMaster employee／principal。AI-PDM既有帳號保留Firebase UID與`pdm_user_id`納入inventory；human identity進mapping migration，shared account依2026-09-01 amendment退場。不得以email、姓名或員工編號單獨替換stable subject，也不得first-login自動建立employee。
3. `6B`：所有外部應用角色由具授權的角色管理者保存／發布後直接生效；Phase 1 不依 high-risk metadata 另設 maker-checker。risk metadata 仍須顯示及進 audit，但不構成第二人核准 gate。
4. 直接生效 audit 至少包含 actor、reason、before / after、employee / principal reference、application、role、scope、validity、catalog version、assignment version 與 timestamp。此政策不取代 AI-PDM 的 permission mapping、server enforcement 或任何領域審核流程。
5. DEV-037 local-only V2、published versions 與 QA/QC 保留為歷史證據；live view、既有使用者 migration 與直接生效閉環另由 DEV-040 追蹤，不能以 DEV-037 evidence 宣稱已實作。
6. `7B`：AI-PDM 既有 role 全部重設，不建立 role mapping、不匯入 OrgMaster，也不給全員預設角色。切換後只有 OrgMaster 已發布 assignment 是角色權威；legacy role 只能作 inventory／歷史對帳及依後續 retention 決策保存的資料。
7. `8A`：authority cutover 採 dry-run、exception 處理、短暫 freeze、分批 switch、session invalidation、reconciliation 與 rollback point。一次性全切與無期限 legacy / OrgMaster 雙權威都不採用。
8. `9A`：直接生效管理權採 app-scoped role administrator。管理員只能管理被授權 application；一般 OrgMaster admin 或其他 app 管理員不自然取得 AI-PDM 指派權。
9. `10A`：cutover 前可建立已驗證但待生效的 OrgMaster assignment；它只能在所屬 batch authority switch 時原子啟用，切換前不得出現在 effective view 或影響 AI-PDM authorization。
10. `11A`：先以涵蓋一般使用者、主管與管理員的小型 cross-role pilot 驗證登入、allow / deny、撤銷、session invalidation、audit、reconciliation 與 rollback；全部通過後才按部門分批擴大。
11. `12A`：AI-PDM legacy role 欄位於 cutover 後保留唯讀觀察，不得被 UI、API、job、repository 或 cache 用於授權；完成約定 observation window、簽核 reconciliation 與 rollback dependency release 後才可移除。
12. `13B`：OrgMaster super administrator 永久具有跨 app role-management override，成為 `9A` app-scoped 管理邊界的唯一例外。一般 OrgMaster admin、Portal admin 與 app-scoped 管理員仍不得跨 app；每次 override 必須有 reason、before / after、immutable audit 與即時安全告警，但不採 time-limited activation 或雙人取用。
13. `14A`：P0／P1 authorization mismatch或非預期擴權／失權零容忍。session refresh pending停止下一批並由durable outbox重試，不回滾已提交撤權；只有protected request仍出現錯誤授權才回到reviewed rollback point。rollback只能切回單一legacy authority，不得同時接受兩套權威。
14. `15A`：legacy role 自最後一批通過起唯讀保留 30 日或兩個 production release cycle，取較晚者；期限屆滿、OrgMaster 與 AI-PDM owner 簽核 reconciliation、無未解 P0／P1 且解除 rollback dependency 後才可 archive／remove。

本 amendment 取代下文原先把 live adapter 限定為 API／manifest／event，以及要求高風險外部角色另行申請／核准的 future target；不改變 OrgMaster 自有內部權限、publish authorization 或 app-owned permission authority。

## 2026-09-01 Account Identity Amendment

分類：`Human Confirmed / Intentional Replacement / Documents Only`

使用者確認`1B / 2A / 3D`，因此補充並取代「所有既有AI-PDM帳號均為employee principal」及「以泛用管理員帳號承接管理角色」的舊假設：

1. 每位互動使用者使用唯一、公司可管理的個人身分。需Gmail／Calendar者配置Google Workspace，只需內部系統者可配置Cloud Identity Free；個人Gmail只可作有owner、到期日與定期複核的遷移例外。
2. `employeeNumber`與姓名、部門一樣是可變attribute；登入若支援員工編號，只能把它解析到唯一managed identity，不能作canonical Employee ID、密碼或免MFA credential。
3. 移除泛用／共用「管理員帳號」類型。一般app-scoped role administrator與OrgMaster組織資料維護者直接把capability指派employee，使用日常個人identity；發布／撤權等敏感mutation要求近期re-auth／step-up、reason與before／after preview。
4. OrgMaster super administrator、cross-app override、授予管理能力，以及Workspace／GCP／Cloud SQL／Secret Manager／production deploy／traffic／authority switch等高權限行為，必須由同一employee下另一個person-specific `privileged_admin` principal行使。它採強MFA、較短session與最小權限，高權限不得自動傳播到同employee的其他linked identity。
5. `info@jenfu.com.tw`、`sales@jenfu.com.tw`等共用信箱不是employee principal，不得登入Platform／OrgMaster／AI-PDM、取得角色或被綁到任一employee；mail用途可保留為delegated mailbox、group或Collaborative Inbox，禁止多人共用密碼。
6. 現有AI-PDM `info@`採非破壞退場：先盤點實際使用者、補個人managed identities與employee roles、驗證mail／業務替代流程，再停用shared platform login並標記`retired_legacy_shared`。帳號與歷史actor保留，不刪除、不改寫。
7. 新Employee canonical ID目標為OrgMaster建立時一次產生的UUIDv7、不可變且不含姓名／部門／員編語意。既有semantic IDs的遷移方式已由同日`040-ID1 One-time Rekey Amendment`取代；production identity links只可指向完成直接rekey後的UUIDv7 Employee ID。

本amendment不改變`13B`「cross-app override capability永久存在」的決策；它新增的是誰可行使該capability及如何隔離personas。本輪不建立／停用帳號、不改Employee資料、不發布角色、不部署。

## 2026-09-17 Existing Google Primary Account Mapping Amendment

分類：`Human Confirmed / RD Implementation Ready / Intentional Replacement / Documents Only / OrgMaster Zero Provider Writes / Production Gated`

### Context

部分 Employee 已有公司管理的 Google Workspace 主帳號，例如張仕杰的 `jedchang0308@jenfu.com.tw`。強制另建 JFS 衍生帳號會產生重複 managed principal 與管理負擔，誤配付費 license 時還會增加成本。真正需要穩定的是 OrgMaster JFS 登入別名與 Employee↔Directory stable principal 關係，不是兩個可變登入名稱的字串相等。

### Decision

1. `JFS####`固定為OrgMaster current login alias；Google primary Email是既有公司managed principal的可變登入名稱。兩者分軸治理，不要求字串相同，也不得互相取代Employee ID、Directory key或Firebase key。
2. 初次連結改由具`orgmaster.identity.link`且為human privileged的管理者輸入完整公司Google primary Email。OrgMaster server正規化後以read-only Directory exact lookup驗證configured customer、primary Email、state與stable user ID；alias命中、不同customer、suspended、archived或已綁他人一律拒絕。
3. Browser不得指定或取得Directory customer ID、user ID、etag或credential。候選仍採opaque 256-bit、actor-bound、5分鐘、single-use lease；confirm前必須按stable Directory key live readback並比對candidate facts，通過後才可transaction link。
4. Employee number變更不要求Google Admin改名，也不因JFS／primary Email字串不同產生`identity_alias_mismatch`。Resolver始終沿既有managed relation，以最近成功驗證的primary Email作`login_hint`；舊JFS仍永久tombstone且generic拒絕。
5. Google Admin繼續擁有managed user、credential、MFA、rename、suspend、session與Workspace license；OrgMaster仍只有Directory read scope，provider write operation固定為0。Directory customer＋user ID、Firebase issuer＋subject、one-Employee／one-managed-identity、lifecycle、sync、admission與production gate均不變。
6. 本amendment有意取代同一ADR 2026-09-08 amendment第8、10、14點中「primary Email必須等於current衍生username」、「字串不一致即alias mismatch」及其衍生流程；其他條文保持有效。直接API、migration、UI、transaction與驗證契約由[DEV-049](../specs/DEV-049-existing-google-primary-account-link.md)維護。
7. 首次連結後的 pending identity 可在既有 admission／角色／lifecycle guard 下取得 login hint，但不是 active principal；經 verified token 與 live Directory read 完成 bind 後，必須重查 canonical admission 才能建 session。不以「必須先 active」阻斷首次登入，也不補造 mapping version。
8. 2026-09-17 技術主管修訂將 assignment revision 與 file CAS 分離，確定 receipt-first replay、typed repository DTO 與鎖內 authority 檢查；只補既有流程，不新增 provider service 或一般 rebind。具體工程契約僅在 DEV-049 維護。

### Consequences

- 已有`jedchang0308@jenfu.com.tw`的Employee可直接連結該principal，不需另建`jfs0005@jenfu.com.tw`。
- Email仍不是canonical key；未來Google Admin改名由stable-key readback更新last verified primary Email，不改Employee、JFS或principal relation。
- 現行DEV-047實作在DEV-049完成RD、QA/QC與另行release前仍是歷史／部署基線；本文件定案不代表產品或production已切換。
- 前版 DEV-049 closure 漏列的 source 缺口由該 spec §2 明列，仍待 RD／驗證；文件定案不是獨立 QC。Migration 012／013 與外部 activation 必須另依人類授權與 release 契約處理，不改 DEV-040 固定 001–011 的一般 app release。
- 本輪只修改受控文件，未修改程式、schema、Google帳號、授權、雲端設定、部署或traffic。

## 2026-09-08 Cloud Identity Baseline and Workspace Entitlement Amendment

分類：`Human Confirmed / RD Implementation Ready / Correction Review 2026-09-14 / RD Not Started / Intentional Replacement / Documents Only / Google Admin Full Identity Lifecycle / OrgMaster Zero Provider Writes / Production Gated`

### Context

2026-09-01 Account Identity Amendment已確立一人一個公司managed identity，但把Google Workspace與Cloud Identity描述成依工作需要配置的兩種帳號型態。當員工轉職、離職或復職時，這個語意容易被實作成帳號升級／降級、重建、改綁或第二principal，增加資料交接、識別連續性與稽核風險。

Google的授權模型允許同一managed user同時具有Cloud Identity Free與Google Workspace授權；移除使用者的Workspace授權後，免費Cloud Identity仍可保留。Workspace因此應被視為同一principal上的服務授權，而不是另一個員工帳號。移除Workspace授權可能造成資料損失，所以授權生命週期不能等同Employee或Position生命週期。

後續引導決策`1A／2A／3A`確認Workspace操作及初次Cloud Identity managed user／credential皆屬Google Admin；再以`4A／5A／6A`把既有principal的rename、suspend、reactivate、session與password recovery也全部外移，並固定OrgMaster只接受精確username初次link、以唯讀mismatch收斂員編改名。Round 13 `7A／8A／9A`進一步固定改名過渡期的新員編登入連續性、stale唯讀資料不單獨中斷既有合法存取，以及週期、事件與人工重新整理共用單一同步管線。OrgMaster只管理Employee、Jenfu應用角色／存取、Employee↔principal link與audit，並透過server-side最小read scope同步外部狀態。這是對初版amendment及DEV-047舊identity／license／lifecycle intents的Intentional Replacement，不改變Cloud Identity固定身分模型。

### Options considered

1. **維持Cloud Identity／Workspace兩種帳號型態**：延續既有選擇器，但會保留轉職時換帳號、改綁與雙principal誤用風險。
2. **全員只用Cloud Identity，完全排除Workspace**：身分最單純，但需要公司Gmail、Calendar或完整Workspace服務的人員無法使用，未來彈性低。
3. **全員使用Cloud Identity基礎，Workspace作同一principal選配授權**：身分永久且單一，服務按需求增減，兼顧成本、資料治理與未來彈性。

### Decision

採Option 3，並取代2026-09-01 Account Identity Amendment第1點中「依需要配置Google Workspace或Cloud Identity帳號」的語意：

1. 每位Employee最多一個`human_daily_managed`公司日常身分，固定以Cloud Identity作基礎；`JFS####`與`jfs####@jenfu.com.tw`只是受治理的Employee／登入alias。外部永久關係拆為Google Directory customer＋user ID與Firebase verified issuer＋UID兩個穩定鍵，由受治理bridge綁定；Employee ID、兩種外部ID、JFS與Email不得混用。
2. Google Workspace不是帳號型態，而是既有principal上的可選服務授權。新增／移除授權不得建立第二個daily principal、替換帳號、解除Employee關係或改寫歷史actor。
3. 身分狀態與Workspace授權狀態必須分軸治理。Employee／principal可以unlinked、awaiting first login、active、inactive或unknown；Workspace只作server-side自動同步的外部唯讀投影，至少區分未啟用、已啟用與結果未知，並帶來源、principal key、觀察時間及`fresh／stale／unknown`。管理者手動值不得成為權威，任一軸失敗不得偽造另一軸成功。
4. Position、部門、職務或Employee狀態改變最多顯示Google Admin待辦，不得在OrgMaster直接新增、移除、核准或阻擋Workspace，也不得suspend／reactivate principal或撤銷／復原Google session。Employee active→inactive後OrgMaster立即撤銷自身及Jenfu應用可控制的角色／存取；外部仍active時只顯示`identity_lifecycle_mismatch`，不回滾Employee。
5. Workspace license新增／移除及其Gmail、Calendar、Drive、storage、ownership、sharing、資料交接、匯出、留存、承接責任、核准與操作稽核全部由Google Admin／Workspace管理。OrgMaster不建立license intent、資料案件、責任欄位或fail-closed移除工作流，也不保存Workspace write credential／scope；外部變更只在成功readback後更新唯讀投影。
6. 現有Workspace使用者導入新模型時保留同一`issuer + subject`、username與Employee mapping，只補齊Cloud Identity基礎與Workspace entitlement投影；不得刪除再建立或以新principal模擬降級。
7. Cloud Identity managed user、invite、credential、password、rename、suspend、reactivate、session及Workspace license／資料mutation全部由Google Admin／identity provider持有。OrgMaster擁有Employee、Jenfu應用角色／存取、Employee↔identity mapping與link audit，只能以server-side read-only Directory search取得候選，經具權限者人工確認Directory stable key；Browser與workflow domain不得取得provider credential或建立任何write intent／API／worker。
8. 初次連結只接受provider username精確等於current `lower(employeeNumber)@jenfu.com.tw`的唯一managed candidate；不相符、找不到、多候選或已綁他人一律拒絕並導向Google Admin修正，不提供legacy／migration例外。employeeNumber後續可先在OrgMaster更正，外部username尚未改名時顯示`identity_alias_mismatch`；只有唯讀readback精確相符才清除，不建立rename intent或回滾Employee。
9. 「永久公司身分」表示principal跨職務與同一自然人復職持續且永不轉讓，不表示登入alias不可行政更正，也不代表Google帳號永不被停用。復職只恢復原Employee與current-position角色，外部帳號由Google Admin另行重新啟用，OrgMaster不建立reactivation intent或恢復舊session。
10. `identity_alias_mismatch`期間OrgMaster正常登入UI／resolver只接受新current `JFS####`短碼。Resolver必須先取得唯一active Employee，再沿既有`human_daily_managed` link解析同一immutable principal，並使用最後成功驗證的Google username完成identity-provider sign-in；舊`JFS####`在OrgMaster resolver保持tombstoned且generic拒絕。這不表示OrgMaster能控制Google／Firebase provider直接輸入舊Email或provider保留alias的行為。只有新username精確readback才更新投影並清除mismatch，principal與link不變。
11. freshness `stale`或最近attempt error不是authentication／authorization事實；最後可信Directory state為`present`時，不可只因read adapter outage中斷live IdP＋active Employee＋effective role皆成立的既有合法使用者。never-observed `unknown`不admit；可信`suspended／archived／missing`、Employee inactive或role revoke立即fail closed。stale／unknown不得建立新link、清除alias／lifecycle mismatch，或宣稱Google操作成功。
12. 外部唯讀同步採三種觸發：週期背景同步、link／employeeNumber／active-status commit後立即enqueue refresh，以及具權管理者由Employee明細發起「重新整理狀態」。三者共用同一server-side read-only adapter／projector與dedup、rate limit、backoff、freshness、telemetry規則；Browser永不直接呼叫Google。事件refresh失敗不回滾Employee commit，人工refresh request成功不等於provider狀態成功。現行工程參數由DEV-047直接spec固定，production quota／SLO不符時須回契約調整。
13. 初次人工確認只建立`directory_linked_pending_auth`，保存configured customer＋Google Directory `user.id`；不得預先捏造Firebase UID。首次live Google／Firebase登入時，以verified Firebase token、Google provider、verified Email及live Directory readback證明同一Directory user後，才原子綁定Firebase issuer＋UID並轉`active`。不得假設Firebase `sub`等於Directory `user.id`，也不得用Email作永久join key。
14. Google Directory candidate search只使用`admin.directory.user.readonly`。因`users.get`可由primary Email、alias或ID命中，初次link必須額外驗證回傳`primaryEmail`精確等於current衍生username；alias命中不得接受。
15. Google Workspace Licensing API公開scope為具license write能力的`apps.licensing`，不符合OrgMaster zero-provider-write最小權限邊界。本階段禁止取得或使用，Workspace entitlement只顯示`unavailable_by_policy／unknown`；不得以mailbox或其他間接欄位推測licensed／unlicensed。
16. DEV-047直接spec維持`RD Implementation Ready / RD Not Started`；2026-09-14 correction補齊登入client、pre-session router、永久reservation、current Employee producer、transaction fence與sync收斂。Registry只以Employee ID作extension key，不複製姓名／部門／職位／status；managed daily單一writer，legacy／person-specific privileged身分保留。文件Ready不代表source或獨立QC完成。
17. Managed admission由DB gate控制，不由Node flag決定。所有identity／Employee／governance／gate／support writer先鎖同一admission singleton，鎖內重讀authority；取代可能漏new bind／catalog phantom的per-key advisory方案。Owned legacy producer直接取active V3 policy identityLinks並join current Employee，不經舊snapshot-hash filtered view。Employee停用／移除同transaction失效所有前一可見legacy或managed principal，不能以managed gate=false略過legacy；Directory／quarantine／gate disable只處理managed。未完成receipt前不readmit。
18. Multi-app invalidation沿用owned core outbox及不變V1 wrappers，不修改舊access_governance object。Affected apps取old active與proposed active catalog聯集；同commit移除app仍必須送其event。Support可先以inactive row attestation，再由fenced writer啟用；所有新active app須有verified support，012初始legacy support也須在新writer服務前備妥。Receipt需證明mapping已移除時仍能更新原session epoch，不能只認function存在／零affected結果；跨repo不相容交由owner另立versioned contract。
19. Runtime不得保留繞過identity fence的artifact writer；`012`撤銷舊unfenced writer EXECUTE，只授權新fenced writer。Contract schema／manifest hash保持既有V1，managed producer以額外fixture證明相容。Production live managed mapping readback只能在DB gate開啟後進行，失敗時先關DB gate並完成invalidation，再回復traffic。
20. Candidate維持opaque capability；Firebase pair永久歸屬改由append-only table保存，seed現存draft／published歷史及managed records，後續writer封存old＋proposed pair，移除草稿不釋放。未保留的pre-migration歷史不虛稱可重建。Sync只一條管線：manual60秒dedup、domain rerun、最多5次lease attempts及跨instances共用Directory read budget；exact schema、routine及驗收只在DEV-047第11／16／20節維護。一般runtime無unlink／rebind／delete；release quarantine不影響Google帳號。

### Consequences and compatibility

- DEV-047流程取消Workspace／Cloud Identity帳號類型選擇器及「建立公司帳號」，改為Google Admin先建立、Employee明細只精確搜尋並「連結公司帳號」。找不到或username不精確相符時只提供Google Admin導引，不建立user或顯示credential。身分／Workspace區塊顯示自動唯讀狀態、來源時間與alias／lifecycle mismatch，並可以「重新整理狀態」要求共用同步管線重讀；沒有任何provider mutation入口或provider-write audit，link與refresh本身仍須留下OrgMaster audit／telemetry。
- DEV-045的Employee↔principal one-to-many投影、獨立`human_privileged`身分、identity-link single-writer、冪等與reconciliation基線保持有效；其local invite/create provider只作歷史／測試證據，不得升格為production Cloud Identity create。`human_daily_managed`新增singleton、Cloud Identity固定基礎及Google Admin-first語意，不回開DEV-045 local完成證據。
- 2026-09-01 amendment的person-specific privileged principal、shared mailbox非Employee principal、Employee canonical ID及個人Gmail例外政策均不變。
- Production activation仍須確認`jenfu.com.tw`控制權、Google Admin主責／備援operational owner、Directory read-only credential custody、live sandbox、provider quota／freshness SLO、每個active application invalidation support及production post-gate mapping／consumer readback；未完成I0～I6 evidence及release gate不得連線正式目錄、套用production migration或寫入production mapping。Workspace licensing readback在找到真正不具write capability的受治理來源前維持不可用；任何Cloud Identity／Workspace write能力皆不是OrgMaster依賴或交付。
- 直接契約：[DEV-047](../specs/DEV-047-permanent-managed-identity-link-and-login-alias.md)。外部依據：[Directory User](https://developers.google.com/workspace/admin/directory/reference/rest/v1/users)、[users.get](https://developers.google.com/workspace/admin/directory/reference/rest/v1/users/get)、[Directory scopes](https://developers.google.com/workspace/admin/directory/v1/guides/authorizing)、[Licensing resource](https://developers.google.com/workspace/admin/licensing/reference/rest/v1/licenseAssignments)、[Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)、[Google OIDC claims](https://developers.google.com/identity/openid-connect/reference)。

2026-09-14 correction只修正上述工程契約並同步DEV-047，未變更Human Decisions、產品程式、schema或production。Direct spec是API／physical schema／鎖序／UI／test的唯一詳細authority；本ADR只保留架構決策，避免重複規格漂移。RD依I0～I6實作及驗證後才可判Implementation Complete；production另需授權與evidence。

## 2026-09-01 `040-ID1` One-time Rekey Amendment

分類：`Human Confirmed / Intentional Replacement / One-time Exception / Documents Only`

使用者確認現有 OrgMaster Employee 資料可直接遷移乾淨，舊ID、舊organization version及舊ID追溯不是產品保留要求。因此取代上述Account Identity Amendment原先的additive bridge設計：

1. `040-ID1`只為非UUIDv7 Employee產生新UUIDv7；既有有效UUIDv7原值保留。workspace、governance、management-method中所有受影響reference依同一execution plan重寫。
2. 輸出只保留一份新V8 canonical baseline；產品不保留legacy-ID mapping、semantic-ID alias、雙讀resolver、舊organization version或舊Employee-ID audit chain。
3. old→new mapping只能短暫存在task-owned migration context與rollback snapshot，不可出現在產品資料、一般evidence或Platform reconciliation receipt。
4. 一次性豁免只取代Employee-ID／organization baseline的retention策略；不取代`info@`共用帳號非破壞退場、AI-PDM actor資料、legacy-role observation window或分批authority cutover。
5. 實際apply仍需source freeze、全reference closure、repo外敏感execution plan／rollback snapshot、maintenance sentinel、crash-recovery journal、session revoke、restart readback與cleanup receipt。local JSON三個store沒有共同transaction，不宣稱單一commit point；任一unknown reference或partial write均fail closed並整體rollback，不以豁免理由降低操作安全。

權威exact schema、file allowlist、commands、recovery與QA／QC見`ai-doc/specs/DEV-040-jenfu-platform-entitlement-user-integration.md`第20節。本修訂只更新文件，不代表已遷移資料、已建立identity link、已部署或已release。

## 2026-09-01 Position-to-Application-Role Amendment

分類：`Human Confirmed / Compatible Refinement / Documents Only`

使用者選擇`User → Position → Application Role → Permission`，不採`User → Position = Role → Permission`。此amendment細化「組織異動與角色指派之間的可追溯治理」，不改變app-owned role／permission或OrgMaster assignment authority：

1. Position是OrgMaster組織事實，Application Role是外部app能力包；兩者保有不同stable ID與生命週期。禁止依職位名稱、部門名稱或同名role字串自動授權。
2. OrgMaster保存versioned Position-to-Application-Role recommendation policy；只有OrgMaster內部治理能力`orgmaster.position_role_recommendation.manage`可修改，單純Position／組織資料維護權及AI-PDM app administrator均不包含此能力。
3. Employee取得Position時只更新可檢視的組織投影，不產生entitlement。app-scoped role administrator必須在AI-PDM「角色能力」經BFF檢視Role、permission摘要、scope、validity、risk、before／after與reason並發布，才形成有效Employee-to-Application-Role assignment。
4. 一個Position可建議零到多個Role，多個Position可重用同一Role；兼任、代理、外部專員與個人例外仍以Role assignment＋scope＋validity表達，不建立Employee-to-Permission直連。
5. Position改名不改Role／Permission；新增Position或mapping擴權不自動授權。position-based assignment的來源Position assignment失效時，effective entitlement與受影響session／cache必須fail closed；manual assignment不連帶撤銷。
6. Policy變更不回寫歷史published assignment，只建立新建議與需複核清單。current phase不啟用任何低風險Role全自動provisioning；未來如需自動化須另做Human Decision Gate、reconciliation與rollback。
7. 對外effective assignment view維持既有V1欄位；管理UI另只透過app-scoped role capability projection取得必要的Position／Employee、recommended／adopted／assigned與source摘要。完整provenance／audit仍屬OrgMaster私有資料，不開放AI-PDM直接讀表。

完整跨系統契約見[Jenfu Platform DEV-005](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/99f37e82ee1c72a6c7b8525d4567c50d8b8785c0/ai-doc/specs/DEV-005-position-derived-application-role-assignment.md)。`#效用理論`

### RD Implementation Ready refinement

本 amendment 的實作邊界已在 Platform DEV-005 與 OrgMaster DEV-040 §21 固定；以下條款是本 ADR 的相容細化，不另建第二套 authority：

1. AI-PDM current target catalog固定為`ai-pdm.role-catalog.2026-09-03.v3`，依序包含`role-rd`、`role-rd-manager`、`role-qa`、`role-manufacturing`、`role-production-planning`、`role-procurement`、`role-external-specialist`、`role-pdm-admin`、`role-system-admin`九個stable ID，exact SHA=`46376639b7aec06798786b9d1a113ba604cf90ca31541a9464ecce7a49d116c8`；`role-document-admin`與已退役`bom.review.*`不在active catalog。OrgMaster只保存帶vendor-lock的唯讀snapshot與reference，不可修改role或permission內容。request time以AI-PDM active catalog作policy authority；assignment catalog version只作provenance，version不同本身不deny，missing／retired／code drift／subject-scope不相容才deny。
2. Current Phase的scope只接受：一般內部role=`workspace`；`role-external-specialist`=`project`、manual direct，使用零department／零Position的active Employee identity anchor並必須有另一位active internal sponsor／review metadata／finite hard expiry；`role-system-admin`=`global`、`subjectKind=principal`且只可直接指向同employee的active `human_privileged` principal。External與system admin均禁止Position recommendation／delegation；system admin另禁止self-assignment與employee-wide傳播。AI-PDM尚未具備一致的department resource evaluator，因此不得以文件宣稱department scope已受server enforcement。
3. `GovernanceDocumentV3`新增versioned `positionRolePolicies`、`applicationPositionAdoptions`、`managementGrants`與assignment provenance；assignment另固定`basis=manual|position_adoption`、`subjectKind`及`targetPrincipalId`。Target V3不保存per-employee recommendation ID／accept／dismiss decision或legacy basis；未上線local foundation在`005-S2`前刪除／重構並重建fixture，不建立production migration相容層。
4. Assignment生命週期分為兩軸：immutable published assignment的`active | revoked`與依authority source即時計算的`pending | active`。來源Position assignment失效時只關閉該position-based assignment；manual assignment不受連帶撤銷。
5. 每一Employee／application在任一request只可由`legacy`或`orgmaster`單一authority source決定，不做business request雙讀或union。切換／撤權順序固定為validation／CAS成功、authority mutation＋durable outbox同transaction commit、再呼叫Platform employee→principal auth-epoch refresh。Platform outage保留pending outbox並停止下一批，但不得回滾已提交撤權或讓舊role繼續effective。
6. 管理能力授予principal而非只授予Employee，以隔離daily與privileged persona；`ai-pdm.position_adoption.manage`與`orgmaster.position_role_recommendation.manage`分離，高權限role禁止self-assignment。Position／組織資料編輯權不隱含role-management capability。
7. 實作順序固定為Platform migration`002`、AI-PDM migration`055`、OrgMaster migration`005`；候選／切換前gate失敗保留legacy authority，已提交撤權後的refresh故障則由outbox重試，不以回復legacy重新擴權。
8. AI-PDM BFF read model只合併`GET /applications/ai-pdm/role-capabilities/{stableRoleId}`與AI-PDM active catalog；四個mutation route收斂為preview／publish兩個facade，以operation discriminator保留兩種交易。OrgMaster只發布`orgmaster.application_projection.changed.v1`，AI-PDM透過cursor change feed at-least-once拉取；gap／expired時full projection reconciliation，event不作授權依賴。

狀態：`RD Implementation Ready / RD Not Started / Documents Only / Production Release Gated`。本段不代表schema、程式、資料、runtime或release已變更。

## 2026-09-02 System Administrator Privileged Governance Amendment

分類：`Human Confirmed / Compatible Security Refinement / 009-S0～S4 Local-Isolated Complete / Targeted QA-QC PASS / 009-R1 Release Gate Required / Production Release Gated`

使用者確認不把 AI-PDM `system_admin` 移出 OrgMaster 治理，而是把它從一般 Position／Employee 指派流程抽離，建立 exact privileged principal 的單一路徑：

1. OrgMaster 保留 `human_privileged` principal admission、`system_admin` assignment／revoke／version／audit authority；AI-PDM 保留 role／Permission mapping 與每個 protected request 的最終 Allow／Deny。這是控制面與資料面的分工，不是雙權威。
2. OrgMaster 不新增獨立頁面；既有「角色指派」選到 `role-system-admin` 時，隱藏一般 V2 表單並就地顯示「特權設定」。validation、command 與 generic publish path仍不得接受該角色；固定回 `PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED`。
3. 共用role selector可列出`system_admin`作mode trigger，但UI、V2 validation與command guard必須共用同一full-policy classifier；只有role identity、active／assignable、critical risk、principal／cross-app tier、global-only scope及recommendation／delegation=false全部一致才進privileged renderer。任何缺欄或drift固定`CATALOG_ROLE_CONTRACT_MISMATCH`，不得回退一般表單。歷史V1 snapshot不回填、只讀；current bundled／live adapter必須保留完整canonical role metadata。
4. `system_admin` 只接受 `basis=manual`、`subjectKind=principal`、`scope=global`、exact active `human_privileged` admission。Browser 只傳 `principalAdmissionId`；server 經 active identity link解析 `targetPrincipalId`，不接受 raw issuer／subject／fingerprint，也不把權限傳播到同 Employee 的 daily principal。
5. Phase 1維持既有決策：不新增 maker-checker、限時啟用或倒數等待；grant／revoke仍須 exact privileged actor、近期強驗證、非空 reason、before／after、immutable audit與 durable security alert intent。近期強驗證重用verified OrgMaster session；`authenticatedAt`只取provider `auth_time`，AAL2且距server commit不超過5分鐘，不另建step-up receipt／store。Self-grant拒絕；初始零管理者只能走 reviewed release bootstrap。
6. V2→V3 migration對一般role補employee subject；既有V2 `system_admin`不得猜測principal或grandfather，進 `SYSTEM_ADMIN_PRINCIPAL_REQUIRED` exception且產生零effective row。
7. OrgMaster不可用時只凍結治理mutation。AI-PDM runtime只讀Tier-0 app-filtered effective entitlement，不同步呼叫OrgMaster HTTP；AI-PDM可永久顯示last-known-good holder snapshot，但必須標示authority資料時間且不得拿snapshot參與授權或mutation precondition。
8. AI-PDM `system_admin`頁不顯示「尚未採用職位」或Position控制，只顯示「由 OrgMaster 管理」、redacted特權身分、資料時間與前往既有「角色指派」的導引。principal role計數單位是「特權身分 N 個」，不是自然人數。

跨系統權威契約見[Jenfu Platform DEV-009](https://github.com/jedchang0308-jenfu/Jenfu-Platform/blob/99f37e82ee1c72a6c7b8525d4567c50d8b8785c0/ai-doc/specs/DEV-009-system-admin-privileged-principal-governance.md)；OrgMaster direct implementation contract見DEV-040 §23。`009-S0～S4`已完成local／isolated implementation與targeted QA-QC；S1 PostgreSQL、S2 OrgMaster normal-path browser、S3 AI-PDM aggregate與S4 cross-repo均有frozen report／candidate SHA，S4另逐檔驗章S1～S3 receipt。此狀態不代表production schema已apply、真實principal／grant已建立、bootstrap、deploy或release已完成；下一步固定為`009-R1 Release Gate Required`。

## 2026-09-17 DEV-050 App-local Managed Login Amendment

分類：`App-scoped Additive Contract / Architecture Finalized R2 / Local Implementation Complete / QA-QC Passed / Production Gated`

DEV-050 將 OrgMaster app-local managed login 收斂為 token-first，不改本 ADR 的角色目錄與角色指派 authority：

1. JFS員工編號與公司primary Email只是在Google認證完成後核對「token所證明的本人」，不是credential、principal key、角色或admission authority；不得用它們pre-auth搜尋他人mapping。canonical identity仍是Firebase issuer＋subject與Google Directory customer＋stable user ID。
2. Browser直接把Firebase ID token與本次identifier送既有session endpoint；OrgMaster以stable Directory key讀本人mapping。HMAC login attempt、60秒app TTL、Email／員編resolver與公開存在性查詢均不採用。
3. OrgMaster session admission 必須符合 active Employee、published active OrgMaster application、active global role，以及來源 identity 的 admission／observation／lifecycle。共用 `v_active_principal_mappings_v1` 也提供其他 app 使用，**不得**把 OrgMaster role gate 加到該 shared view。forward migration 014 改為新增 `orgmaster_contract.v_orgmaster_session_principals_v1`（`orgmaster.session-principal.v1`、八欄），從 shared identity 與同一 published governance 投影，只授權 OrgMaster runtime SELECT；OrgMaster principal repository 改讀它。001～013、shared rows／ACL 及 owner 公開契約不變。
4. App-local session request有identifier時必須先完成本人核對，再重查canonical principal與auth epoch；任何失敗不得降級成legacy登入。無identifier只保留既有canonical登入，不完成pending first-bind。
5. Platform `jenfu.managed-login.v1` owner request／response、caller verification、Google Admin外部生命週期、zero-provider-write及SSO handoff boundary不變。這是OrgMaster內部session authorization hardening，不新增跨應用write或第二權限權威。
6. Email 必須由 private 同快照 repository read 建立 token＝live＝stored 的相等關係；兩組各自相等不足以證明一致。沿用既有 write／receipt，但依 SQL revision-before-receipt 順序作最多一次受控重讀重試；不抽帶 optional role callback 的 shared core。

權威實作契約見[DEV-050](../specs/DEV-050-dual-identifier-managed-login.md)。R2 取代本段先前的「replace shared view／compatible restriction」方案及過度的 closure PASS；新 view 是 additive，public alias 退場則是明示 app-local 相容性變更。migration 014、產品、contract／PG／browser／full regression 與 build 已完成本機驗證；provider、正式 DB、deploy 與 release 仍須另行授權與 gate。

## Context

DEV-027 local MVP 依原 `1B` 把 OrgMaster 建成 Application Role、Permission、Role-Permission mapping、Scope、Delegation 與 Approval Policy 的可編輯 policy authority。這可以在單一 local sandbox 驗證授權與 reviewer resolver，但若 OrgMaster 未來連接多個應用，每個應用的 action、risk、permission code、角色組成與領域審核語意都不同。

讓 OrgMaster 人工定義外部應用的 Permission 或 Role-Permission mapping，會造成下列問題：

- 外部應用改版時，OrgMaster catalog 可能過期或錯誤擴權。
- OrgMaster 必須理解每個外部系統的內部功能與敏感操作，形成跨產品耦合。
- 外部應用仍必須在自己的 server boundary enforcement，卻可能與 OrgMaster 的角色定義產生雙重權威。
- 「角色分配審核」與「AI-PDM 領域文件／BOM／發布審核」容易被混為同一種 approval。

原始ADR當時只授權修改OrgMaster；2026-09-01本輪已取得跨repo開發文件同步要求，因此只同步AI-PDM active spec／task／documentation map的相容性amendment。產品程式、schema、角色、權限、資料與runtime仍未授權修改，不宣稱live catalog sync或實際授權已完成。

## Options considered

1. **OrgMaster 集中定義所有外部角色與權限**：單一 UI 最集中，但 OrgMaster 必須跟著每個系統的權限細節改版，並形成雙重權威。
2. **外部系統擁有角色／權限目錄，OrgMaster 集中治理角色指派**：各系統保有領域語意與 enforcement，OrgMaster 統一回答誰在何種範圍與期間取得哪個角色，責任清楚且可擴充。
3. **外部系統同時擁有角色定義與人員指派**：耦合最低，但每個系統重複維護員工／組織對應、到離職撤權與指派稽核，失去 OrgMaster 的組織治理價值。

## Decision

採 Option 2：**角色目錄聯邦、角色指派集中治理**。

### 外部應用（包含 AI-PDM）擁有

- Application Role 定義、穩定 role code／ID、說明、狀態與可指派性。
- Permission catalog、Permission 的操作語意與風險等級。
- Role-Permission mapping。
- 該應用的領域審核政策、工作項、核駁決策、交易 audit、冪等與 domain apply。
- 所有敏感 API／資料操作的最終 authorization enforcement。

### OrgMaster 擁有

- 共用 IAM `issuer + subject UID` 與 OrgMaster employee／principal mapping。
- 員工到外部 Application Role 的 assignment。
- assignment 的 scope、有效期間、撤銷／重新啟用與角色代理；這些都是角色指派治理資料，不改寫外部 Permission 語意。
- 外部角色指派由具授權的角色管理者直接保存／發布；Phase 1 不依風險另設 maker-checker。OrgMaster 擁有發布版本、risk metadata 與 governance-change audit。
- 組織異動、到離職與角色指派之間的可追溯治理，但不得用職稱、部門或同名字串自動授權。

### 目錄與整合契約

- OrgMaster 對外部 Application Role 目錄只讀；UI 不提供新增、刪除或 Permission Matrix 編輯。
- 外部目錄必須帶來源 application、catalog version、stable role ID／code、display name、status、assignable 與必要風險提示。未知、停用、不可指派或版本無法確認時 fail closed。
- OrgMaster 可以保存具來源與版本的唯讀 catalog snapshot／manifest，但它是同步快照，不是第二份可編輯權威。
- OrgMaster 自己是 `orgmaster` application 的 owner，因此 OrgMaster 內部系統角色／權限仍由 OrgMaster 定義及 enforcement；外部角色目錄規則不反向移除自我治理能力。
- Phase 1 assignment consumption 採同一 logical database 的 `access_governance.v_effective_role_assignments_v1` versioned read-only view。它是正式 pull adapter；禁止讀取 OrgMaster 私有 table、跨 schema DML 或瀏覽器直連。若未來拆 database／instance，改用版本化 API／event projection，但不得改變 `EntitlementRepository` 上層語意。
- AI-PDM 未修改前，OrgMaster 可使用明確標示來源／版本的本機唯讀 fixture 驗證指派 UI，但不得宣稱角色已同步或在 AI-PDM 生效。

## Consequences

- OrgMaster 的 Application Role 畫面改為「外部角色目錄唯讀＋角色指派」，不再是外部權限設計器。
- OrgMaster 的角色指派／撤權由授權管理者直接生效並稽核，不建立外部角色 maker-checker；AI-PDM 文件、BOM、發布或其他領域審核仍由 AI-PDM 定義與執行。
- DEV-027 現有 AI-PDM role／permission seed、Permission evaluator、reviewer resolver 與 Permission Matrix domain commands保留為已完成 local MVP 的歷史實作證據，但不再代表 future target authority。
- DEV-027／035 的既有 QA/QC 只能證明當時 local V1 delivery path，不能作為新責任邊界已實作的證據。
- 後續 OrgMaster-only 產品重整由 DEV-037 追蹤；其 `RD Implementation Ready / RD Not Started` 契約已固定於 `ai-doc/specs/DEV-037-external-role-catalog-assignment-governance.md`，QA／QC 位於 `ai-doc/qa/DEV-037-external-role-assignment-validation-plan.md`。RD 只可依 V2 非破壞 migration／recovery 與 file allowlist 修改 OrgMaster，不直接刪除既有 V1 bytes、歷史 published snapshot或 audit。

## Migration / compatibility impact

- 原始ADR只修改OrgMaster；2026-09-01 Position amendment另同步Platform與AI-PDM開發文件，但不修改任何產品程式、local governance store、schema、角色／權限資料或runtime。
- DEV-037 的既有published policy／audit／snapshot繼續作為當時local V2 evidence，不回寫成live-integration已完成；但`040-ID1`的新canonical baseline依上述one-time exception只重建當前有效業務語意，不將舊Employee-ID history帶入產品。
- 未來 OrgMaster 重整至少需處理：external catalog source metadata、唯讀 UI、禁止外部 role／permission mutation、assignment reference validation、catalog stale／missing recovery 與現有 draft／published version 相容策略。
- live AI-PDM integration 已獲准納入平台開發規劃，但本 amendment 只授權修改開發文件。Human Decision Gate與DEV-005 Implementation Readiness已完成；catalog delivery、view DDL／grant、identity migration、app-scoped capability、privileged principal、P0／P1 detector、failure mode與cutover／rollback contract以Platform DEV-005及DEV-040 §21為準。狀態是`RD Implementation Ready / RD Not Started`；production migration、authority activation、deploy與release仍須另行授權。
