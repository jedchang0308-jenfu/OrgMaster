export function resolveLocalHostMode(args, configuredMode = 'standalone') {
  if (args.includes('--integrated') && args.includes('--standalone')) throw new Error('LOCAL_HOST_MODE_CONFLICT')
  if (!['standalone', 'integrated'].includes(configuredMode)) throw new Error('LOCAL_HOST_MODE_INVALID')
  if (args.includes('--standalone') && configuredMode !== 'standalone') throw new Error('LOCAL_HOST_STANDALONE_BINDING_INVALID')
  if (args.includes('--integrated') && configuredMode !== 'integrated') throw new Error('LOCAL_HOST_INTEGRATED_BINDING_INVALID')
  return configuredMode
}
