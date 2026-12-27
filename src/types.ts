export const AGENT_INTAKE_RECEIPT_SCHEMA_VERSION = 'agent-intake-receipt/v1.0';
export const AGENT_INTAKE_RECEIPT_SCHEMA_ID =
  'https://raw.githubusercontent.com/nv1ruz/agent-intake-receipt/v1.0.0/schema/agent-intake-receipt.v1.0.schema.json';
export const AGENT_INTAKE_RECEIPT_SIGNATURE_PROFILE =
  'agent-intake-receipt-signature/v1.0';
export const AGENT_INTAKE_RECEIPT_MAX_INPUT_DEPTH = 64;
export const AGENT_INTAKE_RECEIPT_MAX_INPUT_NODES = 50000;
export const AGENT_INTAKE_RECEIPT_MAX_VALIDATION_ISSUES = 100;

export const AGENT_INTAKE_CLAIM_LEVELS = [
  'asserted',
  'cited',
  'corroborated',
  'grounded',
  'accepted',
  'ticketed',
] as const;
export type AgentIntakeClaimLevel = (typeof AGENT_INTAKE_CLAIM_LEVELS)[number];

export type AgentIntakeDisposition =
  | 'candidate'
  | 'duplicate'
  | 'noise'
  | 'insufficient';
export type AgentIntakeClaimClass =
  | 'bug'
  | 'feature'
  | 'question'
  | 'docs_gap'
  | 'incident';
export type AgentIntakeEvidenceOrigin =
  | 'system_of_record'
  | 'human_attestation'
  | 'producer_inference';
export type AgentIntakeCoverage =
  | 'enforced'
  | 'observed_only'
  | 'outside_coverage';

export interface AgentIntakeRuntime {
  name: string;
  version?: string;
}

export interface AgentIntakeModel {
  provider: string;
  name: string;
  version?: string;
  family?: string;
}

export interface AgentIntakeDigest {
  algorithm: string;
  value: string;
  encoding?: 'hex' | 'base64' | 'base64url';
}

