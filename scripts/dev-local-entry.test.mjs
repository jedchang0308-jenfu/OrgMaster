import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveDevLocalInvocation } from './lib/dev-local-invocation.mjs'

test('npm default, solo and status use the native host without a Platform checkout', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dev021-cli-'))
  try {
    mkdirSync(path.join(root, 'scripts/lib'), { recursive: true })
    for (const file of ['dev-local-entry.mjs', 'lib/dev-local-invocation.mjs']) copyFileSync(new URL(file, import.meta.url), path.join(root, 'scripts', file))
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { 'dev:local': 'node scripts/dev-local-entry.mjs' } }))
    for (const entry of new Set([resolveDevLocalInvocation([]).entry, resolveDevLocalInvocation(['solo']).entry])) {
      writeFileSync(path.join(root, 'scripts/lib', entry), "console.log(JSON.stringify({entry:" + JSON.stringify(entry) + ",args:process.argv.slice(2),ipc:process.connected===true}))")
    }
    const bundledNpm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
    const npm = process.env.npm_execpath ?? (existsSync(bundledNpm) ? bundledNpm : undefined)
    const invoke = args => npm ? spawnSync(process.execPath, [npm, 'run', '--silent', 'dev:local', ...args], { cwd: root, encoding: 'utf8', windowsHide: true }) : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', '--silent', 'dev:local', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' })
    const cases = [
      [[], ['--standalone']], [['solo'], ['--standalone']], [['joint'], ['--integrated']],
      [['--', 'solo', '--no-browser'], ['--standalone', '--no-browser']],
      [['--', '--status'], ['--standalone', '--status']], [['solo', '--', '--stop'], ['--standalone', '--stop']],
    ]
    for (const [args, expected] of cases) {
      const result = invoke(args)
      assert.equal(result.status, 0, result.stderr)
      const actual = JSON.parse(result.stdout.trim())
      assert.equal(actual.entry, '../local-host.mjs')
      assert.deepEqual(actual.args, expected)
    }
    const invalid = invoke(['wrong-mode'])
    assert.notEqual(invalid.status, 0)
    assert.match(invalid.stderr, /DEV_LOCAL_MODE_INVALID/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('Windows daily entry explicitly chooses native solo for start and stop', () => {
  const start = readFileSync(new URL('../啟動本系統.bat', import.meta.url), 'utf8')
  const stop = readFileSync(new URL('../停止本系統.bat', import.meta.url), 'utf8')
  assert.match(start, /call npm\.cmd run dev:local solo\s/)
  assert.match(stop, /call npm\.cmd run dev:local solo -- --stop/)
  assert.equal(existsSync(new URL('./local-sandbox-client.mjs', import.meta.url)), false)
})

import { resolveLocalHostMode } from './lib/local-host-mode.mjs'
test('explicit host mode never accepts other mode config', () => {
  assert.equal(resolveLocalHostMode(['--standalone'], 'standalone'), 'standalone')
  assert.equal(resolveLocalHostMode(['--integrated'], 'integrated'), 'integrated')
  assert.equal(resolveLocalHostMode([], 'integrated'), 'integrated')
  assert.throws(() => resolveLocalHostMode(['--standalone'], 'integrated'), /STANDALONE_BINDING_INVALID/)
  assert.throws(() => resolveLocalHostMode(['--integrated'], 'standalone'), /INTEGRATED_BINDING_INVALID/)
  assert.throws(() => resolveLocalHostMode(['--standalone', '--integrated']), /MODE_CONFLICT/)
})

test('package source contract wires dispatcher and focused regressions', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.scripts['dev:local'], 'node scripts/dev-local-entry.mjs')
  assert.ok(pkg.scripts["test:dev-060:local-sandbox"].includes('scripts/dev-local-entry.test.mjs'))
})
