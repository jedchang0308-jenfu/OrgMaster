import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createReleasePlan, loadProfile } from './lib/dev013-orgmaster-staging-release.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Plan only. Cloud Run remains the single mutation and recovery interface.
export function runRelease(argv = process.argv.slice(2)) {
  if (argv.length !== 2 || argv[0] !== '--request' || !argv[1] || argv[1].startsWith('--')) {
    throw new Error('DEV013_PLAN_ONLY: expected --request <file>')
  }
  const input = { request: argv[1] }
  const request = JSON.parse(fs.readFileSync(path.resolve(root, input.request), 'utf8'))
  const plan = createReleasePlan(request, loadProfile())
  return { executed: false, plan }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    const print = args.length === 3 && args.at(-1) === '--print-command'
    const result = runRelease(print ? args.slice(0, -1) : args)
    if (print) {
      const { command, args: tokens } = result.plan.gcloud
      // Output is for PowerShell and gcloud.cmd. Reject shell metacharacters
      // instead of relying on quoting across multiple command interpreters.
      if (command !== 'gcloud' || !tokens.every(t => typeof t === 'string' && /^[A-Za-z0-9_.,:=/@-]+$/u.test(t))) {
        throw new Error('DEV013_UNSAFE_COMMAND_ARGUMENT')
      }
      console.log('gcloud.cmd ' + tokens.map(t => "'" + t + "'").join(' '))
    } else {
      process.stdout.write(`${JSON.stringify({ status: result.plan.status, operation: result.plan.operation, executed: result.executed, planSha256: result.plan.planSha256, releaseAuthority: false })}\n`)
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