export interface AgentIntakeExternalReference {
  system: string;
  type: string;
  id: string;
  uri?: string;
  version?: string;
  digest?: AgentIntakeDigest;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeActor {
  type: 'agent' | 'service' | 'human' | 'team' | 'system' | 'other';
  id: string;
  display_name?: string;
  runtime?: AgentIntakeRuntime;
  model?: AgentIntakeModel;
  external_refs?: AgentIntakeExternalReference[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeIntentScope {
  project?: AgentIntakeExternalReference;
  sources?: AgentIntakeExternalReference[];
  window?: { from: string; to: string };
  note?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeIntent {
  summary: string;
  objective?: string;
  scope?: AgentIntakeIntentScope;
  constraints?: string[];
  request_ref?: AgentIntakeExternalReference;
  consequential?: boolean;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeAuthorityScope {
  actions: string[];
  resources: AgentIntakeExternalReference[];
  systems?: string[];
  spend_limit?: { currency: string; amount: number };
}

export interface AgentIntakeApproval {
  status: 'requested' | 'granted' | 'denied' | 'revoked' | 'expired';
  approver: AgentIntakeActor;
  scope?: string;
  occurred_at: string;
  ref?: AgentIntakeExternalReference;
}

export interface AgentIntakeAuthority {
  mode: 'explicit' | 'delegated' | 'inherited' | 'policy' | 'none' | 'unknown';
  status: 'granted' | 'restricted' | 'denied' | 'expired' | 'unknown';
  scope: AgentIntakeAuthorityScope;
  delegated_by?: AgentIntakeActor;
  authorization_ref?: AgentIntakeExternalReference;
  approvals?: AgentIntakeApproval[];
  constraints?: string[];
  valid_from?: string;
  valid_until?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeClaim {
  statement: string;
  class: AgentIntakeClaimClass;
  reported_as?: string;
  component?: string;
  evidence_ids?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeEvidence {
  id: string;
  kind: string;
  origin: AgentIntakeEvidenceOrigin;
  summary: string;
  ref?: AgentIntakeExternalReference;
  excerpt?: string;
  digest?: AgentIntakeDigest;
  author?: AgentIntakeActor;
  observed_at: string;
  supports?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeAction {
  id: string;
  type: string;
  summary: string;
  status: 'planned' | 'running' | 'completed' | 'failed' | 'skipped' | 'blocked';
  system?: string;
  tool_ref?: AgentIntakeExternalReference;
  target_refs?: AgentIntakeExternalReference[];
  started_at?: string;
  completed_at?: string;
  coverage?: AgentIntakeCoverage;
  error?: string;
  evidence_ids?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeFinding {
  ref: AgentIntakeExternalReference;
  note: string;
  symbol?: string;
  evidence_ids?: string[];
}

export interface AgentIntakeRelatedItem {
  ref: AgentIntakeExternalReference;
  relationship:
    | 'duplicate_of'
    | 'same_as'
    | 'supersedes'
    | 'superseded_by'
    | 'related';
  note?: string;
}

export interface AgentIntakeInvestigation {
  verdict: 'located' | 'absent' | 'unclear';
  summary?: string;
  findings: AgentIntakeFinding[];
  related: AgentIntakeRelatedItem[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeCriterion {
  id: string;
  text: string;
  source?: 'requested' | 'proposed' | 'policy' | 'inferred';
}

export interface AgentIntakeCandidate {
  title: string;
  summary: string;
  criteria?: AgentIntakeCriterion[];
  missing?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeAcceptance {
  status: 'pending' | 'accepted' | 'rejected' | 'changes_requested';
  actor?: AgentIntakeActor;
  occurred_at?: string;
  notes?: string;
  evidence_ids?: string[];
}

export interface AgentIntakeTicketRef {
  ref: AgentIntakeExternalReference;
  created_at: string;
  created_by?: AgentIntakeActor;
}

export interface AgentIntakeOutcome {
  disposition: AgentIntakeDisposition;
  summary: string;
  claim_level?: AgentIntakeClaimLevel;
  candidate?: AgentIntakeCandidate;
  acceptance?: AgentIntakeAcceptance;
  ticket?: AgentIntakeTicketRef;
  missing?: string[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeCheckVerifier {
  actor: AgentIntakeActor;
  evidence_source:
    | 'system_of_record'
    | 'independent_execution'
    | 'actor_supplied'
    | 'human_judgment'
    | 'other';
  model_family?: string;
}

export interface AgentIntakeVerificationCheck {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped' | 'inconclusive';
  method?: string;
  evidence_ids: string[];
  details?: string;
  verifier?: AgentIntakeCheckVerifier;
}

export interface AgentIntakeVerification {
  status: 'unverified' | 'passed' | 'failed' | 'partial' | 'inconclusive';
  method: string;
  verifier?: AgentIntakeActor;
  checks: AgentIntakeVerificationCheck[];
  evidence_ids: string[];
  verified_at?: string;
  notes?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeCost {
  currency: string;
  total: number;
  components?: {
    category: string;
    amount: number;
    description?: string;
  }[];
  usage?: {
    name: string;
    quantity: number;
    unit: string;
    cost?: number;
  }[];
  human_minutes?: number;
  estimated?: boolean;
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeFeedCommitment {
  feed_id: string;
  algorithm: 'sha256';
  root: string;
  construction?: 'air-feed-merkle/v1';
  record_count?: number;
  feed_ref?: AgentIntakeExternalReference;
  committed_at?: string;
}

export interface AgentIntakeLineage {
  run_ref?: AgentIntakeExternalReference;
  parent_receipt_refs: AgentIntakeExternalReference[];
  references: {
    relationship: string;
    ref: AgentIntakeExternalReference;
    confidence?: number;
  }[];
  feed_commitments?: AgentIntakeFeedCommitment[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeHumanIntervention {
  id: string;
  kind:
    | 'approval'
    | 'rejection'
    | 'correction'
    | 'input'
    | 'review'
    | 'escalation'
    | 'override'
    | 'other';
  actor: AgentIntakeActor;
  summary: string;
  occurred_at: string;
  evidence_ids?: string[];
  refs?: AgentIntakeExternalReference[];
  metadata?: Record<string, unknown>;
}

export interface AgentIntakeTimestamps {
  started_at: string;
  completed_at: string;
  issued_at: string;
  duration_ms?: number;
}

export interface AgentIntakeProvenanceEntry {
  path: string;
  basis: 'observed' | 'declared' | 'inferred' | 'human';
  confidence?: number;
  method?: string;
  by?: AgentIntakeActor;
  at?: string;
}

export interface AgentIntakeContentHash {
  algorithm: 'sha-256' | 'sha256';
  value: string;
  encoding?: 'hex' | 'base64' | 'base64url';
}

export interface AgentIntakeSignature {
  algorithm: 'ed25519';
  encoding: 'base64url';
  value: string;
  key_id: string;
  signer?: AgentIntakeActor;
  signed_at?: string;
  attests?: 'ingested' | 'observed';
}

export interface AgentIntakeIntegrity {
  content_hash: AgentIntakeContentHash;
  signatures?: AgentIntakeSignature[];
}

export interface AgentIntakeReceipt {
  schema_version: typeof AGENT_INTAKE_RECEIPT_SCHEMA_VERSION;
  receipt_id: string;
  intent: AgentIntakeIntent;
  actor: AgentIntakeActor;
  authority: AgentIntakeAuthority;
  claim: AgentIntakeClaim;
  evidence: AgentIntakeEvidence[];
  actions: AgentIntakeAction[];
  investigation: AgentIntakeInvestigation;
  outcome: AgentIntakeOutcome;
  verification: AgentIntakeVerification;
  cost: AgentIntakeCost;
  lineage: AgentIntakeLineage;
  human_interventions: AgentIntakeHumanIntervention[];
  timestamps: AgentIntakeTimestamps;
  integrity?: AgentIntakeIntegrity;
  extensions?: Record<string, unknown>;
  provenance?: AgentIntakeProvenanceEntry[];
}

export interface AgentIntakeReceiptValidationIssue {
  /** RFC 6901 JSON Pointer into the receipt. */
  path: string;
  code: string;
  message: string;
}

export type AgentIntakeReceiptValidationResult =
  | { ok: true; receipt: AgentIntakeReceipt }
  | {
      ok: false;
      issue_count: number;
      issues_truncated: boolean;
      issues: readonly AgentIntakeReceiptValidationIssue[];
    };

export const AIR_FEED_SCHEMA_VERSION = 'air-feed/v1';
export const AIR_FEED_SCHEMA_ID =
  'https://raw.githubusercontent.com/nv1ruz/agent-intake-receipt/v1.1.0/schema/air-feed.v1.schema.json';

export interface AirFeedRecordLinks {
  reply_to?: string;
  thread?: string;
}

export interface AirFeedRecord {
  id: string;
  /** Reference to this exact record in its origin. */
  source: AgentIntakeExternalReference;
  /** Channel, thread, mailbox or stream the record lives in. */
  container?: AgentIntakeExternalReference;
  author?: {
    type: AgentIntakeActor['type'];
    id: string;
    display_name?: string;
    metadata?: Record<string, unknown>;
  };
  occurred_at: string;
  text: string;
  kind?: string;
  links?: AirFeedRecordLinks;
  refs?: AgentIntakeExternalReference[];
  digest?: AgentIntakeDigest;
  metadata?: Record<string, unknown>;
}

export interface AirFeedWindow {
  from: string;
  to: string;
}

export interface AirFeedScope {
  project?: AgentIntakeExternalReference;
  note?: string;
  metadata?: Record<string, unknown>;
}

export interface AirFeedCommitment {
  algorithm: 'sha256';
  root: string;
  construction?: 'air-feed-merkle/v1';
}

export interface AirFeedDocument {
  schema_version: typeof AIR_FEED_SCHEMA_VERSION;
  feed_id: string;
  source: AgentIntakeExternalReference;
  scope?: AirFeedScope;
  window: AirFeedWindow;
  records: AirFeedRecord[];
  record_count: number;
  commitment: AirFeedCommitment;
  metadata?: Record<string, unknown>;
}
