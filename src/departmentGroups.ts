import { buildDepartmentFrameRects } from './layout'
import type { Department, HierarchyNode, LayoutResult } from './types'

export interface DepartmentGroupView {
  departmentId: string
  label: string
  visiblePositionIds: string[]
  anchorPositionId: string
  bounds: { x: number; y: number; width: number; height: number }
  paletteIndex: number
}

export interface DepartmentGroupInput {
  nodes: HierarchyNode[]
  layout: LayoutResult
  departments: Department[]
  nodeHeights?: Record<string, number>
  getDepartmentName?: (departmentId: string | null) => string
}

/**
 * Calculates the visual frame for each department without changing the hierarchy.
 * V1 validation guarantees one connected department subtree; this layer only paints it.
 */
export function buildDepartmentGroups({
  nodes,
  layout,
  departments,
  nodeHeights = {},
  getDepartmentName = (departmentId) => departments.find((item) => item.id === departmentId)?.name ?? '未設定部門',
}: DepartmentGroupInput): DepartmentGroupView[] {
  return buildDepartmentFrameRects(nodes, layout.positions, layout.visibleIds, nodeHeights, false)
    .map(({ departmentId, anchorId, group, x, y, width, height }) => ({
      departmentId,
      label: getDepartmentName(departmentId),
      visiblePositionIds: group.map(node => node.id),
      anchorPositionId: anchorId,
      bounds: { x, y, width, height },
      paletteIndex: stablePaletteIndex(departmentId),
    }))
}

function stablePaletteIndex(value: string) {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) | 0
  return Math.abs(hash) % 6
}
