// One trace describes one command. It is evidence, never permission to act.
export const schema = 'agent-trace/v1'
export const lanes = Object.freeze(['ordered', 'independent', 'job'])
export const facts = Object.freeze([
  'saved', 'queued', 'submitted', 'accepted', 'running', 'needs_decision',
  'review', 'unknown', 'incomplete', 'finished', 'failed', 'revoked',
  'reply_missing', 'reply_partial', 'reply_present',
  'conversation_match', 'post_accepted', 'seen_correct'
])
const scopeFields = ['owner', 'device', 'host', 'target', 'command', 'grant']
const integer = n => Number.isSafeInteger(n) && n > 0
const elapsed = n => Number.isSafeInteger(n) && n >= 0
const exact = (obj, keys) => obj !== null && typeof obj === 'object' &&
  Object.getPrototypeOf(obj) === Object.prototype && Object.keys(obj).length === keys.length &&
  keys.every(key => Object.hasOwn(obj, key))

function requireValue(valid, message) {
  if (!valid) throw new TypeError(message)
}

function validateKey(key) {
  requireValue(exact(key, scopeFields) && scopeFields.every(k => integer(key[k])), 'Bad command scope')
}

function orderedEvents({ key, events }) {
  validateKey(key)
  requireValue(Array.isArray(events) && events.length > 0 && events.length <= 2048, 'Bad event count')
  const bySeq = new Map()
  for (const event of events) {
    const fields = ['key', 'seq', 'at_ms', 'fact']
    if (event?.fact === 'seen_correct') fields.push('release_to_seen_ms')
    requireValue(exact(event, fields) && facts.includes(event.fact), 'Bad event shape')
    validateKey(event.key)
    requireValue(scopeFields.every(k => key[k] === event.key[k]), 'Different command scope')
    requireValue(integer(event.seq) && elapsed(event.at_ms), 'Bad event clock')
    if (event.fact === 'seen_correct') {
      requireValue(event.release_to_seen_ms === null || elapsed(event.release_to_seen_ms), 'Invalid device timing')
    }
    const prior = bySeq.get(event.seq)
    requireValue(!prior || (event.fact === prior.fact && event.at_ms === prior.at_ms &&
      event.release_to_seen_ms === prior.release_to_seen_ms), 'Conflicting replay')
    bySeq.set(event.seq, event)
  }
  const sorted = [...bySeq.values()].sort((a, b) => a.seq - b.seq)
  requireValue(sorted[0].fact === 'saved' && sorted[0].at_ms === 0, 'Start at the durable save')
  sorted.forEach((event, i) => {
    requireValue(event.seq === i + 1 && (!i || (event.at_ms >= sorted[i - 1].at_ms &&
      event.fact !== 'saved')), 'Incomplete or inconsistent history')
  })
  return sorted
}

const finalStates = new Set(['finished', 'failed'])
const milestones = ['saved', 'queued', 'submitted', 'accepted', 'running']
const replies = ['unchecked', 'missing', 'partial', 'present']
const labels = {
  saved: 'Saved', queued: 'Queued', submitted: 'Sent to agent', accepted: 'Accepted',
  running: 'Working', needs_decision: 'Needs approval', review: 'Needs review',
  incomplete: 'Incomplete', unknown: 'Outcome unknown', finished: 'Work finished',
  failed: 'Failed'
}

export function project(trace) {
  requireValue(exact(trace, ['schema', 'key', 'lane', 'events']) && trace.schema === schema &&
    lanes.includes(trace.lane), 'Bad trace')
  const events = orderedEvents(trace)
  let execution = 'saved'
  let progress = 0
  let revoked = false
  let ambiguous = false
  let conflict = false
  let correlation = false
  let seen = false
  let evidence = 0
  let submissions = 0
  const issues = new Set()
  const times = { accepted_ms: null, ended_ms: null, posted_ms: null, tta_ms: null }

  for (const { fact, at_ms, release_to_seen_ms } of events) {
    if (fact === 'revoked') revoked = true
    if (fact === 'review') ambiguous = true
    // Strongest recorded evidence for this command. A later cache miss
    // cannot erase a previously observed reply or prove phone delivery.
    if (fact.startsWith('reply_')) evidence = Math.max(evidence, replies.indexOf(fact.slice(6)))
    if (fact === 'conversation_match') correlation = true
    if (fact === 'post_accepted') times.posted_ms ??= at_ms
    if (fact === 'seen_correct') {
      seen = true
      if (release_to_seen_ms !== null) {
        requireValue(times.tta_ms === null || times.tta_ms === release_to_seen_ms, 'Conflicting device timing')
        times.tta_ms = release_to_seen_ms
      }
    }
    if (fact === 'submitted') {
      if (++submissions > 1) issues.add('repeat_submission')
      if (revoked) issues.add('submitted_after_revocation')
      if (ambiguous || execution === 'needs_decision' || execution === 'unknown' ||
          execution === 'incomplete' || finalStates.has(execution)) issues.add('submitted_while_blocked')
    }
    if (fact === 'accepted') times.accepted_ms ??= at_ms
    if (finalStates.has(execution)) {
      if (finalStates.has(fact) && execution !== fact) conflict = true
      continue
    }
    if (finalStates.has(fact)) {
      execution = fact
      times.ended_ms = at_ms
    } else if (['needs_decision', 'unknown', 'incomplete'].includes(fact)) {
      execution = fact
    } else {
      const rank = milestones.indexOf(fact)
      if ((rank > progress && execution !== 'needs_decision') || fact === 'running') {
        progress = rank
        execution = fact
      }
    }
  }

  if (conflict) {
    issues.add('conflicting_results')
    times.ended_ms = null
    execution = 'unknown'
  }
  const delivery = times.posted_ms !== null ? 'accepted' : correlation ? 'conversation' : 'unverified'
  const held = ambiguous || issues.size > 0
  const label = held ? labels.review
    : execution === 'finished' && seen ? 'Answer seen'
    : execution === 'finished' && delivery === 'accepted' ? 'Post accepted'
    : revoked && ['saved', 'queued'].includes(execution) ? 'Access removed'
    : labels[execution]
  return { label, execution, reply: replies[evidence], delivery, seen, revoked, held, submissions, issues: [...issues], ...times }
}

// The provider owns the lease and supplies only a current generation and observations.
// This reports readiness. It never creates, retries or retires a resource.
export const probes = Object.freeze(['machine', 'agent', 'access', 'route'])
export function readiness(key, generation, observations) {
  validateKey(key)
  requireValue(integer(generation) && Array.isArray(observations) &&
    observations.length <= 256, 'Bad probe set')
  const status = new Map()
  for (const check of observations) {
    requireValue(exact(check, ['key', 'generation', 'probe', 'ok']) && integer(check.generation) &&
      probes.includes(check.probe) && typeof check.ok === 'boolean', 'Bad probe')
    validateKey(check.key)
    requireValue(scopeFields.every(k => key[k] === check.key[k]), 'Different connection scope')
    if (check.generation !== generation) continue
    requireValue(!status.has(check.probe), 'Duplicate probe for this generation')
    status.set(check.probe, check.ok)
  }
  const missing = probes.filter(k => !status.has(k))
  const failed = probes.filter(k => status.get(k) === false)
  return { ready: !missing.length && !failed.length, missing, failed }
}
