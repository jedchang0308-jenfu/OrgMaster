import { useSyncExternalStore } from 'react'
import type { MindMapDropMode } from './mindMap/mindMapDropPointer'

type Preview = { key: string; mode: MindMapDropMode; label: string }

// Hover feedback is transient. Only the old target, new target and caption
// need a new snapshot when the pointer crosses an insertion boundary.
export function createDutyMapDropPreview() {
  let current: Preview | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set(next: Preview | null) {
      if (current?.key === next?.key && current?.mode === next?.mode && current?.label === next?.label) return
      current = next
      listeners.forEach(notify => notify())
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => { listeners.delete(notify) }
    },
  }
}

export type DutyMapPreviewStore = ReturnType<typeof createDutyMapDropPreview>

export function DutyMapDropPreview({ store, companySide }: { store: DutyMapPreviewStore; companySide: 'left' | 'right' | null }) {
  const preview = useSyncExternalStore(store.subscribe, store.get, store.get)
  const label = preview?.label ?? (companySide && `移至中心主題${companySide === 'left' ? '左' : '右'}側`)
  return label ? <output className="duty-mind-map__drop-preview" aria-live="polite">{label}</output> : null
}
