import type { OrgDocumentFile } from '../documentStorage'
import type { OrgDirectoryState } from '../types'

// Restrict reuse to known, mandatory sections. In particular dutyMap must
// always travel through the reader-specific method-link projection.
export const sections = [
  'employees', 'departments', 'positions', 'roles', 'assignments', 'members',
  'organizationLevels', 'organizationLayout', 'roleCombinationRiskRules',
  'duties', 'dutyPositionRelations', 'processes', 'processNodes', 'processEdges', 'processNodeDutyLinks',
] as const satisfies readonly (keyof OrgDirectoryState)[]

export type SectionTags = Record<typeof sections[number], string>
export const sectionHeader = 'x-orgmaster-sections'

export function validTags(value: unknown): value is SectionTags {
  return !!value && typeof value === 'object' && sections.every(key => {
    const tag = (value as SectionTags)[key]
    return typeof tag === 'string' && /^[a-f0-9]{64}$/.test(tag)
  })
}

export type SectionDocument = Omit<OrgDocumentFile, 'state'> & { state: Partial<OrgDirectoryState> }

export function selectSections(document: OrgDocumentFile, omit: (key: keyof SectionTags) => boolean): SectionDocument {
  const state: Partial<OrgDirectoryState> = { ...document.state }
  for (const key of sections) if (omit(key)) delete state[key]
  return { ...document, state }
}

export function restoreSections(delta: SectionDocument, base: OrgDocumentFile, matches: (key: keyof SectionTags) => boolean) {
  if (!delta?.state || typeof delta.state !== 'object' || Array.isArray(delta.state)) return
  const state = { ...delta.state }
  for (const key of sections) {
    if (Object.prototype.hasOwnProperty.call(state, key)) continue
    if (!matches(key)) return
    Object.assign(state, { [key]: base.state[key] })
  }
  return { ...delta, state } as OrgDocumentFile
}
