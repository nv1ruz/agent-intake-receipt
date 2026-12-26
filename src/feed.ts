import {
  bytesToHex,
  canonicalizeJsonBytes,
  compareBytes,
  concatBytes,
  sha256Bytes,
} from './canonical.ts';
import type {
  AgentIntakeExternalReference,
  AgentIntakeFeedCommitment,
} from './types.ts';

/** air-feed-merkle/v1: RFC 6962 Merkle tree over sorted, domain-separated leaves. */

const LEAF_PREFIX = Uint8Array.of(0x00);
const NODE_PREFIX = Uint8Array.of(0x01);

async function merkleTreeHash(leaves: readonly Uint8Array[]): Promise<Uint8Array> {
  if (leaves.length === 0) return sha256Bytes(new Uint8Array());
  if (leaves.length === 1) return leaves[0];
  let split = 1;
  while (split * 2 < leaves.length) split *= 2;
  const left = await merkleTreeHash(leaves.slice(0, split));
  const right = await merkleTreeHash(leaves.slice(split));
  return sha256Bytes(concatBytes(NODE_PREFIX, left, right));
}

/**
 * Root over `records`, each one RFC 8785 canonical JSON:
 *   leaf_i = SHA-256(0x00 || UTF-8(canonical_j(record_i)))
 * Leaves are sorted ascending by byte value (duplicates kept), then hashed
 * as an RFC 6962 Merkle tree. The root does not depend on record order.
 */
export async function computeAgentIntakeFeedCommitmentRoot(
  records: readonly unknown[]
): Promise<string> {
  const leaves: Uint8Array[] = [];
  for (const record of records) {
    leaves.push(
      await sha256Bytes(concatBytes(LEAF_PREFIX, canonicalizeJsonBytes(record)))
    );
  }
  leaves.sort(compareBytes);
  return bytesToHex(await merkleTreeHash(leaves));
}

export interface CreateAgentIntakeFeedCommitmentInput {
  feed_id: string;
  records: readonly unknown[];
  feed_ref?: AgentIntakeExternalReference;
  committed_at?: string;
}

export async function createAgentIntakeFeedCommitment(
  input: CreateAgentIntakeFeedCommitmentInput
): Promise<AgentIntakeFeedCommitment> {
  const root = await computeAgentIntakeFeedCommitmentRoot(input.records);
  return {
    feed_id: input.feed_id,
    algorithm: 'sha256',
    root,
    construction: 'air-feed-merkle/v1',
    record_count: input.records.length,
    ...(input.feed_ref ? { feed_ref: input.feed_ref } : {}),
    ...(input.committed_at ? { committed_at: input.committed_at } : {}),
  };
}

export async function verifyAgentIntakeFeedCommitment(
  commitment: AgentIntakeFeedCommitment,
  records: readonly unknown[]
): Promise<boolean> {
  if (commitment.algorithm !== 'sha256') return false;
  if (
    commitment.construction !== undefined &&
    commitment.construction !== 'air-feed-merkle/v1'
  ) {
    return false;
  }
  if (
    commitment.record_count !== undefined &&
    commitment.record_count !== records.length
  ) {
    return false;
  }
  return (await computeAgentIntakeFeedCommitmentRoot(records)) === commitment.root;
}
