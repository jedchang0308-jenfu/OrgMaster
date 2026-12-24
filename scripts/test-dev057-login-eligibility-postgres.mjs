import { withLoginEligibilityFixture } from './lib/dev057-login-eligibility-fixture.mjs'
import { verifyLoginEligibility } from './lib/dev057-login-eligibility-cases.mjs'

await withLoginEligibilityFixture(async fixture => {
  console.log(JSON.stringify({postgres:fixture.handle.serverVersion,...await verifyLoginEligibility(fixture)}))
})
