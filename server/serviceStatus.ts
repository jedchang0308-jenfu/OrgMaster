import type { IncomingMessage, ServerResponse } from 'node:http'

import { existsSync } from 'node:fs'
import { migrationSentinelPath } from './orgmasterMigrationGate'

export const serviceStatus = (root: string) => (request: IncomingMessage, response: ServerResponse, next: () => void) => {
  if (request.method !== 'GET' || request.url !== '/api/service-status') return next()
  const now = Date.now()
  const hold = existsSync(migrationSentinelPath(root))
  response.writeHead(hold ? 503 : 200, { ...(hold && { 'Retry-After': '60' }), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify({ version: 1, ...(hold
      ? { state: 'maintenance', eventId: 'orgmaster-migration', code: 'SERVICE_MAINTENANCE', retryAfterSeconds: 60 }
      : { state: 'ready', eventId: 'orgmaster-serving' }), scope: 'all',
    updatedAt: new Date(now).toISOString(), expiresAt: new Date(now + 90000).toISOString() }))
}
