import type { OrgMasterPermissionProjectionV1 } from './permissionContract'

export function appEntryRoute(pathname: string, management: OrgMasterPermissionProjectionV1['management']) {
  if (pathname === '/administrators') return 'administration' as const
  if (pathname === '/fms/role-assignments') return 'fms-role-assignments' as const
  if (pathname === '/fms/catalog-activation') return 'fms-catalog-activation' as const
  if (management.administrationAccess === true && management.workspaceAccess === false) return 'administration' as const
  return 'workspace' as const
}
