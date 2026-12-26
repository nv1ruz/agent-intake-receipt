import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { repoRoot } from './helpers.ts';

/**
 * The contract must not know any producer or vendor by name: the only thing
 * that crosses the boundary between a producer and the contract is a receipt
 * document. Source code that names a producer breaks that boundary.
 */
const PRODUCER_OR_VENDOR = /(nv1-ai|bm-ai|useorgx|\bsquad\b|discord|sentry)/i;

describe('producer independence', () => {
  it('src/ names no producer, channel, or vendor', () => {
    const srcDir = join(repoRoot, 'src');
    const offenders: string[] = [];
    for (const file of readdirSync(srcDir).filter((name) => name.endsWith('.ts'))) {
      const lines = readFileSync(join(srcDir, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (PRODUCER_OR_VENDOR.test(line)) offenders.push(`src/${file}:${index + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
