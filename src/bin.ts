#!/usr/bin/env node
import { AIR_VERIFY_EXIT, nodeAirVerifyIo, runAirVerify } from './cli.ts';

runAirVerify(process.argv.slice(2), nodeAirVerifyIo)
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `air-verify: internal error: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = AIR_VERIFY_EXIT.internal;
  });
