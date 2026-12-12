import { intakeConfiguration } from "../../../../modules/intake-assistant/infrastructure/intake-configuration.ts";
import { verifyWebhookToken } from "../../../../modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts";

export function createIntakeRecoveryHandler(deps: {
  env: () => NodeJS.ProcessEnv;
  run: (config: NonNullable<ReturnType<typeof intakeConfiguration>>) => Promise<void>;
}) {
  return async function POST(request: Request) {
    const env = deps.env();
    const response = (status: number) => new Response(status === 404 ? "Not found" : status === 200 ? "OK" : "Request rejected", {
      status, headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
    if (env.INTAKE_RECOVERY_ENABLED !== "true" || env.INTAKE_ASSISTANT_ENABLED !== "true" ||
        (env.VERCEL_ENV && env.VERCEL_ENV !== "production")) return response(404);
    const expected = env.CRON_SECRET;
    if (!expected || expected.length < 32 || expected.length > 256) return response(503);
    const header = request.headers.get("authorization");
    if (!header || header.length > 263 || !verifyWebhookToken(header, `Bearer ${expected}`)) return response(401);
    try {
      const config = intakeConfiguration(env);
      if (!config) return response(404);
      await deps.run(config);
      return response(200);
    } catch { return response(503); }
  };
}
