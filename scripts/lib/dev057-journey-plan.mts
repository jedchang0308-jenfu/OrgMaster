import assert from 'node:assert/strict'

const groups = ['base', 'history', 'users'] as const
const entries = ['platform', 'direct'] as const
type Group = typeof groups[number]
type Entry = typeof entries[number]
type Visit = { round: number; group: Group; entry: Entry; temperature: string; warmup: boolean }

// All six orders, paired with their reversals. Each group occupies each
// position twice. Alternate the first entry for each group on each pass.
export function journeyPlan(check: boolean): Visit[][] {
  const orders = check ? [[0, 1, 2]] : [[0, 1, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1], [2, 0, 1], [1, 0, 2]]
  const rounds: Visit[][] = []
  for (const [pass, order] of orders.entries()) {
    for (const group of order) {
      const round = rounds.length + 1
      rounds.push(Array.from({ length: check ? 2 : 10 }, (_, index) => {
        const entry = entries[(index + pass) % 2]
        const warmup = index < 2
        const temperature = (warmup ? 'warmup' : 'measured-' + (index - 1)) + '-' + entry
        return { round, group: groups[group], entry, temperature, warmup }
      }))
    }
  }
  return rounds
}

function distribution(values: number[]) {
  assert.ok(values.every(v => Number.isFinite(v) && v >= 0))
  values.sort((a, b) => a - b)
  const rank = (fraction: number) => values.length >= 20 ? values[Math.ceil(values.length * fraction) - 1] : null
  return { n: values.length, p50: rank(0.5), p95: rank(0.95) }
}

// A timing failure must not suppress the remaining independent measurements.
// Failed, skipped and warmup samples stay in the report, never replaced.
export function summarizeJourneys(plan: Visit[][], states: any[], check: boolean) {
  const scheduled = plan.flat()
  const missing = scheduled.filter(v => !states.some(s => s.round === v.round && s.temperature === v.temperature))
  const rows = groups.flatMap(group => entries.map(entry => {
    const matches = (v: Visit) => v.group === group && v.entry === entry
    const samples = states.filter(matches)
    const successes = samples.filter(s => !s.warmup && s.status === 'PASS')
    const warmups = samples.filter(s => s.warmup)
    const metrics = (key: string) => distribution(successes.map(s => s.metrics[key]))
    const sql = (key: string) => distribution(successes.map(s => s.sql[key]))
    return { group, entry, planned: scheduled.filter(matches).length, attempted: samples.length,
      blocked: missing.filter(matches).length, failures: samples.filter(s => s.status !== 'PASS').length,
      warmups: warmups.length, warmupFailures: warmups.filter(s => s.status !== 'PASS').length,
      responses503: samples.reduce((sum, s) => sum + s.responses503, 0),
      timeouts: samples.filter(s => s.timeout).length, unavailableRedirects: samples.filter(s => s.unavailableRedirect).length,
      measuredSuccesses: successes.length,
      browserMs: { handoff: metrics('handoff'), authorize: metrics('authorize'), callback: metrics('callback'),
        meReady: metrics('meReady'), governanceSession: metrics('governanceSession'), usersHttp: metrics('usersHttp'),
        domReady: metrics('domReady'), allSearch: metrics('allSearch'), aiPdmFilter: metrics('aiPdmFilter'),
        throughFilter: metrics('throughFilter') },
      tokenHeadersMsInsideCallback: metrics('tokenHeaders'),
      sqlWork: { platformCalls: sql('platformCalls'), platformMs: sql('platformMs'), orgCalls: sql('orgCalls'),
        orgMs: sql('orgMs'), pairQueries: sql('pairQueries'), pairMs: sql('pairMs'),
        currentGovernanceMs: sql('currentGovernanceMs'), relationshipsMs: sql('relationshipsMs'), governanceArtifactMs: sql('governanceArtifactMs'),
        allDirectoryMs: sql('allDirectoryMs'), aiPdmDirectoryMs: sql('aiPdmDirectoryMs') } }
  }))
  const gates: { group: Group; entry: Entry; name: string; observed: number | null; maximum: number; pass: boolean }[] = []
  if (!check) for (const row of rows) {
    const { group, entry, browserMs } = row
    const gate = (name: string, observed: number | null, maximum: number) =>
      gates.push({ group, entry, name, observed, maximum, pass: observed !== null && observed <= maximum })
    const timing = (name: string, value: ReturnType<typeof distribution>, p50: number, p95: number) => {
      gate(name + '.p50Ms', value.p50, p50)
      gate(name + '.p95Ms', value.p95, p95)
    }
    timing('allSearch', browserMs.allSearch, 2000, 4000)
    if (entry === 'platform') timing('crossApp', browserMs.allSearch, 1500, 3000)
    timing('aiPdmFilter', browserMs.aiPdmFilter, 500, 1000)
    if (group === 'base') continue
    const base = rows.find(r => r.group === 'base' && r.entry === entry)!.browserMs
    for (const key of ['allSearch', 'throughFilter'] as const) {
      const reference = base[key].p95, value = browserMs[key].p95
      gate(key + '.growthPercent', reference && value !== null ? 100 * (value - reference) / reference : null,
        group === 'history' ? 10 : 20)
    }
  }
  const complete = !missing.length && states.length === scheduled.length && rows.every(r =>
    !r.failures && !r.responses503 && !r.timeouts && !r.unavailableRedirects && r.measuredSuccesses === (check ? 0 : 24))
  return { mode: check ? 'PREFLIGHT_ONLY' : 'MEASURED', planned: scheduled.length, attempted: states.length, missing, rows,
    complete, gates, verdict: !complete ? 'INCOMPLETE' : check ? 'NOT_MEASURED' : gates.every(g => g.pass) ? 'PASS' : 'OVER_LIMIT' }
}
