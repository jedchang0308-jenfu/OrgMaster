import { resolveDevLocalInvocation } from './lib/dev-local-invocation.mjs'
const invocation = resolveDevLocalInvocation(process.argv.slice(2))
process.argv = [process.argv[0], process.argv[1], ...invocation.args]
await import(new URL(invocation.entry, new URL('./lib/', import.meta.url)))
