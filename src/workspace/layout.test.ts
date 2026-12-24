import { describe, expect, it, afterEach, vi } from 'vitest'
import { clampWorkspaceSplitRatio, collectLayoutModules, defaultWorkspaceLayout, emptyWorkspaceLayout, insertWorkspacePanel, moveWorkspacePanel, parseWorkspaceLayout, removeWorkspacePanel, resolveAutomaticPanelTarget, resizeWorkspaceSplit } from './layout'
import { clearWorkspaceLayout, flushWorkspaceLayoutSave, loadWorkspaceLayout, resetWorkspaceLayoutStorageFailureForTests, scheduleWorkspaceLayoutSave, WORKSPACE_LAYOUT_KEY } from './layoutStorage'

// layout
describe('workspace layout', () => {
  it('parses zero-panel state and rejects unknown, duplicate and over-deep trees', () => {
    expect(parseWorkspaceLayout(emptyWorkspaceLayout())).toEqual(emptyWorkspaceLayout())
    expect(parseWorkspaceLayout({ version: 1, root: { kind: 'stack', tabs: ['unknown'], activeTab: 'unknown' }, visualState: {} })).toBeNull()
    expect(parseWorkspaceLayout({
      version: 1,
      root: {
        kind: 'split', axis: 'horizontal', ratio: 0.5,
        first: { kind: 'stack', tabs: ['organization'], activeTab: 'organization' },
        second: { kind: 'stack', tabs: ['organization'], activeTab: 'organization' },
      },
      visualState: {},
    })).toBeNull()
    let root: unknown = { kind: 'stack', tabs: ['organization'], activeTab: 'organization' }
    for (let index = 0; index < 11; index += 1) root = { kind: 'split', axis: 'horizontal', ratio: 0.5, first: root, second: { kind: 'stack', tabs: ['employees'], activeTab: 'employees' } }
    expect(parseWorkspaceLayout({ version: 1, root, visualState: {} })).toBeNull()
  })

  it('inserts, moves, resizes and collapses split nodes without duplicating modules', () => {
    const split = insertWorkspacePanel(defaultWorkspaceLayout(), 'duties', { kind: 'edge', stackPath: [], edge: 'right' })
    expect(collectLayoutModules(split)).toEqual(['organization', 'duties'])
    const tabbed = insertWorkspacePanel(split, 'processes', { kind: 'stack', stackPath: [1] })
    expect(collectLayoutModules(tabbed)).toEqual(['organization', 'duties', 'processes'])
    expect(insertWorkspacePanel(tabbed, 'duties')).toBe(tabbed)
    const moved = moveWorkspacePanel(tabbed, 'processes', { kind: 'stack', stackPath: [0] })
    expect(collectLayoutModules(moved)).toEqual(['organization', 'processes', 'duties'])
    const resized = resizeWorkspaceSplit(moved, [], 0.62555)
    expect(resized.root?.kind === 'split' ? resized.root.ratio : null).toBe(0.6256)
    const collapsed = removeWorkspacePanel(resized, 'duties')
    expect(collectLayoutModules(collapsed)).toEqual(['organization', 'processes'])
  })

  it('can split one tab out of its current stack without losing either module', () => {
    const tabbed = insertWorkspacePanel(defaultWorkspaceLayout(), 'duties', { kind: 'stack', stackPath: [] })
    const split = moveWorkspacePanel(tabbed, 'duties', { kind: 'edge', stackPath: [], edge: 'right' })
    expect(split.root?.kind).toBe('split')
    expect(collectLayoutModules(split)).toEqual(['organization', 'duties'])
  })

  it('returns null when panel minimums cannot fit and otherwise clamps the ratio', () => {
    expect(clampWorkspaceSplitRatio(0.5, 800, 480, 420)).toBeNull()
    expect(clampWorkspaceSplitRatio(0.1, 1000, 480, 420)).toBe(0.48)
    expect(clampWorkspaceSplitRatio(0.9, 1000, 480, 420)).toBe(0.58)
  })

  it('opens a second visible region only when both minimum widths fit', () => {
    expect(resolveAutomaticPanelTarget(defaultWorkspaceLayout(), 'organization', 'duties', 1000)).toEqual({ kind: 'edge', stackPath: [], edge: 'right' })
    expect(resolveAutomaticPanelTarget(defaultWorkspaceLayout(), 'organization', 'duties', 564)).toEqual({ kind: 'stack', stackPath: [] })
    expect(resolveAutomaticPanelTarget(defaultWorkspaceLayout(), 'organization', 'duties', 565)).toEqual({ kind: 'edge', stackPath: [], edge: 'right' })
  })
})

describe('layoutStorage', () => {
  class MemoryStorage {
    values = new Map<string, string>()
    getItem(key: string) { return this.values.get(key) ?? null }
    setItem(key: string, value: string) { this.values.set(key, value) }
    removeItem(key: string) { this.values.delete(key) }
  }

  afterEach(() => {
    clearWorkspaceLayout(null)
    resetWorkspaceLayoutStorageFailureForTests()
    vi.useRealTimers()
  })

  describe('workspace layout storage', () => {
    it('uses a trailing save and flushes the latest layout', () => {
      vi.useFakeTimers()
      const storage = new MemoryStorage()
      const first = defaultWorkspaceLayout()
      const second = { ...first, visualState: { organization: { scrollTop: 20 } } }
      scheduleWorkspaceLayoutSave(first, { storage, delayMs: 250 })
      scheduleWorkspaceLayoutSave(second, { storage, delayMs: 250 })
      expect(storage.getItem(WORKSPACE_LAYOUT_KEY)).toBeNull()
      vi.advanceTimersByTime(249)
      expect(storage.getItem(WORKSPACE_LAYOUT_KEY)).toBeNull()
      vi.advanceTimersByTime(1)
      expect(loadWorkspaceLayout(storage)).toEqual(second)
    })

    it('removes corrupt data and reports write failure only once', () => {
      const storage = new MemoryStorage()
      storage.setItem(WORKSPACE_LAYOUT_KEY, '{bad json')
      expect(loadWorkspaceLayout(storage)).toBeNull()
      expect(storage.getItem(WORKSPACE_LAYOUT_KEY)).toBeNull()
      const onFailure = vi.fn()
      const broken = { getItem: () => null, removeItem: () => undefined, setItem: () => { throw new Error('quota') } }
      scheduleWorkspaceLayoutSave(defaultWorkspaceLayout(), { storage: broken, onFailure, delayMs: 1000 })
      expect(flushWorkspaceLayoutSave()).toBe(false)
      scheduleWorkspaceLayoutSave(defaultWorkspaceLayout(), { storage: broken, onFailure, delayMs: 1000 })
      expect(flushWorkspaceLayoutSave()).toBe(false)
      expect(onFailure).toHaveBeenCalledTimes(1)
    })
  })
})
