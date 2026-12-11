import { describe, expect, it, vi } from 'vitest'
import { assertOrgmasterStagingLifecycleTarget, STAGING_ORGMASTER_LIFECYCLE_ORIGIN, STAGING_PLATFORM_LIFECYCLE_ORIGIN } from './orgmasterStagingLifecycleTarget'
import { createOrgmasterStagingPrincipalLifecycleClient } from './orgmasterPrincipalLifecycleClient'
import { createOrgmasterPdmRevocationClient } from './orgmasterPdmRevocationClient'

const environment = {
  ORGMASTER_DEPLOYMENT_ENV: 'staging', GOOGLE_CLOUD_PROJECT: 'jenfu-platform-nonprod', GOOGLE_CLOUD_REGION: 'asia-east1',
  ORGMASTER_CLOUD_SQL_INSTANCE: 'jenfu-platform-nonprod-pg',
  ORGMASTER_CLOUD_SQL_CONNECTION_NAME: 'jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg',
  ORGMASTER_POSTGRES_DATABASE: 'jenfu_stg',
  ORGMASTER_POSTGRES_IAM_LOGIN: 'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam',
  ORGMASTER_PUBLIC_BASE_URL: STAGING_ORGMASTER_LIFECYCLE_ORIGIN,
  ORGMASTER_JENFU_SSO_BROKER_ORIGIN: STAGING_PLATFORM_LIFECYCLE_ORIGIN,
  ORGMASTER_PERSISTENCE_MODE: 'cloud-sql',
  ORGMASTER_POSTGRES_URL: 'postgresql://dev010-stg-orgmaster-runtime%40jenfu-platform-nonprod.iam@127.0.0.1:5432/jenfu_stg?sslmode=disable',
}

describe('persistent staging lifecycle isolation', () => {
  it('resolves only the exact nonprod runtime, database and two canonical origins', () => {
    expect(assertOrgmasterStagingLifecycleTarget(environment)).toEqual({
      orgmaster: STAGING_ORGMASTER_LIFECYCLE_ORIGIN, platform: STAGING_PLATFORM_LIFECYCLE_ORIGIN,
    })
    for (const change of [
      { GOOGLE_CLOUD_PROJECT: 'jenfu-platform-prod' }, { ORGMASTER_POSTGRES_DATABASE: 'jenfu_prod' },
      { ORGMASTER_POSTGRES_IAM_LOGIN: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam' },
      { ORGMASTER_PUBLIC_BASE_URL: 'https://orgmaster-prod-9536592944.asia-east1.run.app' },
      { ORGMASTER_JENFU_SSO_BROKER_ORIGIN: 'https://jenfu-platform-prod-9536592944.asia-east1.run.app' },
      { JENFU_LOCAL_HOST_MODE: 'integrated' }, { GCLOUD_PROJECT: 'another-project' },
      { ORGMASTER_POSTGRES_URL: environment.ORGMASTER_POSTGRES_URL.replace('/jenfu_stg?', '/jenfu_prod?') },
      { ORGMASTER_POSTGRES_URL: environment.ORGMASTER_POSTGRES_URL.replace('127.0.0.1', 'remote.example') },
    ]) expect(() => assertOrgmasterStagingLifecycleTarget({ ...environment, ...change })).toThrow('WRONG_STAGING_LIFECYCLE_TARGET')
  })

  it('requests a native OIDC token for test Platform and dispatches the unchanged typed claim', async () => {
    const claim = { eventId: '123e4567-e89b-42d3-a456-426614174000', operationId: 'test-operation',
      sourceRevision: 'a'.repeat(40), snapshotHash: 'b'.repeat(64), leaseGeneration: 1 }
    const tokenProvider = vi.fn(async () => 'synthetic-oidc-token')
    const request = vi.fn<typeof fetch>(async () => Response.json({
      contractVersion: 'platform.principal-lifecycle-receipt.v2', receiptId: '123e4567-e89b-42d3-a456-426614174001',
      eventId: claim.eventId, operationId: claim.operationId, sourceRevision: claim.sourceRevision, snapshotHash: claim.snapshotHash,
      deliveryPrincipalId: 'test-orgmaster-workload', executorPrincipalId: 'test-platform-workload', consumerOwner: 'platform', principalOnly: true,
    }))
    await expect(createOrgmasterStagingPrincipalLifecycleClient(environment, { tokenProvider, fetch: request })
      .dispatch(claim, { signal: new AbortController().signal, deadlineAt: performance.now() + 10_000 }))
      .resolves.toMatchObject({ eventId: claim.eventId, snapshotHash: claim.snapshotHash })
    expect(tokenProvider).toHaveBeenCalledExactlyOnceWith(STAGING_PLATFORM_LIFECYCLE_ORIGIN)
    expect(request).toHaveBeenCalledExactlyOnceWith(STAGING_PLATFORM_LIFECYCLE_ORIGIN + '/api/internal/principal-lifecycle/v2', expect.objectContaining({
      method: 'POST', redirect: 'error', body: JSON.stringify({ contractVersion: 'orgmaster.principal-lifecycle.v2', eventId: claim.eventId, snapshotHash: claim.snapshotHash }),
    }))
  })

  it('keeps PDM logout reconciliation on the same test Platform without a local relay', async () => {
    const tokenProvider = vi.fn(async () => 'synthetic-oidc-token')
    const request = vi.fn<typeof fetch>(async () => Response.json({ selected: 0, completed: 0 }))
    await expect(createOrgmasterPdmRevocationClient({ environment, tokenProvider, fetch: request }).reconcileGlobalLogout()).resolves.toBe('ready')
    expect(tokenProvider).toHaveBeenCalledExactlyOnceWith(STAGING_PLATFORM_LIFECYCLE_ORIGIN)
    expect(request).toHaveBeenCalledExactlyOnceWith(STAGING_PLATFORM_LIFECYCLE_ORIGIN + '/api/internal/pdm-session-revocation/v1/reconcile', expect.objectContaining({
      redirect: 'error', headers: expect.not.objectContaining({ 'X-Jenfu-Local-Relay': expect.anything() }),
    }))
    expect(() => createOrgmasterPdmRevocationClient({ environment, local: true, tokenProvider, fetch: request })).toThrow()
  })
})
