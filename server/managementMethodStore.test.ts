import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterEach } from 'vitest'
import { FakeManagementMethodDraftGenerator } from './managementMethodAi'
import { createManagementMethod, initializeManagementMethodStore, provideReadable, readManagementMethodStore, restoreDraft, saveDraft, stopReadable, updateMethodMetadata, ensureManagementMethodStore, withStoreMutation } from './managementMethodStore'
import { ingestManagementMethodMedia, readManagementMethodMedia } from './managementMethodMediaStore'

describe('managementMethodStore', () => {
  const roots: string[] = []
  afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

  describe('ManagementMethodStoreV1', () => {
    it('initializes a missing store with an explicit actor and reads it back', async () => {
      const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev072-method-store-')); roots.push(root)
      const initialized = await initializeManagementMethodStore(root, 'test-principal')
      const readback = await readManagementMethodStore(root)

      expect(initialized.store.methods).toEqual([])
      expect(initialized.revision).toBeTruthy()
      expect(readback.store.methods).toEqual([])
      expect(readback.revision).toBe(initialized.revision)
    })

    it('allocates permanent code once and keeps readable snapshot isolated', async () => {
      const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev032-')); roots.push(root)
      const input = { creationRequestId: crypto.randomUUID(), requestedTitle: '測試辦法', goalAndPurpose: '建立測試原則', confirmedCurrentFacts: '', confirmedTargetRules: '', existingContent: null, selectedMedia: [] }
      const generated = await new FakeManagementMethodDraftGenerator().generate(input)
      const created = await createManagementMethod(root, input, generated.title, generated.body, generated.meta, 'test-principal')
      const replay = await createManagementMethod(root, input, generated.title, generated.body, generated.meta, 'test-principal')
      expect(created.method.code).toBe('MP-0001'); expect(replay.replayed).toBe(true); expect(replay.method.id).toBe(created.method.id)
      const meta = await updateMethodMetadata(root, created.method.id, created.method.methodRevision, crypto.randomUUID(), '測試辦法', 'employee-1', 'test-principal')
      const provided = await provideReadable(root, created.method.id, meta.result.method.workingDraft.revision, meta.result.method.methodRevision, crypto.randomUUID(), 'test-principal')
      expect(provided.result.method.readableSnapshot?.bodyHash).toBe(provided.result.method.workingDraft.bodyHash)
      const changedBody = { type: 'doc' as const, content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: '草稿更新' }] }] }
      const saved = await saveDraft(root, created.method.id, provided.result.method.workingDraft.revision, crypto.randomUUID(), changedBody, 'test-principal')
      expect(saved.result.method.readableSnapshot?.bodyHash).not.toBe(saved.result.method.workingDraft.bodyHash)
      const restored = await restoreDraft(root, created.method.id, saved.result.method.workingDraft.revision, saved.result.method.methodRevision, crypto.randomUUID(), 'test-principal')
      expect(restored.result.method.workingDraft.bodyHash).toBe(restored.result.method.readableSnapshot?.bodyHash)
      const stopped = await stopReadable(root, created.method.id, restored.result.method.methodRevision, crypto.randomUUID(), 'test-principal')
      expect(stopped.result.method.readableSnapshot).toBeNull()
      expect((await readManagementMethodStore(root)).store.nextMethodNumber).toBe(2)
    })
  })
})

describe('managementMethodMediaStore', () => {
  const roots: string[] = []
  afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

  const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0])

  describe('ManagementMethodMediaStore', () => {
    it('validates magic bytes, keeps pending media private, then authorizes a committed reference', async () => {
      const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev032-media-')); roots.push(root)
      await ensureManagementMethodStore(root)
      const creationRequestId = crypto.randomUUID()
      await expect(ingestManagementMethodMedia(root, { bytes: Buffer.from('not-png'), mimeType: 'image/png', altText: '圖', creationRequestId, principalId: 'test-principal' })).rejects.toMatchObject({ code: 'MEDIA_TYPE_INVALID' })
      const asset = await ingestManagementMethodMedia(root, { bytes: pngHeader, mimeType: 'image/png', altText: '測試圖片', creationRequestId, principalId: 'test-principal' })
      await withStoreMutation(root, async ({ store }) => ({ store: { ...store, mediaAssets: [...store.mediaAssets, asset] }, result: null }))
      const input = { creationRequestId, requestedTitle: '含圖片辦法', goalAndPurpose: '建立含圖片的測試文件', confirmedCurrentFacts: '', confirmedTargetRules: '', existingContent: null, selectedMedia: [{ mediaId: asset.id, altText: asset.altText, humanDescription: '測試圖片' }] }
      const generated = await new FakeManagementMethodDraftGenerator().generate(input)
      const created = await createManagementMethod(root, input, generated.title, generated.body, generated.meta, 'test-principal')
      const store = (await readManagementMethodStore(root)).store
      const readable = await readManagementMethodMedia(root, store, asset.id, created.method.id, 'draft')
      expect(readable.bytes.equals(pngHeader)).toBe(true)
      expect(store.mediaAssets.find((item) => item.id === asset.id)?.methodId).toBe(created.method.id)
    })
  })
})
