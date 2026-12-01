import { useAuthSession } from '../auth/AuthGate'
import { GovernanceAdministrators } from './GovernanceAdministrators'
import './GovernanceCenter.css'

/** Platform appointment has its own entry and never hydrates the organization workspace. */
export function AdministrationPage() {
  const auth = useAuthSession()
  return <main className="governance-center governance-center--workspace" aria-label="平台管理員任免">
    <header className="governance-center__header">
      <h1>平台管理員任免</h1>
      <button type="button" onClick={() => void auth?.logout()}>登出</button>
    </header>
    <div className="governance-main"><GovernanceAdministrators employees={[]} /></div>
  </main>
}
