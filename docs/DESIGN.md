# Agent Intake Receipt — design

Agent Intake Receipt (AIR) is the contract for what happens before a work item
exists: how an observed problem was detected, classified, investigated, and
proposed — or rejected — as a work item, and how strongly that claim is backed.

This document is the source of truth for decisions. If something is not here,
it is not decided. The normative contract reference lives in
[docs/REFERENCE.md](REFERENCE.md).

## Objective

- An intake judgment can be emitted as one document that any consumer — a
  tracker, CI, a human — validates offline, without trusting the producer and
  without an account or a service.
- The strength of every claim is explicit and enforced by the validator: there
  is no "confirmed bug" without the fields that back it.
- Negative decisions (noise, duplicate, insufficient) leave a record too, so the
  filter itself is auditable.
- Any producer (nightly job, bot, pipeline) emits receipts without coupling to
  the contract, and any consumer verifies them without knowing the producer.

## Non-goals

- It does not decide priority, estimates, sprint, assignee, solution, or due
  dates: those are host or tracker decisions, not claims about observed reality.
- It does not create, assign, or close tickets. The contract ends at human
  acceptance and, at most, binds the created ticket by reference.
- It does not ingest sources or run detection/classification; that belongs to
  the producer.
- It does not evaluate signer trust: it verifies content and cryptography; whose
  key it is remains consumer policy.
- It does not define shared identity or accounts: external references are opaque
  `{system, type, id}`.

## Decisions

| Decision | Value | Reason |
| --- | --- | --- |
| Unit of a receipt | One intake judgment (one claim), not one run | Claim level, verification, and acceptance belong to each claim; a run with N claims cannot honestly share one strength |
| Shape of the product | Interchange contract: JSON Schema, deterministic validator, offline verifier, conformance vectors. No runtime, no server, no account | Producer and consumer can verify the same document without sharing a vendor; a workflow engine would couple them |
| Naming | Contract `agent-intake-receipt` (AIR); vendor only in npm scope (`@nv1ruz/...`) and host URL | `schema_version` outlives any vendor; `agent-work-receipt` ↔ `agent-intake-receipt` read as the two halves of the cycle |
| Claim strength | Ordered ladder `asserted < cited < corroborated < grounded < accepted < ticketed`; claiming a level claims every level below it | An unlabelled "confirmed" is marketing; a validator can require the supporting fields of each level |
| Independence | For consequential intake, a check whose verifier is the receipt actor (`type` + `id`) cannot support `grounded`; `accepted` requires a `human` who is not the receipt actor | Self-grading is not verification; renaming an agent does not make it independent |
| Consequential default | `intent.consequential` defaults to `true`; opting out is a signed field | A receipt must say so explicitly before a self-check can count |
| Negative outcomes | `noise`, `duplicate`, and `insufficient` emit receipts too | Without a record of what was rejected nobody can audit the filter |
| Evidence origin | `system_of_record`, `human_attestation`, `producer_inference` | The reader must know whether a machine recorded it, a person said it, or the producer inferred it |
| Integrity | RFC 8785 canonical JSON, SHA-256 content hash over the receipt with root `integrity` omitted, optional Ed25519 signature | Portable deterministic hashing; content equality and cryptographic validity stay independent of signer trust, so the report has no aggregate `valid` boolean |
| Signed payload | Binds the declared content hash normalized to lowercase hex and algorithm `sha-256`; carries `attests` (`ingested` / `observed`) | The signature binds content and protected metadata; what a signature asserts is explicit |
| Signed scope | The signature binds the declared hash, not the recomputed one | A tampered hash is reported as content mismatch without invalidating signatures over unchanged declared bytes; the three states stay separate |
| Sources binding | `lineage.feed_commitments[]` (`air-feed-merkle/v1`: RFC 6962 tree over sorted, domain-separated leaves) | Binds the exact source records without carrying them and without depending on export order |
| Input feed contract | Companion `air-feed/v1` in the same package: `FeedRecord` + `FeedBatch` with its own `air-feed-merkle/v1` commitment | Makes a receipt's feed commitment recomputable by third parties; adapters swap without touching detection; the record shape stays uninterpreted |
| Closed vocabularies | `class`, `disposition`, `origin`, `coverage`, `human_interventions.kind` are closed; producer data goes in namespaced `extensions` the core validator ignores | Validators can check enums; extensions never change core validation results |
| Versioning | Exact `schema_version`; additive within a version; breaking field or meaning changes require a new version | Conforming validators dispatch on the declared version |
| Canonical schema `$id` | `https://raw.githubusercontent.com/nv1ruz/agent-intake-receipt/v1.0.0/schema/agent-intake-receipt.v1.0.schema.json` | Tag-pinned raw URL: dereferenceable without owning a domain, immutable because the tag never moves; a hosted URL can replace it with a new schema version |
| Toolchain | TypeScript SDK, Node ≥ 22, Web Crypto, AJV Draft 2020-12 (full formats), Vitest | No native dependencies; hashing and Ed25519 verification work in Node and browsers |
| Reference doc | `docs/REFERENCE.md` is manual and updated with the schema and validator | The schema carries shapes, not semantics (ladder, invariants); it stays one normative prose source, pinned behaviorally by vectors and tests |

