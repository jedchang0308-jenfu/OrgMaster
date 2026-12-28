import pg from 'pg'
import { randomUUID } from 'node:crypto'
import type { OrgmasterDatabase } from './orgmasterDatabase'

export type OrgmasterSession = {
  id: string
  identityIssuer: string
  identitySubject: string
  principalId: string
  employeeId: string
  authEpoch: number
  sessionSchemaVersion: 1 | 2
  epochKind: 'provider_pair' | 'principal'
  principalAuthEpoch: number | null
  issuedAt: string
  authenticatedAt: string | null
  expiresAt: string
  revokedAt: string | null
  assuranceLevel: 'aal1' | 'aal2'
  localPersistent?: boolean
  localPolicyVersion?: string | null
}

type SessionRow = {
  id: string
  identity_issuer: string
  identity_subject: string
  principal_id: string
  employee_id: string
  auth_epoch: string | number
  session_schema_version: number
  epoch_kind: string
  principal_auth_epoch: string | number | null
  issued_at: Date | string
  authenticated_at: Date | string | null
  expires_at: Date | string
  revoked_at: Date | string | null
  assurance_level: 'aal1' | 'aal2'
  local_persistent?: boolean
  local_policy_version?: string | null
}

export type OrgmasterSessionRepository = {
  createFromHandoff?(input: Parameters<OrgmasterSessionRepository['create']>[0]): Promise<OrgmasterSession>
  readAdmissionState?(sessionId: string): Promise<{ admissionValid: boolean; principalId: string; authEpoch: number; revokedBefore: string | null }>
  create(input: Omit<OrgmasterSession, 'id' | 'revokedAt' | 'sessionSchemaVersion' | 'epochKind' | 'principalAuthEpoch'> &
    { sessionIdHash: string; sessionSchemaVersion: 2; epochKind: 'principal'; principalAuthEpoch: number; localPersistent?: boolean; localPolicyVersion?: string | null }): Promise<OrgmasterSession>
  findByHash(sessionIdHash: string, passive?: boolean): Promise<OrgmasterSession | null>
  revokeByHash(sessionIdHash: string, reason: string): Promise<void>
}

function mapSession(row: SessionRow): OrgmasterSession {
  const authEpoch = Number(row.auth_epoch)
  const principalAuthEpoch = row.principal_auth_epoch == null ? null : Number(row.principal_auth_epoch)
  const v1 = row.session_schema_version === 1 && row.epoch_kind === 'provider_pair' && principalAuthEpoch === null
  const v2 = row.session_schema_version === 2 && row.epoch_kind === 'principal' && typeof principalAuthEpoch === 'number' && Number.isSafeInteger(principalAuthEpoch) && principalAuthEpoch >= 0
  if ((!v1 && !v2) || !Number.isSafeInteger(authEpoch) || authEpoch < 0) throw new Error('invalid session epoch binding')
  return {
    id: row.id,
    identityIssuer: row.identity_issuer,
    identitySubject: row.identity_subject,
    principalId: row.principal_id,
    employeeId: row.employee_id,
    authEpoch,
    sessionSchemaVersion: row.session_schema_version === 2 ? 2 : 1,
    epochKind: row.epoch_kind === 'principal' ? 'principal' : 'provider_pair',
    principalAuthEpoch,
    issuedAt: new Date(row.issued_at).toISOString(),
    authenticatedAt: row.authenticated_at ? new Date(row.authenticated_at).toISOString() : null,
    expiresAt: new Date(row.expires_at).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    assuranceLevel: row.assurance_level,
    localPersistent: row.local_persistent === true && row.local_policy_version === 'jenfu.local-session-policy.v1',
    localPolicyVersion: row.local_policy_version ?? null,
  }
}

export async function readSessionAdmissionState(database: Pick<OrgmasterDatabase, 'query'>, sessionId: string) {
  const result = await database.query<{admission_valid:boolean;login_active:boolean;principal_id:string;auth_epoch:string|number;revoked_before:Date|string|null}>(
    `SELECT s.*, platform_contract.login_active_v1(a.principal_id,a.principal_auth_epoch,
       CASE WHEN ai.token_hash IS NULL THEN 'portal'
            WHEN ai.native_session_id=a.id AND ai.guard_transaction_id=pg_current_xact_id_if_assigned()
            THEN split_part(ai.authorization_version,':',1) END) AS login_active
       FROM orgmaster_core.read_session_admission_snapshot_v1($1::uuid) s
       JOIN orgmaster_core.app_sessions a ON a.id=$1::uuid AND a.app_id='orgmaster' AND a.principal_id=s.principal_id
       LEFT JOIN orgmaster_core.ai_app_sessions_v1 ai ON ai.token_hash=a.session_id_hash::text`, [sessionId])
  const row=result.rows[0], authEpoch=Number(row?.auth_epoch)
  if(result.rows.length!==1 || typeof row?.admission_valid!=='boolean' || typeof row.login_active!=='boolean' || !row.principal_id
    || row.auth_epoch==null || !Number.isSafeInteger(authEpoch) || authEpoch<0) throw new Error('invalid session admission state')
  return {admissionValid:row.admission_valid && row.login_active,principalId:row.principal_id,authEpoch,
    revokedBefore:row.revoked_before==null?null:new Date(row.revoked_before).toISOString()}
}

