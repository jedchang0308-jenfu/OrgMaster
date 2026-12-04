export function relayToken(input: { sourceApp: string; sourceOrigin: string; targetOrigin: string; path: string }, environment?: NodeJS.ProcessEnv): string
export function verifyRelay(request: Request, input: { sourceApp: string; targetApp: string; targetOrigin: string }, environment?: NodeJS.ProcessEnv): boolean
