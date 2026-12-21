import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthGate } from './auth/AuthGate'
import { OrgMasterPermissionProvider } from './auth/OrgMasterPermissionProvider'
import '@xyflow/react/dist/style.css'
import './index.css'

const root = createRoot(document.getElementById('root')!)
function render(content: ReactNode) {
  root.render(
    <StrictMode>
      <AuthGate><OrgMasterPermissionProvider>{content}</OrgMasterPermissionProvider></AuthGate>
    </StrictMode>,
  )
}
render(<main role="status">載入工作區…</main>)
void import('./App').then(
  ({ default: App }) => render(<App />),
  () => render(<button onClick={() => location.reload()}>重新載入工作區</button>),
)
