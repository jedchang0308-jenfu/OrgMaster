import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'vite'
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
try {
  const { createOrgmasterDatabase } = await vite.ssrLoadModule('/server/orgmasterDatabase.ts')
  const { createAdministrationLifecycleDispatcher } = await vite.ssrLoadModule('/server/orgmasterAdministrationLifecycle.ts')
  const { createOrgmasterLocalHostLifecycleClient } = await vite.ssrLoadModule('/server/orgmasterPrincipalLifecycleClient.ts')
  database = createOrgmasterDatabase(config.databaseUrl)
  dispatcher = createAdministrationLifecycleDispatcher({
    database, dispatch: createOrgmasterLocalHostLifecycleClient(process.env).dispatch,
  })
  console.log(JSON.stringify(await dispatcher.runOnce(process.argv.includes('--resume-blocked'))))
} finally {
  dispatcher?.close()
  await database?.end()
  await vite.close()
}
