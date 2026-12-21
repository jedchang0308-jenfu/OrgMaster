export async function checkHostAuth(origin, mode, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(origin + '/api/auth/mode', { redirect: 'manual', signal: AbortSignal.timeout(15000) })
    const body = await response.json()
    const expected = mode === 'standalone' ? 'local_development' : 'jenfu_firebase_bff'
    return { ok: response.status === 200 && body.authMode === expected && (mode !== 'integrated' || body.localHostIntegrated === true),
      status: response.status, expectedAuthMode: expected, actualAuthMode: body.authMode ?? null }
  } catch { return { ok: false, status: null } }
}
