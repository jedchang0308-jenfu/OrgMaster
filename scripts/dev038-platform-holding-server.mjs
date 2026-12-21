import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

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
        response.writeHead(503, { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'" })
        return response.end('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OrgMaster 維護中</title><main><h1>OrgMaster 維護中</h1><p>請保留原本的編輯頁面。請在 60 秒後再試。</p><a href="/">返回 OrgMaster</a></main></html>')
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
