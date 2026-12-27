import { createContractAjv } from './ajv.ts';
import schemaJson from '../schema/agent-intake-receipt.v1.0.schema.json' with { type: 'json' };
import {
  AGENT_INTAKE_RECEIPT_SCHEMA_ID,
  AGENT_INTAKE_RECEIPT_SCHEMA_VERSION,
} from './types.ts';

const schema = schemaJson as Record<string, unknown>;

if (schema.$id !== AGENT_INTAKE_RECEIPT_SCHEMA_ID) {
  throw new Error('Agent Intake Receipt schema id does not match the SDK.');
}

const schemaVersion = (
  schema.properties as Record<string, { const?: unknown }> | undefined
)?.schema_version?.const;

if (schemaVersion !== AGENT_INTAKE_RECEIPT_SCHEMA_VERSION) {
  throw new Error('Agent Intake Receipt schema version does not match the SDK.');
}

const ajv = createContractAjv();

export const agentIntakeReceiptSchema = schemaJson;

/** Fail-fast structural validation against the v1.0 JSON Schema. */
export const validateAgentIntakeReceiptSchema = ajv.compile(agentIntakeReceiptSchema);
