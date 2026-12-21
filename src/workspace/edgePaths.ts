import { groupBy } from '../collections'
import { ORG_NODE_HEIGHT, ORG_NODE_WIDTH } from '../layout'
import type { ChildrenAxis, Point, PositionView } from '../types'

const EDGE_CORNER_RADIUS = 10 / 3
const EDGE_AXIS_EPSILON = 0.5
const EDGE_HORIZONTAL_BRANCH_OFFSET = 12

export function getHorizontalBranchOffset(sourceY: number, targetY: number) {
  return Math.min(EDGE_HORIZONTAL_BRANCH_OFFSET, Math.abs(targetY - sourceY) * 0.42)
}

export function getSharedHorizontalBranchOffset(parentY: number, parentHeight: number, childYs: number[]) {
  if (childYs.length === 0) return undefined
  const sourceY = parentY + parentHeight
  const nearestChildY = childYs.reduce((nearest, childY) => (
    Math.abs(childY - sourceY) < Math.abs(nearest - sourceY) ? childY : nearest
  ))
  return getHorizontalBranchOffset(sourceY, nearestChildY)
}

function roundedHorizontalPath(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  horizontalBranchOffset?: number,
) {
  const deltaX = targetX - sourceX
  const deltaY = targetY - sourceY
  // Every horizontal edge from one parent receives the same parent-derived
  // branch offset. Moving one direct report to another organization level must
  // therefore extend the existing parent trunk instead of creating a new lane.
  const bendDistance = Math.min(
    horizontalBranchOffset ?? getHorizontalBranchOffset(sourceY, targetY),
    // A half-gap clamp is only a transient-preview safety guard. It does not
    // reintroduce target-specific routing for valid level layouts.
    Math.abs(deltaY) * 0.5,
  )
  const bendY = sourceY + Math.sign(deltaY) * bendDistance

  if (Math.abs(deltaX) < EDGE_AXIS_EPSILON || Math.abs(deltaY) < EDGE_AXIS_EPSILON) {
    return `M ${sourceX} ${sourceY} V ${bendY} H ${targetX} V ${targetY}`
  }

  const horizontalDirection = Math.sign(deltaX)
  const verticalDirection = Math.sign(deltaY)
  const firstVerticalLength = Math.abs(bendY - sourceY)
  const secondVerticalLength = Math.abs(targetY - bendY)
  const radius = Math.min(
    EDGE_CORNER_RADIUS,
    Math.abs(deltaX) / 2,
    firstVerticalLength,
    secondVerticalLength,
  )

  return [
    `M ${sourceX} ${sourceY}`,
    `V ${bendY - verticalDirection * radius}`,
    `Q ${sourceX} ${bendY} ${sourceX + horizontalDirection * radius} ${bendY}`,
    `H ${targetX - horizontalDirection * radius}`,
    `Q ${targetX} ${bendY} ${targetX} ${bendY + verticalDirection * radius}`,
    `V ${targetY}`,
  ].join(' ')
}

function roundedVerticalPath(sourceX: number, sourceY: number, targetX: number, targetY: number) {
  const deltaX = targetX - sourceX
  const deltaY = targetY - sourceY

  if (Math.abs(deltaX) < EDGE_AXIS_EPSILON || Math.abs(deltaY) < EDGE_AXIS_EPSILON) {
    return `M ${sourceX} ${sourceY} V ${targetY} H ${targetX}`
  }

  const horizontalDirection = Math.sign(deltaX)
  const verticalDirection = Math.sign(deltaY)
  const radius = Math.min(EDGE_CORNER_RADIUS, Math.abs(deltaX), Math.abs(deltaY))

  return [
    `M ${sourceX} ${sourceY}`,
    `V ${targetY - verticalDirection * radius}`,
    `Q ${sourceX} ${targetY} ${sourceX + horizontalDirection * radius} ${targetY}`,
    `H ${targetX}`,
  ].join(' ')
}

export function getOrthogonalEdgePath(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  childrenAxis: ChildrenAxis,
  horizontalBranchOffset?: number,
) {
  return childrenAxis === 'vertical'
    ? roundedVerticalPath(sourceX, sourceY, targetX, targetY)
    : roundedHorizontalPath(sourceX, sourceY, targetX, targetY, horizontalBranchOffset)
}

type EdgeNode = {
  id: string
  position: Point
  measured?: { height?: number }
  data: { member: Pick<PositionView, 'parentPositionId' | 'childrenAxis'> }
}

export function buildEdgePaths(nodes: EdgeNode[]) {
  const children = groupBy(nodes, node => node.data.member.parentPositionId)
  const paths = { horizontal: '', vertical: '' }
  for (const { id, data, measured, position } of nodes) {
    const height = measured?.height ?? ORG_NODE_HEIGHT
    const reports = children.get(id)
    if (!reports) continue
    const axis = data.member.childrenAxis
    const horizontal = axis === 'horizontal'
    const offset = horizontal ? getSharedHorizontalBranchOffset(position.y, height, reports.map(n => n.position.y)) : undefined
    for (const child of reports) {
      paths[axis] += getOrthogonalEdgePath(
        position.x + ORG_NODE_WIDTH * (horizontal ? 0.5 : 0.1), position.y + height,
        child.position.x + (horizontal ? ORG_NODE_WIDTH / 2 : 0),
        child.position.y + (horizontal ? 0 : (child.measured?.height ?? ORG_NODE_HEIGHT) / 2), axis, offset,
      )
    }
  }
  return paths
}

// The worker and interactive renderer use exactly the same rectangle ordering.
export function buildMiniMap(nodes: (EdgeNode & { selected?: boolean })[]) {
  const colors = { '#b9c2cf': '', '#24324a': '', '#3f6df6': '' }
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const { data, measured, position: { x, y }, selected } of nodes) {
    const color = selected ? '#3f6df6' : data.member.parentPositionId === null ? '#24324a' : '#b9c2cf'
    const height = measured?.height ?? ORG_NODE_HEIGHT
    colors[color] += `M${x} ${y}h${ORG_NODE_WIDTH}v${height}h${-ORG_NODE_WIDTH}Z`
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + ORG_NODE_WIDTH)
    bottom = Math.max(bottom, y + height)
  }
  return { colors, bounds: { x: left, y: top, width: right - left, height: bottom - top } }
}
