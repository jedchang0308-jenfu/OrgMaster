import { parsePdmPublicationReceipt, parsePdmRevocationReceipt, pdmRevocationCommand } from '../scripts/lib/orgmaster-pdm-revocation-wire.mts'
import type { Client } from '../scripts/lib/orgmaster-pdm-publication.mts'
import { createOrgmasterRevocationTransport, type RevocationTransportDependencies } from './orgmasterRevocationTransport'

export type { OrgmasterPdmRevocationOperation, OrgmasterPdmRevocationPhase, PdmRevocationReceipt } from '../scripts/lib/orgmaster-pdm-revocation-wire.mts'

const PATH = '/api/internal/pdm-session-revocation/v1'
const INVALID = 'PDM_REVOCATION_RECEIPT_INVALID'
const UNAVAILABLE = 'PDM_REVOCATION_DISPATCH_UNAVAILABLE'

export { pdmRevocationCommand }

// Use the same optional protocol slot as the isolated sender. This runtime
// path never imports a fixture, changes the schema or takes a URL from a caller.
function publicationTransport(dependencies: RevocationTransportDependencies): Client['isolatedPublication'] {
  const environment = dependencies.environment ?? process.env
  if (environment.ORGMASTER_PDM_SESSION_PUBLICATION_V2_ENABLED !== 'true') return undefined
  const { dispatch, readback } = createOrgmasterRevocationTransport({
    path: '/api/internal/pdm-session-publication/v2',
    invalidReceipt: 'PDM_PUBLICATION_RECEIPT_INVALID', unavailable: 'PDM_PUBLICATION_DISPATCH_UNAVAILABLE',
    conflict: 'PDM_PUBLICATION_EVENT_CONFLICT', parseReceipt: parsePdmPublicationReceipt,
  }, dependencies)
  return {
    dispatch, readback,
    async assertDatabase(database) {
      // A missing migration is a hard failure before prepare, never a reason
      // to dispatch an opted-in operation via v1.
      const result = await database.query(`SELECT has_column_privilege(current_user,
        'orgmaster_core.pdm_session_publication_v1','preserve_sessions','INSERT') AS writable`)
      if (result.rows.length !== 1 || result.rows[0].writable !== true) throw new Error('PDM_PUBLICATION_PROTOCOL_UNAVAILABLE')
    },
  }
}

export function createOrgmasterPdmRevocationClient(dependencies: RevocationTransportDependencies = {}) {
  const { post, readBoundedJson, readback, dispatch } = createOrgmasterRevocationTransport({
    path: PATH, invalidReceipt: INVALID, unavailable: UNAVAILABLE, conflict: 'PDM_REVOCATION_EVENT_CONFLICT',
    parseReceipt: parsePdmRevocationReceipt,
  }, dependencies)
  return {
    isolatedPublication: publicationTransport(dependencies),
    async reconcileGlobalLogout() {
      const response = await post(PATH + '/reconcile')
      if (response.status === 404) {
        await response.body?.cancel()
        return 'route-absent' as const
      }
      const body = await readBoundedJson(response)
      if (body && typeof body === 'object') {
        if (response.status === 503 && 'code' in body && body.code === 'pdm_revocation_relay_disabled') {
          return 'relay-disabled' as const
        }
        if (response.status === 200 && 'selected' in body && 'completed' in body &&
            typeof body.selected === 'number' && Number.isSafeInteger(body.selected) &&
            body.selected >= 0 && body.selected === body.completed) return 'ready' as const
      }
      throw new Error(UNAVAILABLE)
    },
    readback,
    dispatch,
  }
}
