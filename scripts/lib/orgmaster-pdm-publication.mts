import { createHash } from 'node:crypto'
import type { Pool } from 'pg'
import { ordinaryPdmImpact, pdmPublicationCommand, parsePdmPublicationReceipt, type PdmPublicationCommand, type PdmPublicationReceipt, pdmRevocationCommand, parsePdmRevocationReceipt, type PdmRevocationReceipt } from './orgmaster-pdm-revocation-wire.mts'
import { finishFmsPublication, fmsPublicationColumns, fmsPublicationCommand, fmsPublicationEffect, fmsPublicationPendingReceipt,
  prepareFmsPublication, readFmsPublicationImpact, type FmsPublicationClient, type FmsPublicationFields,
  type FmsPublicationOptions } from './orgmaster-fms-publication.mts'

export type Database = Pick<Pool, 'query'>
export type Client = {
  isolatedPublication?: {
    assertDatabase(database: Database): Promise<void>
    dispatch(command: PdmPublicationCommand): Promise<PdmPublicationReceipt>
    readback(command: PdmPublicationCommand): Promise<PdmPublicationReceipt | null>
  }
  readback(command: ReturnType<typeof pdmRevocationCommand>): Promise<PdmRevocationReceipt | null>
  dispatch(command: ReturnType<typeof pdmRevocationCommand>): Promise<PdmRevocationReceipt>
}
type Operation = Partial<FmsPublicationFields> & {
  preserve_sessions?: boolean
  operation_id: string
  request_hash: string
  baseline_version: string
  publication_version: string
  principal_ids: string[]
  impact_hash: string
  impact_at: string
  prepare_event_id: string
  terminal_event_id: string
  expired: boolean
  prepare_receipt: PdmRevocationReceipt | PdmPublicationReceipt | null
  owner_delivery: boolean
  decision: 'published' | 'cancelled' | null
  terminal_receipt: PdmRevocationReceipt | PdmPublicationReceipt | null
}

const columns = `operation_id, request_hash, baseline_version::text, publication_version::text,
  principal_ids, impact_hash, impact_at::text, prepare_event_id, terminal_event_id, (expires_at <= clock_timestamp()) AS expired,
  prepare_receipt, owner_delivery, decision, terminal_receipt,
  (to_jsonb(pdm_session_publication_v1)->>'preserve_sessions')::boolean AS preserve_sessions`
function publicationHash(value: unknown) {
  const sorted = (item: unknown): unknown => Array.isArray(item) ? item.map(sorted) : item && typeof item === 'object'
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, sorted((item as Record<string, unknown>)[key])])) : item
  return createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex')
}
const table = 'orgmaster_core.pdm_session_publication_v1'
const pdmPendingReceipt = '(cardinality(principal_ids)>0 AND terminal_receipt IS NULL)'

export class PdmPublicationError extends Error {
  readonly code: 'PDM_PUBLICATION_PENDING' | 'PDM_PUBLICATION_CONFLICT'
  constructor(code: PdmPublicationError['code']) { super(code); this.code = code }
}

const conflict = () => new PdmPublicationError('PDM_PUBLICATION_CONFLICT')
const pending = () => new PdmPublicationError('PDM_PUBLICATION_PENDING')


async function readImpact(database: Database, at?: string, principals: string[] | null = null) {
  const { rows } = await database.query<{ principal_id: string; effect: unknown }>(
    `SELECT * FROM orgmaster_core.read_pdm_session_impact_v1(COALESCE($1::timestamptz,transaction_timestamp())${principals === null ? '' : ',$2::text[]'}) ORDER BY principal_id COLLATE "C"`,
    principals === null ? [at ?? null] : [at ?? null, principals],
  )
  return new Map(rows.map(row => [row.principal_id, row.effect]))
}

