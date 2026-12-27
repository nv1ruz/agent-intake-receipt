# Reference: Agent Intake Receipt

v1.0 is the first stable version of the Agent Intake Receipt contract.
It records how an observed problem was detected, classified, investigated, and
proposed — or rejected — as a work item, with the strength of every claim made
explicit and the whole record verifiable offline.

- Schema version: `agent-intake-receipt/v1.0`
- JSON Schema: `schema/agent-intake-receipt.v1.0.schema.json`
  (`$id` `https://raw.githubusercontent.com/nv1ruz/agent-intake-receipt/v1.0.0/schema/agent-intake-receipt.v1.0.schema.json`)
- Dialect: JSON Schema Draft 2020-12
- Signature profile: `agent-intake-receipt-signature/v1.0`

> Manual reference. Update it in the same change that touches the schema,
> validator, or verifier contract. Generated artifacts (fixtures and conformance
> vectors) live in `fixtures/` and `conformance/` and are rebuilt with
> `npm run build:vectors`.

What the contract deliberately leaves out (priority, estimates, assignment,
solutions) is a decision: see [DESIGN.md](DESIGN.md#non-goals).

## Contents

- [Required top-level records](#required-top-level-records)
- [Dispositions](#dispositions)
- [Evidence origin and coverage](#evidence-origin-and-coverage)
- [Claim levels](#claim-levels)
- [Validation issues](#validation-issues)
- [Integrity](#integrity)
- [Feed commitments](#feed-commitments-air-feed-merkelv1)
- [Offline verifier](#offline-verifier)
- [Extensions and versioning](#extensions-and-versioning)
- [Examples](#examples)

## Required top-level records

| Record | What it holds |
| --- | --- |
| `schema_version` | `agent-intake-receipt/v1.0` |
| `receipt_id` | Producer-owned identity of this receipt |
| `intent` | What the intake was asked to do: `summary`, optional `scope` (project, sources, window), `consequential` (default `true`) |
| `actor` | Who produced the receipt: agent, service, or human; model and runtime when relevant |
| `authority` | What the producer was allowed to do — actions, resources, constraints, approvals |
| `claim` | The extracted claim: `statement`, closed `class` (`bug`, `feature`, `question`, `docs_gap`, `incident`), optional `reported_as`, `component` |
| `evidence[]` | At least one cited source: `id`, `kind`, `origin`, `summary`, optional `ref` (opaque `{system,type,id}`), `excerpt`, `digest`, `author`, `observed_at` |
| `actions[]` | What the producer did: search, read, classify, verify; with `status` and optional `coverage` |
| `investigation` | `verdict` (`located`, `absent`, `unclear`), `findings[]` with references into the system of record, `related[]` (duplicate, related, supersede) |
| `outcome` | `disposition`, `summary`, optional `claim_level`, `candidate`, `acceptance`, `ticket`, `missing` |
| `verification` | `status`, `method`, `checks[]` with a verifier and its evidence source, `evidence_ids` |
| `cost` | Currency, total, optional usage, components and human minutes |
| `lineage` | `run_ref`, `parent_receipt_refs[]`, `references[]`, optional `feed_commitments[]` |
| `human_interventions[]` | Human touch points: `approval`, `rejection`, `correction`, `input`, `review`, `escalation`, `override`, `other` |
| `timestamps` | `started_at`, `completed_at`, `issued_at`, optional `duration_ms` |

Optional top-level records are `integrity` (content hash and signatures),
`extensions` (namespaced objects only) and `provenance` (per-field basis).

## Dispositions

`outcome.disposition` says what intake did with the claim. Every evaluated unit
leaves a receipt — a rejected or duplicate claim is recorded, not discarded
silently.

| Disposition | Meaning | Required support |
| --- | --- | --- |
| `candidate` | Proposed as a new work item | `outcome.candidate` |
| `duplicate` | Already tracked elsewhere | `investigation.related[]` with relationship `duplicate_of` |
| `noise` | Evaluated and rejected; no work item warranted | — |
| `insufficient` | Cannot become a work item without more information | non-empty `outcome.missing[]` |

`claim_level` is only allowed with `disposition: candidate`. Leaving it out
makes no claim about the strength of the candidate.

## Evidence origin and coverage

`evidence[].origin` says how a fact is known:

| Origin | Meaning |
| --- | --- |
| `system_of_record` | Recorded by a system that holds the fact: runtime log, trace, API response, repository state |
| `human_attestation` | A person described it; the quote is cited |
| `producer_inference` | The producer inferred it; no one reported it |

`actions[].coverage` mirrors the work-receipt vocabulary: `enforced` (passed
through a control point that could have blocked and recorded it),
`observed_only` (recorded by a system other than the actor that could not block
it), `outside_coverage` (known only from the actor's own report). Leaving it
out makes no claim.

## Claim levels

The ladder is ordered, weakest first:

`asserted` < `cited` < `corroborated` < `grounded` < `accepted` < `ticketed`

Claiming a level claims every level below it. The validator requires the
supporting fields of every level up to and including the one claimed.

| Level | The receipt must contain | Issue when it does not |
| --- | --- | --- |
| `asserted` | Nothing beyond a valid receipt with a claim. | — |
| `cited` | At least one `evidence[]` entry with both `ref` and a non-empty `excerpt`. | `semantic.claim_level_unsupported` at `/evidence` |
| `corroborated` | At least two independent cited sources. Sources are independent when they differ by author identity (`author.type` + `author.id`) or, without an author, by reference identity (`ref.system`, `ref.type`, `ref.id`). | `semantic.claim_level_unsupported` at `/evidence` |
| `grounded` | `investigation.verdict` is `located` or `absent`; at least one finding; `verification.status` is `passed` or `partial`; and at least one qualifying check — `status: passed`, at least one evidence id, a verifier, and for consequential intake a verifier whose identity is not the receipt actor. | `semantic.claim_level_unsupported` at `/investigation/verdict`, `/investigation/findings`, `/verification/status`, or `/verification/checks`; `semantic.self_verification` at the check's verifier |
| `accepted` | `outcome.acceptance` with `status: accepted`, `occurred_at`, and an `actor` of type `human` who is not the receipt actor. | `semantic.claim_level_unsupported` at `/outcome/acceptance`; `semantic.self_acceptance` at `/outcome/acceptance/actor` |
| `ticketed` | `outcome.ticket` with an external ticket reference and its `created_at`. | `semantic.claim_level_unsupported` at `/outcome/ticket` |

`highestSupportedAgentIntakeClaimLevel(receipt)` returns the strongest level
the receipt's fields support, whatever it claims; producers can use it to pick
a level and hosts can re-derive one. `agentIntakeClaimLevelIssues(receipt,
level)` lists what is missing for a given level.

### Self-verification

A check's **verifier** is `verification.checks[i].verifier.actor` when present,
otherwise `verification.verifier`. Two actors are the **same identity** when
their `type` and `id` are both equal; `display_name`, `model`, and `runtime` are
ignored, so renaming an agent does not make it independent.

Intake is **consequential** unless the producer sets `intent.consequential` to
`false`. That default is deliberate: a receipt must opt out, in a signed field,
before a self-check can count. For consequential intake, a check whose verifier
is the receipt actor cannot support `grounded`. It may still be recorded and
still counts toward `verification.status`; it is just not the independent check
the claim needs. If every passed check is self-verified, the validator reports
`semantic.self_verification`.

Acceptance must come from a human who is not the producer. An agent accepting
the candidate, or the producer accepting its own claim as a human, is
`semantic.self_acceptance`.

## Validation issues

Issues carry an RFC 6901 path, a code, and a message. They are sorted by path,
code, then message; at most 100 are returned, with `issue_count` and
`issues_truncated` reporting the full count. Input guards and schema checks fail
fast at the first violation; semantic checks return every finding.

| Code | Raised when | Path | To resolve |
| --- | --- | --- | --- |
| `input.structure_limit` | Input nests deeper than 64 levels or visits more than 50,000 JSON nodes | root | Reduce nesting or size |
| `schema.required` | A required member is missing | The missing member | Add it |
| `schema.additional_properties` | A member is not allowed at that level | The extra member | Remove it, or move producer data to `extensions` |
| `schema.property_names` | An `extensions` key is not a dotted `<namespace>/<version>` | The offending key | Rename it, e.g. `org.example.triage/v1` |
| `schema.<keyword>` | Any other JSON Schema violation (`enum`, `const`, `type`, `pattern`, `format`, `minLength`, `oneOf`, …) | The failing value | Fix the value; the schema is the field reference |
| `semantic.duplicate_id` | An id repeats across `evidence`, `actions`, `verification.checks`, `human_interventions`, or `candidate.criteria` | `<collection>/{i}/id` | Use one id per record |
| `semantic.unresolved_evidence_ref` | Any `evidence_ids` entry does not resolve inside the receipt | The failing `evidence_ids/{j}` | Cite an existing `evidence[].id` |
| `semantic.timestamp_order` | A timestamp breaks the ordering rules below | The offending timestamp (or `/timestamps`) | Order timestamps into the run window |
| `semantic.candidate_support` | `disposition: candidate` without `outcome.candidate` | `/outcome/candidate` | Add the candidate draft or change the disposition |
| `semantic.duplicate_support` | `disposition: duplicate` without a `duplicate_of` relation | `/investigation/related` | Link the tracked item or change the disposition |
| `semantic.insufficient_support` | `disposition: insufficient` without a non-empty `outcome.missing` | `/outcome/missing` | List what is missing |
| `semantic.claim_level_unsupported` | The receipt does not support the claimed level or a level below it; or `claim_level` appears on a non-`candidate` disposition | The missing field, or `/outcome/claim_level` | Drop the claim, raise the support, or lower the level |
| `semantic.self_verification` | A check verified by the receipt actor is the only support for `grounded` on consequential intake | The check's verifier | Have a different verifier check it, or set `intent.consequential: false` |
| `semantic.self_acceptance` | `outcome.acceptance.actor` is not a `human` or is the receipt actor | `/outcome/acceptance/actor` | Accept with a human who is not the producer |
| `semantic.duplicate_feed_id` | Two `lineage.feed_commitments[]` entries share a `feed_id` | `/lineage/feed_commitments/{i}/feed_id` | Keep one commitment per feed |

Timestamp ordering (`semantic.timestamp_order`):

- `timestamps.started_at <= completed_at <= issued_at`
- `evidence[].observed_at` may predate the run but not `issued_at`
- `actions[].started_at/completed_at`, `verification.verified_at`,
  `human_interventions[].occurred_at`, `outcome.acceptance.occurred_at`, and
  `outcome.ticket.created_at` must lie within `[started_at, issued_at]`
- `action.completed_at >= action.started_at`
- `ticket.created_at >= acceptance.occurred_at`
- An RFC 3339 leap second (`23:59:60Z`) is ordered as the first second of the
  next minute

Raw-text boundaries must reject duplicate JSON object members before
`JSON.parse` can collapse them: use `parseAgentIntakeReceiptJson` or
`assertAgentIntakeReceiptJsonHasUniqueMembers`, which throw
`AgentIntakeReceiptDuplicateMemberError`.

## Integrity

`integrity` is optional, but when present it always contains `content_hash`;
signatures without that hash are invalid.

- **Content hash** — SHA-256 over the UTF-8 bytes of RFC 8785 canonical JSON for
  the receipt with the entire root `integrity` property omitted. `algorithm` is
  `sha-256` or `sha256`; `encoding` is `hex` (default), `base64`, or
  `base64url`. Conforming canonicalization rejects cycles, sparse arrays,
  non-finite numbers, non-plain objects, `undefined` members, and unpaired
  UTF-16 surrogates. Numbers follow the ECMAScript `Number::toString`
  representation RFC 8785 requires.
- **Verification report** — `verifyAgentIntakeReceiptIntegrity` returns content
  equality and cryptographic validity as separate states and has no aggregate
  `valid` boolean. Content states: `not_present`, `verified`, `mismatch`,
  `malformed`, `unsupported`. Signature states: `verified`, `invalid`,
  `unsupported`, `malformed`, `not_checked`, `error`. Signer trust is never
  evaluated; key resolution and trust are consumer policy.
- **Signature profile** `agent-intake-receipt-signature/v1.0` — Ed25519 with a
  canonical unpadded base64url 64-byte signature (`^[A-Za-z0-9_-]{85}[AQgw]$`).
  The signed message is the UTF-8 encoding of RFC 8785 canonical JSON with this
  semantic shape:

```json
{
  "content_hash": {
    "algorithm": "sha-256",
    "value": "lowercase 64-character hex"
  },
  "profile": "agent-intake-receipt-signature/v1.0",
  "protected": {
    "algorithm": "ed25519",
    "encoding": "base64url",
    "key_id": "producer-owned key reference",
    "signed_at": "optional protected timestamp",
    "signer": "optional protected AgentIntakeActor",
    "attests": "optional protected attestation: ingested | observed"
  }
}
```

  The declared `integrity.content_hash` is bound into the payload: its
  algorithm is normalized to `sha-256` and its value to lowercase hex
  regardless of how the receipt spelled or encoded it. `attests` says what the
  signature means: `ingested` attests custody of the bytes; `observed` attests
  that the signer itself observed the facts the receipt states; absent makes no
  statement. `withAgentIntakeReceiptContentHash` removes existing signatures by
  default because rehashing makes them stale; pass `{ preserve_signatures: true }`
  only when the caller has proved they still cover identical content.

## Feed commitments (`air-feed-merkle/v1`)

`lineage.feed_commitments[]` binds the exact source records a receipt was
produced from without carrying them. The record shape is the companion
contract [AIR Feed v1](FEED.md), which uses this same construction. For
records `r_1 … r_n`, each JSON:

1. `leaf_i = SHA-256(0x00 || UTF-8(RFC 8785 canonical JSON of r_i))`
2. Sort the leaves ascending by byte value. Duplicates are kept, so the root
   does not depend on export order.
3. `root` is the RFC 6962 Merkle tree hash of the sorted leaves:
   `MTH([]) = SHA-256("")`, `MTH([h]) = h`, and for `n > 1`
   `MTH(h[0:n]) = SHA-256(0x01 || MTH(h[0:k]) || MTH(h[k:n]))` with `k` the
   largest power of two less than `n`.
4. Encode `root` as lowercase hex.

The validator checks the shape and that each `feed_id` is committed at most
once; it cannot check the root without the records. The SDK exports
`computeAgentIntakeFeedCommitmentRoot`, `createAgentIntakeFeedCommitment`, and
`verifyAgentIntakeFeedCommitment`.

## Offline verifier

`air-verify` validates a receipt, recomputes its content hash, and verifies its
signatures without any network access:

```sh
air-verify receipt.json --key <base64url | hex | key file>
air-verify receipt.json --keys jwks.json --strict --json
```

Exit codes: `0` valid with no integrity failure; `1` invalid receipt (including
unreadable, unparseable, duplicate JSON members); `2` content-hash or signature
failure; `3` `--strict` requirements unmet (needs a verified content hash and
every signature verified); `64` usage error; `70` internal error.

## Extensions and versioning

Runtime-specific data belongs in `extensions` under a namespaced key
(`<namespace>/<version>` where the namespace is a dotted name, for example
`org.example.triage/v1`). The core
validator never interprets extensions and they never change validation results.
Producers must emit the exact `schema_version` they implement. Breaking field or
meaning changes require a new schema version; additions that older strict
validators cannot accept also require a new version.

## Examples

- [`fixtures/discord-report.json`](../fixtures/discord-report.json) — bug
  candidate from two human reports, located in code, accepted and ticketed
  (`ticketed`).
- [`fixtures/discord-report.signed.json`](../fixtures/discord-report.signed.json)
  — the same receipt with content hash and an Ed25519 signature (test key).
- [`fixtures/ci-incident.json`](../fixtures/ci-incident.json) — incident
  candidate from a runtime log (`grounded`).
- [`fixtures/duplicate-issue.json`](../fixtures/duplicate-issue.json) —
  duplicate disposition linked to an open issue.
- [`fixtures/noise-message.json`](../fixtures/noise-message.json) — rejected
  noise, recorded anyway.
- [`fixtures/invalid-missing-authority.json`](../fixtures/invalid-missing-authority.json)
  and
  [`fixtures/invalid-unresolved-evidence.json`](../fixtures/invalid-unresolved-evidence.json)
  — negative examples (schema and semantic).
