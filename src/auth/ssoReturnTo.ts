// Keep only workspace navigation. Authentication arguments must not survive a handoff.
const navigation = new Set([
  'tab', 'panels', 'focus', 'mode', 'view', 'details', 'select', 'from', 'governanceSection',
  'employee', 'employeeQ', 'role', 'department', 'position', 'positionQ', 'level', 'riskEmployee', 'riskRule',
  'process', 'processDuty', 'processView', 'node', 'method', 'methodQ', 'methodView', 'q', 'status',
  'attention', 'lane', 'sourceRelation', 'duty', 'dutyView', 'dutyQ', 'dutyAttention', 'dutyLane', 'dutyPosition',
  'dutySourceRelation', 'dutyChapter', 'dutyDepartment', 'dutyExpanded', 'dutyFlywheel', 'dutyMethod',
  'dutyStatus', 'dutyFlywheelText', 'dutyMapChapters', 'dutyMapLevel', 'dutyMapMethods', 'dutyMapNode',
])

export function ssoReturnTo(candidate: string, origin?: string) {
  if (origin === 'https://orgmaster-stg-1055054506544.asia-east1.run.app' && candidate === '/?staging-first=fms') return candidate
  if (candidate.length > 1024 || !candidate.startsWith('/') || candidate.startsWith('//')
    || /[\\\u0000-\u001f\u007f]/u.test(candidate)) return '/'
  try {
    const url = new URL(candidate, 'https://orgmaster.invalid')
    if (!/^\/[a-z0-9_/-]*$/iu.test(url.pathname) || url.pathname.includes('//')
      || /^\/(?:api|login)(?:\/|$)/iu.test(url.pathname)) return '/'
    for (const key of [...url.searchParams.keys()]) if (!navigation.has(key)) url.searchParams.delete(key)
    const chapter = decodeURIComponent(url.hash.slice(1))
    const anchor = /^[\p{L}\p{N} _-]{1,200}$/u.test(chapter) ? '#' + encodeURIComponent(chapter) : ''
    const result = url.pathname + url.search + anchor
    return result.length <= 1024 ? result : '/'
  } catch { return '/' }
}
