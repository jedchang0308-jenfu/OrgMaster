import type { UsersSnapshot, DirectoryUser } from '../src/governance/users'
import type { ProjedExternalRecord } from '../src/governance/projedExternal'

// Display only. Never supply principalId or googleSubject to a bind command.
export function recognizeInvites(rows: ProjedExternalRecord[], snapshot: UsersSnapshot) {
  if (!snapshot.systems.some(s => s.applicationId === 'projed' && s.state === 'READY')) return rows
  const index = new Map<string, DirectoryUser | null>()
  for (const user of snapshot.users) {
    const accounts = user.systems.filter(s => s.applicationId === 'projed')
    const addresses = new Set([user.email, ...accounts.map(s => s.projed?.email)].map(v => v?.trim().toLowerCase()))
    for (const email of addresses) if (email) index.set(email, index.has(email) || accounts.length !== 1 ? null : user)
  }
  return rows.map(row => {
    if (row.status !== 'PENDING' || row.principalId || row.googleSubject) return row
    const email = row.contactEmail.trim().toLowerCase()
    const user = index.get(email)
    const system = user?.systems.find(s => s.applicationId === 'projed')
    const account = system?.projed
    if (!user?.principalId || system?.status !== 'ELIGIBLE' || !account?.enabled ||
        !account.loginEligible || account.identityStatus !== 'ACTIVE' || !account.googleSubject ||
        account.principalId !== user.principalId || account.email?.trim().toLowerCase() !== email) return row
    return { ...row, recognizedAccount: { name: account.displayName?.trim() || user.displayName?.trim() || email } }
  })
}
