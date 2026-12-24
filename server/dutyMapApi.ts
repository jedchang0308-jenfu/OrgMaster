import { sendBody } from './responseBody'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import { buildDutyMapProjection, type DutyMapMethodLinkResult, type DutyMapProjection } from '../src/dutyMap'
import type { GovernanceActorContext } from '../src/governance/types'
import type { ManagementMethodV1 } from '../src/managementMethods/types'
import type { WorkspaceDocumentResult } from '../src/versionWorkspace'
import { scenarioMethodPermissions } from './managementMethodAuthorization'
import { readScenario, scenarioMap } from './scenarioMethodStore'
import { getManagementMethodPaths, readManagementMethodStore } from './managementMethodStore'
import { persistenceArtifactExists } from './orgmasterPersistenceRepository'
import { verifiedGovernanceActor, RequestIdentityRevalidationError } from './orgmasterRequestIdentity'
import { readExistingWorkspaceVersion, WorkspaceStoreError } from './orgmasterWorkspaceStore'
import { DutyMapError } from './dutyMapError'

export const DUTY_MAP_API_PATH = '/api/orgmaster/duty-map'
export type AuthorizeDutyMapWorkspace = (request: IncomingMessage, write: boolean) => Promise<string | undefined>
export interface DutyMapApiDependencies {
  readVersion?: (root: string, versionId: string) => Promise<WorkspaceDocumentResult>
  readMethods?: (root: string) => Promise<ManagementMethodV1[]>
  canReadMethod?: (root: string, actor: GovernanceActorContext, method: ManagementMethodV1) => Promise<boolean>
}

async function readVersion(root: string, versionId: string) {
  try {
    return await readExistingWorkspaceVersion(root, versionId)
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (code === 'ENOENT' || code === 'PERSISTENCE_ARTIFACT_NOT_FOUND') throw new DutyMapError(503, 'DUTY_MAP_SOURCE_UNAVAILABLE')
    throw error
  }
}
async function readMethods(root: string) {
  if (!await persistenceArtifactExists(getManagementMethodPaths(root).current, 'orgmaster-management-methods.v1.json')) return []
  return (await readManagementMethodStore(root)).store.methods
}
function send(response: ServerResponse, status: number, payload: unknown) {
  if (response.destroyed || response.writableEnded) return
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  const body = JSON.stringify(payload)
  if (status === 200) sendBody(response, body)
  else response.end(body)
}
export function mapDutyMapError(error: unknown): { status: number; code: string } {
  if (error instanceof DutyMapError) return { status: error.status, code: error.code }
  if (error instanceof RequestIdentityRevalidationError) return { status: error.status, code: error.code }
  if (error instanceof WorkspaceStoreError) {
    return error.code === 'WORKSPACE_ENTRY_NOT_FOUND' ? { status: 404, code: 'WORKSPACE_ENTRY_NOT_FOUND' }
      : { status: 503, code: 'DUTY_MAP_SOURCE_UNAVAILABLE' }
  }
  // authorizeWorkspace owns its error class; preserve its public access decision only.
  const access = error as { status?: unknown; code?: unknown } | null
  if (access && [401, 403, 503].includes(Number(access.status))
    && typeof access.code === 'string' && /^WORKSPACE_[A-Z_]+$/.test(access.code)) {
    return { status: Number(access.status), code: access.code }
  }
  return { status: 503, code: 'DUTY_MAP_UNAVAILABLE' }
}

function versionIdFrom(url: URL) {
  const values = url.searchParams.getAll('versionId')
  if (values.length !== 1 || !/^[A-Za-z0-9-]{1,80}$/.test(values[0])) throw new DutyMapError(400, 'DUTY_MAP_INPUT_INVALID')
  return values[0]
}
function methodLinks(projection: DutyMapProjection, methodId: string): DutyMapMethodLinkResult {
  const result: DutyMapMethodLinkResult = { versionId: projection.versionId, revision: projection.revision, methodId, links: [] }
  const map = projection.map
  if (!map) return result
  const seen = new Set<string>()
  for (const link of map.methodLinks.filter(value => value.methodId === methodId)) {
    const group = link.target.kind === 'group' ? map.groups.find(value => value.id === link.target.id)
      : map.groups.find(value => value.id === map.memberships.find(member => member.dutyId === link.target.id)?.groupId)
    const department = projection.departments.find(value => value.id === group?.departmentId)
    const title = link.target.kind === 'group' ? group?.title : projection.duties.find(value => value.id === link.target.id)?.title
    const key = `${link.target.kind}:${link.target.id}`
    if (!group || !department || !title || seen.has(key)) continue
    seen.add(key)
    result.links.push({ target: link.target, title, departmentId: department.id, departmentName: department.name, groupId: group.id, groupTitle: group.title })
  }
  return result
}

