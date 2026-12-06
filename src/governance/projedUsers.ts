import type { EmployeeRelationship } from './employeeRelationship'
export const PROJED_USERS_VERSION = 'orgmaster.projed-users.v1' as const

export type ProjedUserRecord = {
  googleSubject: string
  accountId: string | null
  principalId: string | null
  employeeRelationship?: EmployeeRelationship
  email: string | null
  displayName: string | null
  kind: 'personal' | 'external'
  enabled: boolean
  revision: string
  identityStatus: 'UNREGISTERED' | 'ACTIVE' | 'INACTIVE'
  loginEligible: boolean
  externalStatus: 'NONE' | 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'REJECTED' | 'WITHDRAWN'
  employeeLink?: { employeeId: string; employeeName: string; employeeNumber: string | null; revision: string; status: 'AVAILABLE' | 'ACTIVE' | 'INACTIVE' } | null
}

export type ProjedUsersSnapshot = {
  contractVersion: typeof PROJED_USERS_VERSION
  users: ProjedUserRecord[]
}

export type ProjedAccountCommand = {
  commandId: string
  googleSubject: string
  expectedRevision: string
  action: 'disable' | 'restore'
}
export type ProjedEmployeeLinkCommand = {
  commandId: string
  googleSubject: string
  employeeId: string
  expectedRevision: string
  linkRevision: string
  action: 'link-employee' | 'unlink-employee'
}
export type ProjedUserCommand = ProjedAccountCommand | ProjedEmployeeLinkCommand
