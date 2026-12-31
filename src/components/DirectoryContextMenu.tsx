import type { ReactNode } from 'react'
import { ContextMenu } from './ContextMenu'

export interface DirectoryContextMenuItem {
  id: string
  label: string
  icon: ReactNode
  onSelect: () => void
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  separatorBefore?: boolean
}

interface DirectoryContextMenuProps {
  x: number
  y: number
  label: string
  items: DirectoryContextMenuItem[]
  onClose: () => void
}

export function DirectoryContextMenu({ x, y, label, items, onClose }: DirectoryContextMenuProps) {
  return (
    <ContextMenu
      x={x}
      y={y}
      label={label}
      className="position-context-menu directory-context-menu"
      itemSelector="button:not(:disabled)"
      onClose={onClose}
    >
      {items.map((item) => (
        <div key={item.id}>
          {item.separatorBefore && <div className="position-context-menu__separator" role="separator" />}
          <button
            type="button"
            role="menuitem"
            className={item.danger ? 'is-danger' : ''}
            disabled={item.disabled}
            onClick={item.onSelect}
            aria-label={item.label}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        </div>
      ))}
    </ContextMenu>
  )
}
