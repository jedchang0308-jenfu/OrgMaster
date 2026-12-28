import { mkdtemp, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createWorkbenchPreferenceRepository, workbenchPreferenceFilePath } from './workbenchPreferenceRepository'

describe('workbench preference repository', () => {
  it('preserves authoritative receipts across writers and later human edits without replaying old effects', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-workbench-command-'))
    try {
      const one = createWorkbenchPreferenceRepository(root), two = createWorkbenchPreferenceRepository(root)
      const command = { commandId: randomUUID(), requestId: randomUUID() }
      const first = await one.upsert('principal-one', 'employees', 286, command)
      await Promise.all([two.upsert('principal-one', 'duties', 300), one.upsert('principal-one', 'positions', 320)])
      await two.upsert('principal-one', 'employees', 350)
      expect(await two.upsert('principal-one', 'employees', 286, { ...command, requestId: randomUUID() })).toEqual(first)
      expect((await one.read('principal-one')).listWidths.employees?.preferredPx).toBe(350)
      expect(await two.command!('principal-one', command.commandId)).toMatchObject({ ...command, listWidth: first })
      expect(await two.command!('principal-other', command.commandId)).toBeUndefined()
      await expect(one.upsert('principal-one', 'employees', 300, command)).rejects.toMatchObject({ code: 'PREFERENCE_COMMAND_CONFLICT' })
      expect((await one.read('principal-one')).listWidths).toHaveProperty('duties')
      expect(await one.read('principal-one')).not.toHaveProperty('commandReceipts')
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  it('stores an opaque principal-hashed local projection and round trips it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-workbench-'))
    try {
      const principalId = 'principal/private@example.test'
      const repository = createWorkbenchPreferenceRepository(root)
      await repository.upsert(principalId, 'employees', 286)
      const path = workbenchPreferenceFilePath(root, principalId)
      expect(path).not.toContain(principalId)
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ version: 1, listWidths: { employees: { preferredPx: 286 } } })
      expect((await repository.read(principalId)).listWidths.employees?.preferredPx).toBe(286)
    } finally { await rm(root, { recursive: true, force: true }) }
  })

  it('serializes same-principal writes and does not create a file for read', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-workbench-'))
    try {
      const principalId = 'principal-2'
      const repository = createWorkbenchPreferenceRepository(root)
      expect((await repository.read(principalId)).listWidths).toEqual({})
      await expect(stat(workbenchPreferenceFilePath(root, principalId))).rejects.toMatchObject({ code: 'ENOENT' })
      await Promise.all([repository.upsert(principalId, 'employees', 220), repository.upsert(principalId, 'employees', 320)])
      expect((await repository.read(principalId)).listWidths.employees?.preferredPx).toBe(320)
    } finally { await rm(root, { recursive: true, force: true }) }
  })
})

it('keeps detail width separate from list width and isolates principals', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-detail-width-'))
  try {
    const repository = createWorkbenchPreferenceRepository(root)
    await Promise.all([repository.upsert('one', 'duties', 320), repository.upsertDetailWidth('one', 'duties', 480)])
    await repository.upsert('one', 'employees', 300)
    const stored = await repository.read('one')
    expect(stored.listWidths.duties?.preferredPx).toBe(320)
    expect(stored.detailWidths?.duties?.preferredPx).toBe(480)
    expect((await repository.read('two')).detailWidths?.duties).toBeUndefined()
  } finally { await rm(root, { recursive: true, force: true }) }
})
