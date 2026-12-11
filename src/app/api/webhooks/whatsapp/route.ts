import { createWhatsAppPocWebhookHandlers } from "./handlers.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handlers = createWhatsAppPocWebhookHandlers({
  env: () => process.env,
  // Runtime logs are private to the Vercel project account. Only validated,
  // minimal POC metadata reaches this sink; never log requests or errors here.
  capture: (event) => console.info(JSON.stringify(event)),
});

export const GET = handlers.GET;
export const POST = handlers.POST;
