# agent-intake-receipt

Account-free contracts for intake judgments (AIR v1.0) and normalized input
feeds (`air-feed/v1`): JSON Schema, deterministic validator, offline verifier.
Stack: TypeScript (ESM, Node ≥ 22, Web Crypto), AJV Draft 2020-12, Vitest.

The authoritative record is [docs/DESIGN.md](docs/DESIGN.md); the normative
contract references are [docs/REFERENCE.md](docs/REFERENCE.md) (AIR) and
[docs/FEED.md](docs/FEED.md) (feed); executable criteria are `tests/` and
`conformance/`. If something is not there, it is not decided.

## Rules

- The contract keeps no producer by name: `src/` must not mention a producer,
  channel, or vendor — guarded by `tests/vocabulary.spec.ts`. Producers are
  separate repos and cross the boundary only as a receipt document.
- `schema/agent-intake-receipt.v1.0.schema.json` (AIR) and
  `schema/air-feed.v1.schema.json` (feed) are the source of truth for
  structure; `src/types.ts` and the validators follow them.
- Never edit `fixtures/discord-report.signed.json`, `fixtures/feed-*.json`,
  `fixtures/invalid-*.json`, or `conformance/agent-intake-receipt-v1.0-vectors.json`
  by hand: regenerate with `npm run build:vectors`. The key in
  `conformance/agent-intake-receipt-test-key.v1.0.json` is test material only.
- Every behavior change ships with its test; a new conformance boundary also
  ships a fixture or vector.
- Claim ladder semantics, independence rules, and integrity states change only
  with a decision in `docs/DESIGN.md`.
- Docs and identifiers are in English. Commits use Conventional Commits without
  AI attribution; no commit or push without an explicit request.

## Structure

```text
schema/       JSON Schema Draft 2020-12: AIR v1.0 + air-feed/v1
src/          canonical JSON, validators, claims, signature, integrity, feed, CLI, bin
fixtures/     receipts (positive, signed, negative) and one feed batch
conformance/  language-neutral vectors and test signing key
scripts/      rebuilds the derived fixtures and vectors
docs/         DESIGN.md (decisions), REFERENCE.md (AIR), FEED.md (feed)
tests/        Vitest specs; docs.spec.ts checks doc links and reachability
```

`src/index.ts` is the public surface; AJV is imported only by `src/schema.ts`.

## Verification

```bash
npm run typecheck && npm test && npm run build
```

`npm test` runs the conformance vectors, the vocabulary guard, and the docs
link checker. The CLI smoke check exits 0:

```bash
node dist/src/bin.js fixtures/discord-report.signed.json \
  --key "$(node -e "process.stdout.write(require('./conformance/agent-intake-receipt-test-key.v1.0.json').public_key_base64url)")" --strict
```

## At the end

- Re-run `npm run build:vectors` when fixtures, hashing/signing/validation
  output, or the test key change; `git diff -- conformance fixtures` must stay
  empty.
- Contract change: update the reference (`docs/REFERENCE.md` for AIR,
  `docs/FEED.md` for feed) and the affected vectors in the same change.
  Decision change: `docs/DESIGN.md`. Entry-level change only: `README.md`.
