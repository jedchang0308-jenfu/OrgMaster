import { mapFilter } from './lib/dev071-map-filter.mjs'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { createOrgmasterServer } from '../dist-server/server.mjs'

// RD browser self-check. All identities, documents and provider replies are synthetic.
process.env.NODE_ENV = 'test'
process.env.ORGMASTER_PERSISTENCE_MODE = 'local-json'
process.env.ORGMASTER_JENFU_SSO_HANDOFF_MODE = 'off'
const project = process.cwd()
const tempBase = resolve(project, '.codex-tmp')
const evidence = resolve(project, 'output/dev071/browser')
await mkdir(tempBase, { recursive: true })
await mkdir(evidence, { recursive: true })
const root = await mkdtemp(join(tempBase, 'dev071-browser-'))
assert(root.startsWith(tempBase + sep))
const servers = []
const checks = []
const apiResponses = []
let browser
let page

async function listen(server) {
  servers.push(server)
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  return 'http://127.0.0.1:' + server.address().port
}
async function check(name, run) {
  await run()
  checks.push({ name, result: 'PASS' })
}
async function expectCount(locator, expected) {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    if (await locator.count() === expected) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(await locator.count(), expected)
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]))
}
const hash = value => createHash('sha256').update(value).digest('hex')
const now = new Date().toISOString()
const state = {
  employees: [], departments: [], roles: [], positions: [], assignments: [], members: [],
  roleCombinationRiskRules: [], organizationLevels: [{ id: 'fixture-level-company', name: '公司', order: 0 }],
  organizationLayout: { mode: 'tree', showLevelGuides: true, positionYOverrides: {} },
  duties: [], dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
}
const methodTitles = ['採購與委外作業辦法（示例）', '品質檢驗與放行辦法（示例）', '水槽焊接委外驗收作業說明（示例）', '委外對帳與付款交接辦法（示例）']
const methodRequirements = [
  '發包時交代適用圖面、工作範圍、交期與驗收依據，交件時附上核對資料。',
  '檢驗須有適用依據與可回查的結果，異常交回相關部門確認處置。',
  '依本案核定圖面及驗收準則核對焊接部位與水密性，記錄結果並交回生產。',
  '生產提供對帳及驗收依據，財務據以核實支付資料並回覆付款結果。',
]
function fixtureMethod(title, number) {
  const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: title + '。隔離走讀用虛構辦法：' + methodRequirements[number - 1] }] }] }
  const bodyHash = hash(JSON.stringify(stable(body)))
  const draftRevision = 'fixture-draft-' + number
  return {
    id: 'fixture-method-' + number, code: 'MP-' + String(number).padStart(4, '0'),
    creationRequestId: randomUUID(), creationInputHash: hash(title), title,
    ownerEmployeeId: '00000000-0000-7000-8000-000000000071', methodRevision: randomUUID(),
    workingDraft: { bodyFormat: 'editor-json-v1', body, bodyHash, revision: draftRevision, mediaIds: [], updatedByPrincipalId: 'dev-principal-local-admin', updatedAt: now },
    readableSnapshot: { title, ownerEmployeeId: '00000000-0000-7000-8000-000000000071', bodyFormat: 'editor-json-v1', body, bodyHash, sourceDraftRevision: draftRevision, mediaIds: [], providedByPrincipalId: 'dev-principal-local-admin', providedAt: now },
    generationMeta: { provider: 'fake', model: 'dev071-synthetic-model', promptVersion: 'management-method-draft-v1', providerRequestId: null, durationMs: 0, inputTokens: null, outputTokens: null, generatedAt: now },
    createdByPrincipalId: 'dev-principal-local-admin', createdAt: now, updatedByPrincipalId: 'dev-principal-local-admin', updatedAt: now,
  }
}

