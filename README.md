# Agent Kit

An offline test kit for one question. **What can the app honestly tell a person about a request?**

A finished turn can have no recorded reply. A messaging service can accept a reply that nobody has seen yet. A person can confirm a correct answer without timing it. The kit keeps those facts separate.

## Try it

Use Node 22.14 or newer. No installs, credentials, servers or model calls.

```sh
node bin/agents.mjs demo
node bin/agents.mjs html > demo.html
node bin/agents.mjs project < fixtures/one.json
```

Open `demo.html` locally. **Three at once** walks through a conversation and two short questions. **Delivery** covers evidence for an answer. **Exceptions** covers unclear speech, a dropped connection and approvals. **Setup** tests whether the current machine, agent, permission and route have all been checked.

[Trace format and adapter rules](CONTRACT.md) · [Example input](fixtures/one.json) · [JSON Schema](schema/trace.json) · [25 examples](fixtures/cases.json)

## Test a change

```sh
node --test test/*.test.mjs
node bin/agents.mjs check
node bin/agents.mjs receipts > run.jsonl
node bin/agents.mjs verify < run.jsonl
```

`verify` reruns the bundled examples and checks that every expected case occurs once. It compares the pins, expectations, outcomes and metrics. It permits different valid evaluation timestamps and run durations. An incomplete, repeated, stale or inconsistent set fails. These records describe fixture results. They provide no proof of a live request or the person who ran a test.

The optional [gate fixture](fixtures/gate.json) describes the aggregate thresholds for integrations. All checks in this repository stand alone. To change a case, update the expectations, scenario buttons and aggregate gate together.

## Integrate a product

1. Choose one request in a disposable fixture. Use synthetic text in the product test. Only numeric references and fixed facts enter the kit.
2. Read the product’s observations without sending or retrying anything. Translate one command at a time, preserving its original scope. Compare the result of `project(trace)` with the product’s own display.
3. Test missing evidence and reversed batches. A result from another request must stay separate. Check source-specific details such as approval expiry, persistence, actual queue ordering and external effects in the product itself.

`src/project.mjs` exports the pure `project` and `readiness` functions. The kit cannot authorize a command, choose an agent, run jobs, provision a VM, infer a human response from delivery, or automatically retry. Keep live connectors, private fixtures and app credentials outside this project.

The CLI returns 0 on success, 1 on failed examples or inconsistent receipts, and 2 on invalid commands or unreadable input. Both stdin modes accept up to 1 MiB of UTF-8. The demo remains local and uses fixed examples.

[Contributing](CONTRIBUTING.md) · [Reporting issues](SECURITY.md) · [MIT license](LICENSE)
