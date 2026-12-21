export function resolveDevLocalInvocation(args) {
  const mode = args[0]
  if (mode === 'solo' || mode === 'joint') return { entry: '../local-host.mjs', args: [mode === 'solo' ? '--standalone' : '--integrated', ...args.slice(1)] }
  if (mode && !mode.startsWith('-')) throw new Error('DEV_LOCAL_MODE_INVALID: expected solo or joint')
  return { entry: '../local-host.mjs', args: ['--standalone', ...args] }
}
