// Exercise the real 1010 UI with a disposable organization draft. Only the
// owned draft is edited and archived; the current workspace supplies a baseline.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const origin = 'http://localhost:1010'
const portal = 'http://localhost:1000'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
const api = context.request
const name = 'DEV-073 驗收 ' + randomUUID().slice(0, 8)
const methodTitle = name + ' 組裝圖示與漏水驗證辦法'
let ownedDraft
let createSubmitted = false
let page
async function waitForPanel(panel, content, retryLabel = '重新載入') {
  const retry = panel.getByRole('button', { name: retryLabel, exact: true })
  await content.or(retry).first().waitFor()
  if (await retry.isVisible()) {
    console.log('Retrying the failed read through the UI')
    await retry.click()
  }
  await content.waitFor()
}
async function read(path) {
  const get = () => api.get(origin + path, { maxRetries: 2, timeout: 45000 }).catch(e => {
    throw new Error(path + ' ' + String(e.message).split('\n')[0])
  })
  let response = await get()
  if (response.status() === 503) {
    console.log('Retrying read after 503', path)
    response = await get()
  }
  assert.equal(response.status(), 200, path + ' ' + response.status())
  return response.json()
}
async function archiveOwnedDraft(draftName, draftId) {
  assert.match(draftName, /^DEV-073 驗收 [a-f0-9]{8}$/)
  for (let attempt = 0; attempt < 2; attempt++) {
    const index = await read('/api/orgmaster/workspace')
    const entry = index.versions.find(v => v.name === draftName && v.kind === 'draft')
    if (!entry || entry.status === 'archived') return
    if (draftId) assert.equal(entry.id, draftId)
    const response = await api.patch(origin + '/api/orgmaster/workspace/versions/' + entry.id, {
      headers: { Origin: origin }, data: { action: 'archive', expectedManifestRevision: index.manifestRevision },
    })
    if (response.ok()) return
    if (attempt === 0 && (response.status() === 409 || response.status() === 503)) continue
    throw new Error('archive acceptance draft HTTP ' + response.status() + ' ' +
      String((await response.json().catch(() => ({}))).error ?? '').replace(/[^A-Z0-9_]/g, ''))
  }
}
async function exerciseDraft() {
  const index = await read('/api/orgmaster/workspace')
  const currentPath = '/api/orgmaster/workspace/versions/' + index.currentVersionId
  const before = await read(currentPath)
  console.log('PASS 1010 local login and current workspace')
  page = await context.newPage()
  page.setDefaultTimeout(45000)
  page.on('pageerror', error => console.error('UI', error.name, error.message.split('\n')[0].slice(0, 200)))
  await page.goto(origin + '/?panels=duties&focus=duties&details=none&dutyView=map')
  await page.getByRole('button', { name: '修改現行版：現行版' }).waitFor()
  await page.getByRole('button', { name: '開啟版本工作區' }).click()
  await page.getByRole('textbox', { name: '草稿名稱' }).fill(name)
  createSubmitted = true
  page.on('response', async response => {
    if (response.url().startsWith(origin + '/api/orgmaster/') && response.status() >= 400) {
      const payload = await response.json().catch(() => ({}))
      const code = payload.error ?? payload.code
      console.error('HTTP', response.request().method(), response.status(), new URL(response.url()).pathname,
        typeof code === 'string' && /^[A-Z0-9_]+$/i.test(code) ? code : '')
    }
  })
  await page.getByRole('button', { name: '建立', exact: true }).click()
  await page.getByRole('button', { name: '返回現行版' }).waitFor()
  ownedDraft = await page.getByLabel('切換組織版本', { exact: true }).inputValue()
  assert.notEqual(ownedDraft, index.currentVersionId)
  assert.equal((await read('/api/orgmaster/workspace/versions/' + ownedDraft)).version.name, name)
  console.log('PASS created named draft')
  const graph = page.locator('.duty-mind-map')
  await waitForPanel(graph, graph.locator('.duty-mind-map__company'))
  const methodButton = graph.locator('button.duty-mind-map__method').first()
  await methodButton.click()
  const panel = page.getByRole('dialog', { name: '組織草稿管理辦法' })
  const titleInput = panel.getByLabel('辦法名稱')
  await waitForPanel(panel, titleInput)
  const originalTitle = await titleInput.inputValue()
  await titleInput.fill(originalTitle + '（草稿試排）')
  await panel.locator('[contenteditable=true]').press('Control+End')
  await panel.locator('[contenteditable=true]').press('Enter')
  await page.keyboard.insertText('交接前確認組裝圖與漏水驗證紀錄。')
  await panel.getByRole('button', { name: '儲存至草稿' }).click()
  await panel.getByText('已存至草稿', { exact: true }).waitFor()
  await panel.getByRole('button', { name: '標示擬停用' }).click()
  await panel.getByRole('button', { name: '取消擬停用' }).waitFor()
  await panel.getByRole('button', { name: '返回', exact: true }).click()
  await page.locator('#workspace-launcher-menu').getByRole('button', { name: /^管理辦法/ }).click()
  await page.getByRole('button', { name: '開啟草稿管理辦法' }).click()
  await waitForPanel(panel, panel.getByRole('button', { name: '新增辦法' }))
  await panel.getByRole('button', { name: '新增辦法' }).click()
  await titleInput.fill(methodTitle)
  await panel.locator('[contenteditable=true]').fill('裝配前核對圖示，試車時記錄漏水驗證結果。')
  await panel.locator('summary').click()
  await panel.getByRole('checkbox').first().check()
  await panel.getByRole('button', { name: '儲存至草稿' }).click()
  await panel.getByRole('button', { name: '儲存至草稿', disabled: true }).waitFor()
  await panel.getByRole('button', { name: '返回', exact: true }).click()
  const versionPath = '/api/orgmaster/scenario-methods/' + ownedDraft
  const changed = await read(versionPath)
  const added = changed.methods.filter(m => m.scenario.title === methodTitle)
  assert.equal(added.length, 1)
  assert.equal(added[0].links.length, 1)
  assert.ok(changed.methods.some(m => m.retired && m.scenario.title === originalTitle + '（草稿試排）'))
  assert.ok(changed.methods.some(m => m.retired && JSON.stringify(m.scenario.body).includes('交接前確認組裝圖與漏水驗證紀錄。')))
  console.log('PASS revised text, retirement and new linked method persisted')
  await page.reload()
  await page.locator('#workspace-tab-duties').click()
  await waitForPanel(graph, graph.locator('.duty-mind-map__company'))
  await graph.getByRole('button', { name: '比較', exact: true }).click()
  const compare = page.getByRole('dialog', { name: '比較組織草稿' })
  await waitForPanel(compare, compare.getByText(methodTitle, { exact: true }).first(), '重試')
  const retired = compare.getByRole('button', { name: /擬停用/ }).first()
  await retired.click()
  await compare.getByText('剩餘引用', { exact: true }).waitFor()
  await compare.locator('.scenario-comparison-refs button').first().click()
  const selected = graph.locator('[data-duty-map-node].is-selected')
  await selected.waitFor()
  const retiredMethod = changed.methods.find(m => m.retired && m.scenario.title === originalTitle + '（草稿試排）')
  const selectedKey = await selected.getAttribute('data-duty-map-node')
  assert.ok(retiredMethod.links.some(ref => ref.kind + ':' + ref.id === selectedKey))
  await graph.getByRole('button', { name: '返回差異清單' }).click()
  await waitForPanel(compare, compare.locator('[aria-pressed=true]'), '重試')
  console.log('PASS reopened comparison, located remaining reference and returned to the selected change')
  await compare.getByRole('button', { name: '關閉' }).click()
  await page.getByRole('button', { name: '返回現行版' }).click()
  await page.getByRole('button', { name: '修改現行版：現行版' }).waitFor()
  assert.equal((await read(currentPath)).version.revision, before.version.revision)
  console.log('PASS 1010 建立草稿、修訂、擬停用、新辦法與職掌連結、重開比較、圖上定位返回、現行版隔離')
}
try {
  assert.equal((await read('/api/auth/mode')).authMode, 'local_principal_sandbox')
  const login = await api.post(portal + '/api/local-sandbox/login', { data: { scenarioId: 'active' }, headers: { origin: portal }, maxRedirects: 0 })
  assert.equal(login.status(), 200, 'local Portal login')
  let url = new URL('/api/auth/local-sandbox/start?returnTo=/', origin)
  for (let step = 0; step < 8; step++) {
    const response = await api.get(url.href, { maxRedirects: 0 })
    if (response.status() === 200 && url.origin === origin && url.pathname === '/') break
    if (![302, 303, 307].includes(response.status())) {
      const code = (await response.json().catch(() => ({}))).code
      throw new Error('SSO ' + url.pathname + ' ' + response.status() + ' ' +
        (typeof code === 'string' && /^[a-z_]+$/i.test(code) ? code : ''))
    }
    url = new URL(response.headers().location, url)
    assert.ok([portal, origin].includes(url.origin))
  }
  if (process.argv[2] === '--archive') {
    for (const suffix of process.argv.slice(3)) await archiveOwnedDraft('DEV-073 驗收 ' + suffix)
    console.log('PASS archived identified acceptance drafts')
  } else await exerciseDraft()
} catch (error) {
  process.exitCode = 1
  console.error('1010 acceptance:', String(error.message).split(/Call log:|\n/)[0],
    String(error.stack).split('\n').find(line => line.includes('qc-dev073-scenario.mjs:'))?.trim())
  if (page && !page.isClosed()) console.error('Visible workspace state:', await page.locator('.workspace-mode-toggle,.workspace-mode-status,[role=alert]').allTextContents())
} finally {
  try {
    if (createSubmitted) await archiveOwnedDraft(name, ownedDraft)
  } catch (error) {
    process.exitCode = 1
    console.error('Acceptance cleanup', name, String(error.message).split(/Call log:|\n/)[0])
  } finally { await browser.close() }
}
