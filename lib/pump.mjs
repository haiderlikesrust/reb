import { createRequire } from "node:module";

// The SDK's ESM dependency imports Anchor's CommonJS BN as a named export,
// which breaks worker startup on Node 22. Use the supported CJS entry points.
const require = createRequire(import.meta.url);
export const {
  getPumpProgram,
  getPumpAmmProgram,
  canonicalPumpPoolPda,
  OnlinePumpSdk,
  PUMP_SDK,
  getBuySolAmountFromTokenAmount,
} = require("@pump-fun/pump-sdk");
export const { OnlinePumpAmmSdk, PUMP_AMM_SDK, buyBaseInput } =
  require("@pump-fun/pump-swap-sdk");
