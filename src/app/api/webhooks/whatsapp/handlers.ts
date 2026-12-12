import {
  pocWebhookConfiguration, verifyWebhookToken, isWebhookSignature, verifyWebhookSignature,
  collectPocWebhookEvents, type PocWebhookCapture,
  type WebhookConfiguration,
} from "../../../../modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts";
import { PocError } from "../../../../modules/intake-assistant/infrastructure/poc-providers.ts";

export const MAX_WEBHOOK_BYTES = 64 * 1024;
const statusByError: Record<string, number> = {
  WEBHOOK_CONFIGURATION_ERROR: 503,
  INVALID_WEBHOOK_PAYLOAD: 400,
  WEBHOOK_RESOURCE_FORBIDDEN: 403,
  WEBHOOK_OPERATOR_FORBIDDEN: 403,
  WEBHOOK_EVENT_LIMIT: 413,
  WEBHOOK_BODY_TOO_LARGE: 413,
  WEBHOOK_BODY_TIMEOUT: 408,
  WEBHOOK_RATE_LIMIT: 429,
};

function reply(body: string, status = 200) {
  return new Response(body, { status, headers: {
    "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  } });
}

async function boundedBody(request: Request, timeoutMs: number) {
  const size = request.headers.get("content-length");
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > MAX_WEBHOOK_BYTES)) throw new PocError("WEBHOOK_BODY_TOO_LARGE");
  if (!request.body) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
  const reader = request.body.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PocError("WEBHOOK_BODY_TIMEOUT")), timeoutMs);
  });
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (done) break;
      length += value.byteLength;
      if (length > MAX_WEBHOOK_BYTES) throw new PocError("WEBHOOK_BODY_TOO_LARGE");
      chunks.push(value);
    }
    if (!length) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } finally {
    clearTimeout(timer);
    // Do not let a broken stream's cancellation block the response.
    void reader.cancel().catch(() => {});
  }
}

export function createWhatsAppWebhookHandlers<Config extends WebhookConfiguration>(dependencies: {
  env: () => NodeJS.ProcessEnv;
  configure: (env: NodeJS.ProcessEnv) => Config | null;
  receive: (payload: unknown, config: Config) => Promise<void>;
  bodyReadTimeoutMs?: number;
}) {
  function failure(error: unknown) {
    return reply("Webhook request rejected", error instanceof PocError ? statusByError[error.code] ?? 500 : 500);
  }
  return {
    GET(request: Request) {
      try {
        const config = dependencies.configure(dependencies.env());
        if (!config) return reply("Not found", 404);
        const params = new URL(request.url).searchParams;
        const mode = params.getAll("hub.mode"), token = params.getAll("hub.verify_token"), challenge = params.getAll("hub.challenge");
        if (mode.length !== 1 || mode[0] !== "subscribe" || token.length !== 1 || token[0].length > 256 ||
            challenge.length !== 1 || !challenge[0] || challenge[0].length > 256) return reply("Invalid verification", 400);
        if (!verifyWebhookToken(token[0], config.WHATSAPP_VERIFY_TOKEN)) return reply("Forbidden", 403);
        return reply(challenge[0]);
      } catch (error) { return failure(error); }
    },
    async POST(request: Request) {
      try {
        const config = dependencies.configure(dependencies.env());
        if (!config) return reply("Not found", 404);
        const signature = request.headers.get("x-hub-signature-256");
        if (!isWebhookSignature(signature)) return reply("Invalid signature", 401);
        if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
            ![null, "identity"].includes(request.headers.get("content-encoding"))) return reply("Unsupported content type", 415);
        const bytes = await boundedBody(request, dependencies.bodyReadTimeoutMs ?? 5_000);
        if (!verifyWebhookSignature(bytes, signature, config.WHATSAPP_APP_SECRET)) return reply("Invalid signature", 401);
        let payload: unknown;
        try { payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
        catch { return reply("Invalid payload", 400); }
        await dependencies.receive(payload, config);
        return reply("EVENT_RECEIVED");
      } catch (error) { return failure(error); }
    },
  };
}

export function createWhatsAppPocWebhookHandlers(dependencies: {
  env: () => NodeJS.ProcessEnv;
  capture: (event: PocWebhookCapture) => void;
  bodyReadTimeoutMs?: number;
}) {
  return createWhatsAppWebhookHandlers({ ...dependencies, configure: pocWebhookConfiguration,
    receive: async (payload, config) => {
      for (const event of collectPocWebhookEvents(payload, config)) dependencies.capture(event);
    },
  });
}
