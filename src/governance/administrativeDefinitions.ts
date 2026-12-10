import source from '../../contracts/orgmaster-administration/v2/administrative-definitions.json' with { type: 'json' }
import erpSource from '../../contracts/orgmaster-administration/staging/erp-administrative-definition.json' with { type: 'json' }
import { ADMINISTRATIVE_APPLICATION_IDS } from './administrationContract.ts'
import fullAccessSource from '../../contracts/orgmaster-administration/v4/administrative-definitions.json' with { type: 'json' }
import type { AdministrativeApplicationId, AdministrativeCatalogBindingV1, AdministrativeGrantV1 } from './types'

type Definition = Readonly<{
  applicationId: AdministrativeApplicationId
  definitionVersion: string
  definitionSha256: string
  profileId: string
}>

function definition(value: unknown): Definition {
  if (!value || typeof value !== 'object') throw new Error('ADMINISTRATIVE_DEFINITION_INVALID')
  const row = value as Record<string, unknown>
  if (!(ADMINISTRATIVE_APPLICATION_IDS as readonly string[]).includes(String(row.applicationId))
    || typeof row.definitionVersion !== 'string' || !row.definitionVersion
    || typeof row.definitionSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(row.definitionSha256)
    || typeof row.profileId !== 'string' || !row.profileId) throw new Error('ADMINISTRATIVE_DEFINITION_INVALID')
  return Object.freeze(row as Definition)
}

export const administrativeDefinitions = Object.freeze(
  Object.fromEntries(source.definitions.map(value => {
    const parsed = definition(value)
    return [parsed.applicationId, parsed]
  })),
) as Readonly<Record<AdministrativeApplicationId, Definition>>

function bindingFor(current: Definition): AdministrativeCatalogBindingV1 {
  return Object.freeze({
    catalogVersion: current.definitionVersion,
    contentSha256: current.definitionSha256,
    stableRoleId: current.profileId,
    roleDefinitionHash: current.definitionSha256,
  })
}

export function administrativeDefinitionBinding(applicationId: AdministrativeApplicationId) {
  return fullAccessDefinitionBindings[applicationId]
}

export const fullAccessDefinitionBindings = Object.freeze(Object.fromEntries(
  [...fullAccessSource.definitions, { applicationId: erpSource.definition.applicationId,
    definitionVersion: erpSource.definition.catalogVersion, definitionSha256: erpSource.definitionSha256,
    profileId: erpSource.definition.stableRoleId }].map(value => {
    const current = definition(value)
    return [current.applicationId, bindingFor(current)]
  }),
)) as Readonly<Record<AdministrativeApplicationId, AdministrativeCatalogBindingV1>>

export function matchesFullAccessDefinition(applicationId: AdministrativeApplicationId, binding: AdministrativeCatalogBindingV1 | null) {
  const legacy = administrativeDefinitions[applicationId]
  const accepted = [fullAccessDefinitionBindings[applicationId], ...(legacy ? [bindingFor(legacy)] : [])]
  return accepted.some(expected => binding?.catalogVersion === expected.catalogVersion && binding.contentSha256 === expected.contentSha256
    && binding.stableRoleId === expected.stableRoleId && binding.roleDefinitionHash === expected.roleDefinitionHash)
}

export function isEffectiveFullAccessGrant(grant: AdministrativeGrantV1, applicationId: AdministrativeApplicationId,
  principalId: string, employeeId: string | null, at: string) {
  const time = Date.parse(at)
  return grant.roleCode === 'application_system_admin' && grant.applicationId === applicationId
    && grant.principalId === principalId && grant.employeeId === employeeId && grant.subjectKind === 'principal'
    && grant.basis === 'manual' && grant.scope.kind === 'global' && grant.status === 'active'
    && Date.parse(grant.validFrom) <= time && (grant.validTo === null || time < Date.parse(grant.validTo))
    && matchesFullAccessDefinition(applicationId, grant.catalogBinding)
}

export const administrativeDefinitionBindings = fullAccessDefinitionBindings