try {
  await cp(join(project, 'dist'), join(root, 'dist'), { recursive: true })
  await mkdir(join(root, 'data'), { recursive: true })
  await writeFile(join(root, 'data/orgmaster-document.v7.json'), JSON.stringify({ app: 'OrgMaster', version: 8, kind: 'document', savedAt: now, state }))
  const server = createOrgmasterServer({
    root, devIdentityEnabled: true,
    authRuntime: { configResult: { configured: false, missing: ['ORGMASTER_POSTGRES_URL'], reason: 'DEV-071 isolated browser fixture' } },
  })
  const base = await listen(server)
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', async response => {
    if (!response.url().startsWith(base + '/api/')) return
    const payload = await response.json().catch(() => ({}))
    apiResponses.push({ path: response.url().slice(base.length), method: response.request().method(), status: response.status(), error: payload.error, revision: payload.revision ?? payload.version?.revision })
  })
  const requests = []
  page.on('request', request => { if (request.url().startsWith(base + '/api/')) requests.push({ method: request.method(), url: request.url().slice(base.length) }) })
  // Prepare the ordinary workspace prerequisite before the first React mount.
  const login = await context.request.post(base + '/api/auth/development/session', { headers: { Origin: base }, data: { profileId: 'administrator' } })
  assert.equal(login.status(), 200, await login.text())
  const readyWorkspace = await context.request.get(base + '/api/orgmaster/workspace')
  assert.equal(readyWorkspace.status(), 200, await readyWorkspace.text())
  const mapUrl = base + '/?panels=duties&focus=duties&details=none&dutyView=map'
  await page.goto(base, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '工作職掌', exact: true }).click()
  await page.getByRole('button', { name: '關係圖', exact: true }).click()
  const closeOrganization = page.getByRole('button', { name: '關閉組織架構圖', exact: true })
  if (await closeOrganization.count()) await closeOrganization.click()
  const graph = page.locator('.duty-mind-map')
  const expandGroup = async title => {
    const toggle = graph.locator('.duty-mind-map__node--group').filter({ hasText: title }).locator('.duty-mind-map__fold')
    if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  }
  const beforeWorkspace = await page.evaluate(async () => (await fetch('/api/orgmaster/workspace')).json())
  const currentId = beforeWorkspace.currentVersionId
  const currentPath = join(root, 'data/orgmaster-versions', currentId + '.json')
  const currentBytes = await readFile(currentPath)
  const beforeCurrent = JSON.parse(currentBytes.toString('utf8'))
  await page.getByRole('button', { name: '建立職掌規劃草稿', exact: true }).click()
  await graph.locator('.duty-mind-map__company').waitFor()
  const index = await page.evaluate(async () => (await fetch('/api/orgmaster/workspace')).json())
  const draft = index.versions.find(version => version.kind === 'draft')
  assert(draft)
  const projection = await page.evaluate(async id => (await fetch('/api/orgmaster/duty-map?versionId=' + id)).json(), draft.id)
  await check('A01-A02 baseline and normal draft creation', async () => {
    assert.equal(projection.departments.length, 6)
    assert.equal(projection.map.groups.length, 33)
    assert.equal(projection.duties.length, 116)
    await expectCount(graph.locator('.duty-mind-map__node--department'), 6)
    await expectCount(graph.locator('.duty-mind-map__node--group'), 33)
    const document = JSON.parse(await readFile(join(root, 'data/orgmaster-versions', draft.id + '.json'), 'utf8'))
    assert.equal(document.state.positions.length, 0)
    assert.equal(document.state.assignments.length, 0)
    assert.equal(document.state.dutyPositionRelations.length, 0)
    assert.deepEqual(await readFile(currentPath), currentBytes)
    await mapFilter(graph, '職掌顯示層級', 'details')
    await expectCount(graph.locator('.duty-mind-map__node--duty'), 116)
    const titles = await graph.locator('.duty-mind-map__node--duty .duty-mind-map__node-title').allTextContents()
    assert.equal(new Set(titles).size, 116)
    await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
  })
  await page.screenshot({ path: join(evidence, 'map-overview-1440.png'), fullPage: true })
  await check('A11 chapter and department intersection', async () => {
    if (!await graph.getByRole('navigation', { name: '四部十二章篩選', exact: true }).isVisible()) await graph.locator('.duty-mind-map__chapter-toggle').click()
    await graph.getByRole('button', { name: '供應商、採購與付款管理', exact: true }).click()
    await expectCount(graph.locator('.duty-mind-map__node--department'), 4)
    await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
    await expectCount(graph.locator('.duty-mind-map__node--department'), 6)
    await graph.locator('.duty-mind-map__chapter-toggle').click()
  })
  await check('A21-A23 colored flywheels and opposite handoffs', async () => {
    for (const [id, count] of [['flywheel-customer', 4], ['flywheel-knowledge', 2], ['flywheel-cost', 3]]) {
      await mapFilter(graph, '篩選成長飛輪', id)
      await expectCount(graph.locator('.duty-mind-map__delivery'), count)
    }
    await mapFilter(graph, '篩選成長飛輪', 'flywheel-administration')
    await expectCount(graph.locator('.duty-mind-map__cycle'), 1)
    await mapFilter(graph, '篩選成長飛輪', 'flywheel-general-management')
    await expectCount(graph.locator('.duty-mind-map__cycle'), 1)
    await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
  })
  const finance = projection.departments.find(value => value.name === '財務部').id
  await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
  const draftPath = join(root, 'data/orgmaster-versions', draft.id + '.json')
  const draftDocument = JSON.parse(await readFile(draftPath, 'utf8'))
  // Exercise the shared reader and reverse drawer on a populated synthetic current version.
  const document = { ...beforeCurrent, state: structuredClone(draftDocument.state) }
  const quality = document.state.dutyMap.groups.find(value => value.title === '品質策劃、檢驗與放行')
  const purchase = document.state.dutyMap.groups.find(value => value.title === '生產採購、委外與供應商管理')
  const duty = title => document.state.duties.find(value => value.title === title)
  document.state.dutyMap.methodLinks = [
    { id: 'fixture-link-1', target: { kind: 'group', id: purchase.id }, methodId: 'fixture-method-1' },
    { id: 'fixture-link-2', target: { kind: 'group', id: quality.id }, methodId: 'fixture-method-2' },
    { id: 'fixture-link-3', target: { kind: 'duty', id: duty('進料與委外品質驗收').id }, methodId: 'fixture-method-3' },
    { id: 'fixture-link-4', target: { kind: 'duty', id: duty('採購對帳與付款資料交接').id }, methodId: 'fixture-method-4' },
    { id: 'fixture-link-5', target: { kind: 'duty', id: duty('付款排程與支付對象核實').id }, methodId: 'fixture-method-4' },
  ]
  await writeFile(currentPath, JSON.stringify(document))
  await writeFile(join(root, 'data/orgmaster-management-methods.v1.json'), JSON.stringify({
    app: 'OrgMasterManagementMethods', schemaVersion: 1, nextMethodNumber: 5,
    methods: methodTitles.map((title, index) => {
      const method = fixtureMethod(title, index + 1)
      if (index === 2) {
        const privateBody = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '尚未提供公司閱讀的草稿修改' }] }] }
        method.workingDraft = { ...method.workingDraft, body: privateBody, bodyHash: hash(JSON.stringify(stable(privateBody))), revision: 'unpublished-new-draft' }
      }
      return method
    }), mediaAssets: [], commandReceipts: [],
  }))
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByLabel('切換組織版本', { exact: true }).selectOption(currentId)
  await page.getByRole('button', { name: '修改現行版：現行版', exact: true }).waitFor()
  await expectCount(graph.locator('.duty-mind-map__node--group'), 33)
  await check('Inline chapters and readable methods follow the title without topic overlap', async () => {
    await mapFilter(graph, '職掌顯示層級', 'details')
    await graph.getByRole('button', { name: '全圖', exact: true }).click()
    await page.waitForTimeout(260)
    await expectCount(graph.locator('.duty-mind-map__node'), 155)
    await expectCount(graph.locator('.duty-mind-map__method'), 5)
    const rows = await graph.locator('.duty-mind-map__node').evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect(), title = element.querySelector('.duty-mind-map__node-title').getBoundingClientRect()
      const tags = element.querySelector('.duty-mind-map__tags')?.getBoundingClientRect()
      return { key: element.dataset.dutyMapNode, x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
        aligned: !tags || tags.left >= title.right && Math.abs(tags.top + tags.height / 2 - title.top - title.height / 2) < 1,
        // Fold controls intentionally sit outside the card; only content must fit.
        overflow: [title, tags].filter(Boolean).some(part => part.left < rect.left - .1 || part.right > rect.right + .1 || part.top < rect.top - .1 || part.bottom > rect.bottom + .1) }
    }))
    assert(rows.every(row => row.aligned && !row.overflow), JSON.stringify(rows.filter(row => !row.aligned || row.overflow)))
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j]
      assert(!(a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y), `${a.key} overlaps ${b.key}`)
    }
    await graph.getByLabel('章節標記', { exact: true }).uncheck()
    await expectCount(graph.locator('.duty-mind-map__tag'), 0)
    await expectCount(graph.locator('.duty-mind-map__method'), 5)
    await graph.getByLabel('章節標記', { exact: true }).check()
    await mapFilter(graph, '篩選部門', purchase.departmentId)
    await mapFilter(graph, '職掌顯示層級', 'groups')
    await graph.getByRole('button', { name: '全圖', exact: true }).click()
    await graph.locator(`[data-duty-map-node="group:${purchase.id}"] .duty-mind-map__node-title`).click()
    await graph.getByRole('button', { name: '100%', exact: true }).click()
    await page.waitForTimeout(260)
    await page.screenshot({ path: join(evidence, 'inline-methods-1242.png') })
    await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
  })
  await check('A08-A09 purchasing common method opens from its unassigned child duty', async () => {
    await expandGroup('生產採購、委外與供應商管理')
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '委外加工與外部服務交付管理' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await graph.locator(`[data-duty-map-node="group:${purchase.id}"] .duty-mind-map__method`).click()
    await page.locator('.management-method-reader').getByText(/發包時交代適用圖面、工作範圍/).waitFor()
    await page.getByRole('button', { name: '職掌對照', exact: true }).click()
    const drawer = page.locator('.management-method-duty-drawer')
    await expectCount(drawer.locator('.management-method-duty-drawer__rows > div'), 1)
    await drawer.getByText('生產採購、委外與供應商管理', { exact: true }).waitFor()
    assert((await drawer.innerText()).includes('生產部 · 職掌大項'))
    await page.getByRole('button', { name: '關閉職掌對照', exact: true }).click()
    await page.locator('#workspace-tab-duties').click()
  })
  await check('A04 A06-A09 explicit specialized and common method lookup', async () => {
    await expandGroup('品質策劃、檢驗與放行')
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '進料與委外品質驗收' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await expectCount(graph.locator('.duty-mind-map__detail').getByRole('button', { name: /水槽焊接委外驗收作業說明/ }), 1)
    await expectCount(graph.locator('.duty-mind-map__detail').getByRole('button', { name: /品質檢驗與放行辦法/ }), 1)
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '量測設備適用性與失準影響管理' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await expectCount(graph.locator('.duty-mind-map__detail').getByRole('button', { name: /水槽焊接委外驗收作業說明/ }), 0)
    await expectCount(graph.locator('.duty-mind-map__detail').getByRole('button', { name: /品質檢驗與放行辦法/ }), 1)
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '進料與委外品質驗收' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await expectCount(graph.locator('.duty-mind-map__detail').getByRole('button', { name: /水槽焊接委外驗收作業說明/ }), 1)
    await graph.locator('.duty-mind-map__detail').getByRole('button', { name: /品質檢驗與放行辦法/ }).click()
    await page.locator('.management-method-reader').getByText(/檢驗須有適用依據與可回查的結果/).waitFor()
    await page.getByRole('button', { name: '職掌對照', exact: true }).click()
    const commonDrawer = page.locator('.management-method-duty-drawer')
    await expectCount(commonDrawer.locator('.management-method-duty-drawer__rows > div'), 1)
    await commonDrawer.getByText('品質策劃、檢驗與放行', { exact: true }).waitFor()
    assert((await commonDrawer.innerText()).includes('研發部 · 職掌大項'))
    await page.getByRole('button', { name: '關閉職掌對照', exact: true }).click()
    await page.locator('#workspace-tab-duties').click()
    await graph.locator(`[data-duty-map-node="duty:${duty('進料與委外品質驗收').id}"] .duty-mind-map__method`).click()
    await page.getByRole('button', { name: '職掌對照', exact: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('methodView'), 'readable')
    assert.equal(await page.getByLabel('切換組織版本', { exact: true }).inputValue(), currentId)
    await page.locator('.management-method-reader').getByText(/依本案核定圖面及驗收準則/).waitFor()
    assert(!(await page.locator('.management-method-reader').innerText()).includes('尚未提供公司閱讀的草稿修改'))
    await page.getByRole('button', { name: '職掌對照', exact: true }).click()
    await page.locator('.management-method-duty-drawer__rows').getByText('進料與委外品質驗收', { exact: true }).waitFor()
    await page.screenshot({ path: join(evidence, 'method-reverse-link.png'), fullPage: true })
  })
  await check('A05 A09 shared handoff method reverse-links production and finance', async () => {
    await page.getByRole('button', { name: '關閉職掌對照', exact: true }).click()
    await page.locator('#workspace-tab-duties').click()
    await expandGroup('生產採購、委外與供應商管理')
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '採購對帳與付款資料交接' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await graph.locator('.duty-mind-map__detail').getByRole('button', { name: /委外對帳與付款交接辦法/ }).click()
    await page.getByRole('button', { name: '職掌對照', exact: true }).click()
    const drawer = page.locator('.management-method-duty-drawer')
    await expectCount(drawer.locator('.management-method-duty-drawer__rows > div'), 2)
    await drawer.getByText('採購對帳與付款資料交接', { exact: true }).waitFor()
    await drawer.getByText('付款排程與支付對象核實', { exact: true }).waitFor()
    assert((await drawer.innerText()).includes('生產部 · 細部職掌'))
    assert((await drawer.innerText()).includes('財務部 · 細部職掌'))
    const persisted = JSON.parse(await readFile(currentPath, 'utf8'))
    assert.equal(persisted.state.dutyMap.methodLinks.length, 5)
    assert.equal(persisted.state.positions.length, 0)
    assert.equal(persisted.state.assignments.length, 0)
    await page.screenshot({ path: join(evidence, 'payment-cross-department.png'), fullPage: true })
    await page.getByRole('button', { name: '關閉職掌對照', exact: true }).click()
    await page.locator('#workspace-tab-duties').click()
    assert.equal(await page.getByLabel('切換組織版本', { exact: true }).inputValue(), currentId)
    await graph.locator('[aria-label="選定職掌明細"]').getByRole('heading', { name: '採購對帳與付款資料交接', exact: true }).waitFor()
    assert.deepEqual(JSON.parse(await readFile(currentPath, 'utf8')), document)
    assert.deepEqual(JSON.parse(await readFile(draftPath, 'utf8')), draftDocument)
  })
  await writeFile(currentPath, currentBytes)
  const plannedDutyId = duty('品質系統建置與技術經驗標準化').id
  draftDocument.state.dutyMap.memberships.find(value => value.dutyId === plannedDutyId).planningStage = 'long-term'
  await writeFile(draftPath, JSON.stringify(draftDocument))
  await check('A03 confirmed planning marker is detail-only', async () => {
    await page.goto(mapUrl, { waitUntil: 'networkidle' })
    await page.getByLabel('切換組織版本', { exact: true }).selectOption(draft.id)
    await expectCount(graph.locator('.duty-mind-map__node--group'), 33)
    await expectCount(graph.getByText('中長期規劃', { exact: true }), 0)
    await expandGroup('品質策劃、檢驗與放行')
    await graph.locator('.duty-mind-map__node--duty').filter({ hasText: '品質系統建置與技術經驗標準化' }).locator('.duty-mind-map__node-title').click()
    if (await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).getAttribute('aria-pressed') !== 'true') await graph.getByRole('button', { name: '開啟職掌明細', exact: true }).click()
    await graph.getByText('中長期規劃', { exact: true }).waitFor()
  })
  await check('A24 narrow screen and keyboard controls', async () => {
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(mapUrl, { waitUntil: 'networkidle' })
      await page.getByLabel('切換組織版本', { exact: true }).selectOption(draft.id)
      await expectCount(graph.locator('.duty-mind-map__node--group'), 33)
      if (!await graph.getByLabel('篩選部門', { exact: true }).isVisible()) await graph.locator('.duty-mind-map__filters > summary').click()
      await mapFilter(graph, '篩選部門', finance)
      await graph.getByRole('button', { name: '清除篩選', exact: true }).focus()
      await page.keyboard.press('Enter')
      await expectCount(graph.locator('.duty-mind-map__node--department'), 6)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(overflow, false, 'page overflow at ' + width)
      if (await graph.locator('.duty-mind-map__filters > summary').isVisible()) await graph.locator('.duty-mind-map__filters > summary').click()
      const toolbar = graph.locator('.duty-workspace-toolbar')
      assert.equal((await toolbar.boundingBox()).height, 36)
      const views = toolbar.getByRole('navigation', { name: '職掌檢視' }).getByRole('button')
      assert.deepEqual(await views.allTextContents(), ['關係圖', '責任盤點'])
      const navRects = await views.evaluateAll(buttons => buttons.map(button => {
        const { top, left, right } = button.getBoundingClientRect()
        return { top, left, right }
      }))
      const navBounds = await views.first().locator('..').boundingBox()
      assert(navRects.every(rect => rect.top === navRects[0].top), 'wrapped duty-view navigation at ' + width)
      assert(navRects[0].left >= navBounds.x && navRects[0].right <= navBounds.x + navBounds.width + 1,
        'clipped canvas entry at ' + width)
      await graph.locator('.duty-mind-map__viewport').scrollIntoViewIfNeeded()
      await page.waitForFunction(() => {
        const hub = document.querySelector('.duty-mind-map__company')?.getBoundingClientRect()
        const view = document.querySelector('.duty-mind-map__viewport')?.getBoundingClientRect()
        return hub && view && hub.right > view.left && hub.left < view.right && hub.bottom > view.top && hub.top < view.bottom
      }, undefined, { timeout: 10000 })
      await page.screenshot({ path: join(evidence, 'map-' + width + '.png'), fullPage: true })
    }
  })
  await check('A14 A16 readonly reader and transient result cleanup', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.evaluate(async () => { await fetch('/api/auth/development/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileId: 'employee' }) }) })
    await page.goto(mapUrl, { waitUntil: 'networkidle' })
    await page.getByLabel('切換組織版本', { exact: true }).selectOption(draft.id)
    await expectCount(graph.locator('.duty-mind-map__node--group'), 33)
    await expectCount(graph.getByRole('button', { name: '請 AI 盤點', exact: true }), 0)
    await expectCount(graph.locator('.duty-mind-map__ai-mark'), 0)
    await expectCount(graph.locator('.duty-mind-map__node--department'), 6)
  })
  await check('A26 normal reading issues no business writes or automatic model requests', async () => {
    const before = requests.length
    await mapFilter(graph, '篩選成長飛輪', 'flywheel-knowledge')
    await mapFilter(graph, '職掌顯示層級', 'details')
    await graph.getByRole('button', { name: '清除篩選', exact: true }).click()
    assert.equal(requests.slice(before).filter(request => request.method !== 'GET' && !request.url.includes('preferences')).length, 0)
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(await readFile(currentPath), currentBytes)
  const bundle = await readFile(join(project, 'dist-server/server.mjs'))
  const clientFiles = ['index.html', ...(await readdir(join(project, 'dist/assets'))).filter(name => /\.(?:js|css)$/.test(name)).sort().map(name => 'assets/' + name)]
  const clientArtifacts = await Promise.all(clientFiles.map(async path => ({ path, sha256: hash(await readFile(join(project, 'dist', path))) })))
  await writeFile(join(evidence, 'result.json'), JSON.stringify({
    evidenceKind: 'RD_SELF_CHECK_SYNTHETIC_LOCAL', checks, browserPageErrors: errors,
    serverBundleSha256: hash(bundle), clientArtifacts, apiResponses,
  }, null, 2))
  console.log(JSON.stringify({ result: 'PASS', checks: checks.length, evidence }, null, 2))
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(evidence, 'failure-page.png'), fullPage: true })
    await writeFile(join(evidence, 'failure-page.txt'), await page.locator('body').innerText())
  }
  await writeFile(join(evidence, 'failure.json'), JSON.stringify({ evidenceKind: 'RD_SELF_CHECK_SYNTHETIC_LOCAL', checks, error: String(error), url: page?.url(), apiResponses }, null, 2))
  throw error
} finally {
  await browser?.close()
  for (const server of servers.reverse()) {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
  }
  assert(root.startsWith(tempBase + sep))
  await rm(root, { recursive: true, force: true })
}
