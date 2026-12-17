// Offline contract comparison only. Never accept browser input as a grant.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'

const digest = 'a6aad6f0973d16bade0b72333552097dc7a99e4355ca7e311d2a9a54d3d96112'
const admin = 'ERP_ADMINISTRATOR'
const check = (ok, code) => { if (!ok) throw new Error(code) }
const unique = list => Array.isArray(list) && list.every(c => typeof c === 'string' && /^ERP_[A-Z0-9_]+$/.test(c)) &&
  new Set(list).size === list.length
const union = lists => [...new Set(lists.flat())].sort()

// snapshot must come from an independently verified, consistent owner snapshot.
// This comparison neither signs nor issues a session or proves provenance.
export function compareAdmin(bytes, row, snapshot, now) {
  check(createHash('sha256').update(bytes).digest('hex') === digest, 'DEFINITION')
  const definition = JSON.parse(bytes)
  const proof = row.erp_admin_grant
  check(proof && proof.sha256 === digest &&
    ['applicationId','role','stableRoleId','source','version'].every(k => proof[k] === definition[k]), 'PROOF')
  const {grant, accounts, ordinaryCodes, kind} = snapshot
  check(['login','supervisor'].includes(kind) && snapshot.complete === true &&
    snapshot.blocked === false && Number.isSafeInteger(now), 'SNAPSHOT')
  check(grant.source === definition.source && grant.applicationId === definition.applicationId &&
    grant.stableRoleId === definition.stableRoleId && grant.role === admin &&
    grant.version === definition.version && grant.sha256 === digest &&
    grant.active === true && grant.explicit === true && grant.reapproved === true, 'REAPPROVAL')
  for (const k of ['principal','employee']) {
    const id = row[k + '_id']
    check(typeof id === 'string' && id.trim() && proof[k+'Id'] === id && grant[k+'Id'] === id, 'IDENTITY')
  }
  check(Array.isArray(accounts) && accounts.length && unique(ordinaryCodes) && !ordinaryCodes.includes(admin) &&
    new Set(accounts.map(a=>a.principalId)).size === accounts.length &&
    accounts.every(a => typeof a.principalId === 'string' && a.principalId.trim() &&
      a.employeeId === row.employee_id && unique(a.codes) && a.codes.every(c=>ordinaryCodes.includes(c))), 'ACCOUNTS')
  const current = accounts.find(a=>a.principalId === row.principal_id)
  check(current && unique(row.role_codes) &&
    same([...row.role_codes].sort(), union([current.codes,[admin]])), 'ROLE_LEAK')
  check(unique(proof.employeeRoleCodes) &&
    same([...proof.employeeRoleCodes].sort(), union(accounts.map(a=>a.codes))), 'INCOMPLETE_UNION')
  check(typeof snapshot.assignmentVersion === 'string' && /^[1-9][0-9]*$/.test(snapshot.assignmentVersion) &&
    row.assignment_version === snapshot.assignmentVersion, 'VERSION')
  if (kind === 'login') {
    check(row.application_id === definition.applicationId && row.contract_version === snapshot.contract &&
      typeof snapshot.contract === 'string' && snapshot.contract.length > 0 &&
      ['principal_issuer','principal_subject'].every(k=>typeof current[k] === 'string' &&
        current[k].trim() && current[k] === row[k]), 'LOGIN')
    check(Number.isSafeInteger(snapshot.epoch) && snapshot.epoch >= 0 &&
      snapshot.sessionEpoch === snapshot.epoch, 'EPOCH')
  } else {
    check(snapshot.uniqueSupervisor === true && snapshot.canReview === true &&
      typeof snapshot.applicantEmployee === 'string' && snapshot.applicantEmployee.trim() &&
      snapshot.applicantEmployee !== row.employee_id, 'SUPERVISOR')
  }
  check(Number.isSafeInteger(grant.start) && grant.start <= now &&
    Array.isArray(snapshot.otherBoundaries), 'TIME')
  const bounds = [grant.end,...snapshot.otherBoundaries].filter(x=>x !== null)
  check(bounds.every(x=>Number.isSafeInteger(x) && x>now) &&
    (bounds.length ? typeof row.next_boundary === 'string' &&
      /(?:Z|[+-]\d\d:\d\d)$/.test(row.next_boundary) && Date.parse(row.next_boundary) === Math.min(...bounds) : row.next_boundary === null), 'BOUNDARY')
  return {comparison:'MATCH', capabilities:definition.capabilities.length, releaseAuthority:false}
}

// Proposed producer, independent of existing SQL. Do not feed legacy role-only
// data as a snapshot. Requires a complete, version-consistent owner read.
export function projectAdmin(bytes, snapshot, now) {
  const {grant:g,accounts,kind,assignmentVersion} = snapshot
  const current=accounts.find(a=>a.principalId===g.principalId)
  check(current,'MISSING_ACCOUNT')
  const ends=[g.end,...snapshot.otherBoundaries].filter(b=>b!==null)
  const result={
    principal_id:g.principalId, employee_id:g.employeeId,
    role_codes:union([current.codes,[admin]]),
    assignment_version:assignmentVersion,
    next_boundary:ends.length?new Date(Math.min(...ends)).toISOString():null,
    erp_admin_grant:{
      applicationId:g.applicationId,role:g.role,stableRoleId:g.stableRoleId,
      source:g.source,version:g.version,sha256:g.sha256,principalId:g.principalId,
      employeeId:g.employeeId,employeeRoleCodes:union(accounts.map(a=>a.codes))
    }
  }
  if(kind==='login')Object.assign(result,{
    contract_version:snapshot.contract,application_id:g.applicationId,
    principal_issuer:current.principal_issuer,principal_subject:current.principal_subject
  })
  compareAdmin(bytes,result,snapshot,now)
  return result
}