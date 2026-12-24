# OrgMaster shared-database migrations

This directory owns the OrgMaster portion of the DEV-010 shared PostgreSQL database.

ERP pilot source alignment (2026-12-11): master now owns `092_dev057_projet_scoped_principal_admission.sql`. The earlier committed, unapplied ERP visibility candidate `092_dev057_erp_portal_visibility.sql` is retained as an immutable historical source asset and is not included in the production manifest. Subsequent ERP visibility delivery uses `093_dev057_erp_portal_visibility.sql` with identical SQL bytes. The already-applied staging 008 checksum and definition remain unchanged; its owner reader resolves the new 093 path. No production migration is authorized by this alignment.

ProJED source candidate (2026-11-19): the unchanged master release prefix contains 60 entries through 064. Unpublished ProJED drafts were renamed to 065–067 with unchanged SQL bytes; their dedicated append mode accepts only the exact 60–63 ledger prefixes. The current profile has 63 entries. These files have not been applied to production.

## Boundary

- Owned schemas: `orgmaster_core`, `orgmaster_contract`.
- Other applications' `*_core` schemas are private.
- Cross-application access uses versioned `*_contract` objects only.
- Applied migration files are immutable; corrections use a new forward migration.
- Application-owned objects must not be created in `public`.
- Runtime identities never receive owner, DDL, or migrator privileges.

## New migration header

Start every migration after `010` with this searchable header:

```sql
-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: none
-- compatibility: backward-compatible
```

List both owned schemas when needed. For a contract change, replace `none` with the versioned contract identifier and use `additive` or `new-version`. A destructive contract retirement additionally requires `-- governance-review: DEV-NNN` or `ADR-NNN`.

Run the lightweight check before completing the change:

```powershell
npm run check:db-boundary
```

The default check validates future migration files and staged migration changes. CI can compare committed changes with `npm run check:db-boundary -- --base=<base-ref>`.

Migration 020 is the DEV-055 bounded correction for current projections. It may replace only the three existing `orgmaster_contract` read-only views named in the DEV-055 spec; the historical `access_governance` compatibility layer remains immutable.

Migration 024 is the DEV-057 principal-first producer change. It owns the permanent principal/alias history, authority v2 command and readback, and the typed account admission used by effective AI-PDM grants and Portal visibility. Migrations 001–023 remain immutable; owner release packages must use the 024 source and applied hashes from the controlled profile.

Migration 025 publishes `orgmaster_contract.v_ai_pdm_principal_effective_grants_v2` and its source-controlled contract manifest. The new view computes effective grants once per uniquely admitted `principal_id` and does not expose provider issuer or subject. It retains 024's grant policy while v1 consumers migrate; v1 retirement requires a later forward-only cleanup after consumer and recovery readback. The owner release profile binds exact 001–025 source and applied hashes.

Migration 026 corrects the published-policy path used by the v2 OrgMaster session principal view without editing migration 022. Migration 027 publishes the exact principal cutover-source manifest and grants only `jenfu_ai_pdm_migrator` SELECT on the existing versioned manifest view. It does not change identity, assignment, authority, or session data; the controlled owner release accepts only the 026-to-027 append.

Migration 028 is a local DEV-057 candidate for `orgmaster_contract.v_ai_pdm_principal_effective_grants_v3`. It retains the published governance, typed account, ownership, scope, delegation and validity fences of v2 while removing the per-employee `v_ai_pdm_entitlement_authority_v1` join and `authority_version` output. It creates a new versioned manifest row and leaves v2 and all historical authority data intact. Disposable PostgreSQL producer QC passes; the AI-PDM consumer, exact owner release profile and Production readback are still pending, so 028 is not yet an executable Production release package.

Migration 047 adds typed AI-PDM Principal readers and shares the live V1/V5 projection without removing the legacy ABI, validation, or request freshness. It is formal manifest order 43; local046/bootstrap071 remain separate. See DEV-070 §25.

Migration 053 keeps the existing FMS v4 point reader signature and adds
`orgmaster_contract.read_fms_principal_admission_v2(text,text)` (issuer,
subject) and `orgmaster_contract.read_fms_principal_display_profile_v1(text,text)`
(Principal, Employee). The latter returns an optional name for a currently
FMS-qualified exact pair. The existing enumeration, admission and display
views remain available. The active artifact publication and its indexed facts
commit together. Reads still evaluate expiry and lifecycle delivery state.
Formal manifest order 49 appends to the unchanged 48-entry predecessor.

> Migration 054 adds a restricted publication status check over the active
  workspace and FMS catalog facts. A published catalog may have zero qualified
  principals. JF-FMS distinguishes that case from missing or ambiguous
  publication without enumerating other principals.

