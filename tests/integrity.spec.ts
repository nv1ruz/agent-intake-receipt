import { describe, expect, it } from 'vitest';

import {
  canonicalizeAgentIntakeReceiptContent,
  createAgentIntakeKeyResolver,
  hashAgentIntakeReceiptContent,
  verifyAgentIntakeReceiptIntegrity,
  withAgentIntakeReceiptContentHash,
} from '../src/index.ts';
import { clone, fixture, testKey } from './helpers.ts';

const resolve = createAgentIntakeKeyResolver({
  keys: { [testKey.key_id]: testKey.public_key_base64url },
});

describe('content hash and integrity', () => {
  it('hashes the receipt with the root integrity member omitted', async () => {
    const unsigned = fixture('discord-report');
    const signed = fixture('discord-report.signed');
    const a = await hashAgentIntakeReceiptContent(unsigned);
    const b = await hashAgentIntakeReceiptContent(signed);
    expect(a.value).toBe(b.value);
    expect(canonicalizeAgentIntakeReceiptContent(signed)).toBe(
      canonicalizeAgentIntakeReceiptContent(unsigned)
    );
  });

  it('reports a missing content hash as not_present', async () => {
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report'));
    expect(report.content_hash.state).toBe('not_present');
    expect(report.signatures).toEqual([]);
  });

  it('reports a matching content hash as verified', async () => {
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report.signed'), {
      resolve_public_key: resolve,
    });
    expect(report.content_hash.state).toBe('verified');
    expect(report.signatures).toEqual([
      {
        index: 0,
        key_id: testKey.key_id,
        cryptographic_state: 'verified',
        attests: 'observed',
      },
    ]);
  });

  it('reports tampered content as mismatch while the signature over declared hash still verifies', async () => {
    const tampered = clone(fixture('discord-report.signed'));
    tampered.outcome.summary = 'Tampered summary.';
    const report = await verifyAgentIntakeReceiptIntegrity(tampered, {
      resolve_public_key: resolve,
    });
    expect(report.content_hash.state).toBe('mismatch');
    expect(report.signatures[0].cryptographic_state).toBe('verified');
  });

  it('accepts base64, base64url and sha256 spellings of the same digest', async () => {
    const receipt = fixture('discord-report');
    const hex = (await hashAgentIntakeReceiptContent(receipt)).value;
    const bytes = Buffer.from(hex, 'hex');
    const base64 = bytes.toString('base64');
    const base64url = bytes.toString('base64url');

    for (const content_hash of [
      { algorithm: 'sha-256' as const, value: hex },
      { algorithm: 'sha-256' as const, value: hex.toUpperCase() },
      { algorithm: 'sha256' as const, encoding: 'hex' as const, value: hex },
      { algorithm: 'sha-256' as const, encoding: 'base64' as const, value: base64 },
      { algorithm: 'sha-256' as const, encoding: 'base64url' as const, value: base64url },
    ]) {
      const report = await verifyAgentIntakeReceiptIntegrity({
        ...receipt,
        integrity: { content_hash },
      });
      expect(report.content_hash.state).toBe('verified');
      expect(report.content_hash.computed.value).toBe(hex);
    }
  });

  it('distinguishes malformed from unsupported content hashes', async () => {
    const receipt = fixture('discord-report');
    const malformed = await verifyAgentIntakeReceiptIntegrity({
      ...receipt,
      integrity: { content_hash: { algorithm: 'sha-256', value: 'zz', encoding: 'hex' } as any },
    });
    expect(malformed.content_hash.state).toBe('malformed');

    const unsupported = await verifyAgentIntakeReceiptIntegrity({
      ...receipt,
      integrity: { content_hash: { algorithm: 'sha512', value: 'a'.repeat(128) } as any },
    });
    expect(unsupported.content_hash.state).toBe('unsupported');
  });

  it('withAgentIntakeReceiptContentHash sets the hash and drops signatures by default', async () => {
    const signed = fixture('discord-report.signed');
    const rehashed = await withAgentIntakeReceiptContentHash(signed);
    expect(rehashed.integrity?.content_hash.value).toBe(
      (await hashAgentIntakeReceiptContent(fixture('discord-report'))).value
    );
    expect(rehashed.integrity?.signatures).toBeUndefined();

    const preserved = await withAgentIntakeReceiptContentHash(signed, {
      preserve_signatures: true,
    });
    expect(preserved.integrity?.signatures).toHaveLength(1);
    expect(signed.integrity?.signatures).toHaveLength(1);
  });
});