export function createOrgmasterSessionRepository(database: Pick<OrgmasterDatabase, 'query'>, { localSessionPolicy = false } = {}): OrgmasterSessionRepository {
  const policyColumns = localSessionPolicy ? ', local_persistent, local_policy_version' : ''
  const selection = 'id, identity_issuer, identity_subject, principal_id, employee_id, auth_epoch, session_schema_version, epoch_kind, principal_auth_epoch, issued_at, authenticated_at, expires_at, revoked_at, assurance_level' + policyColumns
  return {
    // Only a pool can give us an exclusive transaction. Standalone callers
    // already own their client and use their separate local issuance path.
    createFromHandoff: database instanceof pg.Pool ? async input => {
      const client = await database.connect()
      let discard = false
      try {
        await client.query('BEGIN')
        // 075's INSERT fence runs before admission. 101/111 verify the entire
        // provider pair (including competing Principals), current Employee and
        // live Platform epoch. Only locally provable grants get a snapshot.
        const session = await createOrgmasterSessionRepository(client, { localSessionPolicy }).create(input)
        const state = await readSessionAdmissionState(client, session.id)
        if (!state.admissionValid || state.principalId !== input.principalId
          || state.authEpoch !== input.principalAuthEpoch || !session.authenticatedAt
          || (state.revokedBefore && Date.parse(session.authenticatedAt) <= Date.parse(state.revokedBefore))
          || Date.parse(session.expiresAt) <= Date.now()) throw new Error('stale handoff')
        await client.query('COMMIT')
        return session
      } catch (error) {
        try { await client.query('ROLLBACK') } catch { discard = true }
        throw error
      } finally { client.release(discard) }
    } : undefined,
    readAdmissionState: sessionId => readSessionAdmissionState(database,sessionId),
    async create(input) {
      if (input.sessionSchemaVersion !== 2 || input.epochKind !== 'principal' ||
        !Number.isSafeInteger(input.principalAuthEpoch) || input.principalAuthEpoch < 0) {
        throw new Error('invalid principal session epoch binding')
      }
      if (input.localPersistent === true
        ? !localSessionPolicy || input.localPolicyVersion !== 'jenfu.local-session-policy.v1' || !['urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox'].includes(input.identityIssuer)
        : input.localPolicyVersion != null) throw new Error('invalid local session policy binding')
      const now = new Date().toISOString()
      const policyValues = localSessionPolicy ? [input.localPersistent ?? false, input.localPolicyVersion ?? null] : []
      const result = await database.query<SessionRow>(`
        INSERT INTO orgmaster_core.app_sessions (
          id, session_id_hash, identity_issuer, identity_subject, principal_id, employee_id,
          app_id, auth_epoch, issued_at, authenticated_at, expires_at, last_seen_at, revoked_at, revoke_reason,
          assurance_level, created_at, updated_at,
          session_schema_version, epoch_kind, principal_auth_epoch${policyColumns}
        ) VALUES ($1, $2, $3, $4, $5, $6, 'orgmaster', $7, $8, $9, $10, $8, NULL, NULL, $11, $12, $12,
          $13, $14, $15${localSessionPolicy ? ', $16, $17' : ''})
        RETURNING ${selection}
      `, [randomUUID(), input.sessionIdHash, input.identityIssuer, input.identitySubject, input.principalId, input.employeeId, input.authEpoch, input.issuedAt, input.authenticatedAt, input.expiresAt, input.assuranceLevel, now, input.sessionSchemaVersion, input.epochKind, input.principalAuthEpoch, ...policyValues])
      return mapSession(result.rows[0])
    },
    async findByHash(sessionIdHash, passive = false) {
      // A locking read observes the latest row after a concurrent revoker commits.
      // A data-modifying CTE with a SELECT fallback could instead return its old
      // statement snapshot when the UPDATE recheck rejected the revoked row.
      const result = await database.query<SessionRow & { heartbeat_due: boolean }>(`
        SELECT ${selection},
          (revoked_at IS NULL AND last_seen_at < CURRENT_TIMESTAMP - INTERVAL '1 minute') AS heartbeat_due
        FROM orgmaster_core.app_sessions
        WHERE session_id_hash=$1 AND app_id='orgmaster'
        FOR SHARE
      `, [sessionIdHash])
      const row = result.rows[0]
      if (!passive && row?.heartbeat_due && !row.revoked_at) {
        // This write is advisory and cannot restore a revoked session. Recheck
        // the interval so concurrent readers produce at most one heartbeat.
        await database.query(`
          UPDATE orgmaster_core.app_sessions
          SET last_seen_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
          WHERE session_id_hash=$1 AND app_id='orgmaster' AND revoked_at IS NULL
            AND last_seen_at < CURRENT_TIMESTAMP - INTERVAL '1 minute'
        `, [sessionIdHash])
      }
      return row ? mapSession(row) : null
    },
    async revokeByHash(sessionIdHash, reason) {
      await database.query(`
        UPDATE orgmaster_core.app_sessions
        SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
            revoke_reason = COALESCE(revoke_reason, $2), updated_at = CURRENT_TIMESTAMP
        WHERE session_id_hash = $1 AND app_id = 'orgmaster'
      `, [sessionIdHash, reason])
    },
  }
}
