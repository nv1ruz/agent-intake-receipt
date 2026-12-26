import { describe, expect, it } from 'vitest';

import {
  AgentIntakeReceiptDuplicateMemberError,
  AgentIntakeReceiptValidationError,
  assertAgentIntakeReceiptJsonHasUniqueMembers,
  canonicalizeAgentIntakeSignaturePayload,
  canonicalizeJson,
  hashAgentIntakeReceiptContent,
  highestSupportedAgentIntakeClaimLevel,
  parseAgentIntakeReceipt,
  parseAgentIntakeReceiptJson,
  validateAgentIntakeReceipt,
} from '../src/index.ts';
import { fixture, readJson, vectors } from './helpers.ts';

describe('Agent Intake Receipt v0.1 conformance: fixtures', () => {
  it.each([
    ['discord-report', 'ticketed'],
    ['ci-incident', 'grounded'],
    ['noise-message', 'cited'],
    ['duplicate-issue', 'cited'],
    ['discord-report.signed', 'ticketed'],
  ] as const)('accepts the %s fixture', (name, highest) => {
    const receipt = fixture(name);
    const result = validateAgentIntakeReceipt(receipt);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(highestSupportedAgentIntakeClaimLevel(result.receipt)).toBe(highest);
    expect(parseAgentIntakeReceipt(receipt).receipt_id).toBe(receipt.receipt_id);
  });

  it('rejects the canonical missing-authority fixture at the schema boundary', () => {
    expect(validateAgentIntakeReceipt(fixture('invalid-missing-authority'))).toEqual({
      ok: false,
      issue_count: 1,
      issues_truncated: false,
      issues: [
        {
          path: '/authority',
          code: 'schema.required',
          message: 'Required value is missing.',
        },
      ],
    });
  });

  it('rejects the canonical unresolved-evidence fixture semantically', () => {
    const result = validateAgentIntakeReceipt(fixture('invalid-unresolved-evidence'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issue_count).toBe(1);
    expect(result.issues.map((i) => ({ path: i.path, code: i.code }))).toEqual([
      { path: '/verification/evidence_ids/0', code: 'semantic.unresolved_evidence_ref' },
    ]);
  });

  it('parseAgentIntakeReceipt throws with the same issues', () => {
    expect(() => parseAgentIntakeReceipt(fixture('invalid-missing-authority'))).toThrow(
      AgentIntakeReceiptValidationError
    );
  });
});

describe('Agent Intake Receipt v0.1 conformance: vectors', () => {
  for (const vector of vectors.validation_vectors) {
    it(`validation vector: ${vector.name}`, () => {
      const result = validateAgentIntakeReceipt(vector.receipt);
      if (vector.ok) {
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(highestSupportedAgentIntakeClaimLevel(result.receipt)).toBe(
          vector.highest_supported_claim_level
        );
      } else {
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.issue_count).toBe(vector.issue_count);
        expect(result.issues_truncated).toBe(vector.issues_truncated);
        expect(result.issues.map((issue) => ({ path: issue.path, code: issue.code }))).toEqual(
          vector.issues
        );
      }
    });
  }

  for (const vector of vectors.canonical_json_vectors) {
    it(`canonical JSON vector: ${vector.name}`, () => {
      expect(canonicalizeJson(vector.input)).toBe(vector.expected);
    });
  }

  for (const vector of vectors.duplicate_member_vectors) {
    it(`duplicate member vector: ${vector.name}`, () => {
      if (vector.rejected) {
        let thrown: unknown;
        try {
          assertAgentIntakeReceiptJsonHasUniqueMembers(vector.raw);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(AgentIntakeReceiptDuplicateMemberError);
        expect((thrown as AgentIntakeReceiptDuplicateMemberError).member).toBe(vector.member);
      } else {
        expect(() => assertAgentIntakeReceiptJsonHasUniqueMembers(vector.raw)).not.toThrow();
      }
    });
  }

  for (const vector of vectors.content_hash_vectors) {
    it(`content hash vector: ${vector.name}`, async () => {
      const receipt = readJson(vector.fixture);
      const digest = await hashAgentIntakeReceiptContent(receipt);
      expect(digest).toEqual({
        algorithm: 'sha-256',
        encoding: 'hex',
        value: vector.sha256_hex,
      });
    });
  }

  it('signature payload vector matches the signed fixture', () => {
    const signed = fixture('discord-report.signed');
    const vector = vectors.signature_vectors.vectors[0];
    const signature = signed.integrity.signatures[0];
    expect(signature.value).toBe(vector.signature_value);
    expect(
      canonicalizeAgentIntakeSignaturePayload(signature, signed.integrity.content_hash)
    ).toBe(vector.payload_canonical_json);
  });
});

describe('Agent Intake Receipt v0.1 conformance: input guards and raw parsing', () => {
  it('rejects inputs deeper than the nesting limit', () => {
    let deep: any = 1;
    for (let i = 0; i < 70; i += 1) deep = { x: deep };
    const result = validateAgentIntakeReceipt(deep);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      {
        path: '',
        code: 'input.structure_limit',
        message: 'Input nesting exceeds 64 levels.',
      },
    ]);
  });

  it('rejects inputs with more JSON nodes than the limit', () => {
    const wide = Array.from({ length: 50000 }, () => 1);
    const result = validateAgentIntakeReceipt(wide);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0]).toEqual({
      path: '',
      code: 'input.structure_limit',
      message: 'Input exceeds 50000 visited JSON nodes.',
    });
  });

  it('parseAgentIntakeReceiptJson rejects duplicate object members before parsing', () => {
    expect(() => parseAgentIntakeReceiptJson('{"a":1,"a":2}')).toThrow(
      AgentIntakeReceiptDuplicateMemberError
    );
  });

  it('accepts an RFC 3339 leap second timestamp, ordering it as the next minute', () => {
    const receipt = fixture('noise-message');
    receipt.timestamps.started_at = '2026-03-10T23:59:59Z';
    receipt.timestamps.completed_at = '2026-03-10T23:59:60Z';
    receipt.timestamps.issued_at = '2026-03-11T00:00:05Z';
    receipt.actions[0].started_at = '2026-03-11T00:00:01Z';
    receipt.actions[0].completed_at = '2026-03-11T00:00:02Z';
    expect(validateAgentIntakeReceipt(receipt).ok).toBe(true);

    const outOfWindow = fixture('noise-message');
    outOfWindow.timestamps.completed_at = '2026-03-10T23:59:60Z';
    const result = validateAgentIntakeReceipt(outOfWindow);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.path)).toEqual(['/timestamps']);
  });

  it('parseAgentIntakeReceiptJson accepts a valid receipt', () => {
    const receipt = fixture('noise-message');
    expect(parseAgentIntakeReceiptJson(JSON.stringify(receipt)).receipt_id).toBe(
      receipt.receipt_id
    );
  });
});

