import { agentSettingsUrls } from '../auth/platformLogout'
import { useAuthSession } from '../auth/AuthGate'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  GitFork,
  Search,
} from 'lucide-react'
import { DocumentMenu } from './DocumentMenu'
import type { OrgDocumentKind } from '../documentStorage'
import { groupByDepartmentAndLevel } from '../positionGrouping'
import type { Department, Employee, OrganizationLevel, PositionView } from '../types'
import type { OrgWorkspaceVersionSummary, WorkspaceMode } from '../versionWorkspace'
import { VersionSwitcher } from './VersionSwitcher'
import { AccountMenu } from './AccountMenu'

interface ToolbarProps {
  members: PositionView[]
  employees: Employee[]
  employeeById: ReadonlyMap<string, Employee>
  departments: Department[]
  organizationLevels: OrganizationLevel[]
  searchFocusToken: number
  onSearchSelect: (id: string) => void
  isDirty: boolean
  savedAt: string | null
  persistenceKind: OrgDocumentKind | null
  autoSavePending: boolean
  autoSaveError: boolean
  saveTracking?: string
  onStopTracking?: () => void
  onSave: () => void
  onSaveCopy: () => void
  onBackup: () => void
  workspaceMutationAllowed?: boolean
  versions: OrgWorkspaceVersionSummary[]
  activeVersionId: string | null
  workspaceMode: WorkspaceMode
  onSelectVersion: (versionId: string) => void
  onOpenWorkspace: () => void
  onToggleCurrentMaintenance: () => void
  workspaceBusy?: boolean
  versionMutationAllowed?: boolean
}

function AgentSettings() {
  const auth = useAuthSession()
  const links = auth && !auth.session.developmentProfile && auth.phase !== 'processing' && agentSettingsUrls()
  return links ? <span style={{ display: 'inline-flex', position: 'relative', flex: '0 0 40px', height: 40 }}>
    <iframe src={links.pet} title="AI 代理人狀態" referrerPolicy="origin" width={40} height={40}
      aria-hidden="true" tabIndex={-1} style={{ border: 0, pointerEvents: 'none' }} />
    <a href={links.manage} target="_blank" rel="noopener noreferrer" aria-label="我的 AI 代理人"
      title="我的 AI 代理人（另開分頁）" style={{ position: 'absolute', inset: 0, borderRadius: 8 }} />
  </span> : null
}

export function Toolbar({
  members,
  employees,
  employeeById,
  departments,
  organizationLevels,
  searchFocusToken,
  onSearchSelect,
  isDirty,
  savedAt,
  persistenceKind,
  autoSavePending,
  autoSaveError,
  saveTracking,
  onStopTracking,
  onSave,
  onSaveCopy,
  onBackup,
  workspaceMutationAllowed = true,
  versions,
  activeVersionId,
  workspaceMode,
  workspaceBusy = false,
  onSelectVersion,
  onOpenWorkspace,
  onToggleCurrentMaintenance,
  versionMutationAllowed = true,
}: ToolbarProps) {
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (searchFocusToken > 0) {
      const input = searchRef.current
      if (input && !input.getClientRects().length) input.parentElement?.focus()
      input?.focus()
      setSearchOpen(true)
    }
  }, [searchFocusToken])

  const results = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return []
    const matches: typeof members = []
    for (const member of members) {
      const names = member.activeAssignments.map(a => employeeById.get(a.employeeId)?.name ?? '').join(' ')
      if (`${member.title} ${names}`.toLowerCase().includes(keyword)) matches.push(member)
      if (matches.length === 6) break
    }
    return matches
  }, [employeeById, members, query])
  const resultGroups = useMemo(
    () => groupByDepartmentAndLevel(results, departments, organizationLevels, (position) => position),
    [departments, organizationLevels, results],
  )

  const chooseResult = (id: string) => {
    onSearchSelect(id)
    setQuery('')
    setSearchOpen(false)
    searchRef.current?.blur()
  }

  return (
    <header className="topbar">
      <div className="brand" aria-label="OrgMaster">
        <div className="brand__mark"><GitFork size={18} /></div>
        <div>
          <strong>OrgMaster</strong>
        </div>
      </div>

      <div className="topbar__right">
        <VersionSwitcher
          versions={versions}
          activeVersionId={activeVersionId}
          mode={workspaceMode}
          busy={workspaceBusy}
          onSelect={onSelectVersion}
          onOpenWorkspace={onOpenWorkspace}
          onToggleCurrentMaintenance={onToggleCurrentMaintenance}
          mutationAllowed={versionMutationAllowed}
        />
        <DocumentMenu
          isDirty={isDirty}
          savedAt={savedAt}
          persistenceKind={persistenceKind}
          autoSavePending={autoSavePending}
          autoSaveError={autoSaveError}
          saveTracking={saveTracking}
          onStopTracking={onStopTracking}
          mutationAllowed={workspaceMutationAllowed}
          onSave={onSave}
          onSaveCopy={onSaveCopy}
          onBackup={onBackup}
        />
        <div className="search-box" tabIndex={-1} onFocus={event => {
          // On narrow screens :focus-within reveals the native input.
          if (event.target === event.currentTarget) searchRef.current?.focus()
        }}>
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSearchOpen(true)
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && results[0]) chooseResult(results[0].id)
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setSearchOpen(false)
                searchRef.current?.blur()
              }
            }}
            placeholder="搜尋職位或姓名"
            aria-label="搜尋職位或姓名"
          />
          {searchOpen && query.trim() && (
            <div className="search-results">
              {resultGroups.length > 0 ? resultGroups.map((group) => (
                <div className="search-results__group" key={group.key}>
                  <div className="search-results__group-header">{group.label}</div>
                  {group.items.map((member) => (
                    <button type="button" key={member.id} onMouseDown={event => {
                      // The result is removed on selection. Suppress the native
                      // focus transfer back to the compact search container.
                      event.preventDefault()
                      chooseResult(member.id)
                    }}>
                      <span>{member.title}</span>
                      <small>
                        {member.activeAssignments.length > 0
                          ? member.activeAssignments
                            .map((assignment) => employeeById.get(assignment.employeeId)?.name ?? '')
                            .filter(Boolean)
                            .join('、')
                          : '未指派'}
                      </small>
                    </button>
                  ))}
                </div>
              )) : (
                <div className="search-results__empty">找不到符合的職位或姓名</div>
              )}
            </div>
          )}
        </div>
        <AgentSettings />
        <AccountMenu employees={employees} reloadBlocked={isDirty || autoSavePending || autoSaveError} />
      </div>
    </header>
  )
}
