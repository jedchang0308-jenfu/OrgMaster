import type { ServerResponse } from 'node:http'
import { gzip } from 'node:zlib'

export function sendBody(response: ServerResponse, body: string | Buffer) {
  const request = response.req
  if (body.length < 2048 || (request?.method !== 'GET' && request?.method !== 'PUT') || response.hasHeader('Content-Encoding')) {
    response.end(body)
    return
  }
  response.appendHeader('Vary', 'Accept-Encoding')
  const accepts = request.headers['accept-encoding'] ?? ''
  const offer = /(?:^|,)\s*gzip\s*(?:;\s*q\s*=\s*(1(?:\.0{0,3})?|0(?:\.\d{0,3})?))?\s*(?:,|$)/i.exec(accepts)
  if (!offer || Number(offer[1] ?? 1) === 0) {
    response.end(body)
    return
  }
  gzip(body, { level: 3 }, (error, compressed) => {
    if (response.destroyed || response.writableEnded) return
    if (!error) response.setHeader('Content-Encoding', 'gzip')
    response.end(error ? body : compressed)
  })
}
