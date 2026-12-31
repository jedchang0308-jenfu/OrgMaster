import dagre from '@dagrejs/dagre'
import { groupBy } from './collections'
import type { ProcessEdge, ProcessNode } from './types'

export type ProcessPlanningLayoutMode = 'mindmap' | 'flow'

export interface ProcessPlanningLayoutNode {
  id: string
  title: string
  position: { x: number; y: number }
  width: number
  height: number
}

export interface ProcessPlanningLayoutEdge {
  id: string
  source: string
  target: string
  feedback: boolean
}

export interface ProcessPlanningLayoutInput {
  nodes: ProcessNode[]
  edges: ProcessEdge[]
  mode: ProcessPlanningLayoutMode
}

export interface ProcessPlanningLayoutResult {
  nodes: ProcessPlanningLayoutNode[]
  edges: ProcessPlanningLayoutEdge[]
  width: number
  height: number
  engine: 'dagre' | 'fallback'
}

const NODE_WIDTH = 220
const NODE_HEIGHT = 76
const NODE_SEPARATION = 48
const RANK_SEPARATION = 100
const PADDING = 36

function projectedEdges(input: ProcessPlanningLayoutInput): ProcessPlanningLayoutEdge[] {
  const ids = new Set(input.mode === 'flow' ? input.nodes.map(node => node.id) : [])
  const allowed = input.mode === 'mindmap'
    ? input.nodes.flatMap((node) => node.parentNodeId ? [{ id: `parent:${node.id}`, source: node.parentNodeId, target: node.id }] : [])
    : input.edges
      .filter((edge) => ids.has(edge.fromNodeId) && ids.has(edge.toNodeId))
      .map((edge) => ({ id: edge.id, source: edge.fromNodeId, target: edge.toNodeId }))
  const adjacency = groupBy(allowed, edge => edge.source)
  const hasAlternatePath = (source: string, target: string, skipId: string) => {
    const seen = new Set([source])
    for (const current of seen) {
      for (const edge of adjacency.get(current) ?? []) {
        if (edge.id === skipId || seen.has(edge.target)) continue
        if (edge.target === target) return true
        seen.add(edge.target)
      }
    }
    return false
  }
  return allowed
    .sort((first, second) => first.id.localeCompare(second.id))
    .map((edge) => ({ ...edge, feedback: input.mode === 'flow' && hasAlternatePath(edge.target, edge.source, edge.id) }))
}

function dagreLayout(nodes: ProcessNode[], edges: ProcessPlanningLayoutEdge[]): ProcessPlanningLayoutResult {
  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}))
  graph.setGraph({ rankdir: 'LR', nodesep: NODE_SEPARATION, ranksep: RANK_SEPARATION, marginx: PADDING, marginy: PADDING })
  graph.setDefaultEdgeLabel(() => ({}))
  for (const node of nodes) graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT })
  for (const edge of edges) graph.setEdge(edge.source, edge.target, {}, edge.id)
  dagre.layout(graph)
  const raw = nodes.map((node) => {
    const point = graph.node(node.id)
    return {
      id: node.id,
      title: node.title,
      position: { x: Math.round(point.x - NODE_WIDTH / 2), y: Math.round(point.y - NODE_HEIGHT / 2) },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    }
  })
  const minX = Math.min(0, ...raw.map((node) => node.position.x))
  const minY = Math.min(0, ...raw.map((node) => node.position.y))
  const normalized = raw.map((node) => ({ ...node, position: { x: node.position.x - minX + PADDING, y: node.position.y - minY + PADDING } }))
  return fitGraph(normalized, edges, 'dagre')
}

function fallbackLayout(nodes: ProcessNode[], edges: ProcessPlanningLayoutEdge[]): ProcessPlanningLayoutResult {
  const incoming = new Set(edges.map((edge) => edge.target))
  const children = groupBy(nodes, node => node.parentNodeId ?? '__root__')
  const levels = new Map<string, number>()
  const visit = (node: ProcessNode, level: number, stack: Set<string>) => {
    if (stack.has(node.id)) return
    if ((levels.get(node.id) ?? -1) >= level) return
    levels.set(node.id, level)
    stack.add(node.id)
    for (const child of children.get(node.id) ?? []) visit(child, level + 1, stack)
    stack.delete(node.id)
  }
  for (const node of children.get('__root__') ?? []) visit(node, 0, new Set())
  for (const node of nodes) if (!levels.has(node.id)) levels.set(node.id, incoming.has(node.id) ? 1 : 0)
  // The input is already ordered. Each level keeps that order after grouping.
  const rows = groupBy(nodes, node => levels.get(node.id) ?? 0)
  const positions = new Map<string, { x: number; y: number }>()
  for (const [level, row] of rows) {
    row.forEach((node, index) => positions.set(node.id, { x: PADDING + level * (NODE_WIDTH + RANK_SEPARATION), y: PADDING + index * (NODE_HEIGHT + NODE_SEPARATION) }))
  }
  const resultNodes = nodes.map((node) => ({ id: node.id, title: node.title, position: positions.get(node.id) ?? { x: PADDING, y: PADDING }, width: NODE_WIDTH, height: NODE_HEIGHT }))
  return fitGraph(resultNodes, edges, 'fallback')
}

function fitGraph(nodes: ProcessPlanningLayoutNode[], edges: ProcessPlanningLayoutEdge[], engine: ProcessPlanningLayoutResult['engine']) {
  let width = 320
  let height = 220
  for (const node of nodes) {
    width = Math.max(width, node.position.x + node.width + PADDING)
    height = Math.max(height, node.position.y + node.height + PADDING)
  }
  return { nodes, edges, width, height, engine }
}

export function layoutProcessPlanningGraph(input: ProcessPlanningLayoutInput): ProcessPlanningLayoutResult {
  const nodes = [...input.nodes].sort((first, second) => first.order - second.order || first.id.localeCompare(second.id))
  const edges = projectedEdges(input)
  if (!nodes.length) return { nodes: [], edges, width: 320, height: 220, engine: 'dagre' }
  try {
    return dagreLayout(nodes, edges)
  } catch {
    return fallbackLayout(nodes, edges)
  }
}

