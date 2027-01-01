import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { runFixture } from './fixtures.mjs'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const sha = data => createHash('sha256').update(data).digest('hex')
const vectors = read('../fixtures/cases.json')
export const cases = JSON.parse(vectors)
const pins = {
  format: 'agent-trace/v1',
  cases_sha256: sha(vectors),
  harness_sha256: sha([read('./project.mjs'), read('./fixtures.mjs'), read('./conformance.mjs')].join('\n'))
}

// Only evaluate bundled synthetic cases. Untrusted customer traces never enter the grading path.
export function evaluate() {
  const ids = new Set()
  return cases.map((item, i) => {
    if (ids.has(item.id) || !/^[a-z-]+$/.test(item.id)) throw new Error('Invalid fixture ID')
    ids.add(item.id)
    const started_at = new Date().toISOString()
    const start = performance.now()
    const projection = runFixture(item, i + 1)
    const checks = Object.entries(item.expected).map(([id, value]) => ({
      id, kind: 'expected', ok: isDeepStrictEqual(projection[id], value)
    }))
    if (!checks.length) throw new Error('Missing expectations')
    const seconds = (performance.now() - start) / 1000
    const receipt = {
      schema: 'kit-receipt/v1', kit: 'agent-kit', candidate: 'projection-v1',
      case: item.id, tags: ['synthetic', item.lane ?? 'readiness'], inputs: pins, attempt: 1,
      started_at, seconds, outcome: checks.every(c => c.ok) ? 'pass' : 'task_failed',
      checks, violations: [], metrics: {
        fixture_submissions: projection.submissions ?? null,
        fixture_tta_ms: projection.tta_ms ?? null,
        fixture_accepted_ms: projection.accepted_ms ?? null
      }
    }
    return { item, projection, receipt }
  })
}

// Recheck the exact case set and all deterministic grading fields. Evaluation wall times
// vary each run. This checks reproducibility, not the identity of whoever ran the tests.
export function verify(receipts) {
  const expected = new Map(evaluate().map(({receipt}) => [receipt.case,receipt]))
  if (!Array.isArray(receipts) || receipts.length !== expected.size) return false
  for (const row of receipts) {
    const original = expected.get(row?.case)
    if (!original || original.outcome !== 'pass' || typeof row.started_at !== 'string' ||
        !Number.isFinite(Date.parse(row.started_at)) ||
        new Date(row.started_at).toISOString() !== row.started_at ||
        !Number.isFinite(row.seconds) || row.seconds < 0) return false
    const comparison = { ...original, started_at: row.started_at, seconds: row.seconds }
    if (!isDeepStrictEqual(row, comparison)) return false
    expected.delete(row.case)
  }
  return expected.size === 0
}
