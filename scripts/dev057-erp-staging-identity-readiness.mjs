#!/usr/bin/env node

import pg from 'pg'

const PROJECT = 'jenfu-platform-nonprod'
const DATABASE = 'jenfu_stg'
const MIGRATOR = 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
const RUNTIME = 'erp-v5-runtime@jenfu-erp-v5-pilot.iam'
const MARKER = 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
const REQUESTED_EMAILS = Object.freeze(['dani@jenfu.com.tw', 'dani001@jenfu.com.tw'])
const ERP_READER = 'orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)'
const MAX_CONNECT_ATTEMPTS = 5
const CONNECT_RETRY_DELAY_MS = 1000

function fail(code) {
  const error = new Error(code)
  error.code = code
  throw error
}

function isKnownConnectionTimeout(error) {
  return error?.code === 'ETIMEDOUT' ||
    /^(?:timeout expired|connection terminated due to connection timeout)$/iu.test(
      typeof error?.message === 'string' ? error.message.trim() : '')
}

function isRetryableConnectFailure(error) {
  return ['ECONNREFUSED', 'ECONNRESET'].includes(error?.code) || isKnownConnectionTimeout(error)
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function connectWithBoundedRetry(createClient) {
  for (let attempt = 1; attempt <= MAX_CONNECT_ATTEMPTS; attempt += 1) {
    const client = createClient()
    try {
      await client.connect()
      return client
    } catch (error) {
      await client.end().catch(() => {})
      if (attempt === MAX_CONNECT_ATTEMPTS || !isRetryableConnectFailure(error)) fail('STAGING_DATABASE_CONNECT_FAILED')
      await wait(CONNECT_RETRY_DELAY_MS)
    }
  }
}

async function closeTaskProxy() {
  try {
    await fetch('http://127.0.0.1:9091/quitquitquit', {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    })
  } catch {
    // A missing/already-stopped task proxy is a harmless cleanup outcome.
  }
}

async function run() {
  if (process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLOUD_PROJECT !== PROJECT) {
    fail('STAGING_PROJECT_ENVIRONMENT_MISMATCH')
  }
  process.env.GOOGLE_CLOUD_PROJECT = PROJECT

  const createClient = () => new pg.Client({
      host: '127.0.0.1',
      port: 5432,
      database: DATABASE,
      user: MIGRATOR,
      connectionTimeoutMillis: 5000,
      statement_timeout: 15000,
      query_timeout: 20000,
      application_name: 'dev057-erp-staging-identity-readiness',
    })
  let client = null
  let transactionOpen = false
  let verifiedTarget = false
  try {
    client = await connectWithBoundedRetry(createClient)
    await client.query('BEGIN READ ONLY')
    transactionOpen = true

    const target = (await client.query(`
      SELECT current_database() AS database, session_user AS session_user,
             current_user AS current_user,
             shobj_description(oid, 'pg_database') AS marker
        FROM pg_database WHERE datname = current_database()
    `)).rows[0]
    if (!target || target.database !== DATABASE || target.session_user !== MIGRATOR ||
        target.current_user !== MIGRATOR || target.marker !== MARKER) {
      fail('STAGING_DATABASE_TARGET_MISMATCH')
    }
    verifiedTarget = true
    await client.query('SET LOCAL ROLE jenfu_orgmaster_migrator')

    const candidates = (await client.query(`
      WITH requested(email) AS (SELECT unnest($1::text[]))
      SELECT requested.email AS requested_email,
             identity.identity_record_id::text AS identity_record_id,
             identity.principal_id, identity.employee_id,
             identity.auth_issuer AS issuer, identity.auth_subject AS subject,
             identity.link_state, identity.last_verified_primary_email,
             observation.primary_email AS observed_primary_email,
             observation.directory_state, observation.freshness,
             CASE WHEN lower(observation.primary_email) = lower(requested.email)
                    THEN 'observation'
                  WHEN lower(identity.last_verified_primary_email) = lower(requested.email)
                    THEN 'last_verified'
                  ELSE 'unknown' END AS matched_by,
             account.account_type, account.employee_status,
             account.mapping_version::text AS mapping_version
        FROM requested
        JOIN orgmaster_core.managed_daily_identities identity
          ON lower(identity.last_verified_primary_email) = lower(requested.email)
          OR EXISTS (
            SELECT 1 FROM orgmaster_core.managed_identity_observations matching_observation
             WHERE matching_observation.identity_record_id = identity.identity_record_id
               AND lower(matching_observation.primary_email) = lower(requested.email)
          )
        LEFT JOIN orgmaster_core.managed_identity_observations observation
          ON observation.identity_record_id = identity.identity_record_id
        LEFT JOIN orgmaster_contract.v_active_principal_accounts_v1 account
          ON account.principal_id = identity.principal_id
         AND account.employee_id = identity.employee_id
         AND account.principal_issuer = identity.auth_issuer
         AND account.principal_subject = identity.auth_subject
         AND account.mapping_version = identity.admission_revision
         AND account.published_at = identity.admission_changed_at
      ORDER BY requested.email, identity.identity_record_id
    `, [REQUESTED_EMAILS])).rows

    const byEmail = new Map(REQUESTED_EMAILS.map(email => [email, []]))
    for (const row of candidates) {
      const relationshipRows = row.principal_id
        ? (await client.query(
          `SELECT contract_version, principal_id, employee_id, status, relationship_source, revision::text AS revision
             FROM orgmaster_contract.read_principal_employee_relationship_v1($1)`,
          [row.principal_id],
        )).rows
        : []
      if (row.principal_id && relationshipRows.length !== 1) fail('PRINCIPAL_RELATIONSHIP_READBACK_INVALID')
      const relationship = relationshipRows[0] ?? null
      if (relationship && (relationship.principal_id !== row.principal_id ||
          (row.employee_id && relationship.employee_id !== row.employee_id))) {
        fail('PRINCIPAL_RELATIONSHIP_BINDING_MISMATCH')
      }
      byEmail.get(row.requested_email).push({
        requested_email: row.requested_email,
        principal: row.principal_id,
        employee: row.employee_id,
        issuer: row.issuer,
        subject: row.subject,
        account_type: row.account_type,
        employee_status: row.employee_status,
        mapping_version: row.mapping_version,
        relationship_status: relationship?.status ?? null,
        relationship_source: relationship?.relationship_source ?? null,
        relationship_revision: relationship?.revision ?? null,
        identity_link_state: row.link_state,
        directory_state: row.directory_state,
        freshness: row.freshness,
        matched_by: row.matched_by,
        roleCodes: null,
      })
    }

    const uniqueActive = new Map()
    for (const email of REQUESTED_EMAILS) {
      const rows = byEmail.get(email)
      const eligible = rows.filter(row => row.principal && row.employee &&
        ['human_personal', 'human_privileged'].includes(row.account_type) &&
        row.employee_status === 'active' && row.identity_link_state === 'active' &&
        row.directory_state === 'present' && row.relationship_status === 'ACTIVE')
      const uniqueTuples = new Map(eligible.map(row => [`${row.principal}\0${row.employee}`, row]))
      uniqueActive.set(email, uniqueTuples.size === 1 ? [...uniqueTuples.values()][0] : null)
    }

    const readerAccess = (await client.query(`
      SELECT to_regprocedure($1) IS NOT NULL AS reader_exists,
             EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $2) AS runtime_role_exists,
             CASE WHEN to_regprocedure($1) IS NOT NULL
                       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $2)
                    THEN has_function_privilege($2, to_regprocedure($1), 'EXECUTE')
                  ELSE false END AS runtime_execute,
             CASE WHEN to_regprocedure($1) IS NOT NULL
                    THEN has_function_privilege(current_user, to_regprocedure($1), 'EXECUTE')
                  ELSE false END AS migrator_execute
    `, [ERP_READER, RUNTIME])).rows[0]

    const bothUnique = REQUESTED_EMAILS.every(email => uniqueActive.get(email))
    if (bothUnique && readerAccess.reader_exists && readerAccess.runtime_role_exists &&
        readerAccess.runtime_execute && readerAccess.migrator_execute) {
      for (const email of REQUESTED_EMAILS) {
        const row = uniqueActive.get(email)
        const roles = (await client.query(`
          SELECT contract_version, application_id, principal_id, employee_id,
                 principal_issuer, principal_subject, assignment_version::text AS assignment_version,
                 role_codes
            FROM orgmaster_contract.read_erp_session_authority_v1($1, $2, $3, $4)
        `, [row.principal, row.employee, row.issuer, row.subject])).rows
        if (roles.length > 1) fail('ERP_AUTHORITY_READBACK_AMBIGUOUS')
        row.roleCodes = roles[0]?.role_codes ?? []
        row.erp_authority_status = roles.length === 1 ? 'ACTIVE_AUTHORITY' : 'NO_ACTIVE_AUTHORITY'
        row.erp_runtime_google_login_proven = false
      }
    }

    await client.query('ROLLBACK')
    transactionOpen = false

    const results = REQUESTED_EMAILS.flatMap(email => {
      const rows = byEmail.get(email)
      if (rows.length === 0) return [{ requested_email: email, mappingStatus: 'mappingNotFound' }]
      return rows.map(row => ({
        ...row,
        mappingStatus: uniqueActive.get(email) === row ? 'uniqueActiveTuple' :
          uniqueActive.get(email) ? 'ambiguous' : 'mappingNotFound',
      }))
    })
    process.stdout.write(`${JSON.stringify({
      operation: 'DEV057_ERP_STAGING_IDENTITY_READINESS_V1',
      project: PROJECT,
      database: DATABASE,
      sessionUser: target.session_user,
      marker: target.marker,
      erpReaderExists: readerAccess.reader_exists,
      erpRuntimeExecute: readerAccess.runtime_execute,
      results,
      humanLoginProven: false,
      businessWrites: 0,
    })}\n`)
  } finally {
    if (client && transactionOpen) await client.query('ROLLBACK').catch(() => {})
    if (client) await client.end().catch(() => {})
    if (verifiedTarget) await closeTaskProxy()
  }
}

run().catch(error => {
  process.stderr.write(`${error?.code ?? 'STAGING_READINESS_FAILED'}\n`)
  process.exitCode = 1
})
