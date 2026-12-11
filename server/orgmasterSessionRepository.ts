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
  create(input: Omit<OrgmasterSession, 'id' | 'revokedAt' | 'sessionSchemaVersion' | 'epochKind' | 'principalAuthEpoch'> &
    { sessionIdHash: string; sessionSchemaVersion: 2; epochKind: 'principal'; principalAuthEpoch: number; localPersistent?: boolean; localPolicyVersion?: string | null }): Promise<OrgmasterSession>
  findByHash(sessionIdHash: string): Promise<OrgmasterSession | null>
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

export function createOrgmasterSessionRepository(database: OrgmasterDatabase): OrgmasterSessionRepository {
  const selection = `id, identity_issuer, identity_subject, principal_id, employee_id, auth_epoch,
    session_schema_version, epoch_kind, principal_auth_epoch, issued_at, authenticated_at, expires_at,
    revoked_at, assurance_level,
    CASE WHEN identity_issuer IN ('urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox')
      THEN (to_jsonb(app_sessions)->>'local_persistent')::boolean END AS local_persistent,
    CASE WHEN identity_issuer IN ('urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox')
      THEN to_jsonb(app_sessions)->>'local_policy_version' END AS local_policy_version`
  return {
    async create(input) {
      if (input.sessionSchemaVersion !== 2 || input.epochKind !== 'principal' ||
        !Number.isSafeInteger(input.principalAuthEpoch) || input.principalAuthEpoch < 0) {
        throw new Error('invalid principal session epoch binding')
      }
      if (input.localPersistent === true
        ? input.localPolicyVersion !== 'jenfu.local-session-policy.v1' || !['urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox'].includes(input.identityIssuer)
        : input.localPolicyVersion != null) throw new Error('invalid local session policy binding')
      const now = new Date().toISOString()
      const result = await database.query<SessionRow>(`
        INSERT INTO orgmaster_core.app_sessions (
          id, session_id_hash, identity_issuer, identity_subject, principal_id, employee_id,
          app_id, auth_epoch, issued_at, authenticated_at, expires_at, last_seen_at, revoked_at, revoke_reason,
          assurance_level, created_at, updated_at,
          session_schema_version, epoch_kind, principal_auth_epoch${input.localPersistent ? ', local_persistent, local_policy_version' : ''}
        ) VALUES ($1, $2, $3, $4, $5, $6, 'orgmaster', $7, $8, $9, $10, $8, NULL, NULL, $11, $12, $12,
          $13, $14, $15${input.localPersistent ? ', $16, $17' : ''})
        RETURNING ${selection}
      `, [randomUUID(), input.sessionIdHash, input.identityIssuer, input.identitySubject, input.principalId, input.employeeId, input.authEpoch, input.issuedAt, input.authenticatedAt, input.expiresAt, input.assuranceLevel, now, input.sessionSchemaVersion, input.epochKind, input.principalAuthEpoch, ...(input.localPersistent ? [true,input.localPolicyVersion] : [])])
      return mapSession(result.rows[0])
    },
    async findByHash(sessionIdHash) {
      const result = await database.query<SessionRow>(`
        WITH touched AS (
          UPDATE orgmaster_core.app_sessions
          SET last_seen_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
          WHERE session_id_hash=$1 AND app_id='orgmaster' AND revoked_at IS NULL
            AND last_seen_at < CURRENT_TIMESTAMP - INTERVAL '1 minute'
          RETURNING ${selection}
        )
        SELECT * FROM touched
        UNION ALL
        SELECT ${selection} FROM orgmaster_core.app_sessions
        WHERE session_id_hash=$1 AND app_id='orgmaster' AND NOT EXISTS (SELECT FROM touched)
      `, [sessionIdHash])
      return result.rows[0] ? mapSession(result.rows[0]) : null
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
