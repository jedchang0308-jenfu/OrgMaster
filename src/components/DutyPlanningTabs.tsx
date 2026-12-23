import type { WorkspaceModuleContextMap } from '../workspace/types'
import type { ReactNode } from 'react'

export type DutyWorkspaceView = WorkspaceModuleContextMap['duties']['view']

const views: readonly { id: DutyWorkspaceView; label: string }[] = [
  { id: 'map', label: '關係圖' },
  { id: 'audit', label: '責任盤點' },
]

interface Props {
  view: DutyWorkspaceView
  onNavigate: (view: DutyWorkspaceView) => void
  children?: ReactNode
}

export function DutyPlanningTabs({ view, onNavigate, children }: Props) {
  return <>
  <div className="duty-workspace-toolbar">
    <nav className="duty-workspace-tabs" aria-label="職掌檢視">
      {views.map((item) => <button key={item.id} type="button" aria-current={(view === 'configuration' ? 'map' : view) === item.id ? 'page' : undefined} onClick={() => onNavigate(item.id)}>{item.label}</button>)}
    </nav>
    {children}
  </div>
  <p className="duty-workspace-slogan">做好自己的工作，幫助別人把工作做得更好，讓下一次比這一次更好。</p>
  </>
}
