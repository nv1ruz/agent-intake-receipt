import { describe, expect, it } from 'vitest';

import {
  AirFeedValidationError,
  computeAgentIntakeFeedCommitmentRoot,
  parseAirFeedDocument,
  parseAirFeedRecord,
  validateAirFeedDocument,
  validateAirFeedRecord,
  verifyAgentIntakeFeedCommitment,
  verifyAirFeedCommitment,
} from '../src/index.ts';
import { clone, fixture, vectors } from './helpers.ts';

describe('AIR Feed v1 document', () => {
  it('accepts the canonical discord feed fixture and verifies its commitment', async () => {
    const feed = fixture('feed-discord-2026-03-09');
    const result = validateAirFeedDocument(feed);
    expect(result.ok).toBe(true);

    const vector = vectors.air_feed_vectors[0];
    expect(await computeAgentIntakeFeedCommitmentRoot(feed.records)).toBe(vector.root);
    expect(feed.commitment.root).toBe(vector.root);
    expect(await verifyAirFeedCommitment(feed)).toBe(true);
    expect(parseAirFeedDocument(feed).feed_id).toBe(vector.feed_id);
  });

  it('the feed root plugs into an AIR lineage feed_commitment unchanged', async () => {
    const feed = fixture('feed-discord-2026-03-09');
    expect(
      await verifyAgentIntakeFeedCommitment(
        {
          feed_id: feed.feed_id,
          algorithm: 'sha256',
          root: feed.commitment.root,
          construction: 'air-feed-merkle/v1',
          record_count: feed.record_count,
        },
        feed.records
      )
    ).toBe(true);
  });

  it('rejects schema violations fail-fast', () => {
    const missingCommitment = clone(fixture('feed-discord-2026-03-09'));
    delete missingCommitment.commitment;
    expect(validateAirFeedDocument(missingCommitment)).toMatchObject({
      ok: false,
      issue_count: 1,
      issues: [{ path: '/commitment', code: 'schema.required' }],
    });

    const badVersion = clone(fixture('feed-discord-2026-03-09'));
    badVersion.schema_version = 'air-feed/v2';
    expect(validateAirFeedDocument(badVersion)).toMatchObject({
      ok: false,
      issues: [{ path: '/schema_version', code: 'schema.const' }],
    });

    const extraMember = clone(fixture('feed-discord-2026-03-09'));
    extraMember.records[0].foo = 'bar';
    expect(validateAirFeedDocument(extraMember)).toMatchObject({
      ok: false,
      issues: [{ path: '/records/0/foo', code: 'schema.additional_properties' }],
    });

    const missingText = clone(fixture('feed-discord-2026-03-09'));
    delete missingText.records[1].text;
    expect(validateAirFeedDocument(missingText)).toMatchObject({
      ok: false,
      issues: [{ path: '/records/1/text', code: 'schema.required' }],
    });
  });

  it('enforces record_count and unique record ids', () => {
    const wrongCount = clone(fixture('feed-discord-2026-03-09'));
    wrongCount.record_count = 3;
    expect(validateAirFeedDocument(wrongCount)).toMatchObject({
      ok: false,
      issue_count: 1,
      issues: [
        {
          path: '/record_count',
          code: 'semantic.record_count_mismatch',
          message: 'record_count must equal the number of records.',
        },
      ],
    });

    const duplicateId = clone(fixture('feed-discord-2026-03-09'));
    duplicateId.records[1].id = 'm1';
    expect(validateAirFeedDocument(duplicateId)).toMatchObject({
      ok: false,
      issue_count: 1,
      issues: [
        {
          path: '/records/1/id',
          code: 'semantic.duplicate_record_id',
          message: 'Duplicate record id: m1.',
        },
      ],
    });
  });

  it('validates a single record on its own', () => {
    const record = fixture('feed-discord-2026-03-09').records[0];
    expect(validateAirFeedRecord(record)).toEqual({ ok: true, record });
    expect(parseAirFeedRecord(record).id).toBe('m1');

    const invalid = clone(record);
    delete invalid.text;
    expect(validateAirFeedRecord(invalid)).toMatchObject({
      ok: false,
      issues: [{ path: '/text', code: 'schema.required' }],
    });
  });

  it('parseAirFeedDocument throws AirFeedValidationError', () => {
    const broken = clone(fixture('feed-discord-2026-03-09'));
    delete broken.commitment;
    expect(() => parseAirFeedDocument(broken)).toThrow(AirFeedValidationError);
  });

  it('verifyAirFeedCommitment detects tampering and unsupported constructions', async () => {
    const feed = fixture('feed-discord-2026-03-09');

    const tampered = clone(feed);
    tampered.records[0].text = 'otra cosa';
    expect(await verifyAirFeedCommitment(tampered)).toBe(false);

    const added = clone(feed);
    added.records.push({ ...added.records[0], id: 'm3' });
    expect(await verifyAirFeedCommitment(added)).toBe(false);

    const unsupportedConstruction = clone(feed) as any;
    unsupportedConstruction.commitment.construction = 'other-construction/v1';
    expect(await verifyAirFeedCommitment(unsupportedConstruction)).toBe(false);

    const unsupportedAlgorithm = clone(feed) as any;
    unsupportedAlgorithm.commitment.algorithm = 'md5';
    expect(await verifyAirFeedCommitment(unsupportedAlgorithm)).toBe(false);
  });
});
