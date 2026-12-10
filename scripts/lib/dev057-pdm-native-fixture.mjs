import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'

// Minimal PDM storage foundation, equivalent to its first-login PostgreSQL
// fixture. Admission, first-login and revocation functions are actual PDM SQL.
export async function installPdmNativeFixture({admin,handle,pdmRoot}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  await admin.query(`CREATE SCHEMA ai_pdm_core AUTHORIZATION jenfu_ai_pdm_migrator;
    ALTER SCHEMA ai_pdm_contract OWNER TO jenfu_ai_pdm_migrator;
    CREATE TABLE ai_pdm_core.companies(id text PRIMARY KEY,company_code text,company_kind text,display_name text);
    CREATE TABLE ai_pdm_core.users(id text PRIMARY KEY,company_id text NOT NULL REFERENCES ai_pdm_core.companies(id),
      display_name text NOT NULL,email text UNIQUE,password_hash text,role text NOT NULL,
      account_status text NOT NULL,system_role_enabled integer NOT NULL,
      account_status_changed_at timestamptz,account_status_reason text,UNIQUE(id,company_id));
    CREATE TABLE ai_pdm_core.principal_identity_operations(operation_id text PRIMARY KEY,operation_kind text,
      input_hash char(64),cohort_hash char(64),result_json jsonb,committed_at timestamptz DEFAULT clock_timestamp());
    CREATE TABLE ai_pdm_core.principal_accounts(principal_id text PRIMARY KEY,pdm_user_id text UNIQUE,
      employee_id text NOT NULL,account_type text NOT NULL,company_id text NOT NULL,
      account_status text NOT NULL,system_role_enabled boolean NOT NULL,
      lifecycle_version bigint NOT NULL DEFAULT 1,profile_version bigint NOT NULL DEFAULT 1,
      session_invalid_before timestamptz,minimum_assurance text NOT NULL DEFAULT 'aal1',
      FOREIGN KEY(pdm_user_id,company_id) REFERENCES ai_pdm_core.users(id,company_id),
      UNIQUE(pdm_user_id,principal_id));
    CREATE TABLE ai_pdm_core.principal_identity_cutovers(pdm_user_id text PRIMARY KEY,
      principal_id text UNIQUE,status text,source_hash char(64),operation_id text,
      activated_at timestamptz,FOREIGN KEY(pdm_user_id,principal_id)
        REFERENCES ai_pdm_core.principal_accounts(pdm_user_id,principal_id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TABLE ai_pdm_core.role_catalog_publications(application_id text,catalog_version text,status text);
    CREATE TABLE ai_pdm_core.role_priority_versions(status text,priority_json text);
    CREATE TABLE ai_pdm_core.principal_session_records(principal_id text,session_id_hash text,
      principal_auth_epoch bigint,authenticated_at timestamptz,expires_at timestamptz,
      revoked_at timestamptz,revoke_reason text,PRIMARY KEY(principal_id,session_id_hash));
    INSERT INTO ai_pdm_core.companies VALUES('company-jenfu','JENFU','business','Fixture company');
    CREATE ROLE unified_pdm_runtime LOGIN; GRANT jenfu_ai_pdm_runtime TO unified_pdm_runtime;
    GRANT USAGE ON SCHEMA ai_pdm_core TO jenfu_ai_pdm_runtime;
    GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_ai_pdm_migrator;
    GRANT SELECT ON ai_pdm_core.users,ai_pdm_core.principal_accounts TO jenfu_ai_pdm_runtime;`)
  for(const {tablename} of (await admin.query("SELECT tablename FROM pg_tables WHERE schemaname='ai_pdm_core'")).rows) {
    assert.match(tablename,/^[a-z_]+$/)
    await admin.query(`ALTER TABLE ai_pdm_core.${tablename} OWNER TO jenfu_ai_pdm_migrator`)
  }
  for(const name of ['104_dev121_principal_session_revocation.sql','113_dev121_principal_login_state.sql']) {
    await admin.query(await readFile(resolve(pdmRoot,'db/postgres',name),'utf8'))
  }
}
