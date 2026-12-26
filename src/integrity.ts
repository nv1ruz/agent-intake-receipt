import {
  canonicalizeJson,
  sha256Bytes,
  utf8,
} from './canonical.ts';
import {
  decodeAgentIntakeSignatureValue,
  verifyAgentIntakeEd25519Signature,
  type AgentIntakePublicKeyResolver,
} from './signature.ts';
import {
  AGENT_INTAKE_RECEIPT_SIGNATURE_PROFILE,
  type AgentIntakeContentHash,
  type AgentIntakeReceipt,
  type AgentIntakeSignature,
} from './types.ts';

export type AgentIntakeContentHashState =
  | 'not_present'
  | 'verified'
  | 'mismatch'
  | 'malformed'
  | 'unsupported';

export type AgentIntakeCryptographicState =
  | 'verified'
  | 'invalid'
  | 'unsupported'
  | 'malformed'
  | 'not_checked'
  | 'error';

export interface AgentIntakeContentHashReport {
  state: AgentIntakeContentHashState;
  declared?: AgentIntakeContentHash;
  computed: { algorithm: 'sha-256'; encoding: 'hex'; value: string };
}

export interface AgentIntakeSignatureReport {
  index: number;
  key_id?: string;
  cryptographic_state: AgentIntakeCryptographicState;
  attests?: 'ingested' | 'observed';
}

export interface AgentIntakeReceiptIntegrityReport {
  content_hash: AgentIntakeContentHashReport;
  signatures: AgentIntakeSignatureReport[];
}

export interface VerifyAgentIntakeReceiptIntegrityOptions {
  /** Resolve a public key by key_id. Unresolved signatures report `not_checked`. */
  resolve_public_key?: AgentIntakePublicKeyResolver;
}

function normalizeDeclaredContentHash(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const declared = value as Partial<AgentIntakeContentHash>;
  const algorithm = typeof declared.algorithm === 'string' ? declared.algorithm : '';
  if (algorithm !== 'sha-256' && algorithm !== 'sha256') return null;
  if (typeof declared.value !== 'string') return null;
  const encoding = declared.encoding ?? 'hex';
  if (encoding === 'hex') {
    return /^[0-9a-fA-F]{64}$/u.test(declared.value)
      ? declared.value.toLowerCase()
      : null;
  }
  if (encoding === 'base64') {
    if (!/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/u.test(declared.value)) return null;
    return bytesToLowerHex(decodeBase64(declared.value, false));
  }
  if (encoding === 'base64url') {
    if (!/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(declared.value)) return null;
    return bytesToLowerHex(decodeBase64(declared.value, true));
  }
  return null;
}

