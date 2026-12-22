import { createHash, randomBytes } from 'node:crypto'
import { ORGMASTER_SESSION_COOKIE, ORGMASTER_SESSION_MAX_AGE_SECONDS } from './orgmasterAuthConfig'

export function createOpaqueSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(pepper: string, token: string) {
  return createHash('sha256').update(pepper).update('\0').update(token).digest('hex')
}

/** Browser cookies share a host across ports. Only explicit local development
 * adds a namespace derived from trusted canonical configuration, never Host. */
export function localCookieName(base:string,origin?:string|URL,environment:NodeJS.ProcessEnv=process.env) {
  if(environment.NODE_ENV!=='development'||environment.K_SERVICE||environment.K_REVISION)return base
  const configured=origin??environment.ORGMASTER_PUBLIC_BASE_URL??environment.ORGMASTER_AI_ORIGIN
  if(!configured)return base
  try{const url=new URL(String(configured));if(!['http:','https:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash)return base
    return base+'_local_'+createHash('sha256').update(url.origin).digest('hex').slice(0,16)
  }catch{return base}
}

export function readSessionToken(cookieHeader: string | undefined,origin?:string|URL) {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    if (part.slice(0, separator).trim() === localCookieName(ORGMASTER_SESSION_COOKIE,origin)) {
      try { return decodeURIComponent(part.slice(separator + 1).trim()) } catch { return null }
    }
  }
  return null
}

export function sessionCookie(token: string, secure: boolean, maxAge = ORGMASTER_SESSION_MAX_AGE_SECONDS,origin?:string|URL) {
  return `${localCookieName(ORGMASTER_SESSION_COOKIE,origin)}=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

export function clearSessionCookie(secure: boolean,origin?:string|URL) {
  return `${localCookieName(ORGMASTER_SESSION_COOKIE,origin)}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}

// Suppress advisory activity only. All admission, expiry and revocation checks still apply.
export function isPassiveSessionRead(request: import('node:http').IncomingMessage) {
  if (request.method !== 'GET') return false
  const path = request.url?.split('?')[0]
  return path === '/api/orgmaster/governance/session' ||
    (path === '/api/auth/me' && (request.headers['x-jenfu-session-probe'] === 'v1' || request.headers['x-jenfu-agent-status'] === 'v1'))
}
