// Only paired portal origins may receive this navigation. GET never ends a session.
function pairedPortal() {
  const origin = window.location.origin
  const portal = origin === 'http://localhost:1010' ? 'http://localhost:1000'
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
