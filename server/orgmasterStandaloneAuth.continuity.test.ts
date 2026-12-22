import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, it, vi } from 'vitest'
import { localCookieName } from './orgmasterAuthCookies'
import { createStandaloneAuth } from './orgmasterStandaloneAuth'

const fixture = vi.hoisted(() => ({ origin:'', query:vi.fn() }))
vi.mock('node:fs', async original => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, readFileSync: (name:string) => name === 'a12.fixture' ? JSON.stringify({
    format:'orgmaster.local-host.v1', origin:fixture.origin, sessionKey:'a'.repeat(64),
    databaseUrl:'postgres://fixture:fixture@127.0.0.1/jenfu_local_qa12',
  }) : fs.readFileSync(name) }
})
vi.mock('pg', () => ({ default: { Pool: class { query = fixture.query; end() {} } } }))
vi.mock('./orgmasterLocalSandboxListener.mjs', () => ({ createOrgmasterLocalListenerVerifier: () => async () => {} }))

it('A12 solo uses only an explicit persistent policy, and a probe cannot refresh its cookie or heartbeat', async () => {
  const environment = { NODE_ENV:'development', JENFU_LOCAL_HOST_MODE:'standalone', ORGMASTER_LOCAL_HOST_CONFIG:'a12.fixture' }
  const deadline = Date.parse('2030-01-01T08:00:00Z')
  const row = { id:'id',identity_issuer:'urn:orgmaster:standalone',identity_subject:'employee',principal_id:'p',employee_id:'e',
    session_schema_version:2,epoch_kind:'principal',principal_auth_epoch:0,auth_epoch:0,assurance_level:'aal1',
    issued_at:'2030-01-01T00:00:00Z',authenticated_at:'2030-01-01T00:00:00Z',expires_at:new Date(deadline),
    local_persistent:true,local_policy_version:'jenfu.local-session-policy.v1',heartbeat_due:true }
  let epoch = 0, heartbeats = 0
  fixture.query.mockImplementation(async (sql:string) => {
    if (sql.includes('current_database()')) return { rows:[{runtime:true,host:'127.0.0.1',database_name:'jenfu_local_qa12',marker:'jenfu.local-principal-bootstrap.v1:qa12'}] }
    if (sql.includes('local_standalone_appointments')) return { rows:[{principal_id:'p',employee_id:'e',epoch}] }
    if (sql.includes('FOR SHARE')) return { rows:[row] }
    if (sql.includes('SET last_seen_at')) { heartbeats++; return {rows:[]} }
    throw Error('unexpected SQL')
  })
  let auth: ReturnType<typeof createStandaloneAuth>
  const server = createServer((req,res) => auth.middleware(req,res,()=>res.end('ok')))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('no port')
    fixture.origin = 'http://127.0.0.1:' + address.port
    auth = createStandaloneAuth(environment)
    const clock = vi.spyOn(Date,'now')
    const cookie = localCookieName('orgmaster_standalone_session',fixture.origin,environment) + '=fixture'
    const read = (passive:boolean) => fetch(fixture.origin + '/api/auth/me', {headers:{cookie,...(passive?{'x-jenfu-session-probe':'v1'}:{})}})
    for (const time of [deadline-1,deadline,deadline+1]) {
      clock.mockReturnValue(time)
      const before = heartbeats
      const probe = await read(true)
      expect(probe.status).toBe(200)
      expect(probe.headers.has('set-cookie')).toBe(false)
      expect(heartbeats).toBe(before)
      expect((await probe.json()).session.expiresAt).toBeNull()
      expect((await read(false)).headers.get('set-cookie')).toContain('Max-Age=2592000')
      expect(heartbeats).toBe(before + 1)
    }
    epoch++
    for (const passive of [true,false]) {
      const denied = await read(passive)
      expect(denied.status).toBe(401)
      expect(denied.headers.has('set-cookie')).toBe(false)
    }
    epoch--
    row.local_persistent = false
    clock.mockReturnValue(deadline)
    expect((await read(true)).status).toBe(401)
    expect((await read(false)).status).toBe(401)
    auth.close()
  } finally {
    vi.restoreAllMocks()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