describe('Agent Intake Receipt v0.1 conformance: extensions and issue bounds', () => {
  it('accepts dotted namespaced extensions and rejects unprefixed keys', () => {
    const receipt = fixture('noise-message');
    const withExtension = { ...receipt, extensions: { 'org.example.triage/v1': { lane: 'soporte' } } };
    expect(validateAgentIntakeReceipt(withExtension).ok).toBe(true);

    const bad = { ...receipt, extensions: { triage: { lane: 'soporte' } } };
    const result = validateAgentIntakeReceipt(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      {
        path: '/extensions/triage',
        code: 'schema.property_names',
        message: 'Property name does not match the required pattern.',
      },
    ]);
  });

  it('caps reported semantic issues at 100 and reports the full count', () => {
    const receipt = fixture('noise-message');
    receipt.verification.evidence_ids = Array.from(
      { length: 101 },
      (_, index) => `ev-missing-${index}`
    );
    const result = validateAgentIntakeReceipt(receipt);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issue_count).toBe(101);
    expect(result.issues_truncated).toBe(true);
    expect(result.issues).toHaveLength(100);
    expect(result.issues[0].path).toBe('/verification/evidence_ids/0');
    expect(result.issues.every((issue) => issue.code === 'semantic.unresolved_evidence_ref')).toBe(
      true
    );
  });
});
