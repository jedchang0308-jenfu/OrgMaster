import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkLoopbackHealth, createProcessGuard, inspectPortOwnership, listPortOwners,
  parsePort, probeLoopbackPort } from './dev-local-processes.mjs'

export const DEFAULT_PORT = 1010
const STARTUP_TIMEOUT_MS = 45_000
const STARTUP_POLL_MS = 250

export function parseArgs(args) {
  const options = { port: DEFAULT_PORT, noBrowser: false, checkOnly: false, status: false, help: false }
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--no-browser') options.noBrowser = true
    else if (argument === '--check-only') options.checkOnly = true
    else if (argument === '--status') options.status = true
    else if (argument === '--help' || argument === '-h') options.help = true
    else if (argument === '--port') {
      const value = args[index + 1]
      if (!value) throw new Error('--port requires a number from 1 to 65535')
      options.port = parsePort(value)
      index += 1
    } else if (argument.startsWith('--port=')) options.port = parsePort(argument.slice('--port='.length))
    else throw new Error(`Unknown dev:local option: ${argument}`)
  }
  if (options.checkOnly && options.status) throw new Error('--check-only and --status cannot be combined')
  return options
}

export function resolveNpmCliPath({ env = process.env, execPath = process.execPath, exists = existsSync } = {}) {
  const candidates = [
    env.npm_execpath,
    path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (path.basename(candidate).toLowerCase() === 'npm-cli.js' && exists(candidate)) return path.resolve(candidate)
  }
  throw new Error('Could not locate npm-cli.js; run this entrypoint through npm or install Node.js with npm.')
}

export function buildNpmInvocation({ execPath = process.execPath, npmCliPath, projectRoot, port }) {
  return {
    command: execPath,
    args: [
      npmCliPath,
      '--prefix', projectRoot,
      'run', 'dev', '--',
      projectRoot,
      '--host', '127.0.0.1',
      '--port', String(parsePort(port)),
      '--strictPort',
      '--configLoader', 'runner',
    ],
    options: { cwd: projectRoot, shell: false, stdio: 'inherit', windowsHide: true, detached: process.platform !== 'win32' },
  }
}

export function formatStatus(result, projectRoot) {
  const address = `127.0.0.1:${result.port}`
  if (result.state === 'available') return `AVAILABLE: ${address} is free; no process owns the port.`
  if (result.state === 'running') {
    return `RUNNING: ${address}, PID ${result.owner.pid} (${result.owner.name}); worktree verified: ${projectRoot}; HTTP ${result.health.status}.`
  }
  if (result.state === 'unhealthy') {
    return `BLOCKED: ${address}, PID ${result.owner.pid} (${result.owner.name}) matches this worktree, but HTTP health failed (HTTP ${result.health?.status ?? 'unreachable'}); no process was stopped.`
  }
  const pids = result.owners?.map((owner) => `PID ${owner.pid} (${owner.name})`).join(', ')
  const ownerSummary = pids ? ` Listener: ${pids}.` : ''
  return `BLOCKED: ${address} is occupied, but worktree ownership could not be verified.${ownerSummary} No process was stopped.`
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function waitForStartup(port, hasExited, refresh = async () => {}) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (hasExited()) return { ok: false, reason: 'process_exited' }
    await refresh()
    const result = await checkLoopbackHealth(port)
    if (result.ok) return result
    await wait(STARTUP_POLL_MS)
  }
  return { ok: false, reason: 'timeout' }
}

function openBrowser(port, platform = process.platform) {
  const url = `http://localhost:${port}`
  const command = platform === 'win32' ? 'cmd.exe' : platform === 'darwin' ? 'open' : 'xdg-open'
  const args = platform === 'win32' ? ['/d', '/c', 'start', '', `microsoft-edge:${url}`] : [url]
  const browser = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
  browser.on('error', () => {})
  browser.unref()
}

function printUsage() {
  console.log('Usage: npm run dev:local -- [--port 1010] [--no-browser] [--check-only | --status]')
}

