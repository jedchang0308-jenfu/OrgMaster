import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdmPublicationOptions } from '../scripts/lib/orgmaster-pdm-publication.mts'

const calls = vi.hoisted(() => ({
  publish: vi.fn(async (value: unknown) => value),
  token: vi.fn(async (_audience: string) => 'synthetic-native-oidc-token'),
}))
vi.mock('../scripts/lib/orgmaster-pdm-publication.mts', async importOriginal => ({
  ...await importOriginal<typeof import('../scripts/lib/orgmaster-pdm-publication.mts')>(),
  publishAfterOrgmasterPdmRevocation: calls.publish,
}))
vi.mock('./orgmasterPrincipalLifecycleClient', async importOriginal => ({
  ...await importOriginal<typeof import('./orgmasterPrincipalLifecycleClient')>(),
  defaultIdTokenProvider: calls.token,
}))
import { fmsRevocationCommand } from '../scripts/lib/orgmaster-fms-revocation-wire.mts'

import { publishAfterOrgmasterPdmRevocation } from './orgmasterPdmPublication'
import { pdmRevocationCommand } from './orgmasterPdmRevocationClient'
import { STAGING_ORGMASTER_LIFECYCLE_ORIGIN as ORG, STAGING_PLATFORM_LIFECYCLE_ORIGIN as PLATFORM } from './orgmasterStagingLifecycleTarget'
import { PLATFORM_PRINCIPAL_LIFECYCLE_ORIGIN as PRODUCTION_PLATFORM } from './orgmasterPrincipalLifecycleClient'

const staging: NodeJS.ProcessEnv = {
  ORGMASTER_DEPLOYMENT_ENV: 'staging', ORGMASTER_PDM_SESSION_REVOCATION_ENABLED: 'true',
  GOOGLE_CLOUD_PROJECT: 'jenfu-platform-nonprod', GOOGLE_CLOUD_REGION: 'asia-east1',
  ORGMASTER_CLOUD_SQL_INSTANCE: 'jenfu-platform-nonprod-pg',
  ORGMASTER_CLOUD_SQL_CONNECTION_NAME: 'jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg',
  ORGMASTER_POSTGRES_DATABASE: 'jenfu_stg', ORGMASTER_POSTGRES_IAM_LOGIN: 'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam',
  ORGMASTER_PUBLIC_BASE_URL: ORG, ORGMASTER_JENFU_SSO_BROKER_ORIGIN: PLATFORM, ORGMASTER_PERSISTENCE_MODE: 'cloud-sql',
  ORGMASTER_POSTGRES_URL: 'postgresql://dev010-stg-orgmaster-runtime%40jenfu-platform-nonprod.iam@127.0.0.1:5432/jenfu_stg?sslmode=disable',
}
function setEnvironment(changes: NodeJS.ProcessEnv = {}) {
  vi.unstubAllEnvs()
  for (const key of ['JENFU_LOCAL_HOST_MODE', 'JENFU_LOCAL_HOST_RELAY_FILE', 'ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS',
    'ORGMASTER_LOCAL_PUBLICATION_PAUSE_FILE', 'GCLOUD_PROJECT', 'ORGMASTER_FMS_SESSION_REVOCATION_ENABLED']) vi.stubEnv(key, undefined)
  for (const [key, value] of Object.entries({ ...staging, ...changes })) vi.stubEnv(key, value)
}
function options(enabled = true): PdmPublicationOptions<string> {
  const database = { query: vi.fn() } as never
  return { actor: 'verified-principal', commandKey: 'focused-staging-publication', request: {}, enabled,
    transaction: run => run(), database: () => database, deliveryDatabase: () => database, write: async () => 'applied' }
}
const composed = () => calls.publish.mock.calls.at(-1)![0] as PdmPublicationOptions<string>
const command = pdmRevocationCommand({ operationId: '123e4567-e89b-42d3-a456-426614174000', baselineVersion: '7',
  publicationVersion: '8', principalIds: ['principal-fixture'] }, '123e4567-e89b-42d3-a456-426614174001', 'prepare')
