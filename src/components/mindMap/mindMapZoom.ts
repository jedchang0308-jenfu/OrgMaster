// Adapted from ProJED/src/components/MindMap/mindMapZoom.ts.
// Source snapshot: edd88b1da2457d4cc353862518508b37346d4639; see README.md.
import type { MindMapWorldPoint } from './mindMapCoordinateSystem';

export interface MindMapZoomAnchor {
  clientX: number;
  clientY: number;
  world: MindMapWorldPoint;
}

export interface MindMapZoomIntent {
  targetZoom: number;
  anchor: MindMapZoomAnchor | null;
  centerContent: boolean;
}

// OrgMaster has 155 visible topics when fully expanded; fit must include the entire tree.
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;
export const ZOOM_PRECISION = 4;
export const ZOOM_BUTTON_STEP = 0.03;
export const ZOOM_WHEEL_STEP = 0.03;

export const clampZoom = (value: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(ZOOM_PRECISION))));

export const formatZoomLevel = (value: number) => clampZoom(value).toFixed(ZOOM_PRECISION);

export const getZoomPercentText = (value: number) => `${Number((clampZoom(value) * 100).toFixed(2))}%`;

export const syncCommittedZoomTelemetry = (
  surface: HTMLElement | null,
  label: HTMLElement | null,
  zoomLevel: number,
) => {
  surface?.setAttribute('data-mindmap-zoom-committed-level', formatZoomLevel(zoomLevel));
  if (label) label.textContent = getZoomPercentText(zoomLevel);
};

export const getWheelZoomDelta = (deltaY: number) => {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  // Preserve small trackpad input instead of promoting every event to a full step.
  const magnitude = Math.min(3, Math.abs(deltaY) / 120);
  return -Math.sign(deltaY) * ZOOM_WHEEL_STEP * magnitude;
};

export const createMindMapZoomIntent = (
  targetZoom: number,
  anchor: MindMapZoomAnchor | null,
  centerContent = false,
): MindMapZoomIntent => ({
  targetZoom: clampZoom(targetZoom),
  anchor,
  centerContent,
});
