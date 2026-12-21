import { buildDutyAuditIndex, type AuditInput } from '../dutyPlanningPresentation'

self.onmessage = ({ data }: MessageEvent<AuditInput>) => self.postMessage(buildDutyAuditIndex(data))
