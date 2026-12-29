import { orgStateSignature } from '../documentStorage'
import { loadWorkspaceIndex, loadWorkspaceVersion } from '../serverWorkspaceStorage'
import type { OrgWorkspaceIndex, WorkspaceDocumentResult } from '../versionWorkspace'

interface WorkspaceSynchronizationState {
  actorPrincipalId?: string
  versionId: string | null
  revision: string | null
  signature: string
  savedSignature: string | null
}

interface WorkspaceSynchronizationOptions {
  current: () => WorkspaceSynchronizationState
  base?: () => WorkspaceDocumentResult | undefined
  onIndex: (index: OrgWorkspaceIndex) => void
  onIncoming: (incoming: WorkspaceDocumentResult, signature: string, replace: boolean) => void
  onConflict: () => void
}

const POLL_DELAY_MS = 1500
const MAX_SUCCESS_DELAY_MS = 10000
const MAX_FAILURE_DELAY_MS = 30000

async function synchronize(options: WorkspaceSynchronizationOptions, signal: AbortSignal) {
  const indexResult = await loadWorkspaceIndex(signal)
  if (signal.aborted) return false
  if (indexResult.status !== 'loaded') return false
  const requested = { ...options.current() }
  // A session change cannot transfer an open editor (or its pending saves) to a new writer.
  if (requested.actorPrincipalId !== indexResult.value.actorPrincipalId) return false
  options.onIndex(indexResult.value)
  const version = indexResult.value.versions.find((candidate) => candidate.id === requested.versionId)
  // The index has already validated this exact revision. Keep its visible
  // failure metadata and back off instead of downloading a known-broken body.
  if (version?.loadStatus === 'failed') return false
  if (!version || version.revision === requested.revision) return true
  const base = options.base?.()
  const incoming = base ? await loadWorkspaceVersion(version.id, signal, base) : await loadWorkspaceVersion(version.id, signal)
  if (signal.aborted) return false
  if (incoming.status !== 'loaded') return false
  const current = options.current()
  // A version switch or completed autosave makes this read obsolete.
  if (current.actorPrincipalId !== requested.actorPrincipalId || current.versionId !== requested.versionId || current.revision !== requested.revision) return true
  if (incoming.value.version.id !== requested.versionId) return false
  const signature = orgStateSignature(incoming.value.document.state)
  if (signature === current.signature) {
    options.onIncoming(incoming.value, signature, false)
  } else if (current.signature !== current.savedSignature) {
    options.onConflict()
  } else {
    options.onIncoming(incoming.value, signature, true)
  }
  return true
}

export function startWorkspaceSynchronization(options: WorkspaceSynchronizationOptions) {
  let active = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: AbortController | undefined
  let nextDelay = POLL_DELAY_MS
  let focused = document.hasFocus()
  const visible = () => focused && document.visibilityState !== 'hidden'
  let wasVisible = visible()
  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const schedule = (delay: number) => {
    if (!active || !visible() || inFlight) return
    clearTimer()
    timer = setTimeout(() => { timer = undefined; void run() }, delay)
  }
  const run = async () => {
    if (!active || !visible() || inFlight) return
    const controller = new AbortController()
    inFlight = controller
    const started = performance.now()
    let succeeded = false
    try {
      succeeded = await synchronize(options, controller.signal)
    } catch {
      // Reader failures use the same bounded delay as typed failed responses.
    } finally {
      inFlight = undefined
      if (active) {
        if (controller.signal.aborted) {
          // A visibility resume may occur before the cancelled fetch settles.
          schedule(0)
        } else {
          nextDelay = succeeded ? POLL_DELAY_MS : Math.min(nextDelay * 2, MAX_FAILURE_DELAY_MS)
          // Leave a busy server one cycle to recover without changing failure backoff.
          const elapsed = Math.min(MAX_SUCCESS_DELAY_MS, Math.ceil(performance.now() - started))
          schedule(succeeded ? Math.max(POLL_DELAY_MS, elapsed) : nextDelay)
        }
      }
    }
  }
  const visibilityChanged = () => {
    const nowVisible = visible()
    if (nowVisible === wasVisible) return
    wasVisible = nowVisible
    clearTimer()
    if (!visible()) inFlight?.abort()
    else schedule(0)
  }
  const focus = () => { focused = true; visibilityChanged() }
  const blur = () => { focused = false; visibilityChanged() }
  window.addEventListener('focus', focus)
  window.addEventListener('blur', blur)
  document.addEventListener('visibilitychange', visibilityChanged)
  schedule(POLL_DELAY_MS)
  return () => {
    active = false
    clearTimer()
    window.removeEventListener('focus', focus)
    window.removeEventListener('blur', blur)
    document.removeEventListener('visibilitychange', visibilityChanged)
    inFlight?.abort()
  }
}
