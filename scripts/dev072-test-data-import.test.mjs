import test from 'node:test'
import assert from 'node:assert/strict'
import { addDev072MethodLinks, addDev072TestLoginEmployee, DEV072_LOCAL_FIXTURE_EMPLOYEES, DEV072_TEST_LOGIN_EMPLOYEE } from './dev072-test-data-import.mjs'

test('keeps local principal fixture identities unassigned in the production-derived workspace', () => {
  const source = {
    employees: [{ id: 'production-employee', name: 'redacted source row', status: 'active', departmentIds: [],
      primaryAssignmentId: null, administrativeApproverOverrideEmployeeId: null }],
    assignments: [{ id: 'production-assignment', employeeId: 'production-employee', positionId: 'production-position' }],
  }

  const seeded = addDev072TestLoginEmployee(source)
  const testEmployee = seeded.employees.find(employee => employee.id === DEV072_TEST_LOGIN_EMPLOYEE.id)

  assert.equal(seeded.employees.length, 1 + DEV072_LOCAL_FIXTURE_EMPLOYEES.length)
  assert.equal(DEV072_LOCAL_FIXTURE_EMPLOYEES.length, 16)
  assert.equal(testEmployee.name, '1010 本機合成登入身分')
  assert.equal(testEmployee.status, 'active')
  assert.deepEqual(testEmployee.departmentIds, [])
  assert.equal(testEmployee.primaryAssignmentId, null)
  for (const fixture of DEV072_LOCAL_FIXTURE_EMPLOYEES) {
    const employee = seeded.employees.find(value => value.id === fixture.id)
    assert.equal(employee.name.startsWith('1010 '), true)
    assert.deepEqual(employee.departmentIds, [])
    assert.equal(employee.primaryAssignmentId, null)
    assert.equal(seeded.assignments.some(assignment => assignment.employeeId === fixture.id), false)
  }
  assert.deepEqual(seeded.assignments, source.assignments)
  assert.throws(() => addDev072TestLoginEmployee(seeded), /DEV072_TEST_LOGIN_EMPLOYEE_CONFLICT/)
})

test('keeps the source fake method in the library without linking it to duties', () => {
  const document = {
    savedAt: '2026-11-26T00:00:00.000Z',
    state: {
      departments: [
        { id: 'department-production', name: '生產部' },
        { id: 'department-research', name: '研發部' },
        { id: 'department-finance', name: '財務部' },
      ],
      dutyMap: {
        groups: [
          { id: 'group-procurement', departmentId: 'department-production', title: '生產採購、委外與供應商管理' },
          { id: 'group-quality', departmentId: 'department-research', title: '品質策劃、檢驗與放行' },
          { id: 'group-finance', departmentId: 'department-finance', title: '支出核算與資金支付' },
        ],
        memberships: [
          { groupId: 'group-quality', dutyId: 'duty-weld-acceptance' },
          { groupId: 'group-procurement', dutyId: 'duty-production-payment' },
          { groupId: 'group-finance', dutyId: 'duty-finance-payment' },
        ],
        methodLinks: [],
      },
      duties: [
        { id: 'duty-weld-acceptance', title: '進料與委外品質驗收' },
        { id: 'duty-production-payment', title: '採購對帳與付款資料交接' },
        { id: 'duty-finance-payment', title: '付款排程與支付對象核實' },
      ],
    },
  }
  const methodIds = {
    'source-fake-procurement': 'source-test-method',
    'example-procurement': 'example-procurement',
    'example-quality': 'example-quality',
    'example-weld-acceptance': 'example-weld-acceptance',
    'example-payment-handoff': 'example-payment-handoff',
  }
  const modules = {
    dutyMap: { validateDutyMap: () => ({ ok: true }) },
    documents: { createOrgDocumentFile: state => ({ ...document, state }) },
  }

  const linked = addDev072MethodLinks(document, methodIds, modules)
  const links = linked.state.dutyMap.methodLinks

  assert.equal(links.length, 5)
  assert.deepEqual(links.map(link => link.id), [
    'dev072-link-procurement-example',
    'dev072-link-quality-example',
    'dev072-link-weld-example',
    'dev072-link-payment-production',
    'dev072-link-payment-finance',
  ])
  assert.equal(links.some(link => link.methodId === methodIds['source-fake-procurement']), false)
  assert.equal(document.state.dutyMap.methodLinks.length, 0)
})
