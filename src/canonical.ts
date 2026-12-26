/**
 * RFC 8785 (JSON Canonicalization Scheme) for the Agent Intake Receipt
 * contract. Rejects values that cannot be represented canonically instead of
 * silently producing a non-conforming digest.
 */

const encoder = new TextEncoder();

function assertWellFormedString(value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new TypeError('Canonical JSON rejects unpaired UTF-16 surrogates.');
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('Canonical JSON rejects unpaired UTF-16 surrogates.');
    }
  }
}

function serialize(value: unknown, ancestors: Set<object>): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number': {
      if (!Number.isFinite(value)) {
        throw new TypeError('Canonical JSON rejects non-finite numbers.');
      }
      return JSON.stringify(value);
    }
    case 'string':
      assertWellFormedString(value);
      // ECMAScript JSON.stringify is the quoting/escaping RFC 8785 requires.
      return JSON.stringify(value);
    case 'object':
      break;
    default:
      throw new TypeError(`Canonical JSON rejects ${typeof value} values.`);
  }

  const object = value as object;
  if (ancestors.has(object)) {
    throw new TypeError('Canonical JSON rejects cycles.');
  }
  ancestors.add(object);
  try {
    if (Array.isArray(object)) {
      const parts: string[] = [];
      for (let i = 0; i < object.length; i += 1) {
        if (!(i in object)) {
          throw new TypeError('Canonical JSON rejects sparse arrays.');
        }
        parts.push(serialize(object[i], ancestors));
      }
      return `[${parts.join(',')}]`;
    }

    const proto = Object.getPrototypeOf(object);
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError('Canonical JSON accepts only plain objects.');
    }
    const record = object as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const members: string[] = [];
    for (const key of keys) {
      assertWellFormedString(key);
      const memberValue = record[key];
      if (memberValue === undefined) {
        throw new TypeError('Canonical JSON rejects undefined members.');
      }
      members.push(`${JSON.stringify(key)}:${serialize(memberValue, ancestors)}`);
    }
    return `{${members.join(',')}}`;
  } finally {
    ancestors.delete(object);
  }
}

/** UTF-8 bytes of RFC 8785 canonical JSON for any JSON value. */
export function canonicalizeJson(value: unknown): string {
  return serialize(value, new Set());
}

export function canonicalizeJsonBytes(value: unknown): Uint8Array {
  return encoder.encode(canonicalizeJson(value));
}

function subtle(): SubtleCrypto {
  const api = globalThis.crypto?.subtle;
  if (!api) {
    throw new Error(
      'SHA-256 requires the Web Crypto API (modern browsers and Node.js 20+).'
    );
  }
  return api;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]*$/u.test(hex) || hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const digest = await subtle().digest('SHA-256', data as Uint8Array<ArrayBuffer>);
  return new Uint8Array(digest);
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(data));
}

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function concatBytes(...chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}
