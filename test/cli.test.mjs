import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cases } from '../src/conformance.mjs'
import { project } from '../src/project.mjs'
import { expand } from '../src/fixtures.mjs'

const bin = fileURLToPath(new URL('../bin/agents.mjs', import.meta.url))
const example = readFileSync(new URL('../fixtures/one.json', import.meta.url), 'utf8')
const call = (mode, input) => spawnSync(process.execPath, [bin, mode], { input, encoding: 'utf8', timeout: 5000 })

test('Project one fixture from stdin', () => {
  const { status, stdout } = call('project', example)
  assert.equal(status, 0)
  assert.deepEqual(JSON.parse(stdout), project(JSON.parse(example)))
})

test('Diagnostics hide rejected text and never return partial results', () => {
  for (const input of ['example-private-value', '{"audio":"example-private-value"}',
    example + example, 'x'.repeat(1024 * 1024 + 1), Buffer.from([0xc0, 0xc1])]) {
    const r = call('project', input)
    assert.equal(r.status, 2)
    assert.equal(r.stdout, '')
    assert.match(r.stderr, /^Cannot project this trace\./)
    assert.doesNotMatch(r.stderr, /example-private-value/)
  }
})

test('Eval records cover each synthetic case exactly once and contain no session data', () => {
  const run = call('receipts')
  assert.equal(run.status, 0)
  const records = run.stdout.trim().split('\n').map(line => JSON.parse(line))
  const gate = JSON.parse(readFileSync(new URL('../fixtures/gate.json', import.meta.url), 'utf8'))
  assert.equal(records.length, gate.thresholds.find(t => t.metric === 'passed').value)
  assert.deepEqual(records.map(r => r.case), cases.map(c => c.id))
  assert.equal(new Set(records.map(r => r.case)).size, records.length)
  for (const r of records) {
    assert.equal(r.schema, 'kit-receipt/v1')
    assert.equal(r.kit, 'agent-kit')
    assert.ok(r.tags.includes('synthetic'))
    assert.equal(r.attempt, 1)
    assert.equal(r.outcome, 'pass')
    assert.ok(r.checks.length > 0 && r.checks.every(c => c.ok))
    assert.equal(r.violations.length, 0)
    assert.deepEqual(r.inputs, records[0].inputs)
    assert.match(r.inputs.harness_sha256,/^[a-f0-9]{64}$/)
    assert.ok(Number.isFinite(Date.parse(r.started_at)) && r.seconds >= 0)
    assert.ok(Object.values(r.metrics).every(x => x === null || Number.isFinite(x)))
    assert.doesNotMatch(JSON.stringify(r), /"key"|"events"|"output"|"grant"|"device"|"owner"/)
  }
})

test('Every example in the offline lab is backed by the CLI result', () => {
  const run = call('html')
  assert.equal(run.status, 0)
  assert.match(run.stdout,/default-src 'none'/)
  assert.doesNotMatch(run.stdout, /%%DATA%%|https?:\/\/|localStorage|fetch\(|XMLHttpRequest/)
  const data = JSON.parse(run.stdout.match(/id="content">([^<]+)<\/script>/)[1])
  assert.deepEqual(data.rows.map(r => r.id), cases.map(c => c.id))
  const byId = new Map(data.rows.map(r => [r.id, r.result]))
  cases.forEach((item,i) => {
    if (!item.checks) assert.deepEqual(byId.get(item.id), project(expand(item,i + 1)))
  })
  assert.deepEqual(data.snapshots[0].map(r => r.result.label), ['Working','Working','Working'])
  assert.deepEqual(data.snapshots.at(-1).map(r => r.result.label), ['Needs approval','Post accepted','Answer seen'])
})

test('Unknown commands fail without reflecting arguments', () => {
  const r=call('sensitive-example')
  assert.equal(r.status, 2)
  assert.doesNotMatch(r.stderr, /sensitive-example/)
})

test('Verify requires one matching receipt for every bundled case', () => {
  const run = call('receipts')
  const rows = run.stdout.trim().split('\n').map(x => JSON.parse(x))
  const check = list => call('verify', list.map(x=>JSON.stringify(x)).join('\n')+'\n')
  const differentOrder = check([...rows].reverse())
  assert.equal(differentOrder.status,0)
  assert.match(differentOrder.stdout, /unique synthetic cases verified/)
  for (const list of [rows.slice(1), [...rows,rows[0]], [rows[1],...rows.slice(1)]]) {
    assert.equal(check(list).status,1)
  }
  for (const bad of [{seconds:-2}, {started_at:'now'}, {kit:'other'}, {attempt:2},
    {checks:[]}, {outcome:'task_failed'}, {metrics:{fixture_tta_ms:1}}, {inputs:{format:'other'}},
    {body:'example-private-value'}]) {
    const r = check([{...rows[0],...bad},...rows.slice(1)])
    assert.equal(r.status,1)
    assert.doesNotMatch(r.stderr+r.stdout,/example-private-value/)
  }
  for (const invalid of ['{','example-private-value','x'.repeat(1024*1024+1)]) {
    const r = call('verify',invalid)
    assert.equal(r.status,2)
    assert.doesNotMatch(r.stderr+r.stdout,/example-private-value/)
  }
})
