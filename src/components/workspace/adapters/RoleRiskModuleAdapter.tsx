import { WorkspaceListDetailSurface } from '../WorkspaceSurfacePrimitives'
import { listDetailProps, type ListDetailModuleProps } from './listDetailProps'

export function RoleRiskModuleAdapter(props: ListDetailModuleProps) {
  return <WorkspaceListDetailSurface
    {...listDetailProps(props)}
    className="role-risk-module-adapter"
    dataModule="role-risks"
    ariaLabel="兼任風險完整工作台"
    listLabel="兼任風險清單"
    detailLabel="兼任風險明細"
  />
}
