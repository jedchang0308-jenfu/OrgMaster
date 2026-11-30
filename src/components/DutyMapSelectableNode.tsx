import type { HTMLAttributes, ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import type { DutyMapPreviewStore } from './DutyMapDropPreview'
import { useMindMapNodeSelected } from './mindMap/mindMapSelectionStore'
import type { MindMapSelectionStore } from './mindMap/mindMapSelectionStore'

// The ProJED per-placement subscription lets marquee update just affected nodes.
export function DutyMapSelectableNode({ selection, preview, nodeKey, className, children, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  selection: MindMapSelectionStore
  preview: DutyMapPreviewStore
  nodeKey: string
  children: (selected: boolean) => ReactNode
}) {
  const selected = useMindMapNodeSelected(selection, nodeKey)
  const readDropPosition = () => {
    const current = preview.get()
    return current?.key === nodeKey ? current.mode : undefined
  }
  const position = useSyncExternalStore(preview.subscribe, readDropPosition, readDropPosition)
  return <div {...props} data-drop-position={position} className={`${className ?? ''}${selected ? ' is-selected' : ''}`}>{children(selected)}</div>
}
