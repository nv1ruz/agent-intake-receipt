import airFeedSchemaJson from '../schema/air-feed.v1.schema.json' with { type: 'json' };

import { createContractAjv } from './ajv.ts';
import { computeAgentIntakeFeedCommitmentRoot } from './feed.ts';
import {
  finalizeIssues,
  schemaIssue,
  singleIssueFailure,
  structureLimitIssue,
  type AgentIntakeValidationFailure,
} from './issues.ts';
import {
  AIR_FEED_SCHEMA_ID,
  AIR_FEED_SCHEMA_VERSION,
  type AirFeedDocument,
  type AirFeedRecord,
  type AgentIntakeReceiptValidationIssue,
} from './types.ts';

const schema = airFeedSchemaJson as Record<string, unknown>;

if (schema.$id !== AIR_FEED_SCHEMA_ID) {
  throw new Error('AIR Feed schema id does not match the SDK.');
}

const schemaVersion = (
  schema.properties as Record<string, { const?: unknown }> | undefined
)?.schema_version?.const;

if (schemaVersion !== AIR_FEED_SCHEMA_VERSION) {
  throw new Error('AIR Feed schema version does not match the SDK.');
}

export const airFeedSchema = airFeedSchemaJson;

const ajv = createContractAjv();
ajv.addSchema(airFeedSchema);

const validateFeedDocumentSchema = ajv.getSchema(AIR_FEED_SCHEMA_ID)!;
const validateFeedRecordSchema = ajv.compile({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $ref: `${AIR_FEED_SCHEMA_ID}#/$defs/record`,
});

export type AirFeedValidationResult =
  | { ok: true; feed: AirFeedDocument }
  | AgentIntakeValidationFailure;

export type AirFeedRecordValidationResult =
  | { ok: true; record: AirFeedRecord }
  | AgentIntakeValidationFailure;

function semanticIssues(feed: AirFeedDocument): AgentIntakeReceiptValidationIssue[] {
  const issues: AgentIntakeReceiptValidationIssue[] = [];
  if (feed.record_count !== feed.records.length) {
    issues.push({
      path: '/record_count',
      code: 'semantic.record_count_mismatch',
      message: 'record_count must equal the number of records.',
    });
  }
  const seen = new Set<string>();
  feed.records.forEach((record, index) => {
    if (seen.has(record.id)) {
      issues.push({
        path: `/records/${index}/id`,
        code: 'semantic.duplicate_record_id',
        message: `Duplicate record id: ${record.id}.`,
      });
    } else {
      seen.add(record.id);
    }
  });
  return issues;
}

/**
 * Deterministic validation of an `air-feed/v1` batch: input guard, JSON Schema
 * (fail fast), then record_count and record-id uniqueness. The Merkle
 * commitment is checked separately by `verifyAirFeedCommitment`.
 */
export function validateAirFeedDocument(input: unknown): AirFeedValidationResult {
  const structure = structureLimitIssue(input);
  if (structure !== null) return singleIssueFailure(structure);

  if (!validateFeedDocumentSchema(input)) {
    const first = validateFeedDocumentSchema.errors?.[0];
    const issue: AgentIntakeReceiptValidationIssue = first
      ? schemaIssue(first)
      : { path: '', code: 'schema.invalid', message: 'Schema validation failed.' };
    return singleIssueFailure(issue);
  }

  const feed = input as unknown as AirFeedDocument;
  const failure = finalizeIssues(semanticIssues(feed));
  if (failure !== null) return failure;
  return { ok: true, feed };
}

export function validateAirFeedRecord(input: unknown): AirFeedRecordValidationResult {
  const structure = structureLimitIssue(input);
  if (structure !== null) return singleIssueFailure(structure);

  if (!validateFeedRecordSchema(input)) {
    const first = validateFeedRecordSchema.errors?.[0];
    const issue: AgentIntakeReceiptValidationIssue = first
      ? schemaIssue(first)
      : { path: '', code: 'schema.invalid', message: 'Schema validation failed.' };
    return singleIssueFailure(issue);
  }

  return { ok: true, record: input as unknown as AirFeedRecord };
}

export function formatAirFeedIssues(
  issues: readonly AgentIntakeReceiptValidationIssue[]
): string {
  return issues
    .map((issue) => `  ${issue.path || '/'} [${issue.code}] ${issue.message}`)
    .join('\n');
}

export class AirFeedValidationError extends Error {
  readonly issues: readonly AgentIntakeReceiptValidationIssue[];
  readonly issue_count: number;
  readonly issues_truncated: boolean;

  constructor(result: {
    issue_count: number;
    issues_truncated: boolean;
    issues: readonly AgentIntakeReceiptValidationIssue[];
  }) {
    super(
      `AIR Feed validation failed (${result.issue_count} issue${result.issue_count === 1 ? '' : 's'}):\n${formatAirFeedIssues(result.issues)}`
    );
    this.name = 'AirFeedValidationError';
    this.issues = result.issues;
    this.issue_count = result.issue_count;
    this.issues_truncated = result.issues_truncated;
  }
}

export function parseAirFeedDocument(input: unknown): AirFeedDocument {
  const result = validateAirFeedDocument(input);
  if (!result.ok) throw new AirFeedValidationError(result);
  return result.feed;
}

export function parseAirFeedRecord(input: unknown): AirFeedRecord {
  const result = validateAirFeedRecord(input);
  if (!result.ok) throw new AirFeedValidationError(result);
  return result.record;
}

/**
 * Recompute the `air-feed-merkle/v1` root over `feed.records` and compare it
 * with `feed.commitment.root`. The same root goes verbatim into
 * `lineage.feed_commitments[].root` of an Agent Intake Receipt.
 */
export async function verifyAirFeedCommitment(feed: AirFeedDocument): Promise<boolean> {
  const commitment = feed.commitment;
  if (!commitment || commitment.algorithm !== 'sha256') return false;
  if (
    commitment.construction !== undefined &&
    commitment.construction !== 'air-feed-merkle/v1'
  ) {
    return false;
  }
  const root = await computeAgentIntakeFeedCommitmentRoot(feed.records);
  return root === commitment.root;
}
