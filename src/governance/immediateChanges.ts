import type { GovernanceCommandV2 } from './types'

export type ImmediateGovernanceCommand = GovernanceCommandV2 | {
  type: 'ADOPT_ROLE_CATALOG'; commandId: string; reason: string
}
export const IMMEDIATE_COMMANDS = new Set([
  'UPSERT_ROLE_ASSIGNMENT', 'REVOKE_ROLE_ASSIGNMENT', 'RESTORE_ROLE_ASSIGNMENT', 'REMOVE_ROLE_ASSIGNMENT',
  'UPSERT_ROLE_DELEGATION', 'REVOKE_ROLE_DELEGATION', 'UPSERT_APPLICATION_ROLE', 'ADOPT_ROLE_CATALOG',
])
export function isImmediateGovernanceCommand(command: { type: string }) {
  return IMMEDIATE_COMMANDS.has(command.type)
}
