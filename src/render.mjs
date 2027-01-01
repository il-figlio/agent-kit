import { readFileSync } from 'node:fs'
import { project } from './project.mjs'
import { expand } from './fixtures.mjs'

// Fixed story moments, projected by the same function as the CLI. All inputs are synthetic.
const burst = [
  ['Plan', 'ordered', [[0, 'saved'], [8, 'submitted'], [52, 'accepted'], [60, 'running'], [3000, 'needs_decision']]],
  ['Definition', 'independent', [[0, 'saved'], [4, 'submitted'], [18, 'accepted'], [28, 'running'], [1600, 'finished'], [1790, 'post_accepted']]],
  ['Calculation', 'independent', [[0, 'saved'], [12, 'submitted'], [19, 'accepted'], [26, 'running'], [820, 'finished'], [901, 'post_accepted'], [3800, 'seen_correct', 6040]]]
]
function snapshots() {
  return [100, 1000, 2000, 4000].map(elapsed => burst.map(([name, lane, steps], i) => {
    const trace = expand({ lane, steps: steps.filter(([at]) => at <= elapsed) }, i + 1)
    return { name, lane, result: project(trace) }
  }))
}
export function render(rows) {
  const content = {
    snapshots: snapshots(),
    rows: rows.map(({ item: { id, name, lane }, projection }) => ({ id, name, lane, result: projection }))
  }
  const json = JSON.stringify(content).replaceAll('<', '\\u003c')
  return readFileSync(new URL('./template.html', import.meta.url), 'utf8').replace('%%DATA%%', () => json)
}
