import { validateReleaseIdentity } from './release-identity-preflight.mjs'
try { console.log(JSON.stringify(validateReleaseIdentity(process.argv[2], process.env))) } catch (error) { console.error(error.message); process.exitCode = 1 }
