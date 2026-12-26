import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  canonicalizeAgentIntakeSignaturePayload,
  createAgentIntakeKeyResolver,
  decodeAgentIntakeEd25519PublicKey,
  verifyAgentIntakeEd25519Signature,
  verifyAgentIntakeReceiptIntegrity,
  type AgentIntakePublicKeyResolver,
} from '../src/index.ts';
import { clone, fixture, testKey, vectors } from './helpers.ts';

const resolve = createAgentIntakeKeyResolver({
  keys: { [testKey.key_id]: testKey.public_key_base64url },
});

function otherPublicKey(): string {
  const { publicKey } = generateKeyPairSync('ed25519');
  return (publicKey.export({ format: 'jwk' }) as { x: string }).x;
}

describe('signature verification', () => {
  it('decodes the public key from base64url, hex and JWK to the same 32 bytes', () => {
    const fromBase64url = decodeAgentIntakeEd25519PublicKey(testKey.public_key_base64url);
    const hex = Buffer.from(fromBase64url).toString('hex');
    const fromHex = decodeAgentIntakeEd25519PublicKey(hex);
    const fromJwk = decodeAgentIntakeEd25519PublicKey({
      kty: 'OKP',
      crv: 'Ed25519',
      x: testKey.public_key_base64url,
    });
    expect(fromBase64url).toHaveLength(32);
    expect(fromHex).toEqual(fromBase64url);
    expect(fromJwk).toEqual(fromBase64url);
  });

  it('verifies the signature of the signed fixture', async () => {
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report.signed'), {
      resolve_public_key: resolve,
    });
    expect(report.signatures[0]).toMatchObject({
      key_id: testKey.key_id,
      cryptographic_state: 'verified',
      attests: 'observed',
    });
  });

  it('reports invalid for a signature made with another key', async () => {
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report.signed'), {
      resolve_public_key: createAgentIntakeKeyResolver({
        keys: { [testKey.key_id]: otherPublicKey() },
      }),
    });
    expect(report.signatures[0].cryptographic_state).toBe('invalid');
  });

  it('reports not_checked when no key is resolvable', async () => {
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report.signed'), {
      resolve_public_key: createAgentIntakeKeyResolver({ keys: {} }),
    });
    expect(report.signatures[0].cryptographic_state).toBe('not_checked');
  });

  it('reports error when the resolver throws', async () => {
    const throwing: AgentIntakePublicKeyResolver = () => {
      throw new Error('key store unavailable');
    };
    const report = await verifyAgentIntakeReceiptIntegrity(fixture('discord-report.signed'), {
      resolve_public_key: throwing,
    });
    expect(report.signatures[0].cryptographic_state).toBe('error');
  });

  it('reports invalid for a tampered signature value', async () => {
    const tampered = clone(fixture('discord-report.signed'));
    const signature = tampered.integrity.signatures[0];
    const first = signature.value[0];
    signature.value = `${first === 'A' ? 'B' : 'A'}${signature.value.slice(1)}`;
    const report = await verifyAgentIntakeReceiptIntegrity(tampered, {
      resolve_public_key: resolve,
    });
    expect(report.signatures[0].cryptographic_state).toBe('invalid');
  });

  it('reports malformed for a signature value that is not canonical base64url of 64 bytes', async () => {
    const tampered = clone(fixture('discord-report.signed')) as any;
    tampered.integrity.signatures[0].value = 'abc';
    const report = await verifyAgentIntakeReceiptIntegrity(tampered, {
      resolve_public_key: resolve,
    });
    expect(report.signatures[0].cryptographic_state).toBe('malformed');
  });

  it('reports malformed for a signature entry that is not an object', async () => {
    const tampered = clone(fixture('discord-report.signed')) as any;
    tampered.integrity.signatures = ['not-a-signature'];
    const report = await verifyAgentIntakeReceiptIntegrity(tampered);
    expect(report.signatures[0].cryptographic_state).toBe('malformed');
  });

  it('reports unsupported for a signature profile it does not know', async () => {
    const tampered = clone(fixture('discord-report.signed')) as any;
    tampered.integrity.signatures[0].algorithm = 'rsa';
    const report = await verifyAgentIntakeReceiptIntegrity(tampered, {
      resolve_public_key: resolve,
    });
    expect(report.signatures[0].cryptographic_state).toBe('unsupported');
  });

  it('a key id declared twice in a JWKS resolves to no key', () => {
    const entry = { kty: 'OKP', crv: 'Ed25519', x: testKey.public_key_base64url, kid: 'dup' };
    const resolver = createAgentIntakeKeyResolver({ keys: { keys: [entry, entry] } });
    const signature = fixture('discord-report.signed').integrity.signatures[0];
    expect(resolver({ key_id: 'dup', signature })).toBeNull();
  });

  it('normalizes any declared digest spelling inside the signed payload', () => {
    const signed = fixture('discord-report.signed');
    const signature = signed.integrity.signatures[0];
    const expected = vectors.signature_vectors.vectors[0].payload_canonical_json;
    const hex = vectors.signature_vectors.vectors[0].content_hash_hex;
    const bytes = Buffer.from(hex, 'hex');
    expect(
      canonicalizeAgentIntakeSignaturePayload(signature, {
        algorithm: 'sha256',
        encoding: 'base64',
        value: bytes.toString('base64'),
      })
    ).toBe(expected);
    expect(
      canonicalizeAgentIntakeSignaturePayload(signature, {
        algorithm: 'sha-256',
        encoding: 'base64url',
        value: bytes.toString('base64url'),
      })
    ).toBe(expected);
  });

  it('omits attests from the payload when the signature does not declare it', () => {
    const signed = fixture('discord-report.signed');
    const signature = { ...signed.integrity.signatures[0] };
    delete signature.attests;
    const payload = JSON.parse(
      canonicalizeAgentIntakeSignaturePayload(signature, signed.integrity.content_hash)
    );
    expect(payload.protected.attests).toBeUndefined();
  });

  it('signs and verifies the canonical payload with a raw Ed25519 key', async () => {
    const payload = vectors.signature_vectors.vectors[0].payload_canonical_json;
    const signatureBytes = Buffer.from(vectors.signature_vectors.vectors[0].signature_value, 'base64url');
    expect(
      await verifyAgentIntakeEd25519Signature(
        testKey.public_key_base64url,
        Buffer.from(payload, 'utf8'),
        signatureBytes
      )
    ).toBe(true);
    expect(
      await verifyAgentIntakeEd25519Signature(
        testKey.public_key_base64url,
        Buffer.from(`${payload} `, 'utf8'),
        signatureBytes
      )
    ).toBe(false);
  });

  it('the published test key reproduces the published signature', () => {
    const payload = vectors.signature_vectors.vectors[0].payload_canonical_json;
    const privateKey = createPrivateKey(testKey.private_key_pkcs8_pem);
    const produced = sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64url');
    expect(produced).toBe(vectors.signature_vectors.vectors[0].signature_value);
  });
});
