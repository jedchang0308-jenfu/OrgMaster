import type { HTMLAttributes, ReactNode } from 'react'
import { useMindMapNodeSelected } from './mindMap/mindMapSelectionStore'
import type { MindMapSelectionStore } from './mindMap/mindMapSelectionStore'

// The ProJED per-placement subscription lets marquee update just affected nodes.
export function DutyMapSelectableNode({ selection, nodeKey, className, children, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  selection: MindMapSelectionStore
  nodeKey: string
  children: (selected: boolean) => ReactNode
}) {
  const selected = useMindMapNodeSelected(selection, nodeKey)
  return <div {...props} className={`${className ?? ''}${selected ? ' is-selected' : ''}`}>{children(selected)}</div>
}
