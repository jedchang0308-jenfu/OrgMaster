// The existing runner owns and always cleans up its disposable PostgreSQL.
// These paths identify source checkouts, never a database or a remote target.
if (!process.env.ORGMASTER_DEV057_PDM_ROOT) throw new Error('EXPLICIT_PDM_SOURCE_REQUIRED')
try {
  await import('./test-dev057-projed-employee-links-postgres.mjs')
} catch (error) {
  console.error(JSON.stringify({status:'FAIL',message:error.message,code:error.code,
    where:error.where?.slice(0,800),stack:error.stack?.split('\n').slice(0,5)}))
  process.exitCode=1
}
