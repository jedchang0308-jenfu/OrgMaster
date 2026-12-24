import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOrgDocumentFile } from '../src/documentStorage'
import { createDutyMapSeed } from '../src/dutyMapSeed'
import { screenshotOrganizationState } from '../src/screenshotData'
import { createWorkspaceManifest } from '../src/versionWorkspace'
import { createOrgmasterServer } from './orgmasterServer'
import type { OrgmasterAuthRuntime } from './orgmasterAuthApi'

const servers: Server[] = []
const roots: string[] = []
const runtime: OrgmasterAuthRuntime = { configResult: { configured: false, missing: ['ORGMASTER_POSTGRES_URL'], reason: 'isolated RD fixture' } }
async function listen(server: Server) {
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback address')
  return `http://127.0.0.1:${address.port}`
}
async function login(base: string, profileId: string) {
  const response = await fetch(base + '/api/auth/development/session', {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ profileId }),
  })
  expect(response.status).toBe(200)
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Missing trusted development profile cookie')
  return cookie
}
async function setup() {
  vi.stubEnv('ORGMASTER_PERSISTENCE_MODE', 'local-json')
  vi.stubEnv('ORGMASTER_JENFU_SSO_HANDOFF_MODE', 'off')
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-duty-map-server-rd-'))
  roots.push(root)
  let sequence = 0
  const state = createDutyMapSeed({ ...structuredClone(screenshotOrganizationState), departments: [], duties: [], dutyMap: undefined,
    employees: [], positions: [], members: [], assignments: [], dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
  }, () => `node-${++sequence}`)
  const savedAt = '2026-11-25T00:00:00.000Z'
  const document = createOrgDocumentFile(state, 'document', savedAt)
  const raw = JSON.stringify(document)
  await mkdir(join(root, 'data', 'orgmaster-versions'), { recursive: true })
  await writeFile(join(root, 'data', 'orgmaster-versions', 'current-1.json'), raw)
  await writeFile(join(root, 'data', 'orgmaster-workspace.v1.json'), JSON.stringify(createWorkspaceManifest('current-1', savedAt)))
  const base = await listen(createOrgmasterServer({ root, authRuntime: runtime, devIdentityEnabled: true }))
  return { root, raw, state, base }
}
afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() })
    expect(server.listening).toBe(false)
  }
  vi.restoreAllMocks(); vi.unstubAllEnvs()
  for (const root of roots.splice(0)) {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('orgmaster-duty-map-server-rd-')) throw new Error('Unexpected cleanup path')
    await rm(root, { recursive: true, force: true })
  }
})

describe('DEV-071 actual server and SDK wire RD self-check', () => {


  it('routes an authenticated scenario save through the actual workspace, map and private reader endpoints', async () => {
    const { base } = await setup()
    const admin = await login(base, 'administrator')
    const employee = await login(base, 'employee')
    const headers = { cookie: admin, origin: base, 'content-type': 'application/json' }
    const index = await (await fetch(base + '/api/orgmaster/workspace', { headers })).json()
    const create = await fetch(base + '/api/orgmaster/workspace/versions', { headers, method: 'POST',
      body: JSON.stringify({ sourceVersionId: index.currentVersionId, expectedManifestRevision: index.manifestRevision, name: '方案' }) })
    expect(create.status).toBe(201)
    const { createdVersionId } = await create.json()
    const url = base + '/api/orgmaster/scenario-methods/' + createdVersionId
    const before = await (await fetch(url, { headers })).json()
    expect(before.canCreate).toBe(true)
    const save = await fetch(url, { headers, method: 'POST', body: JSON.stringify({ expectedRevision: before.revision,
      command: { type: 'create', title: '限定草稿條文', body: { type: 'doc', content: [{ type: 'paragraph' }] } } }) })
    expect(save.status).toBe(200)
    const visible = await (await fetch(base + '/api/orgmaster/duty-map?versionId=' + createdVersionId, { headers })).json()
    expect(visible.methods.map((m: { title: string }) => m.title)).toEqual(['限定草稿條文'])
    const restricted = await fetch(url, { headers: { cookie: employee } })
    expect(restricted.headers.get('cache-control')).toBe('no-store')
    expect(await restricted.json()).toMatchObject({ methods: [], canCreate: false })
  })



  it('does not accept development cookies or raw actor headers with the production adapter disabled', async () => {
    const f = await setup()
    const base = await listen(createOrgmasterServer({ root: f.root, authRuntime: runtime, devIdentityEnabled: false }))
    const attempted = await fetch(base + '/api/orgmaster/duty-map?versionId=current-1', { headers: {
      cookie: 'orgmaster_dev_profile=administrator', 'x-orgmaster-dev-issuer': 'urn:orgmaster:dev', 'x-orgmaster-dev-subject': 'local-admin',
    } })
    expect(attempted.status).toBe(503)
    const hidden = await fetch(base + '/api/auth/development/session', {
      method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ profileId: 'administrator' }),
    })
    expect(hidden.status).toBe(404)
  })
})
