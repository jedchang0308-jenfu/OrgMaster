import {
  ORG_NODE_HEIGHT,
  ORG_NODE_WIDTH,
  SIBLING_GAP,
} from './layout'
import { groupBy } from './collections'
import { parentOf } from './organizationHierarchy'
import type { ChildrenAxis, HierarchyNode, OrgMember, Point } from './types'

type HierarchyInput = HierarchyNode | OrgMember
export type DragNode = { id: string; position: Point }

export type DropCandidate =
  | {
      type: 'child'
      targetId: string
    }
  | {
      type: 'sibling'
      parentId: string | null
      insertIndex: number
    }

export interface DropCandidateMatch {
  candidate: DropCandidate
  distance: number
}

interface DropZone {
  candidate: DropCandidate
  rect: {
    x: number
    y: number
    width: number
    height: number
  }
}

const CHILD_ZONE_INSET_X = ORG_NODE_WIDTH * 0.28
const CHILD_ZONE_INSET_Y = ORG_NODE_HEIGHT * 0.24
const SLOT_WIDTH = 24
const SLOT_CROSS_PADDING = 18
const SLOT_OUTER_OFFSET = SIBLING_GAP + SLOT_WIDTH / 2
export const MAGNET_RADIUS = 34
export const CANDIDATE_EXIT_MARGIN = 12
export const DROP_CANDIDATE_EXIT_RADIUS = MAGNET_RADIUS + CANDIDATE_EXIT_MARGIN

export function sameDropCandidate(first: DropCandidate | null, second: DropCandidate | null) {
  if (!first || !second || first.type !== second.type) return false
  if (first.type === 'child' && second.type === 'child') {
    return first.targetId === second.targetId
  }
  if (first.type === 'sibling' && second.type === 'sibling') {
    return first.parentId === second.parentId && first.insertIndex === second.insertIndex
  }
  return false
}

function distanceToRect(point: Point, rect: DropZone['rect'], limit = Infinity) {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height))
  return dx > limit || dy > limit ? Infinity : Math.hypot(dx, dy)
}

function createChildZone(targetId: string, position: Point): DropZone {
  return {
    candidate: { type: 'child', targetId },
    rect: {
      x: position.x + CHILD_ZONE_INSET_X,
      y: position.y + CHILD_ZONE_INSET_Y,
      width: ORG_NODE_WIDTH - CHILD_ZONE_INSET_X * 2,
      height: ORG_NODE_HEIGHT - CHILD_ZONE_INSET_Y * 2,
    },
  }
}

function createSiblingZone(
  parentId: string | null,
  insertIndex: number,
  beforePosition: Point | undefined,
  afterPosition: Point | undefined,
  childrenAxis: ChildrenAxis,
): DropZone | null {
  if (!beforePosition && !afterPosition) return null

  if (childrenAxis === 'horizontal') {
    const rowY = afterPosition?.y ?? beforePosition?.y ?? 0
    const axisX = afterPosition
      ? beforePosition
        ? (beforePosition.x + ORG_NODE_WIDTH + afterPosition.x) / 2
        : afterPosition.x - SLOT_OUTER_OFFSET
      : beforePosition!.x + ORG_NODE_WIDTH + SLOT_OUTER_OFFSET

    return {
      candidate: { type: 'sibling', parentId, insertIndex },
      rect: {
        x: axisX - SLOT_WIDTH / 2,
        y: rowY - SLOT_CROSS_PADDING,
        width: SLOT_WIDTH,
        height: ORG_NODE_HEIGHT + SLOT_CROSS_PADDING * 2,
      },
    }
  }

  const columnX = afterPosition?.x ?? beforePosition?.x ?? 0
  const axisY = afterPosition
    ? beforePosition
      ? (beforePosition.y + ORG_NODE_HEIGHT + afterPosition.y) / 2
      : afterPosition.y - SLOT_OUTER_OFFSET
    : beforePosition!.y + ORG_NODE_HEIGHT + SLOT_OUTER_OFFSET

  return {
    candidate: { type: 'sibling', parentId, insertIndex },
    rect: {
      x: columnX - SLOT_CROSS_PADDING,
      y: axisY - SLOT_WIDTH / 2,
      width: ORG_NODE_WIDTH + SLOT_CROSS_PADDING * 2,
      height: SLOT_WIDTH,
    },
  }
}

function visitDropZones(
  draggedId: string,
  nodes: DragNode[],
  members: HierarchyInput[],
  visit: (zone: DropZone) => boolean,
) {
  const memberById = new Map(members.map(member => [member.id, member]))
  // Include hidden intermediates. Duplicate IDs resolve to the last member as in parent traversal.
  const children = groupBy([...memberById.values()], parentOf)
  const blocked = new Set([draggedId])
  for (const id of blocked) {
    if (id) for (const child of children.get(id) ?? []) blocked.add(child.id)
  }

  // Equal distances keep the first zone, so child targets must precede sibling slots.
  for (const node of nodes) {
    if (!blocked.has(node.id) && visit(createChildZone(node.id, node.position))) return
  }
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const visible = members.filter(member => member.id !== draggedId && nodeById.has(member.id))
  for (const [parentId, siblings] of groupBy(visible, parentOf)) {
    if (parentId && blocked.has(parentId)) continue
    siblings.sort((a, b) => a.order - b.order)
    const axis = parentId ? memberById.get(parentId)?.childrenAxis ?? 'horizontal' : 'horizontal'
    let before: Point | undefined
    for (let index = 0; index <= siblings.length; index++) {
      const after = index < siblings.length ? nodeById.get(siblings[index].id)?.position : undefined
      const zone = createSiblingZone(parentId, index, before, after, axis)
      if (zone && visit(zone)) return
      before = after
    }
  }
}

export function getDropCandidateDistance(
  point: Point,
  candidate: DropCandidate,
  draggedId: string,
  nodes: DragNode[],
  members: HierarchyInput[],
) {
  let distance: number | null = null
  visitDropZones(draggedId, nodes, members, zone => {
    if (!sameDropCandidate(zone.candidate, candidate)) return false
    distance = distanceToRect(point, zone.rect)
    return true
  })
  return distance as number | null
}

export function evaluateDropCandidates(
  point: Point,
  draggedId: string,
  nodes: DragNode[],
  members: HierarchyInput[],
  active: DropCandidate | null,
) {
  let match: DropCandidateMatch | null = null
  let activeDistance: number | null = null
  visitDropZones(draggedId, nodes, members, ({ candidate, rect }) => {
    const current = activeDistance === null && sameDropCandidate(candidate, active)
    const distance = distanceToRect(point, rect, current ? Infinity : MAGNET_RADIUS)
    if (current) activeDistance = distance
    if (distance <= MAGNET_RADIUS && (!match || distance < match.distance)) match = { candidate, distance }
    return match?.distance === 0 && (!active || activeDistance !== null)
  })
  return { match: match as DropCandidateMatch | null, activeDistance: activeDistance as number | null }
}

export function findDropCandidate(
  point: Point,
  draggedId: string,
  nodes: DragNode[],
  members: HierarchyInput[],
): DropCandidateMatch | null {
  return evaluateDropCandidates(point, draggedId, nodes, members, null).match
}
