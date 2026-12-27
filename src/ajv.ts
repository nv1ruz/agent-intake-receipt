import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

// ajv-formats ships CJS default-export typing that NodeNext resolves as a namespace.
const addFormats = addFormatsModule as unknown as (
  instance: Ajv2020,
  options?: { mode?: 'fast' | 'full' }
) => Ajv2020;

/** One strict AJV setup shared by every contract schema in this package. */
export function createContractAjv(): Ajv2020 {
  const ajv = new Ajv2020({
    allErrors: false,
    strict: true,
    strictRequired: false,
    allowUnionTypes: false,
  });
  addFormats(ajv, { mode: 'full' });
  return ajv;
}
