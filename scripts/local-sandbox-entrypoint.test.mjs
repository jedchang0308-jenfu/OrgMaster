import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

test('linked checkout defaults to its native host without a sibling controller', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'orgmaster-owner-entry-'))
  try {
    const checkout = path.join(fixture, 'linked OrgMaster')
    mkdirSync(path.join(checkout, 'scripts/lib'), { recursive: true })
    for (const file of ['dev-local-entry.mjs', 'lib/dev-local-invocation.mjs']) copyFileSync(path.join(root, 'scripts', file), path.join(checkout, 'scripts', file))
    writeFileSync(path.join(checkout, 'scripts/local-host.mjs'), 'console.log(JSON.stringify({args:process.argv.slice(2)}))')
    for (const args of [[], ['--no-browser'], ['--status'], ['--stop']]) {
      const result = JSON.parse(execFileSync(process.execPath, [path.join(checkout, 'scripts/dev-local-entry.mjs'), ...args], { cwd: fixture, encoding: 'utf8', windowsHide: true }))
      assert.deepEqual(result.args, ['--standalone', ...args])
    }
  } finally { rmSync(fixture, { recursive: true, force: true }) }
})
test('server preflight binds mode and checks dependencies in the executing checkout', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'orgmaster-owner-preflight-'))
  try {
    const script = path.join('scripts', 'local-sandbox-server.mjs')
    mkdirSync(path.join(fixture, 'scripts'))
    copyFileSync(path.join(root, script), path.join(fixture, script))
    for (const [mode, port] of [['integrated', 1010], ['standalone', 1011]]) {
      const env = { ...process.env, JENFU_LOCAL_SANDBOX_ENABLED: '1', JENFU_LOCAL_SANDBOX_MODE: mode,
        JENFU_LOCAL_SANDBOX_BIND_HOST: '127.0.0.1', JENFU_LOCAL_SANDBOX_ORIGIN: `http://localhost:${port}` }
      const check = (cwd, environment = env) => spawnSync(process.execPath, [script, '--check'], {
        cwd, env: environment, encoding: 'utf8', windowsHide: true,
      })
      assert.equal(check(root).status, 0)
      const missing = check(fixture)
      assert.equal(missing.status, 1)
      assert.match(missing.stderr, /ENOENT/u)
      assert.ok(missing.stderr.includes(path.join(fixture, 'node_modules', 'vite', 'bin', 'vite.js')))
      const mismatch = check(root, { ...env, JENFU_LOCAL_SANDBOX_ORIGIN: `http://localhost:${port + 1}` })
      assert.equal(mismatch.status, 1)
      assert.match(mismatch.stderr, /Expected a bound/u)
    }
  } finally { rmSync(fixture, { recursive: true, force: true }) }
})
