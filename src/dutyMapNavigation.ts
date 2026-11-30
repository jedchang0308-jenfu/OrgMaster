import type { DutyMapLayoutNode } from './dutyMapLayout'

// Adapted from ProJED mindMapNavigation.ts (edd88b1): visible depth-first order,
// outward arrows enter children; inward arrows return to the parent.
export function navigateDutyMap(nodes: readonly DutyMapLayoutNode[], current: string, direction: 'left' | 'right' | 'up' | 'down'): string {
  const node = nodes.find(n => n.key === current)
  if (current === 'company') {
    const side = direction === 'left' ? 'left' : 'right'
    const roots = nodes.filter(n => n.parentKey === 'company' && n.side === side)
    return roots[Math.floor(roots.length / 2)]?.key ?? nodes[0]?.key ?? 'company'
  }
  if (!node) return 'company'
  if (direction === 'up' || direction === 'down') {
    const ordered = nodes.filter(n => n.side === node.side)
    const position = ordered.findIndex(n => n.key === current)
    return ordered[Math.max(0, Math.min(ordered.length - 1, position + (direction === 'up' ? -1 : 1)))]?.key ?? current
  }
  return direction === node.side ? nodes.find(n => n.parentKey === current)?.key ?? current : node.parentKey
}
