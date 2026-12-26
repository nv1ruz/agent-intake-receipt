import { describe, expect, it } from 'vitest';

import {
  computeAgentIntakeFeedCommitmentRoot,
  createAgentIntakeFeedCommitment,
  verifyAgentIntakeFeedCommitment,
} from '../src/index.ts';
import { vectors } from './helpers.ts';

describe('air-feed-merkle/v1 feed commitments', () => {
  for (const vector of vectors.feed_commitment_vectors) {
    it(`root vector: ${vector.name}`, async () => {
      expect(await computeAgentIntakeFeedCommitmentRoot(vector.records)).toBe(vector.root);
    });
  }

  it('the root is independent of record order', () => {
    const [twoRecords, reordered] = vectors.feed_commitment_vectors;
    expect(reordered.root).toBe(twoRecords.root);
  });

  it('an empty feed commits to SHA-256 of the empty string', async () => {
    const empty = vectors.feed_commitment_vectors.find((v: any) => v.name === 'empty_feed');
    expect(empty.root).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
  });

  it('creates and verifies a commitment to records', async () => {
    const records = vectors.feed_commitment_vectors[0].records;
    const commitment = await createAgentIntakeFeedCommitment({
      feed_id: 'discord-2026-03-09',
      records,
      committed_at: '2026-03-10T02:00:00Z',
    });
    expect(commitment).toMatchObject({
      feed_id: 'discord-2026-03-09',
      algorithm: 'sha256',
      construction: 'air-feed-merkle/v1',
      record_count: 2,
      root: vectors.feed_commitment_vectors[0].root,
    });
    expect(await verifyAgentIntakeFeedCommitment(commitment, records)).toBe(true);
    expect(await verifyAgentIntakeFeedCommitment(commitment, [...records].reverse())).toBe(true);
  });

  it('rejects changed records and a mismatched record count', async () => {
    const records = vectors.feed_commitment_vectors[0].records;
    const commitment = await createAgentIntakeFeedCommitment({
      feed_id: 'discord-2026-03-09',
      records,
    });
    const changed = [{ ...records[0], text: 'changed' }, records[1]];
    expect(await verifyAgentIntakeFeedCommitment(commitment, changed)).toBe(false);
    expect(
      await verifyAgentIntakeFeedCommitment(
        { ...commitment, record_count: 3 },
        records
      )
    ).toBe(false);
    expect(
      await verifyAgentIntakeFeedCommitment(
        { ...commitment, construction: 'other/v1' as any },
        records
      )
    ).toBe(false);
  });
});
