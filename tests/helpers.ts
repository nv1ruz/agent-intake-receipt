import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const repoRoot = join(import.meta.dirname, '..');

export function readJson<T = any>(relativePath: string): T {
  return JSON.parse(readFileSync(join(repoRoot, relativePath), 'utf8')) as T;
}

export function readText(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), 'utf8');
}

export const vectors = readJson('conformance/agent-intake-receipt-v1.0-vectors.json');
export const testKey: {
  key_id: string;
  algorithm: string;
  public_key_base64url: string;
  private_key_pkcs8_pem: string;
} = readJson('conformance/agent-intake-receipt-test-key.v1.0.json');

export function fixture<T = any>(name: string): T {
  return readJson(`fixtures/${name}.json`);
}

export function clone<T>(value: T): T {
  return structuredClone(value);
}
