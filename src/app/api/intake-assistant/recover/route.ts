import { createIntakeRecoveryHandler } from "./handlers.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export const POST = createIntakeRecoveryHandler({ env: () => process.env,
  run: async (config) => {
    const { openIntakeStore, runIntake } = await import("../../../../modules/intake-assistant/infrastructure/intake-runtime.ts");
    await runIntake(config, await openIntakeStore(config));
  },
});
