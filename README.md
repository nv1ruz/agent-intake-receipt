# Agent Intake Receipt (AIR)

Account-free interchange contract for the step before a ticket: how an observed
problem was detected, classified, investigated, and proposed — or rejected — as
a work item, and how strongly the claim is supported. For teams whose agents
turn raw signals (chats, logs, traces) into candidate work items.

- Status: stable — 1.0.0
- Requirements: Node.js ≥ 22
- License: MIT

## Install

```bash
npm install && npm run build
```

Installs the pinned dependencies and builds the SDK and the `air-verify` CLI
into `dist/`. It writes nothing outside the repository and is idempotent.

## Minimal use

```bash
node dist/src/bin.js fixtures/discord-report.signed.json \
  --key 35A_mnfZXYN9K8RT6yM4Ll1pICX5f18MGsD5HCcUG4w --strict
```

Expect `validation: ok (agent-intake-receipt/v1.0)`,
`claim level: ticketed; highest supported: ticketed`, `content hash: verified`,
`signature 0 [air-test-key-1]: verified (attests: observed)` and `exit: 0`.

## Documentation

| I want | Go to |
| --- | --- |
| Contract fields, claim levels, validation issues, signature, verifier | [Reference](docs/REFERENCE.md) |
| Decisions, discarded alternatives, invariants | [Design](docs/DESIGN.md) |
| Rules for changing the code or verifying a change | [Operation](AGENTS.md) |
| What changed in each release | [Changelog](CHANGELOG.md) |

## Scope

- It does not decide priority, estimates, assignment, solution, or due dates.
- It does not create, assign, or close tickets.
- It does not ingest sources; emitting receipts is a producer's job.
