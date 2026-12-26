import type { ErrorObject } from 'ajv';

import { agentIntakeClaimLevelIssues } from './claims.ts';
import { assertAgentIntakeReceiptJsonHasUniqueMembers } from './rawJson.ts';
import { validateAgentIntakeReceiptSchema } from './schema.ts';
import {
  AGENT_INTAKE_RECEIPT_MAX_INPUT_DEPTH,
  AGENT_INTAKE_RECEIPT_MAX_INPUT_NODES,
  AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES,
  type AgentIntakeReceipt,
  type AgentIntakeReceiptValidationIssue,
  type AgentIntakeReceiptValidationResult,
} from './types.ts';

function pointerEscape(value: string): string {
  return value.replaceAll('~', '~0').replaceAll('/', '~1');
}

function parseReceiptTimestamp(value: string): number {
  // RFC 3339 permits a leap second (:60); Date.parse returns NaN for it.
  const leap =
    /^(\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}):60(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/u.exec(
      value
    );
  if (leap) {
    const base = Date.parse(`${leap[1]}:59${leap[2] ?? ''}${leap[3]}`);
    return Number.isNaN(base) ? Number.NaN : base + 1000;
  }
  return Date.parse(value);
}

function compareIssues(
  a: AgentIntakeReceiptValidationIssue,
  b: AgentIntakeReceiptValidationIssue
): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  if (a.message !== b.message) return a.message < b.message ? -1 : 1;
  return 0;
}

function structureLimitIssue(input: unknown): AgentIntakeReceiptValidationIssue | null {
  let nodes = 0;
  let failure: string | null = null;

  const walk = (node: unknown, depth: number): void => {
    if (failure !== null) return;
    nodes += 1;
    if (nodes > AGENT_INTAKE_RECEIPT_MAX_INPUT_NODES) {
      failure = `Input exceeds ${AGENT_INTAKE_RECEIPT_MAX_INPUT_NODES} visited JSON nodes.`;
      return;
    }
    if (depth > AGENT_INTAKE_RECEIPT_MAX_INPUT_DEPTH) {
      failure = `Input nesting exceeds ${AGENT_INTAKE_RECEIPT_MAX_INPUT_DEPTH} levels.`;
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
    } else if (node !== null && typeof node === 'object') {
      for (const value of Object.values(node as Record<string, unknown>)) {
        walk(value, depth + 1);
      }
    }
  };

  walk(input, 0);
  return failure === null
    ? null
    : { path: '', code: 'input.structure_limit', message: failure };
}

function schemaIssue(error: ErrorObject): AgentIntakeReceiptValidationIssue {
  const base = error.instancePath ?? '';
  if (error.keyword === 'required') {
    const missing = (error.params as { missingProperty?: string }).missingProperty ?? '';
    return {
      path: `${base}/${pointerEscape(missing)}`,
      code: 'schema.required',
      message: 'Required value is missing.',
    };
  }
  if (error.keyword === 'additionalProperties') {
    const extra = (error.params as { additionalProperty?: string }).additionalProperty ?? '';
    return {
      path: `${base}/${pointerEscape(extra)}`,
      code: 'schema.additional_properties',
      message: 'Additional property is not allowed.',
    };
  }
  // AJV reports propertyNames violations as the inner keyword with the member
  // name on the error's non-standard `propertyName` field.
  const propertyName =
    (error as unknown as { propertyName?: unknown }).propertyName ??
    (error.params as { propertyName?: unknown }).propertyName;
  if (typeof propertyName === 'string') {
    return {
      path: `${base}/${pointerEscape(propertyName)}`,
      code: 'schema.property_names',
      message: 'Property name does not match the required pattern.',
    };
  }
  return {
    path: base,
    code: `schema.${error.keyword}`,
    message: error.message ?? 'Invalid value.',
  };
}

