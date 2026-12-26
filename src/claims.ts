import {
  AGENT_INTAKE_CLAIM_LEVELS,
  type AgentIntakeActor,
  type AgentIntakeClaimLevel,
  type AgentIntakeReceipt,
  type AgentIntakeReceiptValidationIssue,
  type AgentIntakeVerificationCheck,
} from './types.ts';

function unsupported(
  path: string,
  message: string
): AgentIntakeReceiptValidationIssue {
  return { path, code: 'semantic.claim_level_unsupported', message };
}

/** Two actors are the same identity when type and id match; names and models are ignored. */
export function intakeActorIdentity(actor: AgentIntakeActor): string {
  return `${actor.type}:${actor.id}`;
}

function corroborationKeys(receipt: AgentIntakeReceipt): Set<string> {
  const keys = new Set<string>();
  for (const evidence of receipt.evidence) {
    if (!evidence.ref || !evidence.excerpt) continue;
    keys.add(
      evidence.author
        ? `actor:${evidence.author.type}:${evidence.author.id}`
        : `ref:${evidence.ref.system}:${evidence.ref.type}:${evidence.ref.id}`
    );
  }
  return keys;
}

function checkVerifierActor(
  receipt: AgentIntakeReceipt,
  check: AgentIntakeVerificationCheck
): AgentIntakeActor | undefined {
  if (check.verifier) return check.verifier.actor;
  return receipt.verification.verifier;
}

function groundedIssues(
  receipt: AgentIntakeReceipt
): AgentIntakeReceiptValidationIssue[] {
  const issues: AgentIntakeReceiptValidationIssue[] = [];

  if (receipt.investigation.verdict === 'unclear') {
    issues.push(
      unsupported(
        '/investigation/verdict',
        'grounded requires an investigation verdict of located or absent.'
      )
    );
  }

  if (receipt.investigation.findings.length === 0) {
    issues.push(
      unsupported(
        '/investigation/findings',
        'grounded requires at least one finding.'
      )
    );
  }

  if (
    receipt.verification.status !== 'passed' &&
    receipt.verification.status !== 'partial'
  ) {
    issues.push(
      unsupported(
        '/verification/status',
        'grounded requires verification.status passed or partial.'
      )
    );
  }

  const consequential = receipt.intent.consequential !== false;
  const actorIdentity = intakeActorIdentity(receipt.actor);
  const passedChecks = receipt.verification.checks.filter(
    (check) => check.status === 'passed' && check.evidence_ids.length > 0
  );

  if (passedChecks.length === 0) {
    issues.push(
      unsupported(
        '/verification/checks',
        'grounded requires at least one passed check with evidence.'
      )
    );
    return issues;
  }

  const withVerifier = passedChecks
    .map((check) => ({
      check,
      verifier: checkVerifierActor(receipt, check),
    }))
    .filter((entry) => entry.verifier !== undefined);

  if (withVerifier.length === 0) {
    issues.push(
      unsupported(
        '/verification/checks',
        'grounded requires a check with a verifier.'
      )
    );
    return issues;
  }

  const qualifying = withVerifier.filter(
    ({ verifier }) =>
      !consequential || intakeActorIdentity(verifier!) !== actorIdentity
  );

  if (qualifying.length > 0) return issues;

  const selfVerified = withVerifier[0];
  const index = receipt.verification.checks.indexOf(selfVerified.check);
  const path = selfVerified.check.verifier
    ? `/verification/checks/${index}/verifier/actor`
    : '/verification/verifier';
  issues.push({
    path,
    code: 'semantic.self_verification',
    message:
      'A self-verified check cannot support the grounded claim level for consequential intake.',
  });
  return issues;
}

function acceptedIssues(
  receipt: AgentIntakeReceipt
): AgentIntakeReceiptValidationIssue[] {
  const acceptance = receipt.outcome.acceptance;
  if (
    !acceptance ||
    acceptance.status !== 'accepted' ||
    !acceptance.occurred_at ||
    !acceptance.actor
  ) {
    return [
      unsupported(
        '/outcome/acceptance',
        'accepted requires acceptance with status accepted, an actor, and occurred_at.'
      ),
    ];
  }

  if (
    acceptance.actor.type !== 'human' ||
    intakeActorIdentity(acceptance.actor) === intakeActorIdentity(receipt.actor)
  ) {
    return [
      {
        path: '/outcome/acceptance/actor',
        code: 'semantic.self_acceptance',
        message: 'Acceptance must be a human who is not the receipt actor.',
      },
    ];
  }

  return [];
}

function ticketedIssues(
  receipt: AgentIntakeReceipt
): AgentIntakeReceiptValidationIssue[] {
  if (receipt.outcome.ticket === undefined) {
    return [
      unsupported('/outcome/ticket', 'ticketed requires a ticket reference.'),
    ];
  }
  return [];
}

function requirementIssues(
  receipt: AgentIntakeReceipt,
  level: AgentIntakeClaimLevel
): AgentIntakeReceiptValidationIssue[] {
  switch (level) {
    case 'asserted':
      return [];
    case 'cited': {
      const cited = receipt.evidence.some(
        (evidence) =>
          evidence.ref !== undefined &&
          evidence.excerpt !== undefined &&
          evidence.excerpt.length > 0
      );
      return cited
        ? []
        : [
            unsupported(
              '/evidence',
              'cited requires at least one evidence entry with a ref and an excerpt.'
            ),
          ];
    }
    case 'corroborated': {
      const count = corroborationKeys(receipt).size;
      return count >= 2
        ? []
        : [
            unsupported(
              '/evidence',
              'corroborated requires at least two independent sources.'
            ),
          ];
    }
    case 'grounded':
      return groundedIssues(receipt);
    case 'accepted':
      return acceptedIssues(receipt);
    case 'ticketed':
      return ticketedIssues(receipt);
  }
}

/**
 * Issues that block the receipt from supporting `level`: every level up to and
 * including `level` must be satisfied, because claiming a level claims all below.
 */
export function agentIntakeClaimLevelIssues(
  receipt: AgentIntakeReceipt,
  level: AgentIntakeClaimLevel
): AgentIntakeReceiptValidationIssue[] {
  const target = AGENT_INTAKE_CLAIM_LEVELS.indexOf(level);
  const issues: AgentIntakeReceiptValidationIssue[] = [];
  for (let index = 0; index <= target; index += 1) {
    issues.push(...requirementIssues(receipt, AGENT_INTAKE_CLAIM_LEVELS[index]));
  }
  return issues;
}

/** The strongest claim level a receipt's fields support, whatever it claims. */
export function highestSupportedAgentIntakeClaimLevel(
  receipt: AgentIntakeReceipt
): AgentIntakeClaimLevel {
  let supported: AgentIntakeClaimLevel = 'asserted';
  for (const level of AGENT_INTAKE_CLAIM_LEVELS) {
    if (agentIntakeClaimLevelIssues(receipt, level).length > 0) break;
    supported = level;
  }
  return supported;
}
