import { describe, expect, it } from 'vitest';

import {
  agentIntakeClaimLevelIssues,
  highestSupportedAgentIntakeClaimLevel,
  validateAgentIntakeReceipt,
} from '../src/index.ts';
import { clone, fixture } from './helpers.ts';

function codes(receipt: any, level: Parameters<typeof agentIntakeClaimLevelIssues>[1]) {
  return agentIntakeClaimLevelIssues(receipt, level).map((issue) => ({
    path: issue.path,
    code: issue.code,
  }));
}

describe('claim levels', () => {
  it('ranks fixtures by the strongest level their fields support', () => {
    expect(highestSupportedAgentIntakeClaimLevel(fixture('discord-report'))).toBe('ticketed');
    expect(highestSupportedAgentIntakeClaimLevel(fixture('ci-incident'))).toBe('grounded');
    expect(highestSupportedAgentIntakeClaimLevel(fixture('noise-message'))).toBe('cited');
    expect(highestSupportedAgentIntakeClaimLevel(fixture('duplicate-issue'))).toBe('cited');
  });

  it('derives the highest level from fields even when the receipt claims nothing', () => {
    const receipt = clone(fixture('ci-incident'));
    delete receipt.outcome.claim_level;
    expect(highestSupportedAgentIntakeClaimLevel(receipt)).toBe('grounded');
  });

  it('claiming a level claims every level below it', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.outcome.claim_level = 'accepted';
    expect(codes(receipt, 'accepted')).toEqual([
      { path: '/outcome/acceptance', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('cited requires a ref and an excerpt', () => {
    const receipt = clone(fixture('discord-report'));
    receipt.outcome.claim_level = 'cited';
    for (const evidence of receipt.evidence) delete (evidence as any).excerpt;
    expect(validateAgentIntakeReceipt(receipt)).toMatchObject({
      ok: false,
      issue_count: 1,
      issues: [{ path: '/evidence', code: 'semantic.claim_level_unsupported' }],
    });
  });

  it('corroborated requires two independent sources', () => {
    const receipt = clone(fixture('discord-report'));
    receipt.evidence[1].author = { type: 'human', id: 'discord:4711' };
    receipt.evidence[2].author = { type: 'human', id: 'discord:4711' };
    expect(codes(receipt, 'corroborated')).toEqual([
      { path: '/evidence', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('corroborated ignores the producer: sources must be distinct reporters or refs', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.evidence = [receipt.evidence[0]];
    expect(codes(receipt, 'corroborated')).toEqual([
      { path: '/evidence', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('grounded requires a located or absent verdict, findings, and a passed verification', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.investigation.verdict = 'unclear';
    expect(codes(receipt, 'grounded')).toEqual([
      { path: '/investigation/verdict', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('grounded rejects a self-verified check for consequential intake', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.verification.verifier = { type: 'agent', id: 'intake-job@0.1' } as any;
    receipt.verification.checks[0].verifier!.actor = { type: 'agent', id: 'intake-job@0.1' };
    expect(validateAgentIntakeReceipt(receipt)).toMatchObject({
      ok: false,
      issues: [
        {
          path: '/verification/checks/0/verifier/actor',
          code: 'semantic.self_verification',
        },
      ],
    });
  });

  it('renaming the self verifier does not make it independent', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.verification.verifier = { type: 'agent', id: 'intake-job@0.1' } as any;
    receipt.verification.checks[0].verifier = {
      actor: { type: 'agent', id: 'intake-job@0.1', display_name: 'A different name' },
      evidence_source: 'independent_execution',
    };
    expect(codes(receipt, 'grounded')[0]?.code).toBe('semantic.self_verification');
  });

  it('grounded accepts a self-verified check when intake is not consequential', () => {
    const receipt = clone(fixture('ci-incident'));
    receipt.intent.consequential = false;
    receipt.verification.verifier = { type: 'agent', id: 'intake-job@0.1' } as any;
    receipt.verification.checks[0].verifier!.actor = { type: 'agent', id: 'intake-job@0.1' };
    expect(validateAgentIntakeReceipt(receipt).ok).toBe(true);
  });

  it('grounded requires a check with a verifier', () => {
    const receipt = clone(fixture('ci-incident'));
    delete receipt.verification.verifier;
    delete receipt.verification.checks[0].verifier;
    expect(codes(receipt, 'grounded')).toEqual([
      { path: '/verification/checks', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('accepted requires a human acceptor who is not the receipt actor', () => {
    const receipt = clone(fixture('discord-report'));
    receipt.outcome.acceptance!.actor = { type: 'agent', id: 'intake-job@0.1' };
    expect(validateAgentIntakeReceipt(receipt)).toMatchObject({
      ok: false,
      issues: [
        { path: '/outcome/acceptance/actor', code: 'semantic.self_acceptance' },
      ],
    });
  });

  it('a human accepting their own intake is self acceptance', () => {
    const receipt = clone(fixture('discord-report'));
    receipt.actor = { type: 'human', id: 'nv1ruz' };
    receipt.outcome.acceptance!.actor = { type: 'human', id: 'nv1ruz' };
    expect(codes(receipt, 'accepted')).toEqual([
      { path: '/outcome/acceptance/actor', code: 'semantic.self_acceptance' },
    ]);
  });

  it('ticketed requires a ticket reference', () => {
    const receipt = clone(fixture('discord-report'));
    delete receipt.outcome.ticket;
    expect(codes(receipt, 'ticketed')).toEqual([
      { path: '/outcome/ticket', code: 'semantic.claim_level_unsupported' },
    ]);
  });

  it('claim_level is only allowed with disposition candidate', () => {
    const receipt = clone(fixture('noise-message'));
    receipt.outcome.claim_level = 'asserted';
    expect(validateAgentIntakeReceipt(receipt)).toMatchObject({
      ok: false,
      issues: [
        { path: '/outcome/claim_level', code: 'semantic.claim_level_unsupported' },
      ],
    });
  });
});
