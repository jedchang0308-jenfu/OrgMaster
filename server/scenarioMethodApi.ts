import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import { z } from 'zod'
import { editorDocumentSchema } from '../src/managementMethods/schema'
import type { GovernanceActorContext } from '../src/governance/types'
import type { AuthorizeDutyMapWorkspace } from './dutyMapApi'
import { scenarioMethodPermissions } from './managementMethodAuthorization'
import { readExistingMethodCatalog } from './managementMethodStore'
import { withOrgMasterRootLock } from './orgmasterFileStore'
import { assertMigrationWritesAllowed } from './orgmasterMigrationGate'
import { OrgmasterPersistenceError, usesCloudSqlPersistence, withPersistenceTransaction, writePersistenceArtifacts } from './orgmasterPersistenceRepository'
import { verifiedGovernanceActor } from './orgmasterRequestIdentity'
import { readCurrentWorkspaceVersion, readExistingWorkspaceVersion, WorkspaceStoreError } from './orgmasterWorkspaceStore'
import { applyScenarioCommand, freezeReadableMethods, projectMethodLinks, readableSnapshotIds, readScenario, requireCommandAccess, scenarioArtifact,
  ScenarioError, scenarioMedia, scenarioRevision, scenarioView, type ScenarioAccess } from './scenarioMethodStore'