function decodeBase64(value: string, urlSafe: boolean): Uint8Array {
  const standard = urlSafe ? value.replaceAll('-', '+').replaceAll('_', '/') : value;
  const binary = atob(standard.padEnd(Math.ceil(standard.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/** The receipt with its root `integrity` member omitted: the hashing scope. */
export function agentIntakeReceiptContent(receipt: AgentIntakeReceipt): Record<string, unknown> {
  const content: Record<string, unknown> = { ...(receipt as unknown as Record<string, unknown>) };
  delete content.integrity;
  return content;
}

export function canonicalizeAgentIntakeReceiptContent(receipt: AgentIntakeReceipt): string {
  return canonicalizeJson(agentIntakeReceiptContent(receipt));
}

export interface AgentIntakeContentDigest {
  algorithm: 'sha-256';
  encoding: 'hex';
  value: string;
}

/** SHA-256 over RFC 8785 canonical JSON of the receipt with root integrity omitted. */
export async function hashAgentIntakeReceiptContent(
  receipt: AgentIntakeReceipt
): Promise<AgentIntakeContentDigest> {
  const canonical = canonicalizeAgentIntakeReceiptContent(receipt);
  const digest = await sha256Bytes(utf8(canonical));
  return { algorithm: 'sha-256', encoding: 'hex', value: bytesToLowerHex(digest) };
}

/** Return a copy with `integrity.content_hash` set; signatures are removed unless preserved. */
export async function withAgentIntakeReceiptContentHash(
  receipt: AgentIntakeReceipt,
  options: { preserve_signatures?: boolean } = {}
): Promise<AgentIntakeReceipt> {
  const digest = await hashAgentIntakeReceiptContent(receipt);
  const integrity = receipt.integrity;
  return {
    ...receipt,
    integrity: {
      content_hash: digest,
      ...(options.preserve_signatures && integrity?.signatures
        ? { signatures: integrity.signatures }
        : {}),
    },
  };
}

/**
 * Canonical signed payload for one signature, in profile
 * `agent-intake-receipt-signature/v0.1`. The declared content hash is bound
 * normalized to lowercase hex and algorithm `sha-256`.
 */
export function canonicalizeAgentIntakeSignaturePayload(
  signature: AgentIntakeSignature,
  declaredContentHash: AgentIntakeContentHash
): string {
  const normalized = normalizeDeclaredContentHash(declaredContentHash);
  if (normalized === null) {
    throw new TypeError(
      'Agent Intake Receipt signature payload requires a canonical SHA-256 digest.'
    );
  }
  if (signature.algorithm !== 'ed25519' || signature.encoding !== 'base64url') {
    throw new TypeError(
      'Agent Intake Receipt v0.1 signatures require ed25519 with base64url encoding.'
    );
  }
  return canonicalizeJson({
    content_hash: { algorithm: 'sha-256', value: normalized },
    profile: AGENT_INTAKE_RECEIPT_SIGNATURE_PROFILE,
    protected: {
      algorithm: signature.algorithm,
      encoding: signature.encoding,
      key_id: signature.key_id,
      ...(signature.signer ? { signer: signature.signer } : {}),
      ...(signature.signed_at ? { signed_at: signature.signed_at } : {}),
      ...(signature.attests ? { attests: signature.attests } : {}),
    },
  });
}

/**
 * Verify content hash and signatures as separate claims. Content equality,
 * cryptographic validity and signer trust are independent states: this report
 * has no aggregate `valid` boolean, and signer trust is never evaluated here.
 */
export async function verifyAgentIntakeReceiptIntegrity(
  receipt: AgentIntakeReceipt,
  options: VerifyAgentIntakeReceiptIntegrityOptions = {}
): Promise<AgentIntakeReceiptIntegrityReport> {
  const computed = await hashAgentIntakeReceiptContent(receipt);
  const integrity = receipt.integrity;
  const declared = integrity?.content_hash;
  const declaredHex = declared ? normalizeDeclaredContentHash(declared) : null;

  let contentState: AgentIntakeContentHashState;
  if (declared === undefined) contentState = 'not_present';
  else if (!isSupportedSha256(declared)) contentState = 'unsupported';
  else if (declaredHex === null) contentState = 'malformed';
  else contentState = declaredHex === computed.value ? 'verified' : 'mismatch';

  const signatures = await Promise.all(
    (integrity?.signatures ?? []).map(
      async (signature, index): Promise<AgentIntakeSignatureReport> => {
        const report: AgentIntakeSignatureReport = {
          index,
          ...(typeof signature?.key_id === 'string' ? { key_id: signature.key_id } : {}),
          cryptographic_state: 'malformed',
          ...(signature?.attests ? { attests: signature.attests } : {}),
        };

        const isObjectSignature = signature !== null && typeof signature === 'object';
        const supportedProfile =
          isObjectSignature &&
          signature.algorithm === 'ed25519' &&
          signature.encoding === 'base64url';
        const signatureBytes = supportedProfile
          ? decodeAgentIntakeSignatureValue(signature.value)
          : null;

        if (!isObjectSignature) {
          report.cryptographic_state = 'malformed';
        } else if (!supportedProfile) {
          report.cryptographic_state = 'unsupported';
        } else if (signatureBytes === null || declared === undefined || declaredHex === null) {
          report.cryptographic_state = 'malformed';
        } else if (!options.resolve_public_key) {
          report.cryptographic_state = 'not_checked';
        } else {
          try {
            const publicKey = await options.resolve_public_key({
              key_id: signature.key_id,
              signature,
            });
            if (publicKey === null || publicKey === undefined) {
              report.cryptographic_state = 'not_checked';
            } else {
              const payload = utf8(
                canonicalizeAgentIntakeSignaturePayload(signature, declared)
              );
              report.cryptographic_state = (await verifyAgentIntakeEd25519Signature(
                publicKey,
                payload,
                signatureBytes
              ))
                ? 'verified'
                : 'invalid';
            }
          } catch {
            report.cryptographic_state = 'error';
          }
        }
        return report;
      }
    )
  );

  return {
    content_hash: {
      state: contentState,
      ...(declared !== undefined ? { declared } : {}),
      computed,
    },
    signatures,
  };
}

function isSupportedSha256(declared: AgentIntakeContentHash): boolean {
  return declared.algorithm === 'sha-256' || declared.algorithm === 'sha256';
}
