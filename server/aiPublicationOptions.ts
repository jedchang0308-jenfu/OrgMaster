/** Preserve native coordinator options before the AI effect+receipt transaction.
 * These flags select native publication semantics; they do not grant permission.
 */
export function aiPublicationOptions(operation: string, input: Record<string, unknown>) {
  return {
    advanceLifecycleVersion: operation === 'projed.users.command'
      && ['link-employee', 'unlink-employee'].includes(String(input.action)),
    // The native immediate-change endpoint admits assignment/delegation/role
    // mutations. Other governance and identity commands keep the full path.
    assignmentPublication: operation === 'governance.changes.apply',
  }
}
