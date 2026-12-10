import { assertUnifiedPdmEntries } from './dev057-unified-pdm-migration.mjs'
const fail=code=>{throw Object.assign(new Error(code),{code})}
export const LOCAL_SESSION_POLICY_ENTRY = Object.freeze({"order":89,"version":"dev060-orgmaster-091","path":"db/migrations/091_dev060_local_persistent_session_policy.sql","sourceSha256":"a500dd64ae290758e287f9a7f6408fe2a16a20146792ece91bcf0a541ce61878","appliedSha256":"97f1cf455474da4b3e3a0dd6f2e1734261c1f2d1742a5fdeb81d6e339b6f781e"})
export function assertLocalSessionPolicyEntries(entries) {
  if(entries?.length !== 89) fail('MIGRATION_SET_DRIFT')
  assertUnifiedPdmEntries(entries.slice(0,88))
  const actual=entries.at(-1)
  if(Object.entries(LOCAL_SESSION_POLICY_ENTRY).some(([key,value])=>actual[key]!==value)) fail('LOCAL_SESSION_POLICY_MIGRATION_SET_INVALID')
  return entries
}
