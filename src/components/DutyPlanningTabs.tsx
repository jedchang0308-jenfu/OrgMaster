import type { WorkspaceModuleContextMap } from '../workspace/types'
import { useRef, useState, type ReactNode } from 'react'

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
    <DutySlogan />
  </>
}

function DutySlogan() {
  const [collapsed, setCollapsed] = useState(false)
  const [position, setPosition] = useState<{ left: number; bottom: number } | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  return <aside className="duty-slogan-float" aria-label="工作職掌標語" style={{
    left: position ? 'clamp(4px, ' + position.left + 'px, 100% - 4px - var(--slogan-width))' : 'calc((100% - var(--slogan-width)) / 2)',
    bottom: position ? 'clamp(4px, ' + position.bottom + 'px, 100% - 44px - var(--slogan-height))' : 62,
  }} data-collapsed={collapsed}>
    {!collapsed && <p className="duty-workspace-slogan"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        const panel = event.currentTarget.parentElement!
        drag.current = { x: event.clientX - panel.offsetLeft, y: event.clientY - panel.offsetTop }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        const panel = event.currentTarget.parentElement!
        const parent = panel.offsetParent!
        setPosition({
          left: Math.max(4, Math.min(parent.clientWidth - panel.offsetWidth - 4, event.clientX - drag.current.x)),
          bottom: Math.max(4, Math.min(parent.clientHeight - panel.offsetHeight - 44, parent.clientHeight - panel.offsetHeight - event.clientY + drag.current.y)),
        })
      }}
      onLostPointerCapture={() => { drag.current = null }}
    ><span>做好自己的工作，</span><span>幫助別人把工作做得更好，</span><span>讓下一次比這一次更好。</span></p>}
    <button type="button" aria-expanded={!collapsed} aria-label={collapsed ? '展開標語' : '收合標語'}
      onClick={() => setCollapsed(!collapsed)}>{collapsed ? '互助成長' : '−'}</button>
  </aside>
}
