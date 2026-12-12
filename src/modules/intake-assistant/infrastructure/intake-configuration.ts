import { createHash } from "node:crypto";
import { z } from "zod";
import { pocWebhookConfiguration, authorizedWebhookMessages } from "./whatsapp-poc-webhook.ts";
import { groqConfiguration, metaConfiguration, requireLiveChecks, PocError } from "./poc-providers.ts";
import type { IncomingIntakeEvent, ProcessingFailure } from "../application/intake-processing.ts";

export function intakeEnabled(env: NodeJS.ProcessEnv) {
  return env.INTAKE_ASSISTANT_ENABLED === "true" && (!env.VERCEL_ENV || env.VERCEL_ENV === "production");
}
export function intakeConfiguration(env: NodeJS.ProcessEnv) {
  if (!intakeEnabled(env)) return null;
  try {
  // Hito 1 cannot be configured to write business entities.
  if (env.INTAKE_DRY_RUN !== "true" || !z.uuid().safeParse(env.INTAKE_OPERATOR_USER_ID).success) throw new PocError("WEBHOOK_CONFIGURATION_ERROR");
  requireLiveChecks(env);
  return {
    ...pocWebhookConfiguration({ ...env, WHATSAPP_POC_WEBHOOK_ENABLED: "true" })!,
    userId: env.INTAKE_OPERATOR_USER_ID!, meta: metaConfiguration(env), groq: groqConfiguration(env),
  };
  } catch { throw new PocError("WEBHOOK_CONFIGURATION_ERROR"); }
}

export function collectIntakeEvents(payload: unknown, config: NonNullable<ReturnType<typeof intakeConfiguration>>, now: Date): IncomingIntakeEvent[] {
  const events = authorizedWebhookMessages(payload, config).map((message) => {
    const sentAt = new Date(Number(message.timestamp) * 1000);
    if (!Number.isFinite(sentAt.getTime()) || sentAt.getTime() > now.getTime() + 30_000) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
    const audio = message.type === "audio" ? z.object({ id: z.string().regex(/^\d{1,30}$/) }).safeParse(message.audio) : null;
    if (audio && !audio.success) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
    return {
      // Hash the namespace too: provider IDs never appear in logs/responses.
      messageKey: createHash("sha256").update(`${config.WHATSAPP_BUSINESS_ACCOUNT_ID}:${config.WHATSAPP_PHONE_NUMBER_ID}:${message.id}`).digest("hex"),
      kind: audio ? "audio" as const : "unsupported" as const,
      mediaId: audio?.success ? audio.data.id : null, sentAt,
    };
  });
  if (events.length > 20) throw new PocError("WEBHOOK_EVENT_LIMIT");
  return events;
}

export function processingFailure(error: unknown): ProcessingFailure {
  if (error && typeof error === "object" && "code" in error &&
      ["P1001", "P1002", "P1008", "P1017", "P2024", "P2028", "P2034"].includes(String(error.code))) {
    return { code: "PERSISTENCE_RETRY", transient: true, uncertainSend: false, retryAfterSeconds: 30 };
  }
  if (!(error instanceof PocError)) return { code: "INVALID_INPUT_OR_PROCESSING_ERROR", transient: false, uncertainSend: false, retryAfterSeconds: 0 };
  const network = ["NETWORK_OR_TIMEOUT", "INVALID_RESPONSE", "RESPONSE_TOO_LARGE"].includes(error.code);
  const server = error.status !== undefined && error.status >= 500;
  return { code: network ? "PROVIDER_UNCERTAIN" : error.status ? `PROVIDER_HTTP_${error.status}` : "PROVIDER_INPUT_ERROR",
    transient: network || server || error.status === 429, uncertainSend: network || server,
    retryAfterSeconds: Math.min(86400, Math.max(0, error.retryAfterSeconds ?? 30)),
  };
}
