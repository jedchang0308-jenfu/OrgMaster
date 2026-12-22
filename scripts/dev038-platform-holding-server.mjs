import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

function holdingPage() {
  const button = document.querySelector('button')
  const message = document.querySelector('[role=status]')
  let timer, flight, leaving = false, after = 0
  function pause() {
    clearTimeout(timer)
    flight?.abort()
    flight = undefined
    button.disabled = !navigator.onLine || leaving
    if (!navigator.onLine) message.textContent = '目前離線，連線恢復後會再檢查。'
  }
  async function verify() {
    if (leaving || flight) return
    if (document.hidden || !navigator.onLine) return pause()
    clearTimeout(timer)
    if (Date.now() < after) {
      message.textContent = '尚未確認服務恢復，稍後會再檢查。'
      timer = setTimeout(verify, after - Date.now())
      return
    }
    const request = new AbortController()
    flight = request
    button.disabled = true
    message.textContent = '正在確認服務狀態…'
    try {
      const response = await fetch('/api/service-status', {
        cache:'no-store', credentials:'omit', redirect:'error',
        signal:AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
      })
      if (request.signal.aborted) return
      const seconds = Number(response.headers.get('retry-after'))
      if (Number.isSafeInteger(seconds) && seconds > 0) after = Date.now() + seconds * 1000
      const data = await response.json()
      if (request.signal.aborted || document.hidden || !navigator.onLine) return
      const now = Date.now(), updated = Date.parse(data.updatedAt), expires = Date.parse(data.expiresAt)
      if (response.status === 200 && data.version === 1 && data.state === 'ready' && data.scope === 'all' &&
          data.eventId && updated <= now + 2000 && updated < expires && expires > now) {
        leaving = true
        location.replace(location.pathname === '/login' ? '/login' : '/')
        return
      }
    } catch { /* Only a fresh, valid ready response can leave this page. */ }
    if (request.signal.aborted) return
    flight = undefined
    message.textContent = '尚未確認服務恢復，稍後會再檢查。'
    button.disabled = false
    timer = setTimeout(verify, after > Date.now() ? after - Date.now() : 60000)
  }
  button.onclick = verify
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : verify())
  window.addEventListener('pagehide', pause)
  window.addEventListener('pageshow', event => { if (event.persisted) return verify() })
  window.addEventListener('offline', pause)
  window.addEventListener('online', verify)
  if (navigator.onLine && !document.hidden) timer = setTimeout(verify, 60000)
  else pause()
}

const script = '(' + holdingPage.toString().replaceAll('\r\n','\n') + ')()'
const digest = createHash('sha256').update(script).digest('base64')

// Builtins only. No DB client, secrets, provider calls, filesystem, cookies or
// identity parsing. Holding preserves the canonical URL without issuing sessions.
export function createHoldingServer(owner) {
  if (!['platform', 'orgmaster'].includes(owner)) throw new Error('DEV038_HOLDING_OWNER_INVALID')
  return createServer((request, response) => {
    const health = request.url === '/healthz'
    if (owner === 'orgmaster' && !health) {
      const path = request.url.split('?')[0]
      const headers = { 'cache-control': 'no-store', 'retry-after': '60' }
      if (path.startsWith('/api/')) {
        const now = Date.now()
        response.writeHead(503, { ...headers, 'content-type': 'application/json; charset=utf-8' })
        return response.end(JSON.stringify({ code: 'SERVICE_MAINTENANCE', retryAfterSeconds: 60,
          ...(path === '/api/service-status' && { version: 1, state: 'maintenance', scope: 'all', eventId: 'orgmaster-hold',
            updatedAt: new Date(now).toISOString(), expiresAt: new Date(now + 90000).toISOString() }) }))
      }
      if (request.headers.accept?.includes('text/html')) {
        response.writeHead(503, { ...headers, 'content-type': 'text/html; charset=utf-8',
          'content-security-policy': `default-src 'none'; connect-src 'self'; script-src 'sha256-${digest}'; base-uri 'none'; frame-ancestors 'none'` })
        return response.end(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OrgMaster 維護中</title><main><h1>OrgMaster 維護中</h1><p>請保留原本的編輯頁面，已送出的內容請勿重複送出。</p><p role="status">每 60 秒自動檢查一次。</p><button type="button">立即檢查</button><noscript><a href="/">回首頁</a></noscript></main><script>${script}</script></html>`)

      }
    }
    response.writeHead(health ? 200 : 503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...(health ? {} : { 'retry-after': '60' }) })
    response.end(health ? 'DB_FREE_HOLDING\n' : '系統維護中，請稍後重新整理。\n')
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createHoldingServer(process.env.DEV038_HOLDING_OWNER)
  server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0')
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close())
}
