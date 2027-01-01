import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project, readiness, lanes, facts, probes, schema } from '../src/project.mjs'
import { expand } from '../src/fixtures.mjs'
import { cases, evaluate } from '../src/conformance.mjs'

const fixture = id => expand(cases.find(c => c.id === id), 1)
const trace = (...steps) => expand({ steps: ['saved', ...steps].map((s, i) => [i, s]), lane: 'ordered' }, 1)
const report = input => readiness(input.key, input.generation, input.observations)

for (const { item, receipt } of evaluate()) {
  test('Fixture · ' + item.name, () => {
    assert.equal(receipt.outcome, 'pass', JSON.stringify(receipt.checks.filter(c => !c.ok)))
  })
}

test('The published shape and implementation use the same enums', () => {
  const json = JSON.parse(readFileSync(new URL('../schema/trace.json', import.meta.url)))
  assert.equal(json.title, schema)
  assert.deepEqual(json.properties.lane.enum, lanes)
  assert.deepEqual(json.$defs.event.properties.fact.enum, facts)
  assert.deepEqual(json.$defs.key.required.sort(), Object.keys(fixture('lost').key).sort())
})

test('Replay cannot count a submission twice, even with out-of-order batches', () => {
  for (const { id } of cases.filter(s => s.lane)) {
    const input = fixture(id)
    const prior = structuredClone(input)
    const doubled = [...input.events, ...input.events].reverse()
    assert.deepEqual(project({ ...input, events: doubled }), project(input))
    assert.deepEqual(input, prior)
  }
})

test('Each command scope field is required on every observation and probe', () => {
  for (const field of Object.keys(fixture('queued').key)) {
    const input = fixture('on-device')
    input.events.at(-1).key[field] += 1
    assert.throws(() => project(input), /scope/)
    const ready = fixture('connected')
    ready.observations.at(-1).key[field] += 1
    assert.throws(() => report(ready), /scope/)
    const missing = fixture('queued')
    delete missing.key[field]
    assert.throws(() => project(missing), /scope/)
  }
})

test('Reject extra data at every boundary without reflecting it back', () => {
  const input = fixture('agent-accepted')
  for (const obj of [input, input.key, input.events[0], input.events[1].key]) {
    for (const field of ['message', 'path', 'result', 'audio', 'credential']) {
      obj[field] = 'test-content'
      assert.throws(() => project(input), e => e instanceof TypeError && !e.message.includes('test-content'))
      delete obj[field]
    }
  }
  assert.ok(!Object.hasOwn(project(input), 'key'))
  const r = fixture('connected')
  r.observations[1].body = 'test-content'
  assert.throws(() => report(r))
})

test('Wrong versions, lanes, conflicting seq numbers and gaps fail closed', () => {
  const t = fixture('agent-accepted')
  assert.throws(() => project({ ...t, schema: 'kit-receipt/v1' }))
  assert.throws(() => project({ ...t, lane: 'no-auth' }))
  for (const bad of [null, 1, 'x', [], {}, undefined]) assert.throws(() => project(bad))
  const events = t.events
  for (const mutated of [[], events.slice(1), [events[0], events[2]],
    [...events, { ...events[2], at_ms: 150 }],
    [...events, { ...events[2], fact: 'finished' }],
    [...events, { ...events[0], seq: 4, at_ms: 400 }],
    [events[0], { ...events[1], fact: 'invented' }],
    new Array(2049).fill(events[0])]) {
    assert.throws(() => project({ ...t, events: mutated }))
  }
})

test('Only a valid observation on a single device contributes time to act', () => {
  const input = fixture('on-device')
  const last = input.events.at(-1)
  for (const number of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '33', undefined]) {
    last.release_to_seen_ms = number
    assert.throws(() => project(input))
  }
  last.release_to_seen_ms = 0
  assert.equal(project(input).tta_ms, 0)
  const copy = { ...last, release_to_seen_ms: 2 }
  input.events.push(copy)
  assert.throws(() => project(input), /Conflicting replay/)
  const agent = fixture('agent-accepted')
  agent.events.at(-1).release_to_seen_ms = 10
  assert.throws(() => project(agent))
  assert.equal(project(trace('submitted', 'accepted', 'finished', 'post_accepted')).tta_ms, null)
})

