import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { navigateMenu } from './menuKeyboard'

interface ContextMenuProps {
  x: number
  y: number
  label: string
  className: string
  itemSelector: string
  onClose: () => void
  children: ReactNode
}

export function ContextMenu({ x, y, label, className, itemSelector, onClose, children }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const [localPosition, setLocalPosition] = useState({ left: x, top: y })

  useEffect(() => {
    menuRef.current?.querySelector<HTMLButtonElement>(itemSelector)?.focus()
  }, [itemSelector])

  useLayoutEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const rect = layer.getBoundingClientRect()
    setLocalPosition({ left: x - rect.left, top: y - rect.top })
  }, [x, y])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    navigateMenu(event, itemSelector)
  }

  return (
    <div
      ref={layerRef}
      className="context-menu-layer"
      onPointerDown={onClose}
      onContextMenu={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div
        ref={menuRef}
        className={className}
        role="menu"
        aria-label={label}
        style={localPosition}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {children}
      </div>
    </div>
  )
}
