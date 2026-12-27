import { describe, expect, it } from 'vitest';

import { AIR_VERIFY_EXIT, runAirVerify, type AirVerifyIo } from '../src/index.ts';
import { clone, fixture, testKey } from './helpers.ts';

function makeIo(files: Record<string, unknown> = {}, stdin = '') {
  const out: string[] = [];
  const err: string[] = [];
  const io: AirVerifyIo = {
    readFile: (path) => {
      if (path in files) {
        const value = files[path];
        return typeof value === 'string' ? value : JSON.stringify(value);
      }
      throw new Error(`ENOENT: no such file or directory, open '${path}'`);
    },
    readStdin: () => stdin,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };
  return { io, out: () => out.join(''), err: () => err.join('') };
}

const files = {
  'signed.json': fixture('discord-report.signed'),
  'unsigned.json': fixture('discord-report'),
  'invalid.json': fixture('invalid-unresolved-evidence'),
  'invalid-missing.json': fixture('invalid-missing-authority'),
  'jwks.json': {
    keys: [{ kty: 'OKP', crv: 'Ed25519', kid: testKey.key_id, x: testKey.public_key_base64url }],
  },
};

describe('air-verify CLI', () => {
  it('verifies the signed fixture with --key and exits 0', async () => {
    const { io, out, err } = makeIo(files);
    const code = await runAirVerify(
      ['signed.json', '--key', testKey.public_key_base64url],
      io
    );
    expect(code).toBe(AIR_VERIFY_EXIT.ok);
    expect(err()).toBe('');
    expect(out()).toContain('validation: ok (agent-intake-receipt/v1.0)');
    expect(out()).toContain('claim level: ticketed; highest supported: ticketed');
    expect(out()).toContain('content hash: verified');
    expect(out()).toContain(`signature 0 [${testKey.key_id}]: verified (attests: observed)`);
    expect(out()).toContain('signer trust: not evaluated');
    expect(out()).toContain('exit: 0');
  });

  it('verifies with a JWKS file via --keys', async () => {
    const { io } = makeIo(files);
    expect(await runAirVerify(['signed.json', '--keys', 'jwks.json', '--strict'], io)).toBe(
      AIR_VERIFY_EXIT.ok
    );
  });

  it('an unsigned receipt is valid without --strict and fails strict with exit 3', async () => {
    const plain = makeIo(files);
    expect(await runAirVerify(['unsigned.json'], plain.io)).toBe(AIR_VERIFY_EXIT.ok);
    const strict = makeIo(files);
    expect(await runAirVerify(['unsigned.json', '--strict'], strict.io)).toBe(
      AIR_VERIFY_EXIT.strict_unmet
    );
  });

  it('an invalid receipt exits 1', async () => {
    const { io, out } = makeIo(files);
    expect(await runAirVerify(['invalid.json'], io)).toBe(AIR_VERIFY_EXIT.invalid);
    expect(out()).toContain('validation: FAILED (1 issue)');
    expect(out()).toContain(
      '  /verification/evidence_ids/0 [semantic.unresolved_evidence_ref] Evidence id ev-missing does not resolve.'
    );
  });

  it('schema-invalid receipts exit 1', async () => {
    const { io, out } = makeIo(files);
    expect(await runAirVerify(['invalid-missing.json'], io)).toBe(AIR_VERIFY_EXIT.invalid);
    expect(out()).toContain('  /authority [schema.required] Required value is missing.');
  });

  it('raw duplicate JSON members exit 1 without parsing', async () => {
    const { io, out } = makeIo({}, '{"a":1,"a":2}');
    expect(await runAirVerify(['-'], io)).toBe(AIR_VERIFY_EXIT.invalid);
    expect(out()).toContain('Duplicate JSON object member at /a.');
  });

  it('a tampered signature exits 2', async () => {
    const tampered = clone(fixture('discord-report.signed'));
    const first = tampered.integrity.signatures[0].value[0];
    tampered.integrity.signatures[0].value =
      `${first === 'A' ? 'B' : 'A'}${tampered.integrity.signatures[0].value.slice(1)}`;
    const { io, out } = makeIo({ 'tampered-sig.json': tampered });
    expect(
      await runAirVerify(
        ['tampered-sig.json', '--key', testKey.public_key_base64url],
        io
      )
    ).toBe(AIR_VERIFY_EXIT.integrity_failure);
    expect(out()).toContain(`signature 0 [${testKey.key_id}]: invalid`);
  });

  it('tampered content exits 2 while still reporting the signature state', async () => {
    const tampered = clone(fixture('discord-report.signed'));
    tampered.outcome.summary = 'Tampered summary.';
    const { io, out } = makeIo({ 'tampered-content.json': tampered });
    expect(
      await runAirVerify(
        ['tampered-content.json', '--key', testKey.public_key_base64url],
        io
      )
    ).toBe(AIR_VERIFY_EXIT.integrity_failure);
    expect(out()).toContain('content hash: mismatch');
  });

  it('an unresolved key_id reports the signature as not_checked and fails strict', async () => {
    const { io, out } = makeIo(files);
    expect(
      await runAirVerify(['signed.json', '--keys', 'jwks.json', '--strict'], io)
    ).toBe(AIR_VERIFY_EXIT.ok);
    const emptyJwks = makeIo({ ...files, 'jwks.json': { keys: [] } });
    expect(
      await runAirVerify(['signed.json', '--keys', 'jwks.json'], emptyJwks.io)
    ).toBe(AIR_VERIFY_EXIT.ok);
    expect(emptyJwks.out()).toContain(`signature 0 [${testKey.key_id}]: not_checked`);
    expect(emptyJwks.out()).toContain('(no key for this key_id)');
    const strictEmpty = makeIo({ ...files, 'jwks.json': { keys: [] } });
    expect(
      await runAirVerify(['signed.json', '--keys', 'jwks.json', '--strict'], strictEmpty.io)
    ).toBe(AIR_VERIFY_EXIT.strict_unmet);
    expect(out()).toContain('exit: 0');
  });

  it('emits JSON with --json', async () => {
    const { io, out } = makeIo(files);
    const code = await runAirVerify(
      ['signed.json', '--key', testKey.public_key_base64url, '--json'],
      io
    );
    expect(code).toBe(AIR_VERIFY_EXIT.ok);
    const parsed = JSON.parse(out());
    expect(parsed.file).toBe('signed.json');
    expect(parsed.validation.ok).toBe(true);
    expect(parsed.validation.claim_level).toBe('ticketed');
    expect(parsed.integrity.content_hash.state).toBe('verified');
    expect(parsed.integrity.signatures[0].cryptographic_state).toBe('verified');
    expect(parsed.exit_code).toBe(0);
  });

  it('unreadable receipts exit 1 with an error', async () => {
    const { io, out } = makeIo({});
    expect(await runAirVerify(['missing.json'], io)).toBe(AIR_VERIFY_EXIT.invalid);
    expect(out()).toContain('error: cannot read receipt:');
  });

  it('usage errors exit 64 with usage on stderr', async () => {
    const noArgs = makeIo({});
    expect(await runAirVerify([], noArgs.io)).toBe(AIR_VERIFY_EXIT.usage);
    expect(noArgs.err()).toContain('A receipt file is required.');
    expect(noArgs.err()).toContain('Usage: air-verify');

    const badKey = makeIo(files);
    expect(
      await runAirVerify(['unsigned.json', '--key', 'not-a-key'], badKey.io)
    ).toBe(AIR_VERIFY_EXIT.usage);

    const bothKeys = makeIo(files);
    expect(
      await runAirVerify(['unsigned.json', '--key', 'a', '--keys', 'b'], bothKeys.io)
    ).toBe(AIR_VERIFY_EXIT.usage);
  });

  it('--help prints usage and exits 0', async () => {
    const { io, out } = makeIo({});
    expect(await runAirVerify(['--help'], io)).toBe(AIR_VERIFY_EXIT.ok);
    expect(out()).toContain('Usage: air-verify');
  });
});
