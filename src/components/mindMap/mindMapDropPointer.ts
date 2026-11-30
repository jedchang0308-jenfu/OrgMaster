// Ported from ProJED edd88b1: src/components/MindMap/mindMapDrag.ts.
export type MindMapDropMode = 'before' | 'child' | 'after'

interface MindMapDragPointer {
  clientX: number
  clientY: number
}

export const getDropModeFromPointer = (
  targetElement: HTMLElement,
  pointer: MindMapDragPointer,
): MindMapDropMode => {
  const rect = targetElement.getBoundingClientRect()
  const ratio = (pointer.clientY - rect.top) / Math.max(rect.height, 1)
  if (ratio < 0.25) return 'before'
  if (ratio > 0.75) return 'after'
  return 'child'
}
