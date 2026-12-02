import { useAuthSession } from '../auth/AuthGate'
import { GovernanceAdministrationAssignments } from './GovernanceAdministratorAssignments'
import './GovernanceCenter.css'

/** Platform appointment has its own entry and never hydrates the organization workspace. */
export function AdministrationPage() {
  const auth = useAuthSession()
  return <main className="governance-center governance-center--workspace" aria-label="角色指派">
    <header className="governance-center__header">
      <h1>角色指派</h1>
      <button type="button" onClick={() => void auth?.logout()}>登出</button>
    </header>
    <div className="governance-main"><GovernanceAdministrationAssignments /></div>
  </main>
}
