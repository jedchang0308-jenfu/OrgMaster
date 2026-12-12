import { defineConfig } from 'vitest/config'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const platform = process.env.DEV057_LOGIN_PLATFORM_ROOT!
const platformRequire = createRequire(resolve(platform, 'package.json'))
export default defineConfig({
  resolve: { alias: [
    { find: '@', replacement: resolve(platform, 'src') },
    { find: 'server-only', replacement: fileURLToPath(new URL('./dev057-login-performance-server-only.mjs', import.meta.url)) },
    { find: 'next/server', replacement: platformRequire.resolve('next/server') },
  ] },
  test: {
    include: ['scripts/test-dev057-login-performance.ts'], environment: 'node',
    fileParallelism: false, maxWorkers: 1, pool: 'threads', testTimeout: 600000,
    disableConsoleIntercept: true,
  },
})
