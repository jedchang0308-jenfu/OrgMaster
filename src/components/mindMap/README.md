# Reusable mindmap viewport

`useMindMapViewport` is viewport infrastructure only. It has no ProJED stores,
OrgMaster business state, persistence, navigation, or layout ownership.

## Integration API

```tsx
const canvas = useMindMapViewport({
  scene: { width, height },
  bounds: { x, y, width: contentWidth, height: contentHeight },
  center: companyCenter,
  resetKey: versionAndFilterKey,
  anchorKey: selectedNodeKey,
  anchorPoint: selectedNodeCenter,
})

<div ref={canvas.viewportRef} tabIndex={0}
  style={{ position: 'relative', overflow: 'auto', padding: 0, direction: 'ltr', overflowAnchor: 'none' }}
  onPointerDown={canvas.onPointerDown} onPointerMove={canvas.onPointerMove}
  onPointerUp={canvas.onPointerUp} onPointerCancel={canvas.onPointerCancel}
  onLostPointerCapture={canvas.onPointerCancel} onKeyDown={canvas.onKeyDown}
  onAuxClick={event => { if (event.button === 1) event.preventDefault() }}>
  <div ref={canvas.stageRef} style={canvas.stageStyle}>
    <div ref={canvas.sceneRef} style={canvas.sceneStyle}>{/* world coordinates */}</div>
  </div>
</div>
```

The parent owns a bounded viewport size and all JSX/CSS outside this folder.
Attach refs to HTML divs in viewport > stage > scene order. Avoid margins or
additional padding on these geometry containers. Stage dimensions, scene
dimensions, and `scene.style.transform` are imperative controller properties;
do not supply a competing transform. The hook temporarily sets viewport
`touch-action: none` and restores the previous inline value on disconnect.

| Export / member | Contract |
| --- | --- |
| `viewportRef`, `stageRef`, `sceneRef` | Stable object refs; absent initially and conditional DOM replacement are supported. |
| `stageStyle`, `sceneStyle` | Stable positioning styles. Scene uses a single origin-zero matrix. |
| `scale`, `isPanning` | Scale display commits after 120 ms of zoom inactivity. Panning changes only at gesture boundaries. |
| `zoomTo(value, clientAnchor?)` | Absolute zoom; anchor `{x,y}` is in browser client coordinates, defaulting to viewport center. |
| `zoomBy(delta)` | **Additive** zoom around viewport center, e.g. `.05` adds five percentage points. |
| `fit()` | Centers current content bounds with 24 px margin per side, subject to ProJED zoom limits. |
| `centerOn(point, scale?)` | Centers a world point, optionally changing scale. |
| `reveal({x,y,width,height})` | Minimal pan to expose a world rectangle with 24 px margin. Oversized rectangles are centered, without zooming. |
| `snapshot()` | Fresh logical `{scale,left,top}`, including queued zoom/pan before rAF paint. |
| `restore(snapshot)` | Restores scale and raw stage scroll together, rebuilding stage dimensions before DOM scroll writes. Clamps to current scene/viewport dimensions; ignores non-finite snapshots. Queues while hidden or refs are absent. |
| `onPointerDown/Move/Up/Cancel` | Spread on viewport. Also use `onPointerCancel` for lost capture. |
| `onKeyDown` | Optional delegation from a composed keyboard handler; hook also tracks Space key release and window blur natively. |

All methods have stable identity and use the latest **committed** options. Import
types from `useMindMapViewport` or `index`: `MindMapViewportOptions`,
`MindMapViewport`, `MindMapViewportSnapshot` (alias `MindMapViewportState`),
`MindMapRect`, `MindMapClientPoint`, and `MindMapWorldPoint`.

- Initial measurable mount and `resetKey` changes center `center` at scale 1.
- `ResizeObserver` preserves the world center; zero-sized hidden measurements
  never overwrite it. Window resize is the fallback when the observer is absent.
- `anchorKey` identifies a node. Only the **same key with changed coordinates**
  preserves its previous on-screen position during folds/layout shifts. Selecting
  a different key does not move the camera. Reset takes precedence over anchors.
- Raw scroll snapshots are intentionally dimension-dependent. Restoring after a
  resize clamps raw offsets; ordinary resize/reopen preserves world center.
- Ctrl/Cmd+wheel zooms around the cursor at a 1% base step per 120 CSS pixels,
  proportional for smaller trackpad deltas and capped at 3% per event. Line/page
  delta units are normalized before scaling. Buttons and Ctrl/Cmd +/- use 1%.
  Native wheel listener is `passive: false`.
- Normal wheel pans (pixel/line/page delta units supported); Shift+vertical wheel
  pans horizontally. Middle button uses ProJED's velocity pan until release.
- Left button drags non-interactive background. Space+left drags over nodes too.
  Buttons, links, inputs, editable areas and `data-mindmap-no-pan` opt out of
  ordinary left drag. A native capture-phase click guard consumes the click after
  a moved drag/pinch, so a background click handler cannot clear selection.