function semanticIssues(receipt: AgentIntakeReceipt): AgentIntakeReceiptValidationIssue[] {
  const issues: AgentIntakeReceiptValidationIssue[] = [];

  // Unique ids across evidence, actions, verification checks, interventions and criteria.
  const seenIds = new Set<string>();
  const noteId = (id: string, path: string): void => {
    if (seenIds.has(id)) {
      issues.push({ path, code: 'semantic.duplicate_id', message: `Duplicate id: ${id}.` });
    } else {
      seenIds.add(id);
    }
  };
  receipt.evidence.forEach((evidence, index) => noteId(evidence.id, `/evidence/${index}/id`));
  receipt.actions.forEach((action, index) => noteId(action.id, `/actions/${index}/id`));
  receipt.verification.checks.forEach((check, index) =>
    noteId(check.id, `/verification/checks/${index}/id`)
  );
  receipt.human_interventions.forEach((intervention, index) =>
    noteId(intervention.id, `/human_interventions/${index}/id`)
  );
  receipt.outcome.candidate?.criteria?.forEach((criterion, index) =>
    noteId(criterion.id, `/outcome/candidate/criteria/${index}/id`)
  );

  // Evidence references resolve inside the receipt.
  const evidenceIds = new Set(receipt.evidence.map((evidence) => evidence.id));
  const checkEvidenceRefs = (ids: readonly string[] | undefined, base: string): void => {
    ids?.forEach((id, index) => {
      if (!evidenceIds.has(id)) {
        issues.push({
          path: `${base}/${index}`,
          code: 'semantic.unresolved_evidence_ref',
          message: `Evidence id ${id} does not resolve.`,
        });
      }
    });
  };
  checkEvidenceRefs(receipt.claim.evidence_ids, '/claim/evidence_ids');
  receipt.actions.forEach((action, index) =>
    checkEvidenceRefs(action.evidence_ids, `/actions/${index}/evidence_ids`)
  );
  receipt.investigation.findings.forEach((finding, index) =>
    checkEvidenceRefs(finding.evidence_ids, `/investigation/findings/${index}/evidence_ids`)
  );
  if (receipt.outcome.acceptance) {
    checkEvidenceRefs(receipt.outcome.acceptance.evidence_ids, '/outcome/acceptance/evidence_ids');
  }
  checkEvidenceRefs(receipt.verification.evidence_ids, '/verification/evidence_ids');
  receipt.verification.checks.forEach((check, index) =>
    checkEvidenceRefs(check.evidence_ids, `/verification/checks/${index}/evidence_ids`)
  );
  receipt.human_interventions.forEach((intervention, index) =>
    checkEvidenceRefs(intervention.evidence_ids, `/human_interventions/${index}/evidence_ids`)
  );

  // Timestamp ordering.
  const startedAt = parseReceiptTimestamp(receipt.timestamps.started_at);
  const completedAt = parseReceiptTimestamp(receipt.timestamps.completed_at);
  const issuedAt = parseReceiptTimestamp(receipt.timestamps.issued_at);
  if (!(startedAt <= completedAt && completedAt <= issuedAt)) {
    issues.push({
      path: '/timestamps',
      code: 'semantic.timestamp_order',
      message: 'Timestamps must satisfy started_at <= completed_at <= issued_at.',
    });
  }
  const inRun = (timestamp: number): boolean => timestamp >= startedAt && timestamp <= issuedAt;
  const checkInRun = (declared: string | undefined, path: string): void => {
    if (declared === undefined) return;
    if (!inRun(parseReceiptTimestamp(declared))) {
      issues.push({
        path,
        code: 'semantic.timestamp_order',
        message: 'Timestamp lies outside [started_at, issued_at].',
      });
    }
  };

  receipt.evidence.forEach((evidence, index) => {
    if (parseReceiptTimestamp(evidence.observed_at) > issuedAt) {
      issues.push({
        path: `/evidence/${index}/observed_at`,
        code: 'semantic.timestamp_order',
        message: 'observed_at is after issued_at.',
      });
    }
  });
  receipt.actions.forEach((action, index) => {
    checkInRun(action.started_at, `/actions/${index}/started_at`);
    checkInRun(action.completed_at, `/actions/${index}/completed_at`);
    if (
      action.started_at !== undefined &&
      action.completed_at !== undefined &&
      parseReceiptTimestamp(action.completed_at) < parseReceiptTimestamp(action.started_at)
    ) {
      issues.push({
        path: `/actions/${index}/completed_at`,
        code: 'semantic.timestamp_order',
        message: 'completed_at precedes started_at.',
      });
    }
  });
  checkInRun(receipt.verification.verified_at, '/verification/verified_at');
  receipt.human_interventions.forEach((intervention, index) =>
    checkInRun(intervention.occurred_at, `/human_interventions/${index}/occurred_at`)
  );
  if (receipt.outcome.acceptance) {
    checkInRun(receipt.outcome.acceptance.occurred_at, '/outcome/acceptance/occurred_at');
  }
  if (receipt.outcome.ticket) {
    checkInRun(receipt.outcome.ticket.created_at, '/outcome/ticket/created_at');
    if (
      receipt.outcome.acceptance?.occurred_at !== undefined &&
      parseReceiptTimestamp(receipt.outcome.ticket.created_at) <
        parseReceiptTimestamp(receipt.outcome.acceptance.occurred_at)
    ) {
      issues.push({
        path: '/outcome/ticket/created_at',
        code: 'semantic.timestamp_order',
        message: 'Ticket creation precedes acceptance.',
      });
    }
  }

  // Disposition support.
  const disposition = receipt.outcome.disposition;
  if (disposition === 'candidate' && receipt.outcome.candidate === undefined) {
    issues.push({
      path: '/outcome/candidate',
      code: 'semantic.candidate_support',
      message: 'disposition candidate requires a candidate.',
    });
  }
  if (
    disposition === 'duplicate' &&
    !receipt.investigation.related.some((item) => item.relationship === 'duplicate_of')
  ) {
    issues.push({
      path: '/investigation/related',
      code: 'semantic.duplicate_support',
      message: 'disposition duplicate requires a related item with relationship duplicate_of.',
    });
  }
  if (
    disposition === 'insufficient' &&
    (receipt.outcome.missing === undefined || receipt.outcome.missing.length === 0)
  ) {
    issues.push({
      path: '/outcome/missing',
      code: 'semantic.insufficient_support',
      message: 'disposition insufficient requires a non-empty missing list.',
    });
  }

  // Claim level rules.
  if (receipt.outcome.claim_level !== undefined) {
    if (disposition !== 'candidate') {
      issues.push({
        path: '/outcome/claim_level',
        code: 'semantic.claim_level_unsupported',
        message: 'claim_level is only allowed with disposition candidate.',
      });
    } else {
      issues.push(...agentIntakeClaimLevelIssues(receipt, receipt.outcome.claim_level));
    }
  }

  // Feed commitments are declared at most once per feed_id.
  const feedIds = new Set<string>();
  receipt.lineage.feed_commitments?.forEach((commitment, index) => {
    if (feedIds.has(commitment.feed_id)) {
      issues.push({
        path: `/lineage/feed_commitments/${index}/feed_id`,
        code: 'semantic.duplicate_feed_id',
        message: `Duplicate feed_id: ${commitment.feed_id}.`,
      });
    } else {
      feedIds.add(commitment.feed_id);
    }
  });

  return issues;
}

