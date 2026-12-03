import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { FmsPublicationClient } from '../scripts/lib/orgmaster-fms-publication.mts'

/** Task-owned observation rendezvous after a real typed prepare receipt.
 * Delays only; it cannot grant, acknowledge, extend expiry or change a command.
 * Ordinary runtimes never configure this private test adapter. */
export async function withLocalPublicationPause<T extends FmsPublicationClient>(commandId: string, client: T, environment: NodeJS.ProcessEnv = process.env): Promise<T> {
  const filename = environment.ORGMASTER_LOCAL_PUBLICATION_PAUSE_FILE
  if (!filename) return client
  if (environment.NODE_ENV !== 'development' || environment.JENFU_LOCAL_HOST_MODE !== 'integrated' ||
      environment.K_SERVICE || environment.K_REVISION || !path.isAbsolute(filename)) throw Error('LOCAL_PUBLICATION_PAUSE_FORBIDDEN')
  const origin = new URL(environment.ORGMASTER_PUBLIC_BASE_URL ?? ''), database = new URL(environment.ORGMASTER_POSTGRES_URL ?? '')
  if (origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname) ||
      database.hostname !== '127.0.0.1' || !/^\/jenfu_local_[a-z0-9_]+$/.test(database.pathname)) throw Error('LOCAL_PUBLICATION_PAUSE_FORBIDDEN')
  const binding = JSON.parse(await readFile(filename, 'utf8'))
  if (binding.commandId !== commandId) return client
  if (binding.format !== 'orgmaster.local-publication-pause.v1' || binding.database !== database.pathname.slice(1) ||
      typeof binding.principalId !== 'string' || !binding.principalId || !path.isAbsolute(binding.ackFile ?? '') ||
      !Number.isFinite(Date.parse(binding.expiresAt)) || Date.parse(binding.expiresAt) <= Date.now() ||
      Date.parse(binding.expiresAt) > Date.now() + 15 * 60_000) throw Error('LOCAL_PUBLICATION_PAUSE_BINDING_INVALID')
  return { ...client, async dispatch(command) {
    const receipt = await client.dispatch(command)
    if (command.phase !== 'prepare') return receipt
    if (command.principalIds.length !== 1 || command.principalIds[0] !== binding.principalId) throw Error('LOCAL_PUBLICATION_PAUSE_TARGET_MISMATCH')
    const frozen = { format: binding.format, commandId, operationId: command.operationId,
      prepareEventId: command.eventId, receiptId: receipt.receiptId, principalId: binding.principalId }
    const preparedPath = path.join(path.dirname(filename), 'prepared.json')
    try { await writeFile(preparedPath, JSON.stringify(frozen, null, 2) + '\n', { flag: 'wx' }) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' ||
          JSON.stringify(JSON.parse(await readFile(preparedPath, 'utf8'))) !== JSON.stringify(frozen)) throw error
    }
    const deadline = Date.now() + 40_000
    while (Date.now() < deadline) {
      try {
        const ack = JSON.parse(await readFile(binding.ackFile, 'utf8'))
        if (ack.commandId === frozen.commandId && ack.operationId === frozen.operationId &&
            ack.prepareEventId === frozen.prepareEventId && ack.receiptId === frozen.receiptId && ack.observedBlocked === true) return receipt
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error('LOCAL_PUBLICATION_PAUSE_TIMEOUT')
  } } as T
}