const receipt = () => ({ contractVersion: 'ai-pdm.session-revocation-receipt.v1', eventId: command.eventId,
  operationId: command.operationId, phase: command.phase, digest: command.digest,
  receiptId: '123e4567-e89b-42d3-a456-426614174002', appliedAt: '2026-12-10T10:00:00.000Z' })

beforeEach(() => { vi.clearAllMocks(); setEnvironment() })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('native persistent-staging PDM producer composition', () => {
  it('does not configure a staging client without the explicit flag or when publication is disabled', async () => {
    for (const value of [undefined, 'false', '1']) {
      setEnvironment({ ORGMASTER_PDM_SESSION_REVOCATION_ENABLED: value })
      await publishAfterOrgmasterPdmRevocation(options())
      expect(composed().client).toBeUndefined()
    }
    setEnvironment()
    await publishAfterOrgmasterPdmRevocation(options(false))
    expect(composed().client).toBeUndefined()
    expect(calls.token).not.toHaveBeenCalled()
  })

  it('automatically builds the real typed transport and uses native OIDC for the exact test Platform', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(receipt()))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    const client = composed().client!
    await expect(client.dispatch(command)).resolves.toEqual(receipt())
    expect(calls.token.mock.calls.map(call => call[0])).toEqual([PLATFORM, PLATFORM])
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      PLATFORM + '/api/internal/pdm-session-revocation/v1/readback', PLATFORM + '/api/internal/pdm-session-revocation/v1',
    ])
    for (const [, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ method: 'POST', redirect: 'error', body: JSON.stringify(command),
        headers: { Authorization: 'Bearer synthetic-native-oidc-token' } })
      expect(init!.headers).not.toHaveProperty('X-Jenfu-Local-Relay')
    }
  })

  it('allows the exact staging cold-start budget and retries only a safe readback', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(receipt()))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    await expect(composed().client!.dispatch(command)).resolves.toEqual(receipt())
    expect(fetch.mock.calls.map(call => String(call[0]))).toEqual([
      PLATFORM + '/api/internal/pdm-session-revocation/v1/readback',
      PLATFORM + '/api/internal/pdm-session-revocation/v1/readback',
      PLATFORM + '/api/internal/pdm-session-revocation/v1',
    ])
    expect(fetch.mock.calls.every(call => call[1]!.body === JSON.stringify(command))).toBe(true)
    expect(timeout.mock.calls.map(call => call[0])).toEqual([20000, 20000, 20000])
  })

  it('bounds a persistent readback outage without sending a write', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(null, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    await expect(composed().client!.dispatch(command)).rejects.toThrow('PDM_REVOCATION_DISPATCH_UNAVAILABLE')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls.every(call => String(call[0]).endsWith('/readback'))).toBe(true)
  })

  it('does not retry caller denials, conflicts or malformed receipts', async () => {
    for (const status of [400, 401, 403, 409]) {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(null, { status }))
      vi.stubGlobal('fetch', fetch)
      await publishAfterOrgmasterPdmRevocation(options())
      await expect(composed().client!.dispatch(command)).rejects.toThrow()
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({ invalid: true }))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    await expect(composed().client!.dispatch(command)).rejects.toThrow('PDM_REVOCATION_RECEIPT_INVALID')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects project/database/runtime/broker/local drift before entering the publication algorithm or network', async () => {
    for (const change of [{ GOOGLE_CLOUD_PROJECT: 'jenfu-platform-prod' }, { ORGMASTER_POSTGRES_DATABASE: 'jenfu_prod' },
      { ORGMASTER_POSTGRES_IAM_LOGIN: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam' },
      { ORGMASTER_JENFU_SSO_BROKER_ORIGIN: PRODUCTION_PLATFORM }, { ORGMASTER_JENFU_SSO_BROKER_ORIGIN: PLATFORM + '/path' },
      { ORGMASTER_PUBLIC_BASE_URL: 'https://other.example' }, { JENFU_LOCAL_HOST_MODE: 'integrated' },
      { ORGMASTER_POSTGRES_URL: staging.ORGMASTER_POSTGRES_URL!.replace('127.0.0.1', 'remote.example') }]) {
      setEnvironment(change)
      await expect(publishAfterOrgmasterPdmRevocation(options())).rejects.toThrow('WRONG_STAGING_LIFECYCLE_TARGET')
    }
    expect(calls.publish).not.toHaveBeenCalled(); expect(calls.token).not.toHaveBeenCalled()
  })

  it('keeps one frozen native command and reads back an unknown dispatch response without a duplicate POST', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new Error('unknown response')).mockResolvedValueOnce(Response.json(receipt()))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    await expect(composed().client!.dispatch(command)).resolves.toEqual(receipt())
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      PLATFORM + '/api/internal/pdm-session-revocation/v1/readback', PLATFORM + '/api/internal/pdm-session-revocation/v1',
      PLATFORM + '/api/internal/pdm-session-revocation/v1/readback',
    ])
    expect(fetch.mock.calls.every(([, init]) => init!.body === JSON.stringify(command))).toBe(true)
  })

  it('rejects a receipt for a different digest', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>(async () => Response.json({ ...receipt(), digest: 'f'.repeat(64) })))
    await publishAfterOrgmasterPdmRevocation(options())
    await expect(composed().client!.readback(command)).rejects.toThrow('PDM_REVOCATION_RECEIPT_INVALID')
  })

  it('preserves production auto-configuration and the existing FMS production branch', async () => {
    setEnvironment({ ORGMASTER_DEPLOYMENT_ENV: 'production', ORGMASTER_PDM_SESSION_REVOCATION_ENABLED: undefined,
      ORGMASTER_FMS_SESSION_REVOCATION_ENABLED: 'true' })
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options())
    expect(composed().client).toBeDefined(); expect(composed().fms?.client).toBeDefined()
    await expect(composed().client!.readback(command)).resolves.toBeNull()
    expect(calls.token).toHaveBeenCalledExactlyOnceWith(PRODUCTION_PLATFORM)
    expect(fetch).toHaveBeenCalledWith(PRODUCTION_PLATFORM + '/api/internal/pdm-session-revocation/v1/readback', expect.anything())
  })

  it('keeps FMS off unless explicitly enabled independently of PDM', async () => {
    for (const flag of [undefined, 'false', '1']) {
      setEnvironment({ ORGMASTER_FMS_SESSION_REVOCATION_ENABLED: flag })
      await publishAfterOrgmasterPdmRevocation(options())
      expect(composed().client).toBeDefined()
      expect(composed().fms).toBeUndefined()
    }
    expect(calls.token).not.toHaveBeenCalled()
  })

  it('uses the exact staging audience for FMS even when PDM is disabled', async () => {
    setEnvironment({ ORGMASTER_FMS_SESSION_REVOCATION_ENABLED: 'true', ORGMASTER_PDM_SESSION_REVOCATION_ENABLED: undefined })
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetch)
    await publishAfterOrgmasterPdmRevocation(options(false))
    expect(composed().client).toBeUndefined()
    const request = fmsRevocationCommand({ operationId: 'bcafa699-835b-4798-9462-85415bfb1211',
      prepareEventId: 'da47c265-177b-4da5-ab49-19449884eb66', terminalEventId: '5bda1553-a463-457e-95d2-ad7614dd0fe2',
      baselineVersion: 'a'.repeat(64), targetVersion: 'b'.repeat(64), principalIds: ['principal-1'] }, 'prepare', null)
    await expect(composed().fms!.client!.readback(request)).resolves.toBeNull()
    expect(calls.token).toHaveBeenCalledExactlyOnceWith(PLATFORM)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(PLATFORM + '/api/internal/fms-session-revocation/v1/readback',
      expect.objectContaining({ redirect: 'error', method: 'POST', body: JSON.stringify(request) }))
  })

  it('rejects a production FMS destination before minting an identity token', async () => {
    setEnvironment({ ORGMASTER_FMS_SESSION_REVOCATION_ENABLED: 'true', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: PRODUCTION_PLATFORM })
    await expect(publishAfterOrgmasterPdmRevocation(options(false))).rejects.toThrow('WRONG_STAGING_LIFECYCLE_TARGET')
    expect(calls.token).not.toHaveBeenCalled()
    expect(calls.publish).not.toHaveBeenCalled()
  })
})
