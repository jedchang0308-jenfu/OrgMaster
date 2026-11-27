// Direct port from ProJED/src/components/MindMap/mindMapFrameScheduler.ts.
// Source snapshot: edd88b1da2457d4cc353862518508b37346d4639; see README.md.
interface PendingWindowHandleRef {
  current: number | null;
}

export const cancelPendingAnimationFrameRef = (frameRef: PendingWindowHandleRef) => {
  if (frameRef.current === null) return;
  window.cancelAnimationFrame(frameRef.current);
  frameRef.current = null;
};

export const scheduleCoalescedAnimationFrame = (
  frameRef: PendingWindowHandleRef,
  callback: () => void,
) => {
  if (frameRef.current !== null) return;
  frameRef.current = window.requestAnimationFrame(() => {
    frameRef.current = null;
    callback();
  });
};
