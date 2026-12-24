// Validate presence and shape only. The existing candidate smoke proves authentication.
export function validateReleaseIdentity(site, env, now = Date.now()) {
  if (!['PLATFORM', 'ORGMASTER', 'AIPDM'].includes(site)) throw new Error('RELEASE_PREFLIGHT_SITE_INVALID')
  for (const key of ['API_KEY', 'REFRESH_TOKEN']) {
    const value = env['DEV012_' + site + '_FIREBASE_' + key]
    const valid = typeof value === 'string' && (key === 'API_KEY'
      ? /^[A-Za-z0-9_-]{20,256}$/u.test(value)
      : value.length >= 20 && value.length <= 4096 && !/\s/u.test(value))
    if (!valid) throw new Error('RELEASE_PREFLIGHT_' + site + '_' + key + '_MISSING_OR_INVALID')
  }
  if (!Number.isFinite(now)) throw new Error('RELEASE_PREFLIGHT_CLOCK_INVALID')
  if (site !== 'PLATFORM' && now >= Date.parse('2027-12-22T16:00:00.000Z'))
    throw new Error('RELEASE_PREFLIGHT_QA_GRANT_EXPIRED')
  return { site, configuration: 'present', authentication: 'pending_native_smoke' }
}
