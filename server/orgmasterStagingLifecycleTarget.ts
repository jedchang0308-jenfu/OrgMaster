/** Exact persistent test target. It cannot select a caller-supplied origin or
 * borrow the production/local lifecycle route. Authentication remains OIDC. */
export const STAGING_ORGMASTER_LIFECYCLE_ORIGIN = 'https://orgmaster-stg-1055054506544.asia-east1.run.app'
export const STAGING_PLATFORM_LIFECYCLE_ORIGIN = 'https://jenfu-platform-stg-1055054506544.asia-east1.run.app'

export function assertOrgmasterStagingLifecycleTarget(environment: NodeJS.ProcessEnv) {
  const expected = {
    ORGMASTER_DEPLOYMENT_ENV: 'staging',
    GOOGLE_CLOUD_PROJECT: 'jenfu-platform-nonprod',
    GOOGLE_CLOUD_REGION: 'asia-east1',
    ORGMASTER_CLOUD_SQL_INSTANCE: 'jenfu-platform-nonprod-pg',
    ORGMASTER_CLOUD_SQL_CONNECTION_NAME: 'jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg',
    ORGMASTER_POSTGRES_DATABASE: 'jenfu_stg',
    ORGMASTER_POSTGRES_IAM_LOGIN: 'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam',
    ORGMASTER_PUBLIC_BASE_URL: STAGING_ORGMASTER_LIFECYCLE_ORIGIN,
    ORGMASTER_JENFU_SSO_BROKER_ORIGIN: STAGING_PLATFORM_LIFECYCLE_ORIGIN,
    ORGMASTER_PERSISTENCE_MODE: 'cloud-sql',
  }
  if (Object.entries(expected).some(([key, value]) => environment[key] !== value) ||
      environment.JENFU_LOCAL_HOST_MODE || environment.JENFU_LOCAL_HOST_RELAY_FILE ||
      (environment.GCLOUD_PROJECT && environment.GCLOUD_PROJECT !== expected.GOOGLE_CLOUD_PROJECT)) {
    throw new Error('DEV024_ORGMASTER_WRONG_STAGING_LIFECYCLE_TARGET')
  }
  let url: URL
  try { url = new URL(environment.ORGMASTER_POSTGRES_URL ?? '') }
  catch { throw new Error('DEV024_ORGMASTER_WRONG_STAGING_LIFECYCLE_TARGET') }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.hostname !== '127.0.0.1' || Number(url.port || '5432') !== 5432 ||
      url.pathname !== '/jenfu_stg' || decodeURIComponent(url.username) !== expected.ORGMASTER_POSTGRES_IAM_LOGIN ||
      url.password || url.hash || [...url.searchParams].some(([key, value]) => key !== 'sslmode' || value !== 'disable')) {
    throw new Error('DEV024_ORGMASTER_WRONG_STAGING_LIFECYCLE_TARGET')
  }
  return { orgmaster: STAGING_ORGMASTER_LIFECYCLE_ORIGIN, platform: STAGING_PLATFORM_LIFECYCLE_ORIGIN } as const
}
