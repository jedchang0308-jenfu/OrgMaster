import { WorkspaceListDetailSurface } from '../WorkspaceSurfacePrimitives'
import { listDetailProps, type ListDetailModuleProps } from './listDetailProps'

export function ProcessModuleAdapter(props: ListDetailModuleProps) {
  return <WorkspaceListDetailSurface
    {...listDetailProps(props)}
    className="process-module-adapter"
    dataModule="processes"
    ariaLabel="流程規劃完整工作台"
    listLabel="流程清單"
    detailLabel="流程明細"
  />
}
