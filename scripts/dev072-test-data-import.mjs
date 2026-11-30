import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createViteServer } from 'vite'

export const DEV072_PROFILE_KIND = 'orgmaster-1010-production-derived-test'
export const DEV072_SEED_ACTOR = 'dev072-local-test-seed'
export const DEV072_SEED_OWNER = 'employee-local-active'
export const DEV072_LOCAL_FIXTURE_EMPLOYEES = Object.freeze([
  ['employee-local-active', '1010 本機合成登入身分', 'active'],
  ['employee-local-no-grant', '1010 權限測試身分（無授權）', 'active'],
  ['employee-local-wrong-company', '1010 權限測試身分（不同公司）', 'active'],
  ['employee-local-wrong-scope', '1010 權限測試身分（不同範圍）', 'active'],
  ['employee-local-expired', '1010 權限測試身分（授權已到期）', 'active'],
  ['employee-local-revoked', '1010 權限測試身分（授權已撤銷）', 'active'],
  ['employee-local-disabled', '1010 停用登入測試身分', 'inactive'],
  ['employee-local-catalog-rd', '1010 角色目錄測試身分（研發）', 'active'],
  ['employee-local-catalog-rd-manager', '1010 角色目錄測試身分（研發主管）', 'active'],
  ['employee-local-catalog-qa', '1010 角色目錄測試身分（品質）', 'active'],
  ['employee-local-catalog-manufacturing', '1010 角色目錄測試身分（製造）', 'active'],
  ['employee-local-catalog-production-planning', '1010 角色目錄測試身分（生產計畫）', 'active'],
  ['employee-local-catalog-procurement', '1010 角色目錄測試身分（採購）', 'active'],
  ['employee-local-catalog-external-specialist', '1010 角色目錄測試身分（外部專家）', 'active'],
  ['employee-local-catalog-pdm-admin', '1010 角色目錄測試身分（PDM 管理）', 'active'],
  ['employee-local-catalog-system-admin', '1010 角色目錄測試身分（系統管理）', 'active'],
].map(([id, name, status]) => Object.freeze({
  id, name, status, departmentIds: Object.freeze([]), primaryAssignmentId: null,
  administrativeApproverOverrideEmployeeId: null,
})))
export const DEV072_TEST_LOGIN_EMPLOYEE = DEV072_LOCAL_FIXTURE_EMPLOYEES[0]
export const DEV072_METHOD_SPECS = Object.freeze([
  {
    key: 'source-fake-procurement',
    title: '合成採購管理辦法（來源測試文件）',
    body: [
      '【來源測試文件】來源環境的文件資料明確標記為 fake 產生；此副本僅供 1010 測試，不代表公司核定或有效辦法。',
      '建立一套採購申請與核准的原則，確保需求、授權與紀錄可追溯。',
      '採購需求由提出單位說明，核准後才可執行。',
    ],
  },
  {
    key: 'example-procurement',
    title: '採購與委外作業辦法（示例）',
    body: ['【虛構示例】發包時交代適用圖面、工作範圍、交期與驗收依據，交件時附上核對資料。'],
  },
  {
    key: 'example-quality',
    title: '品質檢驗與放行辦法（示例）',
    body: ['【虛構示例】檢驗須有適用依據與可回查的結果，異常交回相關部門確認處置。'],
  },
  {
    key: 'example-weld-acceptance',
    title: '水槽焊接委外驗收作業說明（示例）',
    body: ['【虛構示例】依本案核定圖面及驗收準則核對焊接部位與水密性，記錄結果並交回生產。'],
  },
  {
    key: 'example-payment-handoff',
    title: '委外對帳與付款交接辦法（示例）',
    body: ['【虛構示例】生產提供對帳及驗收依據，財務據以核實支付資料並回覆付款結果。'],
  },
])

const sha256 = value => createHash('sha256').update(value).digest('hex')
const canonicalPath = value => path.resolve(value).toLowerCase()
const currentManifestName = 'orgmaster-workspace.v1.json'
const methodsName = 'orgmaster-management-methods.v1.json'
const dataManifestName = 'orgmaster-dev072-test-data.json'