function changesBetween(before: Map<string, unknown>, after: Map<string, unknown>, project = (value: unknown) => value) {
  return [...new Set([...before.keys(), ...after.keys()])].sort()
    .filter(id => JSON.stringify(project(before.get(id))) !== JSON.stringify(project(after.get(id))))
    .map(id => [id, before.get(id) ?? null, after.get(id) ?? null] as const)
}

function fmsImpactHash(impact: ReturnType<typeof changesBetween>) {
  return impact.length ? publicationHash(impact.map(([id, before, after]) =>
    [id, fmsPublicationEffect(before), fmsPublicationEffect(after)])) : null
}

function command(row: Operation, phase: 'prepare' | 'published' | 'cancelled') {
  return (row.preserve_sessions ? pdmPublicationCommand : pdmRevocationCommand)({
    operationId: row.operation_id, baselineVersion: row.baseline_version,
    publicationVersion: row.publication_version, principalIds: row.principal_ids,
  }, phase === 'prepare' ? row.prepare_event_id : row.terminal_event_id, phase)
}

async function deliver(row: Operation, phase: 'prepare' | 'published' | 'cancelled', client?: Client) {
  const message = command(row, phase)
  const stored = phase === 'prepare' ? row.prepare_receipt : row.terminal_receipt
  if (message.contractVersion === 'jenfu.pdm-session-publication.v2') {
    if (!client?.isolatedPublication) throw pending()
    return parsePdmPublicationReceipt(stored ?? await client.isolatedPublication.dispatch(message), message)
  }
  return parsePdmRevocationReceipt(stored ?? await client?.dispatch(message), message)
}

async function finish(database: Database, client: Client, row: Operation) {
  if (!row.principal_ids.length || !row.decision || row.terminal_receipt) return
  if (row.decision === 'published') {
    const { rows } = await database.query<{ clear: boolean }>(
      'SELECT orgmaster_core.pdm_reviewer_delivery_clear_v1($1::text[]) AS clear', [row.principal_ids],
    )
    if (rows[0]?.clear !== true) throw pending()
  }
  // Terminal commands require a prepare receipt in PDM. Ensure the exact
  // prepare can be reconciled even if the owner cancelled during a lost reply.
  if (row.preserve_sessions) {
    if (!client.isolatedPublication) throw pending()
    await client.isolatedPublication.assertDatabase(database)
    await deliver(row, 'prepare', client)
  } else if (!row.prepare_receipt) {
    const prepare = pdmRevocationCommand({ operationId: row.operation_id, baselineVersion: row.baseline_version,
      publicationVersion: row.publication_version, principalIds: row.principal_ids }, row.prepare_event_id, 'prepare')
    const prior = await client.readback(prepare)
    if (prior) parsePdmRevocationReceipt(prior, prepare)
    else await deliver(row, 'prepare', client)
  } else await deliver(row, 'prepare', client)
  const terminal = await deliver(row, row.decision, client)
  const stored = await database.query(`UPDATE ${table} SET terminal_receipt=$2
    WHERE operation_id=$1 AND decision=$3 AND terminal_receipt IS NULL`,
  [row.operation_id, JSON.stringify(terminal), row.decision])
  if (stored.rowCount !== 1) throw pending()
}

async function finishPublication(database: Database, row: Operation, pdm?: Client, fms?: FmsPublicationClient) {
  await Promise.all([pdm && finish(database, pdm, row), fms && finishFmsPublication(database, fms, row)])
}

async function preparePdmPublication(row: Operation, client?: Client) {
  if (!row.principal_ids.length) return null
  return deliver(row, 'prepare', client)
}

