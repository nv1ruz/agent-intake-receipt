import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

import schemaJson from '../schema/agent-intake-receipt.v0.1.schema.json' with { type: 'json' };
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

const ajv = new Ajv2020({
  allErrors: false,
  strict: true,
  strictRequired: false,
  allowUnionTypes: false,
});
// ajv-formats ships CJS default-export typing that NodeNext resolves as a namespace.
const addFormats = addFormatsModule as unknown as (
  instance: Ajv2020,
  options?: { mode?: 'fast' | 'full' }
) => Ajv2020;
addFormats(ajv, { mode: 'full' });

export const agentIntakeReceiptSchema = schemaJson;

/** Fail-fast structural validation against the v0.1 JSON Schema. */
export const validateAgentIntakeReceiptSchema = ajv.compile(agentIntakeReceiptSchema);