export async function loadDomainModules(projectRoot) {
  const vite = await createViteServer({
    configFile: false,
    root: projectRoot,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true },
  })
  try {
    const [documents, dutySeed, dutyMap, workspace, versioning, methods, fileStore, persistence] = await Promise.all([
      vite.ssrLoadModule('/src/documentStorage.ts'),
      vite.ssrLoadModule('/src/dutyMapSeed.ts'),
      vite.ssrLoadModule('/src/dutyMap.ts'),
      vite.ssrLoadModule('/server/orgmasterWorkspaceStore.ts'),
      vite.ssrLoadModule('/src/versionWorkspace.ts'),
      vite.ssrLoadModule('/server/managementMethodStore.ts'),
      vite.ssrLoadModule('/server/orgmasterFileStore.ts'),
      vite.ssrLoadModule('/server/orgmasterPersistenceRepository.ts'),
    ])
    return { vite, modules: { documents, dutySeed, dutyMap, workspace, versioning, methods, fileStore, persistence } }
  } catch (error) {
    await vite.close()
    throw error
  }
}

export function buildDev072ImportPlan(backup, sourceSha256, savedAt, modules) {
  if (!backup || typeof backup !== 'object' || backup.app !== 'OrgMaster' || backup.version !== 7 ||
      backup.kind !== 'backup' || typeof backup.savedAt !== 'string' || !/^[a-f0-9]{64}$/u.test(sourceSha256)) {
    throw new Error('SOURCE_BACKUP_INVALID')
  }
  const parsed = modules.documents.parseOrgDocument({ ...backup, kind: 'document' })
  if (!parsed.ok || parsed.document.kind !== 'document') throw new Error(`SOURCE_ORGANIZATION_INVALID:${parsed.code ?? 'DOCUMENT_KIND'}`)
  const source = parsed.document.state
  const sourceCounts = {
    departments: source.departments.length,
    employees: source.employees.length,
    positions: source.positions.length,
    assignments: source.assignments.length,
    duties: source.duties.length,
  }
  if (sourceCounts.departments !== 6 || sourceCounts.duties !== 0 || source.dutyMap !== undefined ||
      source.dutyPositionRelations.length !== 0) {
    throw new Error('SOURCE_ORGANIZATION_COUNTS_CHANGED')
  }

  const seedSource = addDev072TestLoginEmployee(source)
  const seeded = modules.dutySeed.createDutyMapSeed(seedSource)
  const dutyMap = seeded.dutyMap
  if (!dutyMap || seeded.departments.length !== 6 || dutyMap.groups.length !== 33 ||
      dutyMap.memberships.length !== 116 || seeded.duties.length !== 116 || seeded.dutyPositionRelations.length !== 0 ||
      dutyMap.methodLinks.length !== 0 || seeded.employees.length !== sourceCounts.employees + DEV072_LOCAL_FIXTURE_EMPLOYEES.length ||
      seeded.assignments.length !== sourceCounts.assignments ||
      seeded.assignments.some(item => item.employeeId === DEV072_TEST_LOGIN_EMPLOYEE.id)) {
    throw new Error('DUTY_MAP_SEED_COUNTS_INVALID')
  }
  const checked = modules.dutyMap.validateDutyMap(seeded)
  if (!checked.ok) throw new Error(`DUTY_MAP_SEED_INVALID:${checked.code ?? 'UNKNOWN'}`)
  const document = modules.documents.createOrgDocumentFile(seeded, 'document', savedAt)
  const roundTrip = modules.documents.parseOrgDocument(document)
  if (!roundTrip.ok || roundTrip.document.state.dutyMap?.groups.length !== 33 ||
      roundTrip.document.state.dutyMap?.memberships.length !== 116) {
    throw new Error(`ORG_DOCUMENT_ROUND_TRIP_INVALID:${roundTrip.ok ? 'DUTY_MAP_COUNTS' : roundTrip.code}`)
  }
  return {
    sourceCounts,
    document,
    sourceSha256,
    sourceSavedAt: backup.savedAt,
    versionId: `current-dev072-${sourceSha256.slice(0, 16)}`,
  }
}

