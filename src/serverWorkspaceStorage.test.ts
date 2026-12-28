import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkPendingWorkspaceSave, workspaceSaveTracking, stopSaveTracking, loadWorkspaceIndex, loadWorkspaceVersion, saveWorkspaceDocument } from './serverWorkspaceStorage'
import { sections, type SectionTags } from './workspace/sections'
import { createWorkspaceManifest } from './versionWorkspace'
import { createOrgDocumentFile, orgStateSignature } from './documentStorage'
import { screenshotOrganizationState } from './screenshotData'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('workspace client recovery messages', () => {
  it('surfaces the server validation reason for an invalid V7 document', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      error: 'VERSION_INVALID',
      reason: 'PROCESS_NODE_CYCLE',
    }), { status: 422, headers: { 'Content-Type': 'application/json' } })))

    const result = await loadWorkspaceVersion('draft-1')

    expect(result).toEqual({
      status: 'failed',
      message: '版本工作區無法完成操作：PROCESS_NODE_CYCLE',
      statusCode: 422,
      code: 'VERSION_INVALID',
    })
  })
})

describe('workspace read cancellation', () => {
  it('forwards the same AbortSignal only to the index/version GET readers', async () => {
    const fetchMock = vi.fn(async (_url: string, _options?: RequestInit) => new Response('{}', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await loadWorkspaceIndex(controller.signal)
    await loadWorkspaceVersion('draft/1', controller.signal)
    await saveWorkspaceDocument('draft/1', createOrgDocumentFile(screenshotOrganizationState, 'copy'), 'rev-1', 'draft-edit')
    expect(fetchMock.mock.calls[0]).toEqual(['/api/orgmaster/workspace', { cache: 'no-store', signal: controller.signal }])
    expect(fetchMock.mock.calls[1]).toEqual(['/api/orgmaster/workspace/versions/draft%2F1', { cache: 'no-store', signal: controller.signal, headers: { 'x-orgmaster-sections': 'v1' } }])
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'PUT' })
    expect(fetchMock.mock.calls[2][1]).not.toHaveProperty('signal')
  })

  it('settles a cancelled read without changing it into a business request', async () => {
    const fetchMock = vi.fn((_url: string, options?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const reading = loadWorkspaceIndex(controller.signal)
    controller.abort()
    expect(await reading).toMatchObject({ status: 'failed' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('method')
  })
})

describe('first workspace read', () => {
  const time = '2026-12-01T00:00:00.000Z'
  const version = { ...createWorkspaceManifest('current-1', time).entries[0], revision: 'rev-1', updatedAt: time }
  const document = createOrgDocumentFile(screenshotOrganizationState, 'document')
  const index = { app: 'OrgMaster', workspaceVersion: 1, currentVersionId: version.id, versions: [version], manifestRevision: 'rev-m' }

  it.each(['系統維護中，請稍後重新整理。\n', JSON.stringify({code:'SERVICE_MAINTENANCE'})])('allows a manual retry after an explicit hold without replay: %s', async body => {
    const storage = new Map<string,string>()
    vi.stubGlobal('sessionStorage',{getItem:storage.get.bind(storage), setItem:storage.set.bind(storage),removeItem:storage.delete.bind(storage)})
    const request = vi.fn().mockResolvedValueOnce(new Response(body,{status:503})).mockResolvedValueOnce(Response.json({version,document}))
    vi.stubGlobal('fetch',request)
    const save = () => saveWorkspaceDocument(version.id,document,'rev-0','current-maintenance',undefined,'actor-a')
    expect(await save()).toMatchObject({status:'failed',code:'WRITE_PAUSED'})
    expect(request).toHaveBeenCalledTimes(1)
    expect(storage.size).toBe(0)
    expect(await save()).toMatchObject({status:'loaded'})
    expect(request.mock.calls.map(([,init])=>init.method)).toEqual(['PUT','PUT'])
  })
  it('allows explicit local release only after a matching read, with no write replay', async () => {
    const storage = new Map<string,string>()
    vi.stubGlobal('sessionStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) })
    vi.stubGlobal('navigator', { locks: { request: (_key: string, _opt: unknown, fn: (lock: object) => unknown) => fn({}) } })
    const methods: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? 'GET')
      if (init.method === 'PUT') throw Error('lost')
      return Response.json({version, document})
    })
    await saveWorkspaceDocument(version.id,document,'rev-0','current-maintenance',undefined,'actor-a')
    const msg = await workspaceSaveTracking(version.id,'actor-a')
    const stop = (actor: string, rev: string, clean = true) => stopSaveTracking(version.id,actor,rev,msg,()=>clean)
    expect(await stop('actor-b',version.revision)).toBe(false)
    expect(await stop('actor-a',version.revision,false)).toBe(false)
    expect(await stop('actor-a','different')).toBe(false)
    expect(storage.size).toBe(1)
    expect(await stop('actor-a',version.revision)).toBe(true)
    expect(storage.size).toBe(0)
    expect(methods).toEqual(['PUT','GET','GET','GET'])
  })
  it('checks a lost acknowledgement without submitting new input or replaying the write', async () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('sessionStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) })
    const calls: string[] = []
    let digest = ''
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(init.method ?? 'GET')
      const headers = new Headers(init.headers)
      if (init.method === 'PUT') {
        digest = headers.get('X-OrgMaster-Save-Digest')!
        throw new Error('lost response')
      }
      expect(headers.get('X-OrgMaster-Save-Check')).toBe(digest)
      if (calls.length === 2) return new Response(null, { status: 404 })
      return Response.json({ version, document }, { headers: { 'X-OrgMaster-Save-Confirmed': digest } })
    })
    const save = () => saveWorkspaceDocument(version.id, document, 'rev-0', 'current-maintenance', undefined, 'actor-a')
    expect(await save()).toMatchObject({ status: 'failed', code: 'SAVE_PENDING' })
    expect(storage.size).toBe(1)
    expect(await save()).toMatchObject({ status: 'loaded' })
    expect(calls).toEqual(['PUT', 'GET', 'GET'])
    expect(storage.size).toBe(0)
  })

  it('reopens an interrupted save with only an opaque same-actor GET, even after another edit', async () => {
    function storage() {
      const map = new Map<string, string>()
      return { map, getItem: map.get.bind(map), setItem: map.set.bind(map), removeItem: map.delete.bind(map) }
    }
    const shared = storage()
    vi.stubGlobal('localStorage', shared)
    vi.stubGlobal('sessionStorage', storage())
    const calls: string[] = []
    let digest = ''
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      calls.push(init.method || 'GET')
      expect(headers.get('X-OrgMaster-Expected-Actor')).toBe('actor-a')
      if (init.method === 'PUT') {
        digest = headers.get('X-OrgMaster-Save-Digest')!
        throw Error('reply lost')
      }
      expect(headers.get('X-OrgMaster-Save-Check')).toBe(digest)
      if (calls.length === 2) throw Error('check lost')
      return Response.json({ version, document }, { headers: { 'X-OrgMaster-Save-Superseded': digest } })
    })
    expect(await saveWorkspaceDocument(version.id, document, 'rev-0', 'current-maintenance', undefined, 'actor-a'))
      .toMatchObject({ status: 'failed', code: 'SAVE_PENDING' })
    vi.stubGlobal('sessionStorage', storage())
    expect([...shared.map.keys()]).toEqual([expect.stringMatching(/^orgmaster\.save\.[a-f0-9]{64}$/)])
    expect([...shared.map.values()]).toEqual([digest])
    expect(await checkPendingWorkspaceSave(version.id, 'actor-b')).toBeUndefined()
    expect(await workspaceSaveTracking(version.id, 'actor-a')).toContain(digest.slice(0, 12))
    expect(await checkPendingWorkspaceSave(version.id, 'actor-a')).toMatchObject({ statusCode: 409, code: 'SAVE_SUPERSEDED' })
    expect(calls).toEqual(['PUT', 'GET', 'GET'])
    expect(shared.map.size).toBe(0)
  })

  it('does not queue a second PUT while another tab owns the same writer/version lock', async () => {
    const lock = vi.fn(async (_key, options, acquire) => {
      expect(options).toEqual({ ifAvailable: true })
      return acquire(null)
    })
    vi.stubGlobal('navigator', { locks: { request: lock } })
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    expect(await saveWorkspaceDocument(version.id, document, 'rev-0', 'current-maintenance', undefined, 'actor-a'))
      .toMatchObject({ status: 'failed', code: 'SAVE_BUSY' })
    expect(lock).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })

  it('sends no command or receipt lookup if tracking storage is full', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => { throw Error('full') } })
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    expect(await saveWorkspaceDocument(version.id, document, 'rev-0', 'current-maintenance', undefined, 'actor-a'))
      .toMatchObject({ status: 'failed', code: 'SAVE_STORAGE' })
    expect(request).not.toHaveBeenCalled()
  })

  it('validates a bundled document without retaining a duplicate in the index', async () => {
    const fetcher = vi.fn(async () => Response.json({ ...index, opening: { document, version } }))
    vi.stubGlobal('fetch', fetcher)
    const loaded = await loadWorkspaceIndex(undefined, null)
    expect(fetcher).toHaveBeenCalledWith('/api/orgmaster/workspace', expect.objectContaining({ headers: { 'X-OrgMaster-Open': '*', 'x-orgmaster-sections': 'v1' } }))
    expect(loaded).toMatchObject({ status: 'loaded', value: index, opening: { version } })
    if (loaded.status !== 'loaded' || !loaded.opening) throw new Error('no valid document')
    expect(loaded.value).not.toHaveProperty('opening')
    expect(loaded.opening.signature).toBe(orgStateSignature(loaded.opening.document.state))
  })

  it('reuses only matching sections of the same version and never restores hidden links', async () => {
    const sectionTags = Object.fromEntries(sections.map(key => [key, 'a'.repeat(64)])) as SectionTags
    const base = { document, version, sectionTags }
    const partial = { version, sectionTags, partial: 'v1', document: { ...document, state: {} } }
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(partial))
      .mockResolvedValueOnce(Response.json({ ...partial, sectionTags: { ...sectionTags, positions: 'b'.repeat(64) } }))
      .mockResolvedValueOnce(Response.json(partial))
    vi.stubGlobal('fetch', fetcher)
    const result = await loadWorkspaceVersion(version.id, undefined, base)
    expect(result.status).toBe('loaded')
    if (result.status === 'loaded') {
      expect(result.value.document.state.employees).toEqual(document.state.employees)
      expect(result.value.document.state.dutyMap).toBeUndefined()
    }
    expect((await loadWorkspaceVersion(version.id, undefined, base)).status).toBe('failed')
    expect((await loadWorkspaceVersion('other', undefined, base)).status).toBe('failed')
  })

  it.each([undefined, { document, version: { ...version, revision: 'old' } }, { document: {}, version }])(
    'keeps the original version read path for missing or inconsistent openings %#', async opening => {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...index, opening })))
      expect(await loadWorkspaceIndex(undefined, 'current-1')).toEqual({ status: 'loaded', value: index })
    },
  )
})
