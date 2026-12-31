import type { ReactNode } from 'react'
import { WorkspaceListDetailSurface } from '../WorkspaceSurfacePrimitives'
import { sharedSurfaceProps, type SharedSurfaceProps } from './listDetailProps'

export type MasterDataModuleId = 'employees' | 'positions' | 'departments' | 'levels'

interface Props extends SharedSurfaceProps {
  moduleId: MasterDataModuleId
  list: ReactNode
}

const labels: Record<MasterDataModuleId, string> = {
  employees: '員工',
  positions: '職位',
  departments: '部門',
  levels: '層級',
}

export function MasterDataModuleAdapter(props: Props) {
  const { moduleId, list } = props
  const surface = sharedSurfaceProps(props)
  const className = `master-data-workspace master-data-workspace--${moduleId}${surface.detailVisible ? '' : ' is-detail-less'}`
  return (
    <WorkspaceListDetailSurface
      {...surface}
      ariaLabel={`${labels[moduleId]}完整工作台`}
      className={className}
      dataModule={moduleId}
      listClassName="master-data-workspace__list"
      detailClassName="master-data-workspace__detail"
      listLabel={`${labels[moduleId]}清單`}
      detailLabel={`${labels[moduleId]}明細`}
      list={list}
    />
  )
}
