// Only paired portal origins may receive this navigation. GET never ends a session.
function pairedPortal() {
  const origin = window.location.origin
  const portal = origin === 'http://localhost:1010' ? 'http://localhost:1000'
    : origin === 'https://orgmaster-stg-1055054506544.asia-east1.run.app' ? 'https://jenfu-platform-stg-1055054506544.asia-east1.run.app'
    : ["https://orgmaster-prod-9536592944.asia-east1.run.app"].includes(origin) ? 'https://jenfu-platform-prod-9536592944.asia-east1.run.app' : null
  return portal
}

// A portal launch may start the native SSO exchange, never supply identity.
// Failures, bookmarks and account selection retain the native interactive path.
export function fromPlatformLaunch() {
  const portal = pairedPortal()
  if (!portal || !document.referrer) return false
  const params = new URLSearchParams(window.location.search)
  if (['reason','auth_error','error','code','state','claim','capture'].some(k => params.has(k))) return false
  try {
    if (new URL(document.referrer).origin !== portal) return false
    const key = 'jenfu.sso.lastAttempt'
    const now = Date.now()
    if (now - Number(sessionStorage.getItem(key)) < 30000) return false
    sessionStorage.setItem(key,String(now))
    return true
  } catch { return false }
}

export function requestPlatformLogout() {
  const portal = pairedPortal()
  if (!portal) return false
  window.location.assign(portal + '/?action=logout')
  return true
}

export function isLinkedPortal() { return pairedPortal()?.startsWith('https://') === true }

export function agentSettingsUrls() {
  const portal = typeof window === 'undefined' ? null : pairedPortal()
  return portal ? {
    manage: portal + '/ai-connections?app=orgmaster',
    pet: portal + '/ai-connections/pet?app=orgmaster',
  } : null
}

// The embedded Platform frame is cross-site. Keep the native cookie on this origin.
export function watchAgentStatus() {
  const portal = pairedPortal()
  if (!portal?.startsWith('https://')) return () => {}
  const appKey = 'orgmaster'
  const expected = portal + '/ai-connections/pet?app=' + appKey
  let pending: AbortController | undefined
  function unavailable() { return document.hidden || navigator.onLine === false }
  function cancel() { pending?.abort() }
  function visibility() { if (document.hidden) cancel() }
  async function receive(event: MessageEvent) {
    if (unavailable() || pending || event.origin !== portal || !event.source ||
        event.data?.type !== 'jenfu.agent.request.v1' || event.data.appKey !== appKey ||
        typeof event.data.nonce !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(event.data.nonce)) return
    const frame = Array.from(document.querySelectorAll('iframe')).find(item =>
      item.src === expected && item.contentWindow === event.source)
    if (!frame) return
    const request = new AbortController()
    pending = request
    const nonce = event.data.nonce
    const timeout = window.setTimeout(() => request.abort(), 9000)
    const finish = (status: string) => {
      window.clearTimeout(timeout)
      if (pending !== request) return
      pending = undefined
      if (frame.isConnected && frame.src === expected && frame.contentWindow === event.source)
        frame.contentWindow?.postMessage({type:'jenfu.agent.status.v1',appKey,nonce,status},portal)
    }
    // Drain this nonce on interruption. A late response cannot clear a newer
    // request or publish a stale ready state, even if fetch ignores abort.
    request.signal.addEventListener('abort', () => finish('error'), { once:true })
    let status = 'error'
    try {
      const response = await fetch('/api/auth/me', { credentials:'same-origin', redirect:'error', cache:'no-store',
        headers:{'x-jenfu-agent-status':'v1'}, signal:request.signal })
      if (response.ok) {
        const data = await response.json()
        if (['ready','recent','empty'].includes(data.status)) status = data.status
      }
    } catch { /* Never infer authorization from a failed request. */ }
    finish(unavailable() ? 'error' : status)
  }
  window.addEventListener('message',receive)
  window.addEventListener('offline',cancel)
  window.addEventListener('pagehide',cancel)
  document.addEventListener('visibilitychange',visibility)
  return () => {
    window.removeEventListener('message',receive)
    window.removeEventListener('offline',cancel)
    window.removeEventListener('pagehide',cancel)
    document.removeEventListener('visibilitychange',visibility)
    const current = pending
    pending = undefined
    current?.abort()
  }
}
