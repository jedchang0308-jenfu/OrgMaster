// Explicit wire negotiation only. Never create a second grant or session reader.
import { z } from 'zod'
import { AdministrationError, administrationPolicySchema, parseAdministrationCommand } from '../src/governance/administration'
import type { UsersSnapshot, UserSystem } from '../src/governance/users'
import { validPublication } from './orgmasterProjedPrincipalService'

export const PROJET_PRINCIPAL_VERSION = 'orgmaster.projet-principal.v2' as const
const commandVersions = new Map([
  ['orgmaster.administration-command.v2','orgmaster.administration-command.v1'],
  ['orgmaster.administration-batch-command.v3','orgmaster.administration-batch-command.v2'],
])
const envelope = z.looseObject({
  contractVersion: z.string(),
  target: z.looseObject({applicationId:z.string().nullable()}).nullable(),
  applications: z.array(z.string()).optional(),
  catalogBindings: z.record(z.string(), z.unknown()),
})

// Run before preview, request hashing, CAS and the original writer. Never rewrite opaque IDs.
export function parseProjetCommand(input: unknown) {
  try { return normalizeCommand(input) }
  catch { throw new AdministrationError('ADMIN_TARGET_INVALID') }
}

function normalizeCommand(input: unknown) {
  if (!input || typeof input !== 'object' || !('contractVersion' in input)
    || typeof input.contractVersion !== 'string' || !commandVersions.has(input.contractVersion)) {
    return parseAdministrationCommand(input)
  }
  const wire = envelope.parse(input)
  const contractVersion = commandVersions.get(wire.contractVersion)
  if (!contractVersion) throw Error('PROJET_VERSION_INVALID')
  function key(id: string) {
    if (id === 'projed') throw Error('PROJET_MIXED_APPLICATION_IDS')
    return id === 'projet' ? 'projed' : id
  }
  return parseAdministrationCommand({
    ...wire, contractVersion,
    target: wire.target && { ...wire.target, applicationId: wire.target.applicationId === null ? null : key(wire.target.applicationId) },
    ...(wire.applications && {applications: wire.applications.map(key)}),
    catalogBindings: Object.fromEntries(Object.entries(wire.catalogBindings).map(([id,v]) => [key(id),v])),
  })
}

export function projetPolicy(input: unknown) {
  const policy = administrationPolicySchema.parse(input)
  return {...policy, contractVersion:'orgmaster.administration-policy.v2',
    grants:policy.grants.map(g => g.applicationId === 'projed' ? {...g,applicationId:'projet'} : g)}
}

function directoryRows<T extends {applicationId:string}>(rows:T[]) {
  const seen = new Set<string>()
  return rows.map(row => {
    if (row.applicationId === 'projet' || seen.has(row.applicationId)) throw Error('PROJET_DIRECTORY_CONFLICT')
    seen.add(row.applicationId)
    if (row.applicationId !== 'projed') return row
    const {projed, ...rest} = row as T & Pick<UserSystem,'projed'>
    return {...rest, applicationId:'projet', ...(projed && {projet:projed})}
  })
}

export function projetDirectory(snapshot: UsersSnapshot) {
  if (snapshot.contractVersion !== 'orgmaster.users.v1') throw Error('PROJET_DIRECTORY_VERSION')
  return {...snapshot, contractVersion:'orgmaster.users.v2', systems:directoryRows(snapshot.systems),
    users:snapshot.users.map(user => ({...user,systems:directoryRows(user.systems)}))}
}

// Input only from the verified enrollment service. Publications never prove session validity.
export function projetPublication(row: unknown) {
  if (!validPublication(row)) throw Error('PROJET_PUBLICATION_INVALID')
  return {...row,contractVersion:PROJET_PRINCIPAL_VERSION}
}

type SessionFence = {principalId:string; mappingRevision:string; authEpoch:string}
type CurrentAdmission = SessionFence & {admissionValid:boolean; sessionValid:boolean; loginEligible:boolean}

// Reuse the same verified server-side reader for both names, including revoked_before and
// provider/session checks. This additional fence cannot turn a denial into an admission.
export async function checkProjetSession(app:string, session:SessionFence,
  readCurrent:(app:'projed', principalId:string)=>Promise<CurrentAdmission|null>) {
  if ((app !== 'projed' && app !== 'projet') || !session.principalId?.trim()) return false
  const current = await readCurrent('projed',session.principalId)
  const valid = (n:string) => typeof n === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(n) && BigInt(n) <= 9223372036854775807n
  return current?.admissionValid === true && current.sessionValid === true && current.loginEligible === true
    && current.principalId === session.principalId && valid(session.authEpoch) && current.authEpoch === session.authEpoch
    && valid(session.mappingRevision) && session.mappingRevision !== '0' && current.mappingRevision === session.mappingRevision
}

export function projetBindings<T extends {projed?:unknown}>(bindings:T) {
  if (Object.hasOwn(bindings,'projet')) throw new AdministrationError('ADMINISTRATION_DEPENDENCY_UNAVAILABLE')
  const {projed,...others} = bindings
  return projed ? {...others,projet:projed} : others
}

export const projetId = (id:string|null) => id === 'projed' ? 'projet' : id