## Discarded alternatives

| Alternative | Why not |
| --- | --- |
| An intake bot or job as the product | A channel-specific producer fixes the contract to one source and one runtime; the job is a separate producer repo that emits receipts |
| One receipt per run with N candidates inside | Claim level, verification, and acceptance are per claim; a single run-level level loses rejected units and forces one strength on all |
| Vendor-prefixed contract name (`nv1-intake-receipt`) | Bakes a vendor into every `schema_version`; the vendor belongs in the npm scope and host URL |
| Numeric confidence per claim instead of a ladder | A threshold means nothing the validator can check; the ladder is enforced field by field |
| Carrying source records inside the receipt | Duplicates private content and grows unbounded; feed commitments bind the exact records without carrying them |
| Leaving the record shape to each producer | Every producer re-invents normalization and the feed commitment can only be verified by the producer that chose the shape |
| A single `valid` boolean for integrity | Content equality, signature validity, and signer trust are three different states; collapsing them hides which one failed |
| Trusting `JSON.parse` for duplicate members | It silently collapses duplicate keys and would accept a tampered payload |
| Priority, estimates, sprint, assignee, solution, due date as fields | They are host decisions, not observed facts; including them would make a second, conflicting tracker |
| Generating the reference doc from the JSON Schema | The semantics (ladder, invariants, independence) do not live in the schema; vectors pin behavior, the prose stays manual |

## Invariants

1. `src/` names no producer, channel, or vendor. — `tests/vocabulary.spec.ts`
2. No receipt supports a claimed level without the supporting fields of every
   level below it. — `tests/claims.spec.ts`, conformance vectors
3. A self-verified check cannot support `grounded` for consequential intake, and
   acceptance by a non-human or by the receipt actor is
   `semantic.self_acceptance`. — `tests/claims.spec.ts`
4. The content hash covers the whole receipt with the root `integrity` member
   omitted. — hash vectors in `conformance/`
5. Content equality, signature validity, and signer trust are reported
   separately; the integrity report has no aggregate `valid` boolean. —
   `tests/integrity.spec.ts`
6. The core validator never interprets `extensions`, and extension content never
   changes the core validation result. — `tests/conformance.spec.ts`
7. `schema_version` is exact; a breaking change requires a new schema version. —
   schema `const`, `src/schema.ts`
8. `claim_level` is only allowed with `disposition: candidate`. —
   `semantic.claim_level_unsupported`, conformance vectors
9. Feed batches conform to `air-feed/v1`, their commitment recomputes from
   `records`, and records carry no claim, class, or judgment. —
   `tests/feed_document.spec.ts`

## Accepted risks

| Risk | Why accepted | What triggers review |
| --- | --- | --- |
| Signer trust is consumer policy and is not evaluated | Key distribution and trust roots differ per consumer; the contract would have to own an identity registry | A consumer asks for a trust profile inside the contract |
| Self-verification relies on identity equality (`type` + `id`) | Tying two ids to one operator needs an identity system | A real case of one actor verifying its own work under a second id |
| A recorded claim level is producer-asserted | The validator checks the claim against the fields and the SDK re-derives it (`highestSupportedAgentIntakeClaimLevel`); a consumer that needs more re-derives | Consumers relying on the claimed level without re-deriving |
| Verifying a feed commitment requires the records | The root only means something against the records it commits to | A consumer needs to verify a root with no way to fetch the records |
| `docs/REFERENCE.md` is manual and can drift from schema and validator | The prose carries semantics the schema does not; behavioral drift is caught by tests and vectors, wording drift is not | A doc/behavior mismatch found after release — then a generator lands |
| Test signing key is checked in `conformance/` | Conformance vectors must reproduce a signed fixture; the key is labelled test material | Anyone using that key outside tests |

## Open questions

- Whether the field tables should later be generated from the JSON Schema while
  the semantic rules stay manual.
- Integration guide: only when there is a first external consumer to write it
  from.
