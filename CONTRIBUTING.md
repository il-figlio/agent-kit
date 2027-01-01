# Contributing to Agent Kit

A good test shows exactly what the user can know from the available evidence.

1. Write a minimal example with invented request IDs, settings and timings. Keep real identifiers, speech and credentials out of examples.
2. State the expected outcome and explain what the evidence cannot establish. Include a missing or out-of-order observation.
3. Run the four [verification commands](README.md#test-a-change) with Node 22.14 or newer. If the example changes a public outcome, update [the contract](CONTRACT.md), bundled fixtures and gate together.

There is no install step. Test results here only describe fixtures. Product adapters own authorization, delivery and any decision to retry.
