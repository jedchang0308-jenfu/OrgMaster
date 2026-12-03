import { readFile, mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import path from 'node:path'

const args = process.argv.slice(2)
const configPath = args[args.indexOf('--config') + 1]
const protectedEmployee = args[args.indexOf('--last-admin-employee') + 1]
if (!args.includes('--config') || !path.isAbsolute(configPath) || !args.includes('--last-admin-employee')) {
  throw new Error('Use --config <absolute private standalone config> --last-admin-employee <isolated employee ID>')
}
const config = JSON.parse(await readFile(configPath, 'utf8'))
const origin = new URL(config.origin)
if (config.format !== 'orgmaster.local-host.v1' || origin.protocol !== 'http:' ||
  !['localhost', '127.0.0.1'].includes(origin.hostname)) throw new Error('LOCAL_TEST_TARGET_INVALID')
async function request(endpoint, cookie, method = 'GET', body) {
  const response = await fetch(origin.origin + endpoint, {
    method, headers: { cookie: cookie ?? '', Origin: origin.origin, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
const admin = await request('/api/auth/development/session', null, 'POST', { profileId: 'administrator' })
assert.equal(admin.status, 200)
const index = await request('/api/orgmaster/workspace', admin.cookie)
const endpoint = '/api/orgmaster/workspace/versions/' + index.body.currentVersionId
const current = await request(endpoint, admin.cookie)
assert.equal(current.status, 200)
const document = structuredClone(current.body.document)
const state = document.state
if (!state.positions.some(row => row.id === 'dev021-position')) {
  state.roles.push({ id: 'dev021-role', name: '測試職位' })
  state.positions.push({ id: 'dev021-position', roleId: 'dev021-role', departmentId: null, parentPositionId: null,
    organizationLevelId: state.organizationLevels[0].id, title: 'DEV021 職位', status: 'active', allowMultipleAssignees: false })
  state.members.push({ id: 'dev021-position', order: 0, childrenAxis: 'vertical' })
  state.duties.push({ id: 'dev021-duty', title: '測試職掌', description: null })
}
state.duties.find(row => row.id === 'dev021-duty').description = 'DEV021 standalone saved ' + new Date().toISOString()
const saveBody = { document, expectedVersionRevision: current.body.version.revision, mode: 'current-maintenance' }
const saved = await request(endpoint, admin.cookie, 'PUT', saveBody)
const reread = await request(endpoint, admin.cookie)
assert.equal(saved.status, 200)
assert.equal(reread.body.document.state.duties.find(row => row.id === 'dev021-duty').description,
  state.duties.find(row => row.id === 'dev021-duty').description)
const invalid = structuredClone(reread.body.document)
const employee = invalid.state.employees.find(row => row.id === protectedEmployee)
assert.ok(employee, 'The specified last-admin employee must exist in this isolated fixture')
employee.status = 'inactive'
const rejected = await request(endpoint, admin.cookie, 'PUT', {
  document: invalid, expectedVersionRevision: reread.body.version.revision, mode: 'current-maintenance',
})
assert.equal(rejected.status, 500)
const rollback = await request(endpoint, admin.cookie)
assert.equal(rollback.body.version.revision, reread.body.version.revision)
assert.equal(rollback.body.document.state.employees.find(row => row.id === protectedEmployee).status, 'active')
const viewer = await request('/api/auth/development/session', admin.cookie, 'POST', { profileId: 'employee' })
assert.equal(viewer.status, 200)
assert.equal((await request('/api/auth/me', admin.cookie)).status, 401)
assert.equal((await request(endpoint, viewer.cookie)).status, 200)
assert.equal((await request(endpoint, viewer.cookie, 'PUT', saveBody)).status, 403)
assert.equal((await request('/api/auth/logout', viewer.cookie, 'POST', {})).status, 200)
assert.equal((await request(endpoint, viewer.cookie)).status, 401)
const result = {
  standaloneWrite: 'PASS', savedDescriptionReadback: 'PASS', lastAdminEmployeeChange: 'DENIED',
  transactionRollback: 'PASS', oldSessionAfterSwitch: 401, viewerRead: 200, viewerWrite: 403, afterLogout: 401,
  revision: rollback.body.version.revision,
}
await mkdir('output/dev060-local-host', { recursive: true })
await writeFile('output/dev060-local-host/standalone-http-result.json', JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
