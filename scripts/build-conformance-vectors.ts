/**
 * Rebuilds the checked-in conformance artifacts from the SDK and fixtures:
 *   fixtures/discord-report.signed.json
 *   fixtures/invalid-missing-authority.json
 *   fixtures/invalid-unresolved-evidence.json
 *   conformance/agent-intake-receipt-v1.0-vectors.json
 *
 *   node scripts/build-conformance-vectors.ts
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  canonicalizeAgentIntakeSignaturePayload,
  canonicalizeJson,
  computeAgentIntakeFeedCommitmentRoot,
  hashAgentIntakeReceiptContent,
  highestSupportedAgentIntakeClaimLevel,
  validateAgentIntakeReceipt,
  validateAirFeedDocument,
  verifyAirFeedCommitment,
  withAgentIntakeReceiptContentHash,
  type AirFeedDocument,
  type AirFeedRecord,
  type AgentIntakeReceipt,
} from '../src/index.ts';

const root = join(import.meta.dirname, '..');
const readJson = (relativePath: string): any =>
  JSON.parse(readFileSync(join(root, relativePath), 'utf8'));
const writeJson = (relativePath: string, value: unknown): void => {
  writeFileSync(join(root, relativePath), `${JSON.stringify(value, null, 2)}\n`);
};
const clone = <T>(value: T): T => structuredClone(value);


// ---------------------------------------------------------------- test key
const testKey = readJson('conformance/agent-intake-receipt-test-key.v1.0.json');
const privateKey = createPrivateKey(testKey.private_key_pkcs8_pem);

// ---------------------------------------------------------------- fixtures
const discordReport: AgentIntakeReceipt = readJson('fixtures/discord-report.json');
validateOk(discordReport, 'discord-report');
const ciIncident: AgentIntakeReceipt = readJson('fixtures/ci-incident.json');
validateOk(ciIncident, 'ci-incident');
const noiseMessage: AgentIntakeReceipt = readJson('fixtures/noise-message.json');
validateOk(noiseMessage, 'noise-message');
const duplicateIssue: AgentIntakeReceipt = readJson('fixtures/duplicate-issue.json');
validateOk(duplicateIssue, 'duplicate-issue');

// ---------------------------------------------------------------- signed fixture
const hashedDiscord = await withAgentIntakeReceiptContentHash(discordReport);
const signatureBase = {
  algorithm: 'ed25519' as const,
  encoding: 'base64url' as const,
  key_id: testKey.key_id as string,
  signer: { type: 'agent' as const, id: 'intake-job@0.1' },
  signed_at: '2026-03-10T09:20:00Z',
  attests: 'observed' as const,
};
const signaturePayloadCanonicalJson = canonicalizeAgentIntakeSignaturePayload(
  { ...signatureBase, value: '' },
  hashedDiscord.integrity!.content_hash
);
const signatureValue = sign(
  null,
  Buffer.from(signaturePayloadCanonicalJson, 'utf8'),
  privateKey
).toString('base64url');
const signedDiscord: AgentIntakeReceipt = {
  ...hashedDiscord,
  integrity: {
    content_hash: hashedDiscord.integrity!.content_hash,
    signatures: [{ ...signatureBase, value: signatureValue }],
  },
};
writeJson('fixtures/discord-report.signed.json', signedDiscord);
validateOk(signedDiscord, 'discord-report.signed');

// ---------------------------------------------------------------- negative fixtures
const missingAuthority = clone(noiseMessage) as any;
delete missingAuthority.authority;
writeJson('fixtures/invalid-missing-authority.json', missingAuthority);

const unresolvedEvidence = clone(noiseMessage) as any;
unresolvedEvidence.verification.evidence_ids = ['ev-missing'];
writeJson('fixtures/invalid-unresolved-evidence.json', unresolvedEvidence);

// ---------------------------------------------------------------- content hashes
const hashVectors = [];
for (const [name, receipt] of [
  ['discord-report', discordReport],
  ['ci-incident', ciIncident],
  ['noise-message', noiseMessage],
  ['duplicate-issue', duplicateIssue],
  ['discord-report.signed', signedDiscord],
] as const) {
  hashVectors.push({
    name,
    fixture: `fixtures/${name}.json`,
    sha256_hex: (await hashAgentIntakeReceiptContent(receipt)).value,
  });
}

// ---------------------------------------------------------------- canonical JSON
const appendixBNumbers = {
  a: 333333333.33333329,
  b: 1e30,
  c: 4.5,
  d: 2e-3,
  e: 1e-27,
  f: 5e-324,
  g: 1.7976931348623157e308,
  h: 1e21,
  i: 1e20,
  j: 0.000001,
  k: 1e-7,
  l: -0,
};
const canonicalVectors = [
  {
    name: 'key_order_and_types',
    input: { b: 1, a: [true, null, 'x'], nested: { z: -0, y: 1.0, '€': 'euro', 'á': 'a' } },
    expected: canonicalizeJson({ b: 1, a: [true, null, 'x'], nested: { z: -0, y: 1.0, '€': 'euro', 'á': 'a' } }),
  },
  {
    name: 'appendix_b_numbers',
    input: appendixBNumbers,
    expected: canonicalizeJson(appendixBNumbers),
  },
  {
    name: 'string_escapes',
    input: { s: 'a"b\\c\n\t\u0001', u: 'áé😀' },
    expected: canonicalizeJson({ s: 'a"b\\c\n\t\u0001', u: 'áé😀' }),
  },
];

// ---------------------------------------------------------------- duplicate members
const duplicateMemberVectors = [
  { name: 'same_member_twice', raw: '{"a":1,"a":2}', rejected: true, member: 'a' },
  { name: 'escaped_spelling', raw: '{"a":1,"\\u0061":2}', rejected: true, member: 'a' },
  { name: 'nested_duplicate', raw: '{"x":[{"k":1,"k":2}]}', rejected: true, member: 'k' },
  { name: 'unique_members', raw: '{"a":1,"b":{"c":2}}', rejected: false },
];

// ---------------------------------------------------------------- feed commitments
const feedRecordsA = [
  { id: 'm1', ts: '2026-03-09T14:31:00Z', text: 'cuando exporto el reporte semanal a PDF me sale sin fechas' },
  { id: 'm2', ts: '2026-03-09T15:02:00Z', text: 'me pasa lo mismo con el de marzo' },
];
const feedRecordsB = [
  { id: 'm2', ts: '2026-03-09T15:02:00Z', text: 'me pasa lo mismo con el de marzo' },
  { id: 'm1', ts: '2026-03-09T14:31:00Z', text: 'cuando exporto el reporte semanal a PDF me sale sin fechas' },
];
const feedVectors = [
  { name: 'two_records', records: feedRecordsA, record_count: 2, root: await computeAgentIntakeFeedCommitmentRoot(feedRecordsA) },
  { name: 'order_independent', records: feedRecordsB, record_count: 2, root: await computeAgentIntakeFeedCommitmentRoot(feedRecordsA) },
  { name: 'empty_feed', records: [], record_count: 0, root: await computeAgentIntakeFeedCommitmentRoot([]) },
];

// ---------------------------------------------------------------- feed document
const feedRecords: AirFeedRecord[] = [
  {
    id: 'm1',
    source: {
      system: 'discord',
      type: 'message',
      id: '1180000000000000001',
      uri: 'https://discord.com/channels/1000/2000/1180000000000000001',
    },
    container: { system: 'discord', type: 'channel', id: 'soporte' },
    author: { type: 'human', id: 'discord:4711' },
    occurred_at: '2026-03-09T14:31:00Z',
    kind: 'message',
    text: 'cuando exporto el reporte semanal a PDF me sale sin fechas',
  },
  {
    id: 'm2',
    source: {
      system: 'discord',
      type: 'message',
      id: '1180000000000000002',
      uri: 'https://discord.com/channels/1000/2000/1180000000000000002',
    },
    container: { system: 'discord', type: 'channel', id: 'soporte' },
    author: { type: 'human', id: 'discord:5522' },
    occurred_at: '2026-03-09T15:02:00Z',
    kind: 'message',
    links: { reply_to: 'm1' },
    text: 'me pasa lo mismo con el de marzo',
  },
];
const feedRoot = await computeAgentIntakeFeedCommitmentRoot(feedRecords);
const feedDocument: AirFeedDocument = {
  schema_version: 'air-feed/v1',
  feed_id: 'discord-soporte-2026-03-09',
  source: { system: 'discord', type: 'channel', id: 'soporte' },
  scope: { project: { system: 'git', type: 'repository', id: 'nv1-ai' } },
  window: { from: '2026-03-09T00:00:00Z', to: '2026-03-10T00:00:00Z' },
  records: feedRecords,
  record_count: feedRecords.length,
  commitment: { algorithm: 'sha256', root: feedRoot, construction: 'air-feed-merkle/v1' },
};
const feedValidation = validateAirFeedDocument(feedDocument);
if (!feedValidation.ok) {
  console.error('feed fixture failed validation:', feedValidation.issues);
  throw new Error('feed fixture is not valid');
}
if (!(await verifyAirFeedCommitment(feedDocument))) {
  throw new Error('feed fixture commitment does not verify');
}
writeJson('fixtures/feed-discord-2026-03-09.json', feedDocument);

// ---------------------------------------------------------------- validation vectors
const mutated = (name: string, base: AgentIntakeReceipt, mutate: (receipt: any) => void) => {
  const receipt = clone(base) as any;
  mutate(receipt);
  return { name, receipt };
};

const noise = (): any => clone(noiseMessage);
const disc = (): any => clone(discordReport);
const ci = (): any => clone(ciIncident);
const dup = (): any => clone(duplicateIssue);

const validationCases: Array<{ name: string; receipt: AgentIntakeReceipt }> = [
  { name: 'positive_discord_report', receipt: discordReport },
  { name: 'positive_ci_incident', receipt: ciIncident },
  { name: 'positive_noise_message', receipt: noiseMessage },
  { name: 'positive_duplicate_issue', receipt: duplicateIssue },
  { name: 'positive_discord_report_signed', receipt: signedDiscord },
  mutated('schema_missing_authority', noise(), (r) => delete r.authority),
  mutated('schema_invalid_claim_level', disc(), (r) => {
    r.outcome.claim_level = 'verified';
  }),
  mutated('semantic_cited_requires_excerpt', disc(), (r) => {
    r.outcome.claim_level = 'cited';
    for (const e of r.evidence) delete e.excerpt;
  }),
  mutated('semantic_corroboration_requires_two_sources', disc(), (r) => {
    r.evidence[1].author = { type: 'human', id: 'discord:4711' };
    r.evidence[2].author = { type: 'human', id: 'discord:4711' };
  }),
  mutated('semantic_self_verification', ci(), (r) => {
    r.verification.verifier = { type: 'agent', id: 'intake-job@0.1' };
    r.verification.checks[0].verifier.actor = { type: 'agent', id: 'intake-job@0.1' };
  }),
  mutated('semantic_claim_level_unsupported', ci(), (r) => {
    r.investigation.verdict = 'unclear';
  }),
  mutated('semantic_self_acceptance', disc(), (r) => {
    r.outcome.acceptance.actor = { type: 'agent', id: 'intake-job@0.1' };
  }),
  mutated('semantic_unresolved_evidence_ref', noise(), (r) => {
    r.verification.evidence_ids = ['ev-missing'];
  }),
  mutated('semantic_duplicate_id', noise(), (r) => {
    r.actions[0].id = 'ev-discord-1';
  }),
  mutated('semantic_timestamp_order', noise(), (r) => {
    r.timestamps.completed_at = '2026-03-10T02:03:00Z';
  }),
  mutated('semantic_candidate_support', ci(), (r) => delete r.outcome.candidate),
  mutated('semantic_duplicate_support', dup(), (r) => {
    r.investigation.related = [];
  }),
  mutated('semantic_insufficient_support', noise(), (r) => {
    r.outcome.disposition = 'insufficient';
  }),
  mutated('semantic_claim_level_on_noise', noise(), (r) => {
    r.outcome.claim_level = 'asserted';
  }),
  mutated('semantic_duplicate_feed_id', noise(), (r) => {
    r.lineage.feed_commitments = [
      { feed_id: 'f1', algorithm: 'sha256', root: 'a'.repeat(64), construction: 'air-feed-merkle/v1' },
      { feed_id: 'f1', algorithm: 'sha256', root: 'b'.repeat(64), construction: 'air-feed-merkle/v1' },
    ];
  }),
];

const validationVectors = validationCases.map(({ name, receipt }) => {
  const result = validateAgentIntakeReceipt(receipt);
  if (result.ok) {
    return {
      name,
      receipt,
      ok: true as const,
      highest_supported_claim_level: highestSupportedAgentIntakeClaimLevel(result.receipt),
    };
  }
  return {
    name,
    receipt,
    ok: false as const,
    issue_count: result.issue_count,
    issues_truncated: result.issues_truncated,
    issues: result.issues.map((issue) => ({ path: issue.path, code: issue.code })),
  };
});

// ---------------------------------------------------------------- signature vectors
const signatureVectors = {
  signed_fixture: 'fixtures/discord-report.signed.json',
  profile: 'agent-intake-receipt-signature/v1.0',
  vectors: [
    {
      name: 'discord-report.signed',
      key_id: testKey.key_id,
      content_hash_hex: hashedDiscord.integrity!.content_hash.value,
      payload_canonical_json: signaturePayloadCanonicalJson,
      signature_value: signatureValue,
    },
  ],
};

// ---------------------------------------------------------------- write
writeJson('conformance/agent-intake-receipt-v1.0-vectors.json', {
  vector_version: '1',
  contract: 'agent-intake-receipt/v1.0',
  description:
    'Cross-language conformance vectors for Agent Intake Receipt v1.0 and AIR Feed v1: RFC 8785 canonicalization, duplicate-member rejection, content hashes, Ed25519 signature payloads, validation results, and air-feed-merkle/v1 roots.',
  test_signing_key: {
    note: 'Test material for these vectors. Never use this key for production receipts.',
    key_id: testKey.key_id,
    algorithm: testKey.algorithm,
    public_key_base64url: testKey.public_key_base64url,
  },
  canonical_json_vectors: canonicalVectors,
  duplicate_member_vectors: duplicateMemberVectors,
  content_hash_vectors: hashVectors,
  signature_vectors: signatureVectors,
  validation_vectors: validationVectors,
  feed_commitment_vectors: feedVectors,
  air_feed_vectors: [
    {
      name: 'discord-soporte-2026-03-09',
      fixture: 'fixtures/feed-discord-2026-03-09.json',
      feed_id: 'discord-soporte-2026-03-09',
      record_count: feedRecords.length,
      root: feedRoot,
    },
  ],
});

console.log('vectors written');
process.exit(0);

function validateOk(receipt: unknown, label: string): void {
  const result = validateAgentIntakeReceipt(receipt);
  if (!result.ok) {
    console.error(`${label} failed validation:`, result.issues);
    throw new Error(`${label} is not valid`);
  }
}
