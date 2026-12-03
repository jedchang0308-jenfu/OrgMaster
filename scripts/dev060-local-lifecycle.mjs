import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'vite'
import pg from 'pg'
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
const filename = process.argv[process.argv.indexOf('--config') + 1]
if (!process.argv.includes('--config') || !path.isAbsolute(filename)) throw new Error('--config requires an absolute private integrated config')
const config = JSON.parse(await readFile(filename, 'utf8'))
const target = new URL(config.databaseUrl)
if (config.mode !== 'integrated' || config.format !== 'orgmaster.local-host.v1' || target.hostname !== '127.0.0.1' ||
  !/^\/jenfu_local_[a-z0-9_]+$/.test(target.pathname) || process.env.K_SERVICE || process.env.K_REVISION) throw new Error('LOCAL_LIFECYCLE_TARGET_INVALID')
Object.assign(process.env, config.environment, {
  NODE_ENV: 'development', JENFU_LOCAL_HOST_MODE: 'integrated',
  ORGMASTER_POSTGRES_URL: config.databaseUrl, ORGMASTER_PUBLIC_BASE_URL: config.origin,
})
const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' })
let database
let dispatcher
let identityPool
try {
  const { createOrgmasterDatabase } = await vite.ssrLoadModule('/server/orgmasterDatabase.ts')
  const { createAdministrationLifecycleDispatcher } = await vite.ssrLoadModule('/server/orgmasterAdministrationLifecycle.ts')
  const { createOrgmasterLocalHostLifecycleClient } = await vite.ssrLoadModule('/server/orgmasterPrincipalLifecycleClient.ts')
  if (process.argv.includes('--identity-only')) {
    // The established identity queue, without scheduling Directory refreshes.
    const { createPostgresManagedIdentityLifecycleRepository } = await vite.ssrLoadModule('/server/orgmasterManagedIdentityLifecycleRepository.ts')
    identityPool = new pg.Pool({ connectionString: config.databaseUrl, max: 2 })
    const repository = createPostgresManagedIdentityLifecycleRepository({ pool: identityPool })
    const controller = new AbortController(), control = { signal: controller.signal, deadlineAt: performance.now() + 12000 }
    const executor = await repository.resolveExecutor(control), lease = randomUUID()
    const client = createOrgmasterLocalHostLifecycleClient(process.env)
    const claims = await repository.claimLifecycle(executor, lease, 2, control)
    const results = []
    for (const claim of claims) {
      try {
        const receipt = await client.dispatch(claim, control)
        await repository.completeLifecycle(executor, lease, claim, receipt.receiptId, control)
        results.push({ eventId: claim.eventId, status: 'completed' })
      } catch (error) {
        await repository.retryLifecycle(executor, lease, claim, 'DISPATCH_UNAVAILABLE', control)
        results.push({ eventId: claim.eventId, status: 'pending', error: error.code ?? error.message })
      }
    }
    console.log(JSON.stringify({ queue: 'identity', results }))
  } else {
  database = createOrgmasterDatabase(config.databaseUrl)
  dispatcher = createAdministrationLifecycleDispatcher({
    database, dispatch: createOrgmasterLocalHostLifecycleClient(process.env).dispatch,
  })
  console.log(JSON.stringify(await dispatcher.runOnce(process.argv.includes('--resume-blocked'))))
  }
} finally {
  dispatcher?.close()
  await database?.end()
  await identityPool?.end()
  await vite.close()
}
