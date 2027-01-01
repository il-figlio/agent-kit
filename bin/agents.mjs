#!/usr/bin/env node
import { readSync } from 'node:fs'
import { project } from '../src/project.mjs'
import { evaluate, verify } from '../src/conformance.mjs'
import { render } from '../src/render.mjs'

function run([mode = 'demo', ...extra]) {
  if (extra.length) throw new Error('Arguments')
  if (mode === 'project' || mode === 'verify') {
    const bytes = Buffer.alloc(1024 * 1024 + 1)
    let used = 0
    while (used < bytes.length) {
      const count = readSync(0, bytes, used, bytes.length - used, null)
      if (!count) break
      used += count
    }
    if (used === bytes.length) throw new Error('Oversized')
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used))
    if (mode === 'verify') {
      const receipts = raw.trim().split(/\r?\n/).map(line=>JSON.parse(line))
      if (verify(receipts)) console.log(receipts.length+' unique synthetic cases verified')
      else {
        console.error('Incomplete, repeated or inconsistent fixture receipts.')
        process.exitCode = 1
      }
    } else console.log(JSON.stringify(project(JSON.parse(raw))))
    return
  }
  if (!['demo', 'check', 'receipts', 'html'].includes(mode)) throw new Error('Command')
  const rows = evaluate()
  const failed = rows.filter(r => r.receipt.outcome !== 'pass')
  if (failed.length) process.exitCode = 1
  if (mode === 'receipts') {
    rows.forEach(r => console.log(JSON.stringify(r.receipt)))
    return
  }
  if (mode === 'html') {
    if (failed.length) throw new Error('Demo has failing cases')
    console.log(render(rows))
    return
  }
  if (mode === 'demo') {
    console.log('Agent Kit · Local fixtures\n')
    for (const { item, projection: result } of rows) {
      const status = result.label ?? (result.ready ? 'Ready' : 'Check connection')
      const timed = result.tta_ms == null ? '' : ' · ' + result.tta_ms + ' ms on device'
      console.log(item.name.padEnd(31) + status + timed)
    }
    console.log('')
  }
  for (const { item, receipt } of failed) {
    console.error(item.id, receipt.checks.filter(x => !x.ok).map(x => x.id).join(', '))
  }
  console.log((rows.length - failed.length) + '/' + rows.length + ' synthetic cases passed')
}
try {
  run(process.argv.slice(2))
} catch {
  // Never echo input or private file paths in diagnostics.
  console.error(process.argv[2] === 'project' ? 'Cannot project this trace. Check scope, fields and sequence.'
    : process.argv[2] === 'verify' ? 'Cannot read receipts. Supply one JSON object per line.'
    : 'Use demo, check, receipts, verify, html or project. Verify the fixture files.')
  process.exitCode = 2
}
