// Synthetic inputs only. Product code must correlate its own evidence before projecting.
import { schema, project, readiness } from './project.mjs'

export function expand(item, command) {
  const key = { owner: 1, device: 2, host: 3, target: 4, command, grant: 1 }
  if (item.checks) return {
    key,
    generation: item.generation,
    observations: item.checks.map(([generation, probe, ok]) => ({ key: { ...key }, generation, probe, ok }))
  }
  const rows = item.steps.map(([at_ms, fact, timing], i) => ({
    key: { ...key }, seq: i + 1, at_ms, fact,
    ...(timing === undefined ? {} : { release_to_seen_ms: timing })
  }))
  return { schema, key, lane: item.lane, events: item.order ? item.order.map(n => rows[n - 1]) : rows }
}

export function runFixture(item, command) {
  const input = expand(item, command)
  return item.checks ? readiness(input.key, input.generation, input.observations) : project(input)
}