export async function reconcileOrgmasterPdmPublications(database: Database, client: Client, fms?: FmsPublicationClient) {
  const appColumns = columns + (fms ? fmsPublicationColumns : '')
  await database.query(`UPDATE ${table} SET decision='cancelled', decided_at=clock_timestamp()
    WHERE decision IS NULL AND expires_at <= clock_timestamp()`)
  const { rows } = await database.query<Operation>(`SELECT ${appColumns} FROM ${table}
    WHERE decision IS NOT NULL AND (${pdmPendingReceipt}${fms ? ` OR ${fmsPublicationPendingReceipt}` : ''})
    ORDER BY decided_at, operation_id`)
  const preparations = await database.query<Operation>(`SELECT ${appColumns} FROM ${table}
    WHERE owner_delivery AND decision IS NULL AND ((cardinality(principal_ids)>0 AND prepare_receipt IS NULL)
      ${fms ? 'OR (cardinality(fms_principal_ids)>0 AND fms_prepare_receipt IS NULL)' : ''})
      AND expires_at > clock_timestamp()
    ORDER BY prepared_at, operation_id`)
  // The writer normally forbids overlapping barriers. Preserve that ordering
  // even for historical rows and retry a failed operation only on the next run.
  // Keep at most two active deliveries in each queue. Failures do not consume
  // a success slot and therefore cannot starve unrelated later operations.
  const occupied = new Set<string>()
  async function drain(queue: Operation[], action: (row: Operation) => Promise<void>) {
    let selected = 0, completed = 0
    const eligible = queue.filter(row => {
      const keys = [...row.principal_ids.map(id => 'pdm:' + id),
        ...(row.fms_principal_ids ?? []).map(id => 'fms:' + id)]
      const blocked = keys.some(id => occupied.has(id))
      keys.forEach(id => occupied.add(id))
      return !blocked
    })
    while (selected < eligible.length && completed < 2) {
      const batch = eligible.slice(selected, selected + 2 - completed)
      const results = await Promise.allSettled(batch.map(action))
      selected += batch.length
      completed += results.filter(r => r.status === 'fulfilled').length
    }
    return {selected, completed}
  }
  const [terminal, prepared] = await Promise.all([
    drain(rows, row => finishPublication(database, row, client, fms)),
    drain(preparations.rows, async row => {
      const [pdmReceipt, fmsReceipt] = await Promise.all([preparePdmPublication(row, client), prepareFmsPublication(row, fms)])
      const result = await database.query(`UPDATE ${table} SET prepare_receipt=COALESCE(prepare_receipt,$2::jsonb)
        ${fms ? ', fms_prepare_receipt=COALESCE(fms_prepare_receipt,$3::jsonb)' : ''}
        WHERE operation_id=$1 AND decision IS NULL AND expires_at > clock_timestamp()`,
      [row.operation_id, pdmReceipt && JSON.stringify(pdmReceipt), ...(fms ? [fmsReceipt && JSON.stringify(fmsReceipt)] : [])])
      if (result.rowCount !== 1) throw pending()
    }),
  ])
  return { selected: terminal.selected + prepared.selected, completed: terminal.completed + prepared.completed }
}

/**
 * Plan by executing the verified owner path inside a savepoint and rolling it
 * back. Both passes use the native projection, v3 writer and authorization.
 * An external send happens only after the pending intent commits.
 */
export type PdmPublicationOptions<T> = {
  actor: string
  commandKey: string
  request: unknown
  enabled: boolean | ((database: Database) => Promise<boolean>)
  transaction: <V>(run: () => Promise<V>) => Promise<V>
  database: () => Database
  deliveryDatabase: () => Database
  write: () => Promise<T>
  replay?: () => Promise<T>
  assignmentPublication?: boolean
  advanceLifecycleVersion?: boolean
  recoverExpiredOverlap?: boolean
  ownerDelivery?: boolean
  // Resolve only from owner data under the publication locks. Null preserves
  // the complete scan when an operation's affected identities cannot be proved.
  impactPrincipals?: (database: Database) => Promise<string[] | null>
  client?: Client
  fms?: FmsPublicationOptions
}

