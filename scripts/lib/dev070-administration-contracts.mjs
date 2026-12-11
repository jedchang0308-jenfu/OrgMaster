import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function productionSchema(value) {
  if (Array.isArray(value)) return value.map(productionSchema)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    key === 'enum' && Array.isArray(item) ? item.filter(id => id !== 'erp-hcm')
      : key === 'maxItems' && item === 6 ? 5 : productionSchema(item)]))
}
// Published v1/v2 schemas keep their original application enum during the additive v4 rollout.
function historicalSchema(value) {
  if (Array.isArray(value)) return value.map(historicalSchema)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (key === 'enum' && Array.isArray(item) && item.includes('projed') && item.includes('grease-trap')) {
      return [key, item.filter(id => id !== 'projed' && id !== 'grease-trap')]
    }
    return [key, key === 'maxItems' && item === 5 ? 3 : historicalSchema(item)]
  }))
}
const columns = (names, nullable = []) => names.split(',').map(name => ({ name, type: name === 'grant_id' || name === 'initialized_by_command_id' ? 'uuid' : /version$|count$/.test(name) && !['contract_version', 'catalog_version'].includes(name) ? 'bigint' : /^(valid_from|valid_until|published_at)$/.test(name) ? 'timestamptz' : name === 'recovery_required' ? 'boolean' : 'text', nullable: nullable.includes(name) }))
export const projections = {
  state: { contractVersion: 'orgmaster.administration-state.v1', function: 'orgmaster_contract.read_administration_state_v1()', columns: columns('contract_version,administration_version,initialized_by_command_id,published_policy_id,published_at,effective_root_count,recovery_required', ['initialized_by_command_id', 'published_policy_id', 'published_at']), readers: ['orgmaster', 'platform', 'orgmaster-owner-verifier'] },
  root: { contractVersion: 'orgmaster.platform-administrator-grants.v1', view: 'orgmaster_contract.v_platform_administrator_grants_v1', columns: columns('contract_version,administration_version,grant_id,principal_id,employee_id,role_code,scope_kind,status,valid_from,valid_until,published_policy_id,published_at', ['valid_until']), readers: ['orgmaster', 'platform'] },
  application: { contractVersion: 'orgmaster.application-administrator-grants.v1', view: 'orgmaster_contract.v_application_administrator_grants_v1', columns: columns('contract_version,administration_version,grant_id,application_id,principal_id,employee_id,role_code,subject_kind,target_principal_id,basis,scope_kind,scope_key,status,valid_from,valid_until,created_by_kind,created_by_id,reason,catalog_version,catalog_content_sha256,stable_role_id,role_definition_hash,published_at', ['scope_key', 'valid_until']), readers: ['orgmaster'] },
  pdm: { contractVersion: 'jenfu.orgmaster.ai-pdm-principal-grants.v5', view: 'orgmaster_contract.v_ai_pdm_principal_effective_grants_v5', columns: columns('contract_version,assignment_version_id,assignment_version,assignment_id,grant_kind,delegation_id,application_id,principal_id,employee_id,subject_kind,target_principal_id,stable_role_id,role_code,catalog_version,scope_kind,scope_key,valid_from,valid_until,published_at,source_assignment_id,source_grant_id,admin_catalog_sha256,role_definition_hash', ['delegation_id', 'target_principal_id', 'scope_key', 'valid_until', 'source_grant_id', 'admin_catalog_sha256', 'role_definition_hash']), readers: ['ai-pdm', 'orgmaster-owner-verifier'] },
  pdmManager: { eligibleFunction: 'orgmaster_contract.ai_pdm_role_policy_manager_eligible_v2(text,text,text,text)', lockFunction: 'orgmaster_contract.lock_ai_pdm_role_policy_authority_v2()', readers: ['ai-pdm'] },
  fms: { contractVersion: 'jenfu.orgmaster.fms-authority.v3', view: 'orgmaster_contract.v_fms_authority_v3', readers: ['financial-management-system', 'orgmaster-owner-verifier'] },
}
export const errors = { AUTH_RECENT_REQUIRED: 401, PLATFORM_ADMIN_REQUIRED: 403, ADMINISTRATION_CONFLICT: 409, ADMINISTRATION_COMMAND_CONFLICT: 409, ADMINISTRATION_ALREADY_INITIALIZED: 409, CATALOG_BINDING_CONFLICT: 409, COMMAND_NOT_COMMITTED: 409, ADMIN_TARGET_INVALID: 422, LAST_PLATFORM_ADMIN: 422, ADMINISTRATION_DEPENDENCY_UNAVAILABLE: 503 }
const normalizeLineEndings = value => value.replace(/\r\n/g, '\n')
export async function generateAdministrationContracts(root, check = false) {
  // JSON schemas are generated from the exact runtime validators, never hand-maintained copies.
  const { z } = await import('zod')
  const runtime = await import('../../src/governance/administration.ts')
  const payloads = {
    'policy.schema.json': historicalSchema(productionSchema(z.toJSONSchema(runtime.administrationPolicySchema))),
    'command.schema.json': historicalSchema(productionSchema(z.toJSONSchema(runtime.administrationCommandV1Schema))),
    'errors.json': errors,
    'projection-signatures.json': projections,
    'conformance-vectors.json': { contractVersion: 'orgmaster.administration-conformance.v1', rootScope: 'platform', rootValidUntil: null, appScope: 'global', subjectKind: 'principal', basis: 'manual', allowedHumanAccountTypes: ['human_personal', 'human_privileged'], minimumAal: 'aal1', aliasSemantics: 'same-principal-only', ordinaryWriterMayChangeAdministration: false },
  }
  const bytes = Object.fromEntries(Object.entries(payloads).map(([name, value]) => [name, `${JSON.stringify(value, null, 2)}\n`]))
  bytes['contract-manifest.json'] = `${JSON.stringify({ contractVersion: 'orgmaster.administration-manifest.v1', owner: 'orgmaster', policyContract: runtime.ADMINISTRATION_POLICY_CONTRACT, commandContract: runtime.ADMINISTRATION_COMMAND_CONTRACT, files: Object.fromEntries(Object.entries(bytes).map(([name, value]) => [name, sha256(value)])), projections, ddl: ['044_dev070_administration_projection_v1.sql', '045_dev070_administration_commands_v1.sql'] }, null, 2)}\n`
  const destination = resolve(root, 'contracts/orgmaster-administration/v1')
  if (!check) await mkdir(destination, { recursive: true })
  for (const [name, value] of Object.entries(bytes)) {
    const path = resolve(destination, name)
    if (check) { if (normalizeLineEndings(await readFile(path, 'utf8')) !== value) throw new Error(`ADMINISTRATION_CONTRACT_DRIFT:${name}`) }
    else await writeFile(path, value)
  }
  const definitionsPath=resolve(root,'contracts/orgmaster-administration/v2/administrative-definitions.json')
  const definitionsBytes=(await readFile(definitionsPath,'utf8')).replace(/\r\n/g,'\n')
  const definitions=JSON.parse(definitionsBytes)
  const v2Projections={...projections,
    pdm:{...projections.pdm,contractVersion:'jenfu.orgmaster.ai-pdm-principal-grants.v6',view:undefined,function:'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(text,text)'},
    fms:{...projections.fms,contractVersion:'jenfu.orgmaster.fms-authority.v4',view:'orgmaster_contract.v_fms_authority_v4'},
    administrativeDefinitions:definitions,
  }
  const v2Payloads={
    'batch-command.schema.json':historicalSchema(productionSchema(z.toJSONSchema(runtime.administrationBatchCommandSchema))),
    'projection-signatures.json':v2Projections,
    'conformance-vectors.json':{contractVersion:'orgmaster.administration-conformance.v2',minimumAal:'aal1',previewRequiresRecentAuthentication:false,commitRequiresRecentAuthentication:true,subjectKind:'principal',batchAtomicity:'single-orgmaster-transaction',businessRoleImplication:false},
  }
  const v2Bytes=Object.fromEntries(Object.entries(v2Payloads).map(([name,value])=>[name,`${JSON.stringify(value,null,2)}\n`]))
  v2Bytes['contract-manifest.json']=`${JSON.stringify({contractVersion:'orgmaster.administration-manifest.v2',owner:'orgmaster',batchCommandContract:runtime.ADMINISTRATION_BATCH_COMMAND_CONTRACT,definitions:{path:'administrative-definitions.json',sha256:sha256(definitionsBytes)},files:Object.fromEntries(Object.entries(v2Bytes).map(([name,value])=>[name,sha256(value)])),projections:v2Projections,ddl:['050_dev070_administrative_definitions_v2.sql']},null,2)}\n`
  const v2Destination=resolve(root,'contracts/orgmaster-administration/v2')
  if(!check)await mkdir(v2Destination,{recursive:true})
  for(const [name,value] of Object.entries(v2Bytes)){
    const path=resolve(v2Destination,name)
    if(check){if(normalizeLineEndings(await readFile(path,'utf8'))!==value)throw new Error(`ADMINISTRATION_V2_CONTRACT_DRIFT:${name}`)}
    else await writeFile(path,value)
  }
  const fmsManifest=JSON.parse(await readFile(resolve(root,'contracts/orgmaster-fms-authority/v2/contract-manifest.json'),'utf8'))
  Object.assign(fmsManifest,{schemaVersion:'orgmaster.fms-authority-manifest.v3',contractVersion:'jenfu.orgmaster.fms-authority.v3',authorityView:'orgmaster_contract.v_fms_authority_v3',candidateView:'orgmaster_contract.v_fms_principal_candidates_v2',admissionView:'orgmaster_contract.v_fms_principal_admissions_v2'})
  fmsManifest.assignmentKeys.push('subjectKind','basis','targetPrincipalId','sourceKind','sourceGrantId','administrativeDefinitionHash')
  fmsManifest.sourceRules.administration='exact Principal administration grant; sourceKind=administrative_grant, sourceAssignmentId=sourceGrantId=grant UUID; workspace/company-jenfu; current protected dynamic definition hash; no Employee fan-out'
  const fmsBytes=`${JSON.stringify(fmsManifest,null,2)}\n`,fmsPath=resolve(root,'contracts/orgmaster-fms-authority/v3/contract-manifest.json')
  if(check){if(normalizeLineEndings(await readFile(fmsPath,'utf8'))!==fmsBytes)throw new Error('FMS_V3_MANIFEST_DRIFT')}
  else {await mkdir(resolve(root,'contracts/orgmaster-fms-authority/v3'),{recursive:true});await writeFile(fmsPath,fmsBytes)}
  const fullDefinitions = normalizeLineEndings(await readFile(resolve(root, 'contracts/orgmaster-administration/v4/administrative-definitions.json'), 'utf8'))
  const currentPayloads = {
    'policy.schema.json': productionSchema(z.toJSONSchema(runtime.administrationPolicySchema)),
    'command.schema.json': productionSchema(z.toJSONSchema(runtime.administrationCommandV1Schema)),
    'batch-command.schema.json': productionSchema(z.toJSONSchema(runtime.administrationBatchCommandSchema)),
  }
  const currentBytes = Object.fromEntries(Object.entries(currentPayloads).map(([name, value]) => [name, JSON.stringify(value, null, 2) + '\n']))
  currentBytes['contract-manifest.json'] = JSON.stringify({
    contractVersion: 'orgmaster.administration-manifest.v4', owner: 'orgmaster',
    definitions: { path: 'administrative-definitions.json', sha256: sha256(fullDefinitions) },
    files: Object.fromEntries(Object.entries(currentBytes).map(([name, value]) => [name, sha256(value)])),
    rights: { applicationSystemAdmin: 'all-own-application-capabilities', platformSuperAdminImpliesOtherAppBusiness: false },
    compatibility: { legacyGrantSourceBindingsPreserved: true, effectiveDefinitions: 'current-full-access', activation: 'consumer-first, then owner forward migration and native lifecycle acknowledgement' },
    projections: { applicationAdministrators: 'orgmaster_contract.v_application_administrator_effective_grants_v2',
      projed: 'orgmaster_contract.v_projed_application_administrators_v1',
      greaseTrap: 'orgmaster_contract.read_grease_trap_grant_v2(text,text)',
      fms: 'orgmaster_contract.read_fms_authority_for_principal_v5(text,text)',
      fmsHandoffMetadata: 'orgmaster_contract.read_fms_handoff_binding_v1(text,bigint)',
      projedOwnerAdmission: 'orgmaster_contract.read_projed_authority_admission_v1(text)',
      pdm: 'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(text,text)' },
    ddl: ['082_dev070_application_admin_full_compatibility.sql', '083_dev070_scoped_administration_admission.sql', '084_dev070_fms_scoped_lifecycle_targets.sql', '085_dev070_platform_scoped_identity_reader_acl.sql', '086_dev070_grease_admin_qualification_writer.sql', '087_dev070_projed_owner_admission.sql'],
  }, null, 2) + '\n'
  const currentDestination = resolve(root, 'contracts/orgmaster-administration/v4')
  if (!check) await mkdir(currentDestination, { recursive: true })
  for (const [name, value] of Object.entries(currentBytes)) {
    const filename = resolve(currentDestination, name)
    if (check) {
      if (normalizeLineEndings(await readFile(filename, 'utf8')) !== value) throw new Error('ADMINISTRATION_V4_CONTRACT_DRIFT:' + name)
    } else await writeFile(filename, value)
  }
  // The additive ERP contract is published separately; v1-v4 remain byte stable.
  const erpDefinitionBytes = normalizeLineEndings(await readFile(resolve(root, 'contracts/orgmaster-administration/v5/erp-administrative-definition.json'), 'utf8'))
  const erpPayloads = {
    'policy.schema.json': z.toJSONSchema(runtime.administrationPolicySchema),
    'command.schema.json': z.toJSONSchema(runtime.administrationCommandV1Schema),
    'batch-command.schema.json': z.toJSONSchema(runtime.administrationBatchCommandSchema),
  }
  const erpBytes = Object.fromEntries(Object.entries(erpPayloads).map(([name, value]) => [name, JSON.stringify(value, null, 2) + '\n']))
  erpBytes['contract-manifest.json'] = JSON.stringify({
    contractVersion: 'orgmaster.administration-manifest.v5', owner: 'orgmaster',
    predecessor: 'orgmaster.administration-manifest.v4',
    additionalDefinition: { path: 'erp-administrative-definition.json', sha256: sha256(erpDefinitionBytes) },
    files: Object.fromEntries(Object.entries(erpBytes).map(([name, value]) => [name, sha256(value)])),
    compatibility: { existingDefinitionsAndContractsPreserved: true, noAutomaticGrants: true },
    projections: { erp: 'orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)',
      portal: 'orgmaster_contract.v_portal_app_visibility_v1' },
    prerequisites: ['erp_hcm_contract.erp_lifecycle_prepare_v1(text,text,text,bigint,bigint)',
      'erp_hcm_contract.erp_lifecycle_publish_v1(text,text,text,bigint,bigint)'],
    ddl: ['094_dev057_erp_expense_authority.sql', '095_dev057_erp_administration_catalog.sql'],
  }, null, 2) + '\n'
  const erpDestination = resolve(root, 'contracts/orgmaster-administration/v5')
  if (!check) await mkdir(erpDestination, { recursive: true })
  for (const [name, value] of Object.entries(erpBytes)) {
    const filename = resolve(erpDestination, name)
    if (check) {
      if (normalizeLineEndings(await readFile(filename, 'utf8')) !== value) throw new Error('ADMINISTRATION_V5_CONTRACT_DRIFT:' + name)
    } else await writeFile(filename, value)
  }
  return { path: destination, manifestSha256: sha256(bytes['contract-manifest.json']),v2ManifestSha256:sha256(v2Bytes['contract-manifest.json']),fmsManifestSha256:sha256(fmsBytes), v4ManifestSha256: sha256(currentBytes['contract-manifest.json']), v5ManifestSha256: sha256(erpBytes['contract-manifest.json']) }
}
