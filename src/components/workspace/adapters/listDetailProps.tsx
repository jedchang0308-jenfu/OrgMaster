import type { ReactNode } from 'react'
import type { WorkspaceSurfaceVisibility } from '../../../workspace/types'
import type { WorkspaceListDetailSurfaceProps } from '../WorkspaceSurfacePrimitives'
import { WorkbenchDetailFrame } from '../WorkbenchPresentationPrimitives'

export interface SharedSurfaceProps extends Pick<WorkspaceListDetailSurfaceProps,
  'detailVisible' | 'listWidthPx' | 'onDetailWidthTransition' | 'onListWidthChange' | 'onListWidthCommit'
> {
  visibility: WorkspaceSurfaceVisibility
  detail?: ReactNode
}

export interface ListDetailModuleProps extends SharedSurfaceProps {
  children?: ReactNode
  list?: ReactNode
  onListRowNavigate?: (rowId: string, direction: 'up' | 'down') => void | Promise<{ kind: 'allow' | 'keep-open' }>
}

export function sharedSurfaceProps({
  visibility, detail, detailVisible = Boolean(detail), listWidthPx,
  onDetailWidthTransition, onListWidthChange, onListWidthCommit,
}: SharedSurfaceProps) {
  return {
    dataVisibility: visibility,
    detail: detail ?? null,
    detailVisible,
    listWidthPx,
    onDetailWidthTransition,
    onListWidthChange,
    onListWidthCommit,
    emptyDetail: (
      <WorkbenchDetailFrame className="master-data-workspace__empty">
        <div data-workspace-focus-fallback tabIndex={-1} aria-hidden="true" />
      </WorkbenchDetailFrame>
    ),
  }
}

export function listDetailProps(props: ListDetailModuleProps) {
  return {
    ...sharedSurfaceProps(props),
    list: props.list ?? props.children ?? null,
    onListRowNavigate: props.onListRowNavigate,
  }
}
