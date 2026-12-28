import { watchWrites, writesBlocked } from '../continuity'
import { InlineSpinner } from './InlineSpinner'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Archive, Copy, Save } from 'lucide-react'
import type { OrgDocumentKind } from '../documentStorage'

interface DocumentMenuProps {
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
  mutationAllowed?: boolean
}

function formatSavedAt(savedAt: string | null) {
  if (!savedAt) return '尚無儲存紀錄'
  const date = new Date(savedAt)
  if (Number.isNaN(date.getTime())) return '已有本機儲存版本'
  return `最後儲存 ${date.toLocaleString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`
}

export function DocumentMenu({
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
  mutationAllowed = true,
}: DocumentMenuProps) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOnOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', closeOnOutside)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutside)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const run = (action: () => void) => {
    action()
    setOpen(false)
  }
  const paused = useSyncExternalStore(watchWrites, writesBlocked, writesBlocked)
  const saveStatus = saveTracking ? '儲存結果待確認' : paused ? '暫停儲存' : autoSaveError ? '儲存失敗・重試'
    : autoSavePending ? '儲存中…' : isDirty ? '尚未儲存'
    : savedAt ? persistenceKind === 'draft' ? '已存至草稿' : '已存至現行版' : ''

  return (
    <div ref={menuRef} className="document-menu">
      <button
        type="button"
        className={isDirty ? 'icon-button document-menu__trigger is-dirty' : 'icon-button document-menu__trigger'}
        aria-label={mutationAllowed ? '儲存與備份' : '備份下載'}
        aria-expanded={open}
        aria-haspopup="menu"
        title={saveStatus || (mutationAllowed ? '儲存與備份' : '備份下載')}
        onClick={() => setOpen((current) => !current)}
      >
        <Save size={17} />
        {mutationAllowed && <span className="document-menu__destination" role="status">{autoSavePending && !autoSaveError && <InlineSpinner />}{saveStatus}</span>}
      </button>

      {open && (
        <div className="document-menu__panel position-context-menu" role="menu" aria-label="文件操作">
          <div className={isDirty ? 'document-menu__status is-dirty' : 'document-menu__status'} role="status">
            <strong>
              {saveTracking || (autoSaveError
                ? '儲存失敗'
                : autoSavePending
                  ? <><InlineSpinner />自動保存中…</>
                  : isDirty
                    ? '有未儲存變更'
                    : persistenceKind === 'draft'
                      ? '已存至草稿'
                      : '已存至現行版')}
            </strong>
            <span>{formatSavedAt(savedAt)}</span>
          </div>
          <div className="position-context-menu__separator" role="separator" />
          {mutationAllowed && <>
            <button type="button" role="menuitem" disabled={paused} onClick={() => run(onSave)}>
              <Save size={15} /><span>{saveTracking ? '查詢儲存結果' : autoSaveError ? '重試儲存' : '儲存'}</span><kbd>Ctrl+S</kbd>
            </button>
            {saveTracking && !isDirty && onStopTracking && <button type="button" role="menuitem" disabled={paused} onClick={() => run(onStopTracking)}>
              <span>停止追蹤這筆儲存</span>
            </button>}
            <button type="button" role="menuitem" disabled={paused} onClick={() => run(onSaveCopy)}>
              <Copy size={15} /><span>存副本</span>
            </button>
          </>}
          <button type="button" role="menuitem" onClick={() => run(onBackup)}>
            <Archive size={15} /><span>備份下載</span>
          </button>
        </div>
      )}
    </div>
  )
}