export async function publishAfterOrgmasterPdmRevocation<T>(options: PdmPublicationOptions<T>): Promise<T> {
  if (!options.enabled && !options.fms?.enabled) return options.write()
  const { client, fms } = options
  const appColumns = columns + (fms ? fmsPublicationColumns : '')
  const requestHash = publicationHash(options.request)
  const finish = (row: Operation) => finishPublication(options.deliveryDatabase(), row, client, fms?.client)
  const inTransaction = <V,>(fn: (database: Database) => Promise<V>) =>
    options.transaction(() => fn(options.database()))
  const activeAt = async (database: Database) => {
    const pdm = typeof options.enabled === 'function' ? await options.enabled(database) : options.enabled
    const financial = typeof fms?.enabled === 'function' ? await fms.enabled(database) : Boolean(fms?.enabled)
    if (pdm) await database.query("SET LOCAL orgmaster.pdm_publication_writer = 'coordinated'")
    if (financial) await database.query("SET LOCAL orgmaster.fms_publication_writer = 'coordinated'")
    return { pdm, financial }
  }
  const impactAt = async (database: Database, active: Awaited<ReturnType<typeof activeAt>>, at?: string, principals: string[] | null = null) => ({
    pdm: active.pdm ? await readImpact(database, at, principals) : new Map<string, unknown>(),
    fms: active.financial ? await readFmsPublicationImpact(database, at, principals) : new Map<string, unknown>(),
  })
  const load = async (database: Database) => {
    const { rows } = await database.query<Operation>(`SELECT ${appColumns} FROM ${table}
      WHERE actor_principal_id=$1 AND command_key=$2 FOR UPDATE`, [options.actor, options.commandKey])
    const row = rows[0]
    if (row && (row.request_hash !== requestHash || row.owner_delivery !== Boolean(options.ownerDelivery))) throw conflict()
    return row
  }
  const plan = (recover: boolean) => inTransaction<{ result: T } | { row: Operation } | { recover: Operation }>(async database => {
    const baseline = await lockVersion(database)
    const active = await activeAt(database)
    if (!active.pdm && !active.financial) {
      return { result: await options.write() }
    }
    if (active.pdm && !client && !options.ownerDelivery) throw pending()
    if (client?.isolatedPublication) await client.isolatedPublication.assertDatabase(database)
    const existing = await load(database)
    if (existing) {
      if (existing.expired && existing.decision === null) {
        await cancel(database, existing.operation_id)
        return { row: { ...existing, decision: 'cancelled' as const } } as const
      }
      return { row: existing } as const
    }

    const principals = await options.impactPrincipals?.(database) ?? null
    const before = await impactAt(database, active, undefined, principals)
    await database.query('SAVEPOINT pdm_publication_plan')
    const result = await options.write()
    const after = await impactAt(database, active, undefined, principals)
    const impact = changesBetween(before.pdm, after.pdm)
    const fmsImpact = changesBetween(before.fms, after.fms, fmsPublicationEffect)
    if (!impact.length && !fmsImpact.length) {
      await database.query('RELEASE SAVEPOINT pdm_publication_plan')
      return { result } as const
    }
    const publicationVersion = options.advanceLifecycleVersion ? (BigInt(baseline) + 1n).toString() : await lockVersion(database)
    await database.query('ROLLBACK TO SAVEPOINT pdm_publication_plan')
    await database.query('RELEASE SAVEPOINT pdm_publication_plan')
    if (BigInt(publicationVersion) !== BigInt(baseline) + 1n) throw conflict()
    const principalIds = impact.map(entry => entry[0])
    const fmsPrincipalIds = fmsImpact.map(entry => entry[0])
    if (principalIds.length > 4096 || fmsPrincipalIds.length > 4096) throw conflict()
    // Serializing preparation under the existing authority row lock prevents
    // an overlapping operation from acquiring a second barrier.
    const blocked = await database.query<Operation>(`SELECT ${recover ? appColumns : '1'} FROM ${table}
        WHERE (${pdmPendingReceipt} AND principal_ids && $1::text[])
        ${fms ? `OR (${fmsPublicationPendingReceipt} AND fms_principal_ids && $2::text[])` : ''} ${recover ? 'ORDER BY prepared_at, operation_id LIMIT 1 FOR UPDATE' : 'LIMIT 1'}`,
      [principalIds, ...(fms ? [fmsPrincipalIds] : [])])
    if (blocked.rowCount) {
      const prior = blocked.rows[0]
      if (!recover || !prior.expired || prior.owner_delivery || prior.preserve_sessions ||
          (prior.decision && prior.decision !== 'cancelled') || !client) throw pending()
      if (!prior.decision) await cancel(database, prior.operation_id)
      return { recover: { ...prior, decision: 'cancelled' as const } }
    }
    const preserve = Boolean(client?.isolatedPublication && options.assignmentPublication && !options.advanceLifecycleVersion
      && !options.ownerDelivery && ordinaryPdmImpact(impact))
    const inserted = await database.query<Operation>(`INSERT INTO ${table}
      (operation_id, actor_principal_id, command_key, request_hash, baseline_version,
       publication_version, principal_ids, impact_hash, expires_at, owner_delivery ${preserve ? ', preserve_sessions' : ''}
       ${fms ? ', fms_principal_ids, fms_impact_hash, fms_prepare_event_id, fms_terminal_event_id' : ''})
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6::text[], $7,
        clock_timestamp()+CASE WHEN $8 THEN interval '5 minutes' ELSE interval '60 seconds' END, $8 ${preserve ? ', true' : ''}
        ${fms ? `, $9::text[], $10, CASE WHEN cardinality($9::text[])>0 THEN gen_random_uuid() END,
          CASE WHEN cardinality($9::text[])>0 THEN gen_random_uuid() END` : ''})
      RETURNING ${appColumns}`, [options.actor, options.commandKey, requestHash, baseline, publicationVersion,
      principalIds, publicationHash(impact), Boolean(options.ownerDelivery),
      ...(fms ? [fmsPrincipalIds, fmsImpactHash(fmsImpact)] : [])])
    if (principalIds.length) command(inserted.rows[0], 'prepare')
    if (fmsPrincipalIds.length) fmsPublicationCommand(inserted.rows[0], 'prepare', null)
    return { row: inserted.rows[0] } as const
  })
  // Only the rolled-back plan may run again. Never replay a submitted write.
  let prepare = await plan(options.recoverExpiredOverlap === true)
  if ('recover' in prepare) {
    try { await finish(prepare.recover) } catch { throw pending() }
    prepare = await plan(false)
    if ('recover' in prepare) throw pending()
  }
  if ('result' in prepare) return prepare.result
  const row = prepare.row
  if (row.decision) {
    if (client || fms?.client) await finish(row).catch(() => undefined)
    if (row.decision === 'cancelled') throw conflict()
    return (options.replay ?? options.write)()
  }
  let receipt: Awaited<ReturnType<typeof preparePdmPublication>>
  let fmsReceipt: Awaited<ReturnType<typeof prepareFmsPublication>>
  try { [receipt, fmsReceipt] = await Promise.all([preparePdmPublication(row, client), prepareFmsPublication(row, fms?.client)]) }
  catch { throw pending() }
  let outcome: { result: T } | { cancelled: true } | { replay: true }
  try {
    outcome = await inTransaction(async database => {
      const baseline = await lockVersion(database)
      const active = await activeAt(database)
      const current = await load(database)
      if (!current || current.preserve_sessions !== row.preserve_sessions || current.operation_id !== row.operation_id || current.decision === 'cancelled') throw conflict()
      if (current.decision === 'published') return { replay: true }
      if (baseline !== row.baseline_version || current.expired) {
        await cancel(database, row.operation_id)
        return { cancelled: true }
      }
      const principals = await options.impactPrincipals?.(database) ?? null
      const before = await impactAt(database, active, row.impact_at, principals)
      await database.query('SAVEPOINT pdm_publication_apply')
      const result = await options.write()
      const after = await impactAt(database, active, row.impact_at, principals)
      const impact = changesBetween(before.pdm, after.pdm)
      const fmsImpact = changesBetween(before.fms, after.fms, fmsPublicationEffect)
      const fmsHash = fmsImpactHash(fmsImpact)
      if (publicationHash(impact) !== row.impact_hash || fmsHash !== (row.fms_impact_hash ?? null)) {
        await database.query('ROLLBACK TO SAVEPOINT pdm_publication_apply')
        await cancel(database, row.operation_id)
        return { cancelled: true }
      }
      const version = options.advanceLifecycleVersion
        ? (await database.query<{ version: string }>(
          options.ownerDelivery
            ? `UPDATE orgmaster_core.persistence_authority
                 SET authority_version=authority_version+1, updated_at=clock_timestamp()
                 WHERE singleton AND authority_version=$1 RETURNING authority_version::text AS version`
            : 'SELECT orgmaster_core.advance_pdm_lifecycle_publication_v1($1)::text AS version', [baseline],
        )).rows[0].version
        : await lockVersion(database)
      if (version !== row.publication_version) {
        await database.query('ROLLBACK TO SAVEPOINT pdm_publication_apply')
        await cancel(database, row.operation_id)
        return { cancelled: true }
      }
      await database.query(`UPDATE ${table} SET prepare_receipt=$2, decision='published', decided_at=clock_timestamp(),
        authority_timeline=$3${fms ? ', fms_prepare_receipt=$4, fms_authority_timeline=$5' : ''} WHERE operation_id=$1`,
      [row.operation_id, receipt && JSON.stringify(receipt),
        JSON.stringify(impact.map(([principal, , value]) => [principal, value ?? []])),
        ...(fms ? [fmsReceipt && JSON.stringify(fmsReceipt),
          fmsImpact.length ? JSON.stringify(fmsImpact.map(([principal, , value]) => [principal, value ?? []])) : null] : [])])
      await database.query('RELEASE SAVEPOINT pdm_publication_apply')
      return { result }
    })
  } catch (error) {
    // A failed COMMIT response can hide a successful publication. Never
    // infer cancellation from an exception or replace the operation ID.
    const observed = await inTransaction(load).catch(() => undefined)
    if (observed?.decision !== 'published') {
      if ((client || fms?.client) && observed?.decision === 'cancelled') {
        await finish(observed).catch(() => undefined)
      }
      throw error
    }
    outcome = { replay: true }
  }
  const observed = await inTransaction(load).catch(() => undefined)
  if ((client || fms?.client) && observed) await finish(observed).catch(() => undefined)
  if ('cancelled' in outcome) throw conflict()
  if ('replay' in outcome) return (options.replay ?? options.write)()
  return outcome.result
}

async function lockVersion(database: Database) {
  const { rows } = await database.query<{ version: string }>(
    'SELECT orgmaster_core.lock_pdm_session_publication_v1()::text AS version',
  )
  return rows[0].version
}

async function cancel(database: Database, operationId: string) {
  await database.query(`UPDATE ${table} SET decision='cancelled', decided_at=clock_timestamp()
    WHERE operation_id=$1 AND decision IS NULL`, [operationId])
}

// Administration lifecycle delivery can clear the reviewer fence only after
// the original transaction. Complete that exact publication, never the write.
export async function finishPublishedPdmCommand(database: Database, client: Client, actor: string, key: string) {
  const { rows } = await database.query<Operation>(`SELECT ${columns} FROM ${table}
    WHERE actor_principal_id=$1 AND command_key=$2 AND decision='published'
      AND NOT owner_delivery AND ${pdmPendingReceipt}`, [actor, key])
  if (rows.length > 1) throw pending()
  if (rows.length && !rows[0].preserve_sessions) await finish(database, client, rows[0])
}
