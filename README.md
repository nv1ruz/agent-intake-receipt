# Agent Intake Receipt (AIR)

Agent Intake Receipt is an account-free interchange contract for recording how
an observed problem was detected, classified, investigated, and proposed — or
rejected — as a work item, and how strongly each claim it makes is supported.

It is the pre-ticket counterpart to an agent work receipt: a work receipt
attests what was done; an intake receipt attests how the work item came to
exist. It does not require an account, a workspace id, a database row, or any
proprietary runtime. Cross-system identifiers are opaque `{ system, type, id }`
references owned by their producers: messages, logs, traces, code references,
and tracker items are all represented without translation.

The contract knows no producer by name. Between a producer and this contract the
only thing that crosses the boundary is a receipt document.

## Contract

- Schema version: `agent-intake-receipt/v0.1`
- JSON Schema: `schema/agent-intake-receipt.v0.1.schema.json`
  (`$id` `https://agent-intake-receipt.dev/schema/v0.1/agent-intake-receipt.schema.json`)
- Signature profile: `agent-intake-receipt-signature/v0.1`
- Dialect: JSON Schema Draft 2020-12

The required top-level records are:

- `intent`
- `actor`
- `authority`
- `claim`
- `evidence`
- `actions`
- `investigation`
- `outcome`
- `verification`
- `cost`
- `lineage`
- `human_interventions`
- `timestamps`

`integrity` is optional, but when present it always contains `content_hash`;
signatures without that hash are invalid. `extensions` and `provenance` are
optional.

One receipt records **one intake judgment**. A claim is proposed as a candidate,
marked as a duplicate, rejected as noise, or reported as insufficient — or it
is accepted by a human and bound to an external ticket. Rejected and duplicate
units produce receipts too: the negative space stays auditable.

Claim levels, weakest first, enforced by the validator:

`asserted` < `cited` < `corroborated` < `grounded` < `accepted` < `ticketed`

Claiming a level claims every level below it. Self-verification and
self-acceptance cannot support `grounded` or `accepted` for consequential
intake. See [docs/v0.1.md](docs/v0.1.md) for the exact rules.

## TypeScript

```sh
npm install
npm run build
```

```ts
import {
  createAgentIntakeKeyResolver,
  hashAgentIntakeReceiptContent,
  parseAgentIntakeReceipt,
  validateAgentIntakeReceipt,
  verifyAgentIntakeReceiptIntegrity,
  withAgentIntakeReceiptContentHash,
  type AgentIntakeReceipt,
} from '@nv1ruz/agent-intake-receipt';

const result = validateAgentIntakeReceipt(input);
if (!result.ok) {
  console.error(result.issues);
}

const receipt: AgentIntakeReceipt = parseAgentIntakeReceipt(input);
const portable = await withAgentIntakeReceiptContentHash(receipt);
const digest = await hashAgentIntakeReceiptContent(portable);

// Verify content equality and cryptographic validity as separate states.
const report = await verifyAgentIntakeReceiptIntegrity(portable, {
  resolve_public_key: createAgentIntakeKeyResolver({ keys: yourJwks }),
});
```

### Offline verifier

```sh
air-verify receipt.json --key <base64url | hex | key file>
air-verify receipt.json --keys jwks.json --strict --json
```

Exit codes: `0` valid with no integrity failure, `1` invalid receipt, `2`
content-hash or signature failure, `3` `--strict` requirement unmet, `64` usage
error, `70` internal error.

`parseAgentIntakeReceipt` throws `AgentIntakeReceiptValidationError` with
structured issues (RFC 6901 paths, sorted by path, code, then message).
`parseAgentIntakeReceiptJson` additionally rejects duplicate JSON object members
before `JSON.parse` can collapse them.

## Fixtures and conformance

- `fixtures/discord-report.json` — bug candidate from a chat report, `ticketed`
- `fixtures/discord-report.signed.json` — same receipt with content hash and an
  Ed25519 signature (test key material)
- `fixtures/ci-incident.json` — incident candidate from a runtime log, `grounded`
- `fixtures/duplicate-issue.json` — duplicate disposition linked to an open issue
- `fixtures/noise-message.json` — rejected noise, recorded anyway
- `fixtures/invalid-missing-authority.json` — schema-invalid (missing authority)
- `fixtures/invalid-unresolved-evidence.json` — semantic-invalid (evidence id
  does not resolve)
- `conformance/agent-intake-receipt-v0.1-vectors.json` — RFC 8785 canonical
  strings, duplicate-member cases, content hashes, signature payloads,
  validation results, and `air-feed-merkle/v1` roots
- `conformance/agent-intake-receipt-test-key.v0.1.json` — published test key
  material, never for production receipts

`npm run build:vectors` rebuilds the signed fixture, the negative fixtures, and
the conformance vectors from the SDK. The script runs on Node's native
TypeScript type stripping (Node 24+, or Node 22.18+).

## Development

```sh
npm run typecheck
npm test
npm run build
```

## License

Apache-2.0. See [LICENSE](LICENSE).

## What this contract does not carry

Priority, estimates, sprint, assignee, solution, and due dates are decisions of
the host or tracker, not claims about observed reality. The contract records the
intake judgment and, at most, binds the created ticket by reference.
