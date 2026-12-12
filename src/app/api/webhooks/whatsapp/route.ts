import { createWhatsAppPocWebhookHandlers } from "./handlers.ts";
import { after } from "next/server";
import { createIntakeWebhookHandlers } from "./intake-handlers.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const handlers = createWhatsAppPocWebhookHandlers({
  env: () => process.env,
  // Runtime logs are private to the Vercel project account. Only validated,
  // minimal POC metadata reaches this sink; never log requests or errors here.
  capture: (event) => console.info(JSON.stringify(event)),
});

const intake = createIntakeWebhookHandlers({
  env: () => process.env,
  open: async (config) => (await import("../../../../modules/intake-assistant/infrastructure/intake-runtime.ts")).openIntakeStore(config),
  run: async (config, store) => (await import("../../../../modules/intake-assistant/infrastructure/intake-runtime.ts")).runIntake(config, store),
  enqueue: (work) => after(async () => {
    try { await work(); }
    catch { console.error("intake_processing_interrupted"); } // No payload, input or provider error.
  }),
});
export function GET(request: Request) {
  return (process.env.INTAKE_ASSISTANT_ENABLED === "true" ? intake : handlers).GET(request);
}
export function POST(request: Request) {
  return (process.env.INTAKE_ASSISTANT_ENABLED === "true" ? intake : handlers).POST(request);
}