test('An untimed confirmation counts as seen and never as zero latency', () => {
  const input = fixture('untimed')
  const first = project(input)
  assert.equal(first.seen, true)
  assert.equal(first.tta_ms, null)
  const last = input.events.at(-1)
  input.events.push({ ...last, seq: last.seq+1, at_ms: 5000, release_to_seen_ms: 6200 })
  assert.equal(project(input).tta_ms, 6200)
  input.events.push({ ...last, seq: last.seq+2, at_ms: 5100, release_to_seen_ms: 6100 })
  assert.throws(() => project(input), /Conflicting device timing/)
  const bad = fixture('untimed')
  delete bad.events.at(-1).release_to_seen_ms
  assert.throws(() => project(bad))
})

test('Negative, relative, fractional and decreasing clocks cannot be combined', () => {
  for (const [index, value] of [[0,1], [1,-1], [2,0], [1,'0'], [2,NaN], [2,5.4]]) {
    const t = fixture('agent-accepted')
    t.events[index].at_ms = value
    assert.throws(() => project(t))
  }
})

test('Late evidence is useful without reopening or granting access', () => {
  const p = project(trace('submitted', 'accepted', 'unknown', 'revoked', 'finished', 'conversation_match'))
  assert.equal(p.revoked, true)
  assert.equal(p.delivery, 'conversation')
  assert.equal(p.execution, 'finished')
  assert.equal(p.posted_ms, null)
  const unsafe = project(trace('revoked', 'submitted', 'finished'))
  assert.deepEqual(unsafe.issues, ['submitted_after_revocation'])
  assert.equal(unsafe.held, true)
  assert.equal(unsafe.label, 'Needs review')
  assert.equal(project(trace('needs_decision', 'queued', 'accepted')).label, 'Needs approval')
  for (const fact of ['needs_decision','unknown','review','incomplete','finished','failed']) {
    assert.equal(project(trace(fact, 'submitted')).held, true)
  }
})

test('Recorded content, delivery and visibility are independent', () => {
  for (const reply of ['missing', 'partial', 'present']) {
    const r = project(trace('submitted', 'finished', 'reply_' + reply, 'reply_missing'))
    assert.equal(r.reply, reply)
    assert.equal(r.execution, 'finished')
    assert.equal(r.delivery, 'unverified')
    assert.equal(r.tta_ms, null)
    assert.equal(r.seen, false)
  }
  const r = project(trace('running', 'reply_present', 'conversation_match'))
  assert.equal(r.execution, 'running')
  assert.equal(r.delivery, 'conversation')
  assert.equal(r.ended_ms, null)
  assert.equal(project(fixture('untimed')).reply, 'unchecked')
  assert.equal(project(trace('post_accepted')).reply, 'unchecked')
})

test('Shared conversation evidence never becomes request proof by repetition', () => {
  const p = project(trace('submitted', 'accepted', 'conversation_match', 'conversation_match'))
  assert.equal(p.delivery, 'conversation')
  assert.equal(p.posted_ms, null)
  assert.equal(p.label, 'Accepted')
  const late = project(trace('accepted', 'conversation_match', 'finished', 'post_accepted', 'conversation_match'))
  assert.equal(late.delivery, 'accepted')
  assert.equal(late.posted_ms, 4)
  assert.equal(late.seen, false)
})

test('Approval and unknown outcomes never count as completion', () => {
  for (const end of ['needs_decision','review','unknown','incomplete','conversation_match','post_accepted']) {
    const p = project(trace('submitted','accepted','running',end))
    assert.equal(p.ended_ms, null)
    assert.equal(p.seen, false)
  }
})

test('Readiness needs every current successful check for this connection', () => {
  const t = fixture('connected')
  for (let mask = 0; mask < 16; mask++) {
    const observations = t.observations.map((o,i) => ({ ...o, ok: Boolean(mask & (1 << i)) }))
    assert.equal(readiness(t.key,t.generation,observations).ready, mask === 15)
  }
  assert.deepEqual(readiness(t.key,t.generation + 1,t.observations).missing,probes)
  assert.throws(() => readiness(t.key,0,t.observations))
  assert.throws(() => readiness(t.key,2,[...t.observations,t.observations[0]]))
  for (const change of [{ probe: 'unexpected' }, { ok: 1 }, { generation: -1 }]) {
    assert.throws(() => readiness(t.key,2,[{ ...t.observations[0], ...change }]))
  }
})