export function addDev072TestLoginEmployee(state) {
  const fixtureIds = new Set(DEV072_LOCAL_FIXTURE_EMPLOYEES.map(employee => employee.id))
  if (!state || !Array.isArray(state.employees) || state.employees.some(employee => fixtureIds.has(employee.id))) {
    throw new Error('DEV072_TEST_LOGIN_EMPLOYEE_CONFLICT')
  }
  return {
    ...state,
    employees: [...state.employees, ...DEV072_LOCAL_FIXTURE_EMPLOYEES.map(employee => ({ ...employee, departmentIds: [] }))],
  }
}

function uuidFromKey(key) {
  const hex = sha256(key).slice(0, 32).split('')
  hex[12] = '4'
  hex[16] = (parseInt(hex[16], 16) & 0x3 | 0x8).toString(16)
  const value = hex.join('')
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

function editorBody(paragraphs) {
  return {
    type: 'doc',
    content: paragraphs.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  }
}

function methodCreateInput(spec, body) {
  const creationRequestId = uuidFromKey(`DEV-072:${spec.key}:create`)
  const requirement = spec.body.join('\n')
  return {
    creationRequestId,
    requestedTitle: spec.title,
    goalAndPurpose: `DEV-072 隔離測試示例：${requirement}`,
    confirmedCurrentFacts: '僅供鉦富 OrgMaster 1010 測試環境走讀。',
    confirmedTargetRules: requirement,
    existingContent: { format: 'editor-json-v1', body },
    selectedMedia: [],
  }
}

export async function seedDev072Methods(root, savedAt, modules) {
  const { methods } = modules
  const methodsPath = methods.getManagementMethodPaths(root).current
  let before
  try {
    before = await methods.readManagementMethodStore(root)
  } catch (error) {
    if (error?.code !== 'MANAGEMENT_METHOD_STORE_MISSING') throw error
    before = await methods.ensureManagementMethodStore(root)
  }
  const unknown = before.store.methods.filter(method => !DEV072_METHOD_SPECS.some(spec => method.creationRequestId === uuidFromKey(`DEV-072:${spec.key}:create`)))
  if (unknown.length) throw new Error('TEST_METHOD_STORE_CONTAINS_UNRELATED_DATA')

  const methodIds = {}
  for (const spec of DEV072_METHOD_SPECS) {
    const body = editorBody(spec.body)
    const input = methodCreateInput(spec, body)
    const created = await methods.createManagementMethod(root, input, spec.title, body, {
      provider: 'fake',
      model: spec.key === 'source-fake-procurement' ? 'source-fake-test-document' : 'dev072-fictional-example',
      promptVersion: 'management-method-draft-v1',
      providerRequestId: null,
      durationMs: 0,
      inputTokens: null,
      outputTokens: null,
      generatedAt: savedAt,
    }, DEV072_SEED_ACTOR)
    let method = created.method
    if (method.title !== spec.title || method.ownerEmployeeId !== DEV072_SEED_OWNER) {
      const metadata = await methods.updateMethodMetadata(root, method.id, method.methodRevision,
        uuidFromKey(`DEV-072:${spec.key}:metadata:${method.methodRevision}`), spec.title, DEV072_SEED_OWNER, DEV072_SEED_ACTOR)
      method = metadata.result.method
    }
    if (!method.readableSnapshot || method.readableSnapshot.title !== spec.title ||
        method.readableSnapshot.sourceDraftRevision !== method.workingDraft.revision) {
      const provided = await methods.provideReadable(root, method.id, method.workingDraft.revision,
        method.methodRevision, uuidFromKey(`DEV-072:${spec.key}:readable:${method.methodRevision}:${method.workingDraft.revision}`), DEV072_SEED_ACTOR)
      method = provided.result.method
    }
    if (!method.readableSnapshot || method.ownerEmployeeId !== DEV072_SEED_OWNER) {
      throw new Error('TEST_METHOD_READABLE_SEED_INVALID')
    }
    methodIds[spec.key] = method.id
  }
  const saved = await methods.readManagementMethodStore(root)
  if (saved.store.methods.length !== DEV072_METHOD_SPECS.length ||
      saved.store.methods.some(method => !method.readableSnapshot || method.ownerEmployeeId !== DEV072_SEED_OWNER)) {
    throw new Error('TEST_METHOD_STORE_READBACK_INVALID')
  }
  return { methodIds, count: saved.store.methods.length, path: methodsPath }
}

function departmentId(state, name) {
  const rows = state.departments.filter(item => item.name.trim() === name)
  if (rows.length !== 1) throw new Error('DUTY_MAP_DEPARTMENT_MISSING_OR_AMBIGUOUS')
  return rows[0].id
}

function groupTarget(state, departmentName, title) {
  const id = departmentId(state, departmentName)
  const rows = state.dutyMap.groups.filter(item => item.departmentId === id && item.title === title)
  if (rows.length !== 1) throw new Error('DUTY_MAP_GROUP_MISSING_OR_AMBIGUOUS')
  return { kind: 'group', id: rows[0].id }
}

function dutyTarget(state, departmentName, title) {
  const id = departmentId(state, departmentName)
  const groups = new Set(state.dutyMap.groups.filter(item => item.departmentId === id).map(item => item.id))
  const dutyIds = new Set(state.dutyMap.memberships.filter(item => groups.has(item.groupId)).map(item => item.dutyId))
  const rows = state.duties.filter(item => dutyIds.has(item.id) && item.title === title)
  if (rows.length !== 1) throw new Error('DUTY_MAP_DUTY_MISSING_OR_AMBIGUOUS')
  return { kind: 'duty', id: rows[0].id }
}

export function addDev072MethodLinks(document, methodIds, modules) {
  const state = structuredClone(document.state)
  const id = specKey => methodIds[specKey]
  state.dutyMap.methodLinks = [
    { id: 'dev072-link-procurement-example', target: groupTarget(state, '生產部', '生產採購、委外與供應商管理'), methodId: id('example-procurement') },
    { id: 'dev072-link-quality-example', target: groupTarget(state, '研發部', '品質策劃、檢驗與放行'), methodId: id('example-quality') },
    { id: 'dev072-link-weld-example', target: dutyTarget(state, '研發部', '進料與委外品質驗收'), methodId: id('example-weld-acceptance') },
    { id: 'dev072-link-payment-production', target: dutyTarget(state, '生產部', '採購對帳與付款資料交接'), methodId: id('example-payment-handoff') },
    { id: 'dev072-link-payment-finance', target: dutyTarget(state, '財務部', '付款排程與支付對象核實'), methodId: id('example-payment-handoff') },
  ]
  const checked = modules.dutyMap.validateDutyMap(state)
  if (!checked.ok) throw new Error(`DUTY_MAP_METHOD_LINKS_INVALID:${checked.code ?? 'UNKNOWN'}`)
  return modules.documents.createOrgDocumentFile(state, 'document', document.savedAt)
}

export function assertDev072MethodLinkContract(document, methodStore, modules) {
  const methodIds = Object.fromEntries(DEV072_METHOD_SPECS.map(spec => {
    const requestId = uuidFromKey(`DEV-072:${spec.key}:create`)
    const rows = methodStore.methods.filter(method => method.creationRequestId === requestId)
    if (rows.length !== 1) throw new Error('DEV072_METHOD_LINK_SOURCE_MISSING_OR_AMBIGUOUS')
    return [spec.key, rows[0].id]
  }))
  const expected = addDev072MethodLinks(document, methodIds, modules).state.dutyMap.methodLinks
  const actual = document.state.dutyMap?.methodLinks
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('DEV072_METHOD_LINK_CONTRACT_INVALID')
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'))
}

async function requireTestProfile(profileRoot, worktreeRoot) {
  const realProfile = await realpath(profileRoot)
  const realWorktree = await realpath(worktreeRoot)
  const profileLabel = path.basename(path.dirname(realProfile))
  if (profileLabel !== DEV072_PROFILE_KIND) throw new Error('DEV072_PROFILE_PATH_MISMATCH')
  if (process.env.NODE_ENV !== 'development' || process.env.JENFU_LOCAL_SANDBOX_ENABLED !== '1' ||
      process.env.ORGMASTER_PERSISTENCE_MODE !== 'local-json' ||
      process.env.ORGMASTER_POSTGRES_URL?.trim() ||
      process.env.JENFU_LOCAL_SANDBOX_ORIGIN !== 'http://localhost:1010' ||
      canonicalPath(process.env.JENFU_LOCAL_SANDBOX_ROOT ?? '') !== canonicalPath(realProfile)) {
    throw new Error('DEV072_LOCAL_TEST_ENVIRONMENT_REQUIRED')
  }
  const [marker, suite, profileSource] = await Promise.all([
    readJson(path.join(realProfile, 'control', 'sandbox.json')),
    readJson(path.join(realProfile, 'control', 'suite.json')),
    readJson(path.join(realProfile, 'control', 'orgmaster-test-data-source.json')),
  ])
  const orgmaster = suite.applications?.orgmaster
  const database = typeof process.env.JENFU_LOCAL_SANDBOX_DATABASE_URL === 'string'
    ? new URL(process.env.JENFU_LOCAL_SANDBOX_DATABASE_URL)
    : null
  if (marker.profileVersion !== 'jenfu.local-principal-runtime.v1' || marker.purpose !== 'synthetic-development-only' ||
      marker.sandboxId !== suite.sandboxId || process.env.JENFU_LOCAL_SANDBOX_ID !== suite.sandboxId ||
      !orgmaster || canonicalPath(orgmaster.worktree) !== canonicalPath(realWorktree) ||
      orgmaster.origin !== 'http://localhost:1010' || !database || !['127.0.0.1', 'localhost'].includes(database.hostname) ||
      !database.pathname.slice(1).startsWith('jenfu_local_') || orgmaster.databaseUrl !== process.env.JENFU_LOCAL_SANDBOX_DATABASE_URL ||
      profileSource.format !== 'jenfu.orgmaster-test-data-source.v1' || profileSource.testOnly !== true ||
      profileSource.profileKind !== DEV072_PROFILE_KIND || profileSource.scope !== 'orgmaster-business-data') {
    throw new Error('DEV072_TEST_PROFILE_BINDING_INVALID')
  }
  return { profileRoot: realProfile, worktreeRoot: realWorktree, suite, profileSource }
}

async function assertCleanBusinessDataRoot(root, expectedSourceHash) {
  const data = path.join(root, 'data')
  const manifestFile = path.join(data, dataManifestName)
  let dataManifest = null
  try { dataManifest = await readJson(manifestFile) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const workspace = path.join(data, currentManifestName)
  let workspaceManifest = null
  try { workspaceManifest = await readJson(workspace) } catch (error) { if (error.code !== 'ENOENT') throw error }
  if (dataManifest) {
    if (dataManifest.format !== 'jenfu.orgmaster-dev072-test-data.v1' ||
        dataManifest.sourceSha256 !== expectedSourceHash || dataManifest.profileKind !== DEV072_PROFILE_KIND) {
      throw new Error('DEV072_EXISTING_TEST_DATA_SOURCE_MISMATCH')
    }
    if (workspaceManifest && workspaceManifest.currentVersionId !== dataManifest.currentVersionId) {
      throw new Error('DEV072_EXISTING_WORKSPACE_MISMATCH')
    }
    return { dataManifest, alreadyPrepared: dataManifest.status === 'prepared' && Boolean(workspaceManifest) }
  }
  let versionFiles = []
  try { versionFiles = await readdir(path.join(data, 'orgmaster-versions')) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  const legacyBusinessFiles = [
    'orgmaster-document.v1.json', 'orgmaster-document.v2.json', 'orgmaster-document.v3.json',
    'orgmaster-document.v4.json', 'orgmaster-document.v5.json', 'orgmaster-document.v6.json',
    'orgmaster-document.v7.json', 'orgmaster-duty-plans.v1.json', methodsName,
  ]
  const legacyExists = await Promise.all(legacyBusinessFiles.map(async name => {
    try { return (await stat(path.join(data, name))).isFile() } catch (error) { if (error.code === 'ENOENT') return false; throw error }
  }))
  if (workspaceManifest || versionFiles.length || legacyExists.some(Boolean)) {
    throw new Error('DEV072_TARGET_HAS_UNMARKED_ORGMASTER_BUSINESS_DATA')
  }
  return { dataManifest: null, alreadyComplete: false }
}

export async function provisionDev072TestData({ projectRoot, profileRoot, backupPath, apply = false }) {
  const root = await realpath(projectRoot)
  const backupFile = path.resolve(backupPath)
  const sourceStat = await stat(backupFile)
  if (!sourceStat.isFile() || sourceStat.size > 2 * 1024 * 1024) throw new Error('SOURCE_BACKUP_SIZE_INVALID')
  const sourceBytes = await readFile(backupFile)
  const sourceSha256 = sha256(sourceBytes)
  const backup = JSON.parse(sourceBytes.toString('utf8'))
  const loaded = await loadDomainModules(root)
  try {
    const modules = loaded.modules
    const profile = await requireTestProfile(profileRoot, root)
    if (profile.profileSource.sourceBackupSha256 !== sourceSha256 ||
        profile.profileSource.sourceSavedAt !== backup.savedAt ||
        profile.profileSource.sourceCounts?.departments !== 6 ||
        profile.profileSource.sourceCounts?.employees !== 14 ||
        profile.profileSource.sourceCounts?.positions !== 30 ||
        profile.profileSource.sourceCounts?.assignments !== 42) {
      throw new Error('DEV072_APPROVED_SOURCE_BINDING_MISMATCH')
    }
    const plan = buildDev072ImportPlan(backup, sourceSha256, new Date().toISOString(), modules)
    const state = plan.document.state
    const methodSpecs = DEV072_METHOD_SPECS.map(spec => ({ title: spec.title, key: spec.key }))
    const summary = {
      profileKind: DEV072_PROFILE_KIND,
      sourceCounts: plan.sourceCounts,
      plannedCounts: { departments: state.departments.length, dutyGroups: state.dutyMap.groups.length,
        sourceEmployees: plan.sourceCounts.employees, employees: state.employees.length,
        localPrincipalFixtureEmployees: DEV072_LOCAL_FIXTURE_EMPLOYEES.length, testLoginEmployees: 1,
        detailedDuties: state.duties.length, positionDutyAssignments: state.dutyPositionRelations.length,
        exampleMethods: 4, sourceTestMethods: 1, methodLinks: 5 },
      sourceSha256,
    }
    if (!apply) return { status: 'DRY_RUN', summary }

    const stateCheck = await assertCleanBusinessDataRoot(root, sourceSha256)
    if (stateCheck.alreadyPrepared) {
      const index = await modules.workspace.getWorkspaceIndex(root)
      const readback = await modules.workspace.readCurrentWorkspaceVersion(root)
      const methods = await modules.methods.readManagementMethodStore(root)
      const state = readback.document.state
      if (index.currentVersionId === plan.versionId && state.departments.length === 6 &&
          state.employees.length === 30 && state.positions.length === 30 && state.assignments.length === 42 &&
          state.dutyMap?.groups.length === 33 && state.dutyMap?.memberships.length === 116 &&
          state.dutyMap?.methodLinks.length === 5 && state.dutyPositionRelations.length === 0 &&
          methods.store.methods.length === DEV072_METHOD_SPECS.length &&
          methods.store.methods.every(method => method.readableSnapshot && method.ownerEmployeeId === DEV072_SEED_OWNER)) {
        assertDev072MethodLinkContract(readback.document, methods.store, modules)
        return { status: 'ALREADY_PREPARED_FOR_API_IMPORT', summary }
      }
      // A matching source marker is a task-owned staging package; refresh it
      // from the same approved source when this importer contract evolves.
    }
    const dataDirectory = path.join(root, 'data')
    await mkdir(dataDirectory, { recursive: true })
    const markerPath = path.join(dataDirectory, dataManifestName)
    await modules.fileStore.writeVerifiedAtomicFile(markerPath, `${JSON.stringify({
      format: 'jenfu.orgmaster-dev072-test-data.v1',
      status: 'preparing',
      profileKind: DEV072_PROFILE_KIND,
      sourceType: 'production-derived-orgmaster-test-snapshot',
      sourceSha256,
      sourceSavedAt: backup.savedAt,
      currentVersionId: plan.versionId,
      counts: summary.plannedCounts,
      localIdentityFixtureRetained: true,
      dutyPositionAssignments: 0,
      createdAt: new Date().toISOString(),
    }, null, 2)}\n`)

    const seededMethods = await seedDev072Methods(root, plan.document.savedAt, modules)
    const document = addDev072MethodLinks(plan.document, seededMethods.methodIds, modules)
    const parsed = modules.documents.parseOrgDocument(document)
    if (!parsed.ok || parsed.document.state.dutyMap?.methodLinks.length !== 5 ||
        parsed.document.state.dutyPositionRelations.length !== 0) throw new Error('DEV072_FINAL_DOCUMENT_INVALID')

    const workspaceManifest = modules.versioning.createWorkspaceManifest(plan.versionId, document.savedAt)
    const versionFile = modules.workspace.getWorkspaceVersionPath(root, plan.versionId)
    const workspaceFile = modules.workspace.getWorkspacePaths(root).manifest
    await mkdir(path.dirname(versionFile), { recursive: true })
    const versionPayload = JSON.stringify(document, null, 2) + '\n'
    const manifestPayload = JSON.stringify(workspaceManifest, null, 2) + '\n'
    await modules.persistence.writePersistenceArtifacts([
      { artifactKey: `orgmaster-versions/${plan.versionId}.json`, artifactKind: 'workspace-version', localPath: versionFile,
        payload: document, raw: versionPayload, expectedRevision: null },
      { artifactKey: currentManifestName, artifactKind: 'workspace-manifest', localPath: workspaceFile,
        payload: workspaceManifest, raw: manifestPayload, expectedRevision: null },
    ], { updatedBy: DEV072_SEED_ACTOR, reasonCode: 'dev072_local_test_data_import' })

    const index = await modules.workspace.getWorkspaceIndex(root)
    const readback = await modules.workspace.readCurrentWorkspaceVersion(root)
    const methodReadback = await modules.methods.readManagementMethodStore(root)
    const readbackState = readback.document.state
    if (index.currentVersionId !== plan.versionId || readbackState.departments.length !== 6 ||
        readbackState.employees.length !== 30 || readbackState.positions.length !== 30 ||
        readbackState.assignments.length !== 42 || readbackState.dutyMap?.groups.length !== 33 ||
        readbackState.dutyMap?.memberships.length !== 116 || readbackState.dutyMap?.methodLinks.length !== 5 ||
        readbackState.dutyPositionRelations.length !== 0) throw new Error('DEV072_WORKSPACE_READBACK_INVALID')
    assertDev072MethodLinkContract(readback.document, methodReadback.store, modules)

    await modules.fileStore.writeVerifiedAtomicFile(markerPath, `${JSON.stringify({
      format: 'jenfu.orgmaster-dev072-test-data.v1',
      status: 'prepared',
      profileKind: DEV072_PROFILE_KIND,
      sourceType: 'production-derived-orgmaster-test-snapshot',
      sourceSha256,
      sourceSavedAt: backup.savedAt,
      currentVersionId: plan.versionId,
      counts: summary.plannedCounts,
      localIdentityFixtureRetained: true,
      dutyPositionAssignments: 0,
      createdAt: new Date().toISOString(),
    }, null, 2)}\n`)
    return { status: 'PREPARED_FOR_API_IMPORT', summary }
  } finally {
    await loaded.vite.close()
  }
}

function argumentsFrom(argv) {
  const options = { apply: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--apply') options.apply = true
    else if (value === '--backup') options.backupPath = argv[++index]
    else if (value === '--profile-root') options.profileRoot = argv[++index]
    else throw new Error('USAGE: --backup <absolute V7 export> --profile-root <dedicated profile> [--apply]')
  }
  if (!path.isAbsolute(options.backupPath ?? '') || !path.isAbsolute(options.profileRoot ?? '')) {
    throw new Error('USAGE: --backup <absolute V7 export> --profile-root <dedicated profile> [--apply]')
  }
  return options
}

async function runCli() {
  const options = argumentsFrom(process.argv.slice(2))
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const result = await provisionDev072TestData({ projectRoot, ...options })
  console.log(JSON.stringify(result, null, 2))
}

if (process.argv[1] && canonicalPath(process.argv[1]) === canonicalPath(fileURLToPath(import.meta.url))) {
  runCli().catch(error => {
    console.error(JSON.stringify({ status: 'FAILED', code: error?.message?.split(':')[0] ?? 'DEV072_IMPORT_FAILED' }))
    process.exitCode = 1
  })
}