/** Reads use exactly the existing workspace read boundary, never governance write access. */
export function createOrgmasterDutyMapMiddleware(root: string, authorizeWorkspace: AuthorizeDutyMapWorkspace,
  dependencies: DutyMapApiDependencies = {}): Connect.NextHandleFunction {
  const loadVersion = dependencies.readVersion ?? readVersion
  const loadMethods = dependencies.readMethods ?? readMethods
  return (request, response, next) => {
    const pathname = request.url?.split('?')[0] ?? ''
    if (pathname !== DUTY_MAP_API_PATH && !pathname.startsWith(DUTY_MAP_API_PATH + '/')) return next()
    const run = async () => {
      const actor = verifiedGovernanceActor(request)
      if (!actor?.principalId.trim()) throw new DutyMapError(401, 'IDENTITY_CONTEXT_REQUIRED')
      const authorize = async () => {
        const principal = await authorizeWorkspace(request, false)
        if (principal !== undefined && principal !== actor.principalId) throw new DutyMapError(403, 'WORKSPACE_ACCESS_FORBIDDEN')
      }
      await authorize()
      const url = new URL(request.url ?? '/', 'http://orgmaster.local')
      const projectionFor = async (versionId: string, includeMethods: boolean) => {
        const selected = await loadVersion(root, versionId)
        const [methods, data] = await Promise.all([
          includeMethods ? loadMethods(root) : [],
          includeMethods && selected.version.kind === 'draft' ? readScenario(root, versionId) : null,
        ])
        const hasPrivate = data?.store.methods.some(method => method.scenarioOnly)
        const access = hasPrivate || !dependencies.canReadMethod && methods.some(method => method.readableSnapshot)
          ? await scenarioMethodPermissions(root, actor) : null
        const readable = []
        for (const method of methods) {
          if (method.readableSnapshot && (dependencies.canReadMethod ? await dependencies.canReadMethod(root, actor, method) : access?.readReadable)) {
            readable.push({ id: method.id, code: method.code, title: method.readableSnapshot.title })
          }
        }
        let visibleMethods = readable
        let state = selected.document.state
        if (includeMethods && selected.version.kind === 'draft') {
          const sharedIds = new Set(readable.map(method => method.id))
          const frozen = scenarioMap(data?.store, state, (id, scenarioOnly) => scenarioOnly ? !!access?.readDraft : sharedIds.has(id))
          visibleMethods = frozen.methods
          if (state.dutyMap) state = { ...state, dutyMap: { ...state.dutyMap, methodLinks: frozen.links } }
        }
        const projection = buildDutyMapProjection(state, {
          versionId: selected.version.id, versionName: selected.version.name,
          versionKind: selected.version.kind, revision: selected.version.revision,
        }, visibleMethods, false)
        const readableIds = new Set(visibleMethods.map(method => method.id))
        if (projection.map) projection.map.methodLinks = projection.map.methodLinks.filter(link => readableIds.has(link.methodId))
        return projection
      }
      if (pathname === DUTY_MAP_API_PATH && request.method === 'GET') {
        send(response, 200, await projectionFor(versionIdFrom(url), true)); return
      }
      if (pathname === DUTY_MAP_API_PATH + '/method-links' && request.method === 'GET') {
        const versionId = versionIdFrom(url)
        const methodId = url.searchParams.get('methodId')
        if (url.searchParams.getAll('methodId').length !== 1 || !methodId || methodId.length > 200) throw new DutyMapError(400, 'DUTY_MAP_INPUT_INVALID')
        const projection = await projectionFor(versionId, true)
        if (!projection.methods.some(method => method.id === methodId)) throw new DutyMapError(404, 'METHOD_NOT_FOUND')
        send(response, 200, methodLinks(projection, methodId)); return
      }
      if ([DUTY_MAP_API_PATH, DUTY_MAP_API_PATH + '/method-links'].includes(pathname)) {
        response.setHeader('Allow', 'GET')
        throw new DutyMapError(405, 'METHOD_NOT_ALLOWED')
      }
      throw new DutyMapError(404, 'DUTY_MAP_NOT_FOUND')
    }
    void run().catch(error => {
      const mapped = mapDutyMapError(error)
      send(response, mapped.status, { error: mapped.code })
    })
  }
}
