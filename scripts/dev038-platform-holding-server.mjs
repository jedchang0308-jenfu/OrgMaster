import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

// Builtins only. No DB client, secrets, provider calls, filesystem, cookies or
// identity parsing. Holding preserves the canonical URL without issuing sessions.
export function createHoldingServer(owner) {
  if (!['platform', 'orgmaster'].includes(owner)) throw new Error('DEV038_HOLDING_OWNER_INVALID')
  return createServer((request, response) => {
    const health = request.url === '/healthz'
    response.writeHead(health ? 200 : 503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...(health ? {} : { 'retry-after': '60' }) })
    response.end(health ? 'DB_FREE_HOLDING\n' : '系統維護中，請稍後重新整理。\n')
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createHoldingServer(process.env.DEV038_HOLDING_OWNER)
  server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0')
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close())
}
