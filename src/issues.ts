import type { ErrorObject } from 'ajv';

import {
  AGENT_INTAKE_RECEIPT_MAX_INPUT_DEPTH,
  AGENT_INTAKE_RECEIPT_MAX_INPUT_NODES,
  AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES,
  type AgentIntakeReceiptValidationIssue,
  type AgentIntakeReceiptValidationResult,
} from './types.ts';

export function pointerEscape(value: string): string {
  return value.replaceAll('~', '~0').replaceAll('/', '~1');
}

export function compareIssues(
  a: AgentIntakeReceiptValidationIssue,
  b: AgentIntakeReceiptValidationIssue
): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  if (a.message !== b.message) return a.message < b.message ? -1 : 1;
  return 0;
}

export function structureLimitIssue(
  input: unknown
): AgentIntakeReceiptValidationIssue | null {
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

export function schemaIssue(error: ErrorObject): AgentIntakeReceiptValidationIssue {
  const base = error.instancePath ?? '';
  if (error.keyword === 'required') {
    const missing =
      (error.params as { missingProperty?: string }).missingProperty ?? '';
    return {
      path: `${base}/${pointerEscape(missing)}`,
      code: 'schema.required',
      message: 'Required value is missing.',
    };
  }
  if (error.keyword === 'additionalProperties') {
    const extra =
      (error.params as { additionalProperty?: string }).additionalProperty ?? '';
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

export type AgentIntakeValidationFailure = Extract<
  AgentIntakeReceiptValidationResult,
  { ok: false }
>;

export function singleIssueFailure(
  issue: AgentIntakeReceiptValidationIssue
): AgentIntakeValidationFailure {
  return { ok: false, issue_count: 1, issues_truncated: false, issues: [issue] };
}

/** Sort by path, code, message and bound the returned issues to the cap. */
export function finalizeIssues(
  issues: readonly AgentIntakeReceiptValidationIssue[]
): AgentIntakeValidationFailure | null {
  if (issues.length === 0) return null;
  const sorted = [...issues].sort(compareIssues);
  const truncated = sorted.length > AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES;
  return {
    ok: false,
    issue_count: sorted.length,
    issues_truncated: truncated,
    issues: truncated
      ? sorted.slice(0, AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES)
      : sorted,
  };
}
