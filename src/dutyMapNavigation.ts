import type { DutyMapLayoutNode } from './dutyMapLayout'

// Adapted from ProJED mindMapNavigation.ts (edd88b1): visible depth-first order,
// outward arrows enter children; inward arrows return to the parent.
export function navigateDutyMap(nodes: readonly DutyMapLayoutNode[], current: string, direction: 'left' | 'right' | 'up' | 'down'): string {
  if (current === 'company') {
    const side = direction === 'left' ? 'left' : 'right'
    const roots = nodes.filter(n => n.parentKey === 'company' && n.side === side)
    return roots[Math.floor(roots.length / 2)]?.key ?? nodes[0]?.key ?? 'company'
  }
  const index = nodes.findIndex(n => n.key === current)
  if (index < 0) return 'company'
  const node = nodes[index]
  if (direction === 'up' || direction === 'down') {
    const step = direction === 'up' ? -1 : 1
    for (let i = index + step; i >= 0 && i < nodes.length; i += step) {
      if (nodes[i].side === node.side) return nodes[i].key
    }
    return current
  }
  return direction === node.side ? nodes.find(n => n.parentKey === current)?.key ?? current : node.parentKey
}
