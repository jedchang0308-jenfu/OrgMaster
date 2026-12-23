import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthGate } from './auth/AuthGate'
import { OrgMasterPermissionProvider } from './auth/OrgMasterPermissionProvider'
import { InlineSpinner } from './components/InlineSpinner'
import './index.css'

// Fetch the editor in parallel with authentication. Its components only
// mount once both the session and permission provider allow the route.
const editor = Promise.all([import('./App'), import('@xyflow/react')])
const firstCatalog = location.origin === 'https://orgmaster-stg-1055054506544.asia-east1.run.app' && location.search === '?staging-first=fms'
const Application = firstCatalog ? lazy(() => import('./StagingFinancialCatalog')) : lazy(async () => {
  const [{ AppEntry }, { ReactFlowProvider }] = await editor
  return { default: () => <ReactFlowProvider><AppEntry /></ReactFlowProvider> }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate>
      <OrgMasterPermissionProvider>
        <Suspense fallback={<InlineSpinner />}><Application /></Suspense>
      </OrgMasterPermissionProvider>
    </AuthGate>
  </StrictMode>,
)
