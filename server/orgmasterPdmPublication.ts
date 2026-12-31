import { AsyncLocalStorage } from 'node:async_hooks'
import { createOrgmasterPdmRevocationClient } from './orgmasterPdmRevocationClient'
import { createOrgmasterFmsRevocationClient } from './orgmasterFmsRevocationClient'
import { withLocalPublicationPause, withLocalPdmPublicationPause } from './orgmasterLocalPublicationPause'
import { localAiRevocationOrigin } from './orgmasterRevocationTransport'
import {
  finishPublishedPdmCommand,
  PdmPublicationError,
  publishAfterOrgmasterPdmRevocation as publish,
  reconcileOrgmasterPdmPublications as reconcile,
  type PdmPublicationOptions,
  type Database,
} from '../scripts/lib/orgmaster-pdm-publication.mts'

export { PdmPublicationError }

type Client = ReturnType<typeof createOrgmasterPdmRevocationClient>
const configuredClient = new AsyncLocalStorage<Client>()

export function withOrgmasterPdmRevocationClient<T>(client: Client, run: () => T): T {
  return configuredClient.run(client, run)
}

export function orgmasterFmsPublicationConfigured(environment: NodeJS.ProcessEnv = process.env) {
  return environment.ORGMASTER_FMS_SESSION_REVOCATION_ENABLED === 'true'
}

export async function readOrgmasterFmsPublicationControl(database: Database) {
  const { rows } = await database.query<{ enabled: boolean }>(
    'SELECT orgmaster_core.fms_session_publication_enabled_v1() AS enabled',
  )
  if (rows.length !== 1 || typeof rows[0].enabled !== 'boolean') throw new Error('FMS_PUBLICATION_CONTROL_UNAVAILABLE')
  return rows[0].enabled
}

export async function publishAfterOrgmasterPdmRevocation<T>(options: PdmPublicationOptions<T>) {
  // Both clients use the same guarded OIDC transport. Staging opts in per receiver.
  const staging = process.env.ORGMASTER_DEPLOYMENT_ENV === 'staging'
  const native = Boolean(localAiRevocationOrigin()) || process.env.ORGMASTER_DEPLOYMENT_ENV === 'production'
    || process.env.JENFU_LOCAL_HOST_MODE === 'integrated'
  const pdm = native || (staging && process.env.ORGMASTER_PDM_SESSION_REVOCATION_ENABLED === 'true')
  let client = options.client ?? configuredClient.getStore() ??
    (options.enabled && pdm ? createOrgmasterPdmRevocationClient() : undefined)
  let fms = options.fms ?? (orgmasterFmsPublicationConfigured() ? {
    enabled: readOrgmasterFmsPublicationControl,
    client: native || staging ? createOrgmasterFmsRevocationClient() : undefined,
  } : undefined)
  if (client) client = await withLocalPdmPublicationPause(options.commandKey, client)
  if (fms?.client) fms = { ...fms, client: await withLocalPublicationPause(options.commandKey, fms.client) }
  return publish({ ...options, client, fms, recoverExpiredOverlap: staging && !options.ownerDelivery })
}

export function finishPdmPublication(database: Database, actor: string, commandId: string) {
  return finishPublishedPdmCommand(database, configuredClient.getStore() ?? createOrgmasterPdmRevocationClient(), actor, commandId)
}

export function reconcileOrgmasterPdmPublications(database: Database, client = configuredClient.getStore() ?? createOrgmasterPdmRevocationClient(),
  fms = orgmasterFmsPublicationConfigured() ? createOrgmasterFmsRevocationClient() : undefined) {
  return reconcile(database, client, fms)
}
