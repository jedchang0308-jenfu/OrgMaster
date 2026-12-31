import { WorkspaceListDetailSurface } from '../WorkspaceSurfacePrimitives'
import { listDetailProps, type ListDetailModuleProps } from './listDetailProps'

interface Props extends ListDetailModuleProps {
  mode: 'configuration' | 'audit'
}

export function DutyModuleAdapter(props: Props) {
  const { mode } = props
  const surface = listDetailProps(props)
  return (
    <WorkspaceListDetailSurface
      {...surface}
      ariaLabel="工作職掌完整工作台"
      className={`duty-module-adapter duty-module-adapter--${mode}${mode === 'configuration' ? ' duty-configuration-workspace' : ''}`}
      dataLayout="adjacent-list-detail"
      dataMode={mode}
      dataModule="duties"
      listClassName={mode === 'configuration' ? 'duty-configuration-workspace__list' : ''}
      detailClassName={mode === 'configuration' ? 'duty-configuration-workspace__detail' : ''}
      listLabel="工作職掌清單"
      detailLabel="工作職掌明細"
      list={<div data-visibility={props.visibility} className={mode === 'configuration' ? 'duty-configuration-workspace__list' : undefined}>{surface.list}</div>}
    />
  )
}