const id = z.string().min(1).max(256)
const links = z.array(z.object({ kind: z.enum(['duty', 'group']), id }).strict())
const content = { title: z.string().trim().min(1).max(120), body: editorDocumentSchema }
const mutationSchema = z.object({ expectedRevision: id, command: z.discriminatedUnion('type', [
  z.object({ type: z.literal('initialize') }).strict(),
  z.object({ type: z.literal('create'), ...content, links: links.optional() }).strict(),
  z.object({ type: z.literal('edit'), methodId: id, ...content, links: links.optional() }).strict(),
  z.object({ type: z.literal('retire'), methodId: id, retired: z.boolean() }).strict(),
  z.object({ type: z.literal('links'), methodId: id, links }).strict(),
]) }).strict()
async function mutation(request: IncomingMessage) {
  if (!/^application\/json(?:\s*;|$)/i.test(String(request.headers['content-type']))) throw new ScenarioError(415, 'SCENARIO_INPUT_INVALID')
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk)
    length += bytes.length
    if (length > 4 * 1024 * 1024) throw new ScenarioError(413, 'SCENARIO_INPUT_TOO_LARGE')
    chunks.push(bytes)
  }
  try { return mutationSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
  catch { throw new ScenarioError(400, 'SCENARIO_INPUT_INVALID') }
}
async function permissions(root: string, actor: GovernanceActorContext, write: boolean): Promise<ScenarioAccess> {
  return { write, ...await scenarioMethodPermissions(root, actor) }
}
function json(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(body))
}
export function createScenarioMethodMiddleware(root: string, authorize: AuthorizeDutyMapWorkspace,
  getAccess = permissions): Connect.NextHandleFunction {
  return (request, response, next) => {
    const path = request.url?.split('?')[0] ?? ''
    if (!path.startsWith('/api/orgmaster/scenario-methods/')) return next()
    response.setHeader('Cache-Control', 'no-store')
    const run = async () => {
      const match = /^\/api\/orgmaster\/scenario-methods\/([A-Za-z0-9-]{1,80})(?:\/media\/([A-Za-z0-9-]{1,256})\/([A-Za-z0-9-]{1,256}))?$/.exec(path)
      if (!match) throw new ScenarioError(404, 'SCENARIO_NOT_FOUND')
      const [, versionId, methodId, mediaId] = match
      const write = request.method === 'POST' && !mediaId
      if (request.method !== 'GET' && !write) throw new ScenarioError(405, 'METHOD_NOT_ALLOWED')
      const compare = request.method === 'GET' && !mediaId && new URLSearchParams(request.url?.split('?')[1]).get('compare') === '1'
      const actor = verifiedGovernanceActor(request)
      if (!actor?.principalId.trim()) throw new ScenarioError(401, 'IDENTITY_CONTEXT_REQUIRED')
      const checkWorkspace = async (writing: boolean) => {
        const principal = await authorize(request, writing)
        if (principal !== undefined && principal !== actor.principalId) throw new ScenarioError(403, 'WORKSPACE_ACCESS_FORBIDDEN')
      }
      await checkWorkspace(write)
      const input = write ? await mutation(request) : null
      const load = async () => {
        const selected = await readExistingWorkspaceVersion(root, versionId)
        if (selected.version.kind !== 'draft') throw new ScenarioError(404, 'SCENARIO_NOT_FOUND')
        const current = compare ? (await readCurrentWorkspaceVersion(root)).document.state : undefined
        const data = await readScenario(root, versionId)
        const catalog = await readExistingMethodCatalog(root)
        const shared = new Map(catalog?.methods.map(method => [method.id, method] as const))
        let canWrite = selected.version.status === 'active'
        if (canWrite && !write && !mediaId) {
          try { await checkWorkspace(true) }
          catch (error) {
            const denied = error as { status?: number; code?: string }
            if (denied.status !== 403 || denied.code !== 'WORKSPACE_WRITE_FORBIDDEN') throw error
            canWrite = false
          }
        }
        const access = await getAccess(root, actor, canWrite)
        return { selected, data, shared, access, current }
      }
      if (!input) {
        const { selected, data, shared, access, current } = await load()
        if (mediaId) {
          const asset = scenarioMedia(data?.store, methodId, mediaId, shared, access)
          response.setHeader('Content-Type', asset.mimeType)
          response.setHeader('X-Content-Type-Options', 'nosniff')
          response.statusCode = 200
          response.end(Buffer.from(asset.base64, 'base64'))
        } else {
          const view = scenarioView(selected, data, shared, access)
          if (current) {
            const ids = access.readReadable ? readableSnapshotIds(shared.values()) : new Set<string>()
            json(response, 200, { view, current: projectMethodLinks(current, ids) })
          } else json(response, 200, view)
        }
        return
      }
      const result = await withPersistenceTransaction(() => withOrgMasterRootLock(root, async () => {
        await checkWorkspace(true)
        await assertMigrationWritesAllowed(root)
        const { selected, data, shared, access } = await load()
        requireCommandAccess(data?.store, input.command, shared, access)
        if (scenarioRevision(selected, data?.revision) !== input.expectedRevision) throw new ScenarioError(409, 'SCENARIO_REVISION_CONFLICT')
        let store = data?.store
        if (input.command.type === 'initialize') {
          if (store?.baselineAt) throw new ScenarioError(409, 'SCENARIO_BASELINE_EXISTS')
          store = await freezeReadableMethods(root, selected.document.state, store?.orgBaseline ?? null)
        } else {
          if (!store) throw new ScenarioError(409, 'SCENARIO_BASELINE_MISSING')
          applyScenarioCommand(store, input.command, selected.document.state)
        }
        const artifact = scenarioArtifact(root, versionId, store, data?.revision ?? null)
        const written = await writePersistenceArtifacts([artifact], { updatedBy: actor.principalId, reasonCode: 'scenario_method_' + input.command.type })
        const updated = { store, revision: written.revisions[artifact.artifactKey] }
        if (usesCloudSqlPersistence()) {
          // The native writer holds the authority lock until commit. Re-read any
          // independent changes that committed while it waited, then commit or roll back.
          await checkWorkspace(true)
          const fresh = await load()
          if (fresh.selected.version.revision !== selected.version.revision) throw new ScenarioError(409, 'SCENARIO_REVISION_CONFLICT')
          requireCommandAccess(store, input.command, fresh.shared, fresh.access)
          return scenarioView(fresh.selected, updated, fresh.shared, fresh.access)
        }
        return scenarioView(selected, updated, shared, access)
      }))
      json(response, 200, result)
    }
    void run().catch(error => {
      if (error instanceof ScenarioError || (error?.status && /^WORKSPACE_[A-Z_]+$/.test(error.code))) json(response, error.status, { error: error.code })
      else if (error instanceof WorkspaceStoreError && error.code === 'WORKSPACE_ENTRY_NOT_FOUND') json(response, 404, { error: error.code })
      else if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') json(response, 409, { error: 'SCENARIO_REVISION_CONFLICT' })
      else json(response, 503, { error: 'SCENARIO_UNAVAILABLE' })
    })
  }
}
