# Reference: AIR Feed v1

`air-feed/v1` is the companion input contract of Agent Intake Receipt: a batch
of normalized source records — what an adapter observed, regardless of the
source system — with a Merkle commitment over the exact records. Producers
consume feeds and emit [intake receipts](REFERENCE.md); a feed carries no
claim, class, or judgment.

- Schema version: `air-feed/v1`
- JSON Schema: `schema/air-feed.v1.schema.json`
  (`$id` `https://raw.githubusercontent.com/nv1ruz/agent-intake-receipt/v1.1.0/schema/air-feed.v1.schema.json`)
- Dialect: JSON Schema Draft 2020-12

> Manual reference. Update it in the same change that touches
> `schema/air-feed.v1.schema.json`, `src/feed_document.ts`, or the feed
> vectors. Generated fixtures and vectors are rebuilt with
> `npm run build:vectors`.

## Contents

- [Batch fields](#batch-fields)
- [Record fields](#record-fields)
- [Commitment](#commitment)
- [Validation issues](#validation-issues)
- [Versioning](#versioning)
- [Examples](#examples)

## Batch fields

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `schema_version` | `"air-feed/v1"` | sí | Exact; validators dispatch on it |
| `feed_id` | id | sí | Producer-owned; reused verbatim as `lineage.feed_commitments[].feed_id` in an intake receipt |
| `source` | external reference `{system, type, id}` | sí | Where the batch was read from, e.g. `{system: "discord", type: "channel", id: "soporte"}` |
| `scope` | object `{project?, note?, metadata?}` | no | What the batch is for; `project` is an external reference |
| `window` | `{from, to}` date-time | sí | Window the adapter was reading; opaque to the contract |
| `records` | array of record | sí | 1–10,000 records |
| `record_count` | integer ≥ 0 | sí | Must equal `records.length` |
| `commitment` | object | sí | Merkle commitment over `records` (see below) |
| `metadata` | object | no | Adapter-specific data |

Every identifier is an opaque `{system, type, id}` external reference; the
contract knows no source system by name.

## Record fields

One observed unit, normalized and uninterpreted.

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | id | sí | Unique inside the batch; `links` point at it |
| `source` | external reference | sí | Reference to this exact record in its origin (permalink/address) |
| `container` | external reference | no | Channel, thread, mailbox or stream it lives in |
| `author` | actor `{type, id, display_name?, metadata?}` | no | `type` is `human`, `service`, `agent`, `team`, `system`, or `other` |
| `occurred_at` | date-time | sí | When it happened at the source, not when it was read |
| `text` | string | sí | Plain text of the observation |
| `kind` | string | no | e.g. `message`, `log_line`, `email`, `ticket_comment` |
| `links` | `{reply_to?, thread?}` | no | Points at record ids in the batch so threads can be segmented without going back to the source |
| `refs` | array of external reference | no | Attachments or links |
| `digest` | `{algorithm, value, encoding?}` | no | Hash of the original bytes |
| `metadata` | object | no | Adapter-specific data |

Validate a single record with `validateAirFeedRecord` or `parseAirFeedRecord`.

## Commitment

`commitment` is `{algorithm: "sha256", root: "<64 lowercase hex>", construction?: "air-feed-merkle/v1"}`
over `records` exactly as described in
[Feed commitments](REFERENCE.md#feed-commitments-air-feed-merkelv1). The root
does not depend on record order. Recompute and compare it with
`verifyAirFeedCommitment(feed)`; the Merkle helpers are the same ones AIR
uses for `lineage.feed_commitments[]`, so a consumer that has the batch can
recompute the root and match it against the intake receipt.

## Validation issues

`validateAirFeedDocument` follows the same conventions as AIR: RFC 6901 paths,
sorted by path, code, then message, capped at 100 with `issue_count` and
`issues_truncated`.

| Code | Raised when | Path | To resolve |
| --- | --- | --- | --- |
| `input.structure_limit` | Input nests deeper than 64 levels or visits more than 50,000 JSON nodes | root | Reduce nesting or size |
| `schema.required` | A required member is missing | The missing member | Add it |
| `schema.additional_properties` | A member is not allowed at that level | The extra member | Remove it or move it to `metadata` |
| `schema.<keyword>` | Any other JSON Schema violation (`const`, `enum`, `type`, `pattern`, `format`, `minItems`, `maxItems`, …) | The failing value | Fix the value; the schema is the field reference |
| `semantic.record_count_mismatch` | `record_count` differs from `records.length` | `/record_count` | Fix the count |
| `semantic.duplicate_record_id` | Two records share an `id` | `/records/{i}/id` | Give each record its own id |

The commitment is checked separately by `verifyAirFeedCommitment(feed)`
(returns a boolean); it is not part of the synchronous issue list because
hashing is asynchronous.

## Versioning

`air-feed/v1` is versioned independently from the intake receipt contract:
adding feed fields is additive within `air-feed/v1` only if older strict
validators can accept it; otherwise a new `air-feed/v2` schema is required.
The package publishes the schema at `@nv1ruz/agent-intake-receipt/feed/schema`
and the validators at `@nv1ruz/agent-intake-receipt/feed`.

## Examples

- [`fixtures/feed-discord-2026-03-09.json`](../fixtures/feed-discord-2026-03-09.json)
  — two messages from a channel, with `links.reply_to`, source references and a
  valid `air-feed-merkle/v1` commitment. Its records are the evidence of
  [`fixtures/discord-report.json`](../fixtures/discord-report.json).
