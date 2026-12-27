# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Version: SemVer.

## [1.0.1] — 2026-12-27

### Changed

- Entry install instructions now point to the published npm package
  (`npm install @nv1ruz/agent-intake-receipt`) and the CLI smoke command uses
  `npx air-verify`. No contract or SDK behavior change.

## [1.0.0] — 2026-12-26

### Added

- Agent Intake Receipt contract v1.0 (`agent-intake-receipt/v1.0`): JSON Schema
  Draft 2020-12, deterministic validator, claim-level ladder
  (`asserted < cited < corroborated < grounded < accepted < ticketed`),
  dispositions, evidence origins and semantic rules.
- Integrity profile: RFC 8785 canonical JSON, SHA-256 content hash, optional
  Ed25519 signatures (`agent-intake-receipt-signature/v1.0`) with content,
  signature and trust reported as separate states.
- `air-feed-merkle/v1` lineage commitments for source feeds.
- `air-verify` offline verifier with deterministic exit codes (0/1/2/3/64/70).
- Conformance vectors, fixtures and published test-only signing key.
- Reference (`docs/REFERENCE.md`), design record (`docs/DESIGN.md`) and
  operations rules (`AGENTS.md`).

[1.0.1]: https://github.com/nv1ruz/agent-intake-receipt/tree/v1.0.1
[1.0.0]: https://github.com/nv1ruz/agent-intake-receipt/tree/v1.0.0
