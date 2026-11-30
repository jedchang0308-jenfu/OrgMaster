import { deriveMindMapSceneLayout } from './mindMapCoordinateSystem'
import type { MindMapSceneSize, MindMapViewportSize } from './mindMapCoordinateSystem'

export type MindMapRect = { x: number; y: number; width: number; height: number }
export type MindMapViewportState = { scale: number; left: number; top: number }

/** Keep the direct-port coordinate model, with explicit padding even for large scenes. */
export function derivePaddedMindMapLayout(scene: MindMapSceneSize, viewport: MindMapViewportSize, scale: number) {
  const base = deriveMindMapSceneLayout(scene, viewport, scale)
  const width = Math.max(0, Number.isFinite(viewport.width) ? viewport.width : 0)
  const height = Math.max(0, Number.isFinite(viewport.height) ? viewport.height : 0)
  return {
    ...base,
    stageWidth: base.sceneWidth * base.scale + width * 2,
    stageHeight: base.sceneHeight * base.scale + height * 2,
    translateX: width,
    translateY: height,
  }
}
