import { ContextMenu } from './ContextMenu'
import {
  Copy,
  Pencil,
  Plus,
  Trash2,
  UserRoundPlus,
} from 'lucide-react'

interface PositionContextMenuProps {
  x: number
  y: number
  title: string
  onAddChild: () => void
  onAddSibling: () => void
  onDuplicate: () => void
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}

export function PositionContextMenu({
  x,
  y,
  title,
  onAddChild,
  onAddSibling,
  onDuplicate,
  onEdit,
  onDelete,
  onClose,
}: PositionContextMenuProps) {
  return (
    <ContextMenu
      x={x}
      y={y}
      label={`${title}操作選單`}
      className="position-context-menu"
      itemSelector="button"
      onClose={onClose}
    >
      <button type="button" role="menuitem" onClick={onAddChild}>
        <UserRoundPlus size={15} /><span>新增下屬</span><kbd>Tab</kbd>
      </button>
      <button type="button" role="menuitem" onClick={onAddSibling}>
        <Plus size={15} /><span>新增同階</span><kbd>Enter</kbd>
      </button>
      <button type="button" role="menuitem" onClick={onDuplicate}>
        <Copy size={15} /><span>職位複製</span>
      </button>
      <button type="button" role="menuitem" onClick={onEdit}>
        <Pencil size={15} /><span>編輯職位</span><kbd>F2</kbd>
      </button>
      <div className="position-context-menu__separator" role="separator" />
      <button type="button" role="menuitem" className="is-danger" onClick={onDelete}>
        <Trash2 size={15} /><span>刪除職位</span>
      </button>
    </ContextMenu>
  )
}