> Migration 055 adds an optional self-display reader for a unique active
  issuer/subject and matching Principal/Employee pair. JF-FMS authenticates
  the cookie and checks Platform revocation before invoking it. The lookup
  reads name metadata without evaluating financial assignments or grants.

ERP production source alignment (2026-12-11): master now owns formal `093_dev057_scoped_employee_relationship_deadlines.sql`. Retain all earlier ERP 090/092/093 candidates and applied staging001-008 unchanged. The ordinary production profile stays at its exact 90-entry master generation. Only the explicit ERP append recipe adds `094_dev057_erp_expense_authority.sql` and `095_dev057_erp_administration_catalog.sql`, with the earlier formal 092/093 dependencies when absent. It preserves an exact reviewed 88/89/90-entry prefix, never renumbers an applied ledger, and requires the ERP owner lifecycle contracts first. No production operation was executed by this source alignment.

ERP late admission (2026-12-14) supersedes the 12/11 prefix above. After the exact 118-entry profile including DEV-074, the ERP-only full release appends 124, 094, 095, 125 and 126 in ledger order 119–123. Each commit must leave the existing Portal readable. See [DEV-057](../../ai-doc/specs/DEV-057-identity-and-grant-contract-boundary.md#erp-after-login-1214). Never sort these by filename.

### 平台超管統一權限（DEV-070 / Platform DEV-022，138、139、140）

候選模式 `--dev070-unified-root-append` 限完整發布，只能在 137 號已核對的 134 筆之後依序追加第 135 至 137 筆。來源與執行雜湊、前綴、授權及收據由原有執行器驗證，拒絕混合模式、單獨遷移及重送。若中斷在第 135 或 136 筆，僅允許執行器核對已提交前綴後續行剩餘遷移。後續沿用已採用的 137 筆。測試入口為 `node --test scripts/dev070-unified-root-migration.test.mjs`。目前僅隔離驗證。回復應用時保留已套用遷移，跨站權限回復須另行核准前向修正。

### ProJet 本人中文姓名查詢（DEV-057，137）

`orgmaster_contract.read_projed_employee_name_v1(text,text)` 僅回傳有效的 Principal、Google subject 及員工連結一致的顯示資料。不得作為授權依據。既有查詢與授權保留。ProJet 只在建立工作階段時讀取，無中文姓名時維持原暱稱。

`npm run deploy:production -- --dev057-projet-name-append` 限完整發布，沿用保護分支、來源 QC、工具映像輪替、既有權限與收據檢查。只接受已封存的 133 筆至 136 號基線，追加指定來源與執行雜湊的 137 號一筆。拒絕混合模式、截短或篡改前綴、錯誤授權與單獨遷移。後續一般發布沿用已核對的 134 筆，禁止重送。回復應用流量不回退資料庫。測試見 scripts/dev057-projet-name-migration.test.mjs。

若正式登入驗證憑證已由負責人另行輪替，137 僅接受同一發布同時指定已封存的工具與驗證收據。檢查來源、前版、版本、憑證證據、工具摘要及即時 Job 讀回，缺少配對或漂移即停止。此情境不沿用 AI 接線既有兩筆遷移的重播權限，仍僅允許從 133 筆追加 137 一筆。

本次基底映像修補後若沿用 v25，僅接受 73ab0186c6fc 所封存的兩份固定收據，預備階段仍核對來源祖先、工具輸入及基礎設施等價、正式工作流程與 Job 讀回。新應用映像須另行通過原始掃描。

### DEV-023 managed staging

Staging ledger 009 and 010 pin the observed PostgreSQL 17.12 server, the exact nonprod OrgMaster migrator, jenfu_stg and its DEV-010 staging marker. The older 001 through 008 sources keep their original 17.10 guards. These additions do not enter the main ledger. 009 grants the existing NOLOGIN FMS and ProJet roles only the required contract readers. 010 uses the current active governance artifact directly because the STG owner has no 115 materialization. Neither migration publishes assignments, catalogs or an epoch.

Use the disposable OrgMaster test-dev023-local-readers fixture with ORGMASTER_DEV057_PROJED_ROOT and ORGMASTER_DEV057_PDM_ROOT set to the tested sources. It checks reader DDL, cross-app denial, unknown identity and session rejection. The managed job separately verifies both ledger prefixes and the immutable source digests in one owner transaction. Retain both applied entries during traffic rollback.

011 retains the PostgreSQL 17.12 staging fence. It scopes the existing session-principal v2 view by issuer and subject without picking a winner. It rechecks the canonical 101 session decision without caching and returns the live epoch to the native caller. No Portal visibility function, principal binding or existing reader changes. Run node scripts/test-dev023-staging-session.mjs to compare both results in a disposable database.