export async function run(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args)
  if (dependencies.shutdownSignal?.aborted) return 0
  if (options.help) {
    printUsage()
    return 0
  }
  const scriptPath = fileURLToPath(import.meta.url)
  const projectRoot = realpathSync(path.resolve(path.dirname(scriptPath), '..'))
  const inspect = dependencies.inspectPortOwnership ?? inspectPortOwnership
  let report = await inspect({ port: options.port, projectRoot })
  if (options.status) {
    console.log(formatStatus(report, projectRoot))
    return 0
  }
  if (options.checkOnly) {
    console.log(formatStatus(report, projectRoot))
    return report.state === 'available' || report.state === 'running' ? 0 : 1
  }

  if (report.state === 'running') {
    console.log(formatStatus(report, projectRoot))
  } else if (report.state !== 'available') {
    console.error(formatStatus(report, projectRoot))
    return 1
  }

  if (report.state === 'available') {
    if (dependencies.shutdownSignal?.aborted) return 0
    let npmCliPath
    try {
      npmCliPath = resolveNpmCliPath()
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Could not locate npm-cli.js.')
      return 1
    }
    const invocation = buildNpmInvocation({ npmCliPath, projectRoot, port: options.port })
    console.log(`Starting the existing Vite API-plugin server on 127.0.0.1:${options.port}...`)
    const spawnedAt = Date.now()
    const child = (dependencies.spawn ?? spawn)(invocation.command, invocation.args, invocation.options)
    let exitResult
    const exitPromise = new Promise((resolve) => {
      child.once('error', (error) => resolve({ error }))
      child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal }))
    }).then((result) => {
      exitResult = result
      return result
    })
    const guard = (dependencies.createProcessGuard ?? createProcessGuard)({ child, port: options.port, probe: probeLoopbackPort, spawnedAt })
    let cleanupPromise
    const cleanup = () => cleanupPromise ??= (async () => {
      const result = await guard.stop()
      if (result.remaining.length || !result.portReleased || result.errors?.length) {
        console.error(`Cleanup incomplete: remaining owned PIDs [${result.remaining.join(', ')}]; port ${options.port} ${result.portReleased ? 'released' : 'still occupied (unverified owners were not stopped)'}.${result.errors?.length ? ` ${result.errors.join(' ')}` : ''}`)
        if (!result.portReleased) {
          try {
            const owners = await (dependencies.listPortOwners ?? listPortOwners)(options.port)
            console.error(`Remaining listeners: ${owners.map(owner => `PID ${owner.pid} (${owner.name})`).join(', ') || 'PID unavailable'}.`)
          } catch (error) { console.error(`Remaining listener PID lookup failed: ${error.message}`) }
        }
      } else console.log(`Stopped the owned process tree; port ${options.port} is released.`)
      return result
    })()
    let stopRequested = false
    let resolveStop
    const stopPromise = new Promise(resolve => { resolveStop = resolve })
    const requestStop = code => {
      if (stopRequested) return
      stopRequested = true
      resolveStop({ code })
      void cleanup().catch(error => console.error(error.message))
    }
    const forwardSignal = () => requestStop(1)
    const privateShutdown = () => requestStop(0)
    const signals = dependencies.signals ?? process
    signals.on('SIGINT', forwardSignal)
    signals.on('SIGTERM', forwardSignal)
    dependencies.shutdownSignal?.addEventListener('abort', privateShutdown, { once: true })
    if (dependencies.shutdownSignal?.aborted) privateShutdown()

    try {
      await guard.captureRoot()
      const ready = await Promise.race([
        (dependencies.waitForStartup ?? waitForStartup)(options.port, () => stopRequested || exitResult !== undefined, guard.refresh),
        stopPromise.then(() => ({ ok: false, reason: 'interrupted' })),
      ])
      if (!ready.ok) {
        console.error(`Local health check failed (${ready.reason}); stopping the owned process tree.`)
        const stopped = await cleanup()
        return dependencies.shutdownSignal?.aborted && !stopped.remaining.length && stopped.portReleased && !stopped.errors?.length ? 0 : 1
      }
      const started = await inspect({ port: options.port, projectRoot })
      if (dependencies.shutdownSignal?.aborted) {
        const stopped = await cleanup()
        return !stopped.remaining.length && stopped.portReleased && !stopped.errors?.length ? 0 : 1
      }
      if (started.state !== 'running') {
        console.error(`The listener became reachable but its worktree ownership could not be verified. ${formatStatus(started, projectRoot)}`)
        await cleanup()
        return 1
      }
      report = started
      console.log(`Local URL: http://localhost:${options.port}`)
      console.log(formatStatus(report, projectRoot))
      if (!options.noBrowser && !stopRequested) openBrowser(options.port)
      const result = await Promise.race([exitPromise, stopPromise])
      const stopped = await cleanup()
      if (result.error) {
        console.error(result.error.message)
        return 1
      }
      return stopped.remaining.length || !stopped.portReleased || stopped.errors?.length ? 1 : result.code
    } finally {
      signals.off('SIGINT', forwardSignal)
      signals.off('SIGTERM', forwardSignal)
      dependencies.shutdownSignal?.removeEventListener('abort', privateShutdown)
      const stopped = await cleanup()
      // A successful cleanup waits for npm's actual exit before the wrapper
      // releases its lease. Failed ownership inspection must report failure;
      // it cannot wait forever on a child it could not safely stop.
      if (!stopped.remaining.length && !stopped.errors?.length) await exitPromise
    }
  }

  console.log(`Local URL: http://localhost:${options.port}`)
  if (!options.noBrowser) openBrowser(options.port)
  return 0
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2)
  const start = async () => {
    const options = parseArgs(args)
    const platform = path.resolve(fileURLToPath(new URL('../../Jenfu-Platform/', import.meta.url)))
    const binding = path.join(platform, '.dev-local-daily.local.json')
    if (options.help || !existsSync(binding) || process.env.ORGMASTER_JENFU_SSO_HANDOFF_MODE === 'on') return run(args)
    if (options.port === DEFAULT_PORT) {
      const { runDailyLocal } = await import(pathToFileURL(path.join(platform, 'scripts', 'dev-local-daily.mjs')).href)
      await runDailyLocal(options.status || options.checkOnly ? ['--status'] : [], platform)
      return 0
    }
    if ([1000, 1020, 1030].includes(options.port)) throw new Error('Use port 12010 for standalone OrgMaster. Daily ports belong to Platform.')
    return run(args)
  }
  start().then((exitCode) => { process.exitCode = exitCode }).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
