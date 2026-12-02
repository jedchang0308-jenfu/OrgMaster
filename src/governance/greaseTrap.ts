export const GREASE_TRAP_QUALIFICATIONS_VERSION =
  'orgmaster.grease-trap-qualifications.v1' as const
export type GreaseTrapQualification = {
  principalId: string
  employeeId: string
  displayName: string
  email?: string | null
  identityActive: boolean
  eligible: boolean
  status: 'active' | 'retired' | 'unassigned'
  revision: string
  validFrom: string | null
  validUntil: string | null
}
export type GreaseTrapQualifications = {
  contractVersion: typeof GREASE_TRAP_QUALIFICATIONS_VERSION
  administrators?: GreaseTrapQualification[]
  canAppointAdministrators?: boolean
  users: GreaseTrapQualification[]
}
export type GreaseTrapCommand = {
  contractVersion: 'orgmaster.grease-trap-command.v1'
  assignmentRole?: 'administrator'
  commandId: string
  principalId: string
  employeeId: string
  expectedRevision: string
  status: 'active' | 'retired'
  validFrom: string
  validUntil: string | null
  reason?: string
}