/**
 * Deterministic validation: first the input structure guard, then the JSON
 * Schema (fail fast at the first structural violation), then bounded semantic
 * checks. Issues use RFC 6901 paths and are sorted by path, code, then message.
 */
export function validateAgentIntakeReceipt(input: unknown): AgentIntakeReceiptValidationResult {
  const structure = structureLimitIssue(input);
  if (structure !== null) {
    return { ok: false, issue_count: 1, issues_truncated: false, issues: [structure] };
  }

  if (!validateAgentIntakeReceiptSchema(input)) {
    const first = validateAgentIntakeReceiptSchema.errors?.[0];
    const issue: AgentIntakeReceiptValidationIssue = first
      ? schemaIssue(first)
      : { path: '', code: 'schema.invalid', message: 'Schema validation failed.' };
    return { ok: false, issue_count: 1, issues_truncated: false, issues: [issue] };
  }

  const receipt = input as unknown as AgentIntakeReceipt;
  const sorted = semanticIssues(receipt).sort(compareIssues);
  if (sorted.length === 0) return { ok: true, receipt };

  const truncated = sorted.length > AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES;
  return {
    ok: false,
    issue_count: sorted.length,
    issues_truncated: truncated,
    issues: truncated ? sorted.slice(0, AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES) : sorted,
  };
}

export function formatAgentIntakeReceiptIssues(
  issues: readonly AgentIntakeReceiptValidationIssue[]
): string {
  return issues
    .map((issue) => `  ${issue.path || '/'} [${issue.code}] ${issue.message}`)
    .join('\n');
}

export class AgentIntakeReceiptValidationError extends Error {
  readonly issues: readonly AgentIntakeReceiptValidationIssue[];
  readonly issue_count: number;
  readonly issues_truncated: boolean;

  constructor(result: {
    issue_count: number;
    issues_truncated: boolean;
    issues: readonly AgentIntakeReceiptValidationIssue[];
  }) {
    super(
      `Agent Intake Receipt validation failed (${result.issue_count} issue${result.issue_count === 1 ? '' : 's'}):\n${formatAgentIntakeReceiptIssues(result.issues)}`
    );
    this.name = 'AgentIntakeReceiptValidationError';
    this.issues = result.issues;
    this.issue_count = result.issue_count;
    this.issues_truncated = result.issues_truncated;
  }
}

/** Validate and return the typed receipt, throwing on any issue. */
export function parseAgentIntakeReceipt(input: unknown): AgentIntakeReceipt {
  const result = validateAgentIntakeReceipt(input);
  if (!result.ok) throw new AgentIntakeReceiptValidationError(result);
  return result.receipt;
}

/** Parse raw JSON (rejecting duplicate object members) and validate the receipt. */
export function parseAgentIntakeReceiptJson(source: string): AgentIntakeReceipt {
  assertAgentIntakeReceiptJsonHasUniqueMembers(source);
  return parseAgentIntakeReceipt(JSON.parse(source));
}
