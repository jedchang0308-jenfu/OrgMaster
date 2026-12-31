import { WorkspaceListDetailSurface } from '../WorkspaceSurfacePrimitives'
import { listDetailProps, type ListDetailModuleProps } from './listDetailProps'

interface Props extends ListDetailModuleProps {
  mode: 'list' | 'draft' | 'readable'
}

export function ManagementMethodModuleAdapter(props: Props) {
  const { mode } = props
  return <WorkspaceListDetailSurface
    {...listDetailProps(props)}
    className={`management-method-module-adapter management-method-module-adapter--${mode}`}
    dataMode={mode}
    dataModule="management-methods"
    ariaLabel="管理辦法完整工作台"
    listLabel="管理辦法清單"
    detailLabel="管理辦法明細"
  />
}