- Touch supports two-finger pinch around the moving midpoint and continuation
  with one remaining finger. Touches on controls remain ordinary taps until a
  pinch begins. Gesture cancellation, blur and DOM removal release captures.
- Scale uses 0.0001 precision with a 0.05–4 range; the label retains up to two
  percentage decimal places. The minimum extends ProJED's
  0.25 floor so the full 155-topic organization can fit in a normal viewport.
- Every scene side has one full viewport of explicit stage padding, including
  large scenes, allowing either scene edge to reach viewport center.
- Pointer/wheel movement updates refs and coalesced rAF DOM writes, not the
  React subtree. StrictMode replay removes listeners, observers, captures, rAFs
  and scale timers without discarding the last measurable camera state.

## Source provenance

Direct source directory (read only during this task):
`C:/Users/user/.codex/worktrees/projed-independent-dev/ProJED/src/components/MindMap`.
The source checkout reported HEAD `edd88b1da2457d4cc353862518508b37346d4639`.
The seven modules below originate from the local source snapshot. Coordinate, pan,
frame, keyboard, selection and marquee modules are unchanged apart from attribution. The zoom module extends
the minimum scale from 0.25 to 0.05 for OrgMaster and adapts its step and precision
for fine zoom input; the additive, cursor-anchored model is retained.
The file hashes bind the actual source bytes independently of checkout status.

The node drop indicator also ports `getDropModeFromPointer` from
`src/components/MindMap/mindMapDrag.ts` at the same ProJED revision.
OrgMaster applies its department, group, and duty hierarchy to the pointer result
and uses one drop plan for placement and history.

| Direct port | Source SHA-256 |
| --- | --- |
| `mindMapCoordinateSystem.ts` | `5bfb1228b11afd3e3b4de5e8eace417cd54f6149a6b322f7e2efa7b910242301` |
| `mindMapZoom.ts` | `5abe982fc8d232f58b35f3c658f5311eaf832ab539d5fbbc846ffa19b0a28230` |
| `mindMapPan.ts` | `626283584032d9f662a16236c463e8ded89883b52cb312f9729cfb99b964d39d` |
| `mindMapFrameScheduler.ts` | `21f448f11be96cca58033f69235c6af0e0cbf0f5abbee388003efb3d1cd4c1ea` |
| `mindMapKeyboard.ts` | `cfafc66191e7fbcc7984e55ff93a8b3d098b9791d4c6d8a78315befe7415387d` |
| `mindMapSelectionStore.ts` | `4c6430877162ad3d26563e6e08ccd492aa8ed4447037c07935bc64cf6f0c1325` |
| `mindMapMarquee.ts` | `532785fb4a7c79e7ac69eacee5716aef0fc86f9961c4ef477e5b7fb02b53f3f4` |

`mindMapViewportGeometry.ts` adapts the ported scene layout to retain full
viewport padding for large scenes. `useMindMapViewport.ts` adapts the viewport
flow from `MindMapView.tsx` with stable React methods, imperative rAF rendering,
debounced scale state, anchor preservation, lifecycle cleanup and touch pinch.
No source-side files were modified.

## Focused checks

```powershell
node node_modules/vitest/vitest.mjs run --config src/components/mindMap/vitest.config.ts --configLoader native --no-cache
node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --skipLibCheck --strict --target ES2022 --module ESNext --moduleResolution Bundler --jsx react-jsx src/components/mindMap/index.ts src/components/mindMap/useMindMapViewport.test.tsx src/components/mindMap/mindMapViewportGeometry.test.ts
```

The isolated test config avoids application server/auth Vite plugins. Tests use
queued rAF callbacks (matching browser scheduling), mocked dimensions and
ResizeObserver, including StrictMode, late refs, hidden dimensions, fold anchors,
selection without camera jumps, click suppression, velocity pan, pinch, restore
and cleanup. These checks do not claim real-browser DutyMindMap acceptance.

## OrgMaster interaction adapters

`DutyMapSelectableNode.tsx` uses the ported per-placement subscriptions during
marquee; only hit membership changes redraw nodes. `DutyMindMap` composes that
selection with its existing single primary URL context, text focus and view
filters. Default blank dragging uses marquee; Space, middle mouse and the hand
tool pan. Native copy/cut/paste events preserve ordinary text editing.

`dutyMapClipboard.ts` adapts ProJED forest normalization, immutable snapshots and
cut fingerprints to department/group/duty identities. All business changes are
atomic commands in `dutyMapEditing.ts` and use the existing OrgMaster history and
version writer. No ProJED task, personnel or storage state is imported.

`DutyMapRelationshipLayer.tsx` adapts ProJED interaction and overlay behavior to
OrgMaster's distinct directed relationship IDs. Coordinate basis and final scene
offset keep persisted curves stable through filtering, folding and normalization.
Actual canvas/clipboard/relationship browser evidence is produced by
`scripts/qc-dev071-canvas.mjs`, with original method/AI paths covered by
`scripts/qc-dev071-browser.mjs`. Both use isolated synthetic data and headless Edge.
