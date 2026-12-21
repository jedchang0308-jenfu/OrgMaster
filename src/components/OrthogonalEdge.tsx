import { memo, useEffect, useRef, useState } from 'react'
import { Panel, ViewportPortal, useStore, useStoreApi, type Rect } from '@xyflow/react'
import { XYMinimap, getBoundsOfRects } from '@xyflow/system'
import type { InitialChart } from '../workspace/opening'
import { buildEdgePaths, buildMiniMap } from '../workspace/edgePaths'
export { getHorizontalBranchOffset, getSharedHorizontalBranchOffset, getOrthogonalEdgePath } from '../workspace/edgePaths'
import type { OrgFlowNode } from './OrgNode'

function box({ x, y, width, height }: Rect) {
  return `M${x} ${y}h${width}v${height}h${-width}Z`
}

// Keep viewport changes local to the mask. Only graph changes rebuild the paths.
function ChartMiniMap({ bounds, children }: { bounds: Rect; children: React.ReactNode }) {
  const store = useStoreApi()
  const [tx, ty, zoom] = useStore(s => s.transform)
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  const panZoom = useStore(s => s.panZoom)
  const svg = useRef<SVGSVGElement>(null)
  const viewport = { x: -tx / zoom, y: -ty / zoom, width: width / zoom, height: height / zoom }
  const area = getBoundsOfRects(bounds, viewport)
  const scale = Math.max(area.width / 200, area.height / 150)
  const x = area.x + area.width / 2 - scale * 105
  const y = area.y + area.height / 2 - scale * 80
  const view = { x, y, width: scale * 210, height: scale * 160 }
  const viewScale = useRef(scale)
  viewScale.current = scale
  useEffect(() => {
    if (!svg.current || !panZoom) return
    const map = XYMinimap({ domNode: svg.current, panZoom, getTransform: () => store.getState().transform, getViewScale: () => viewScale.current })
    map.update({ width, height, translateExtent: store.getState().translateExtent })
    return () => map.destroy()
  }, [store, panZoom, width, height])
  return <Panel position="bottom-right" className="react-flow__minimap" data-testid="rf__minimap">
    <svg ref={svg} className="react-flow__minimap-svg" role="img" aria-label="組織圖縮圖" width={200} height={150} viewBox={`${x} ${y} ${view.width} ${view.height}`}>
      {children}
      <path fill="rgba(246,247,249,0.68)" fillRule="evenodd" d={box(view) + box(viewport)} pointerEvents="none" />
    </svg>
  </Panel>
}

type ChartProps = { nodes: OrgFlowNode[]; prepared?: InitialChart }

function sameGeometry(previous: ChartProps, next: ChartProps) {
  return previous.nodes.length === next.nodes.length && previous.nodes.every((a, i) => {
    const b = next.nodes[i]
    return a === b || (a.id === b.id && a.position.x === b.position.x && a.position.y === b.position.y
      && a.measured?.height === b.measured?.height && a.data.member.childrenAxis === b.data.member.childrenAxis
      && a.data.member.parentPositionId === b.data.member.parentPositionId)
  })
}

function preparedGeometry({ nodes, prepared }: ChartProps) {
  // Structured cloning preserves the position objects shared with layout.
  // A drag, new layout or measured height invalidates the prepared drawing.
  return prepared?.edges && nodes.length === prepared.layout.visibleIds.size &&
    nodes.every(node => node.position === prepared.layout.positions[node.id] &&
      node.measured?.height === prepared.edges!.heights[node.id])
    ? prepared : undefined
}

const EdgePaths = memo(function EdgePaths({ nodes, prepared }: ChartProps) {
  const paths = prepared?.edges?.paths ?? buildEdgePaths(nodes)
  return (
    <ViewportPortal>
      <svg aria-hidden="true" style={{ position: 'absolute', overflow: 'visible', pointerEvents: 'none', zIndex: -1 }}>
        {Object.entries(paths).map(([axis, d]) => d && <path key={axis} className={`react-flow__edge-path org-edge__path is-${axis}`} d={d} />)}
      </svg>
    </ViewportPortal>
  )
}, sameGeometry)

export const OrgChartLayers = memo(function OrgChartLayers({ nodes, prepared }: ChartProps) {
  // Let React Flow adopt the initial node set before drawing the large SVG.
  // Keep the layers mounted for every later selection, resize and drag.
  const [ready, setReady] = useState(nodes.length <= 200)
  useEffect(() => {
    if (ready) return
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [ready])
  if (!ready) return null
  const geometry = preparedGeometry({ nodes, prepared })
  const map = nodes.length > 12
    ? geometry?.miniMap && !nodes.some(node => node.selected) ? geometry.miniMap : buildMiniMap(nodes)
    : null
  return <>
    <EdgePaths nodes={nodes} prepared={geometry} />
    {map && <ChartMiniMap bounds={map.bounds}>
      {Object.entries(map.colors).map(([fill, d]) => d && <path key={fill} fill={fill} d={d} />)}
    </ChartMiniMap>}
  </>
}, (a, b) => sameGeometry(a, b) && a.nodes.every((node, i) => node.selected === b.nodes[i].selected))
