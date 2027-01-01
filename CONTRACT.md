# Agent trace v1

Use one record per action or processing stage. A speech worker and an assistant are two distinct targets. If the worker rejects a recording, report the worker outcome. Do not manufacture an assistant submission.

## Input

See [one command](fixtures/one.json) and the [shape](schema/trace.json). The reducer also checks relationships across events that a JSON shape cannot express.

| Field | Meaning |
| --- | --- |
| `schema` | `agent-trace/v1` |
| `key` | Exactly six local integer references for owner, device, host, target, command and grant |
| `lane` | `ordered` for a continuing conversation, `independent` for a separate question, `job` for other work |
| `events` | 1 to 2,048 observations including any repeated copies |
| `events[].key` | The exact original key. Mixing scopes fails the entire trace |
| `seq` | Contiguous sequence in observation order, starting at 1. Repeated observations keep the original sequence |
| `at_ms` | Monotonic elapsed whole milliseconds from the durable save, which must be first and at zero |
| `fact` | One of the fixed facts below |
| `release_to_seen_ms` | Required only for `seen_correct`. A whole number of milliseconds from a single device or explicit `null` for untimed confirmation |

Use positive safe integers for key fields and sequence numbers. Durations allow zero. Adapters allocate fresh mappings for each private comparison. Do not serialize real owner IDs, addresses, provider IDs, prompts, transcripts, results, audio, credentials or grants. A grant reference documents the original scope. It confers no authority.

A producer assigns sequence numbers before delivery. The reducer sorts by sequence and collapses exact duplicate observations. A missing number, conflicting replay, clock regression, new field or incompatible key rejects the trace. If a source clock cannot be aligned, preserve its raw observation in the product and omit the unverified timing from comparisons.

## Evidence

| Facts | What the product observed |
| --- | --- |
| `saved`, `queued`, `submitted`, `accepted`, `running` | A durable record, placement in a queue, an attempt, a confirmed pickup, or work in progress |
| `needs_decision`, `review` | A decision is outstanding, or the request needs human review |
| `unknown`, `incomplete` | Outcome is uncertain, or work started without proof of a finish |
| `finished`, `failed` | A terminal execution result |
| `revoked` | Access was removed. A later receipt cannot restore it |
| `reply_missing`, `reply_partial`, `reply_present` | Strongest locally observed reply evidence. Emit present only for a complete recorded reply |
| `conversation_match` | A post in the same conversation. Attribution to this request remains unproven |
| `post_accepted` | The platform acknowledged a post matched to this request |
| `seen_correct` | A person confirmed seeing the correct result. The report can arrive late |

**Separate clocks.** `accepted_ms`, `ended_ms` and `posted_ms` are relative to save. `tta_ms` measures release to useful reply on the device. An untimed confirmation yields `seen: true` and `tta_ms: null`. A later matching timed observation can fill that value. Conflicting device times are rejected. Server timestamps, model duration and app-to-server round trips cannot substitute for phone timing.

**Interpret the result.** Read `execution`, `reply`, `delivery`, `seen` and `revoked` independently. The label summarizes only one point. Unchecked reply history differs from checked history with a missing reply. A cache miss never erases a previously observed reply. A late execution update cannot reopen a terminal result. Opposing terminal outcomes produce an unknown state and a review flag.

**No actions.** `held` means explicit review or a detected inconsistency, including an extra submission or submission after revocation. A false flag is never approval to proceed. An unresolved decision, incomplete work or an unknown outcome can still require waiting. Reconcile using the original source and original command identity. Never use the display result as a retry, permission, routing or billing decision.

## Readiness

Call `readiness(key, generation, observations)` with a positive generation chosen by the provider adapter. Each of at most 256 observations has exactly `key`, `generation`, `probe` and boolean `ok`. The four probes are `machine`, `agent`, `access` and `route`. Only current successes for all four return ready. A different scope or duplicate current probe rejects the set. Other generations cannot fill a gap.

The product owns leases, probe freshness, approvals, capabilities, limits and resource cleanup. A successful fixture does not certify a provider integration.

## Grading

`kit-receipt/v1` belongs to the offline fixture grader. The harness records input pins, checks, outcomes, synthetic example metrics and evaluation duration. It never turns a live command trace into a test receipt. Do not use evaluation duration as product latency.
