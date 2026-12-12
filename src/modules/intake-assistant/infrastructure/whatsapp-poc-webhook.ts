import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { PocError } from "./poc-providers.ts";

const resourceId = z.string().regex(/^\d{1,30}$/);
const operatorId = z.string().regex(/^\d{8,15}$/);
const configurationSchema = z.object({
  WHATSAPP_VERIFY_TOKEN: z.string().min(32).max(256),
  WHATSAPP_APP_SECRET: z.string().min(16).max(256),
  WHATSAPP_BUSINESS_ACCOUNT_ID: resourceId,
  WHATSAPP_PHONE_NUMBER_ID: resourceId,
  WHATSAPP_TEST_RECIPIENT: operatorId,
});

export function pocWebhookConfiguration(env: NodeJS.ProcessEnv) {
  // Fail closed on Vercel Preview/Development, even if flags were copied there.
  if (env.WHATSAPP_POC_WEBHOOK_ENABLED !== "true" ||
      (env.VERCEL_ENV && env.VERCEL_ENV !== "production")) return null;
  if (env.POC_FICTITIOUS_DATA_CONFIRMED !== "true") throw new PocError("WEBHOOK_CONFIGURATION_ERROR");
  const result = configurationSchema.safeParse(env);
  if (!result.success) throw new PocError("WEBHOOK_CONFIGURATION_ERROR");
  return result.data;
}

export type WebhookConfiguration = NonNullable<ReturnType<typeof pocWebhookConfiguration>>;
export type PocWebhookCapture = {
  event: "whatsapp_poc_audio"; messageRef: string; sentAt: string; mediaId: string;
} | {
  event: "whatsapp_poc_button"; messageRef: string; sentAt: string;
  demoId: string; version: 1; action: "confirm" | "correct" | "cancel";
};

export function verifyWebhookToken(candidate: string, expected: string) {
  return timingSafeEqual(createHash("sha256").update(candidate).digest(), createHash("sha256").update(expected).digest());
}

export function isWebhookSignature(signature: string | null): signature is string {
  return signature !== null && /^sha256=[a-fA-F0-9]{64}$/.test(signature);
}

export function verifyWebhookSignature(bytes: Uint8Array, signature: string | null, secret: string) {
  if (!isWebhookSignature(signature)) return false;
  const expected = createHmac("sha256", secret).update(bytes).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"));
}

// Meta envelopes evolve. Strip unknown properties; never retain contacts, text,
// captions, titles, display numbers, statuses or the original payload in captures.
const envelopeSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({
    id: resourceId,
    changes: z.array(z.object({ field: z.string().max(80), value: z.unknown() })).min(1).max(10),
  })).min(1).max(10),
});
const messagesSchema = z.object({
  messaging_product: z.literal("whatsapp"),
  metadata: z.object({ phone_number_id: resourceId }),
  messages: z.array(z.object({
    from: operatorId, id: z.string().min(1).max(512),
    timestamp: z.string().regex(/^\d{1,10}$/), type: z.string().min(1).max(40),
    audio: z.unknown().optional(), interactive: z.unknown().optional(),
  })).max(20).optional(),
});
const audioSchema = z.object({ id: resourceId });
const interactiveSchema = z.object({
  type: z.string().max(40), button_reply: z.object({ id: z.string().max(256) }).optional(),
});
const pocButton = /^poc:([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):1:(confirm|correct|cancel)$/;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
  return result.data;
}

export function authorizedWebhookMessages(payload: unknown, config: WebhookConfiguration) {
  const envelope = parse(envelopeSchema, payload);
  const messages: z.infer<typeof messagesSchema>["messages"] = [];
  for (const entry of envelope.entry) {
    if (entry.id !== config.WHATSAPP_BUSINESS_ACCOUNT_ID) throw new PocError("WEBHOOK_RESOURCE_FORBIDDEN");
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const value = parse(messagesSchema, change.value);
      if (value.metadata.phone_number_id !== config.WHATSAPP_PHONE_NUMBER_ID) throw new PocError("WEBHOOK_RESOURCE_FORBIDDEN");
      for (const message of value.messages ?? []) {
        if (message.from !== config.WHATSAPP_TEST_RECIPIENT) throw new PocError("WEBHOOK_OPERATOR_FORBIDDEN");
        messages.push(message);
        if (messages.length > 200) throw new PocError("WEBHOOK_EVENT_LIMIT");
      }
    }
  }
  return messages;
}

export function collectPocWebhookEvents(payload: unknown, config: WebhookConfiguration): PocWebhookCapture[] {
  const captures: PocWebhookCapture[] = [];
  for (const message of authorizedWebhookMessages(payload, config)) {
        // Hash wamid: the original opaque ID may encode the sender's phone.
        const common = {
          messageRef: createHash("sha256").update(message.id).digest("hex").slice(0, 24),
          sentAt: new Date(Number(message.timestamp) * 1000).toISOString(),
        };
        if (message.type === "audio") {
          captures.push({ event: "whatsapp_poc_audio", ...common, mediaId: parse(audioSchema, message.audio).id });
        } else if (message.type === "interactive") {
          const interactive = parse(interactiveSchema, message.interactive);
          if (interactive.type !== "button_reply") continue;
          if (!interactive.button_reply) throw new PocError("INVALID_WEBHOOK_PAYLOAD");
          const button = pocButton.exec(interactive.button_reply.id);
          if (button) captures.push({
            event: "whatsapp_poc_button", ...common, demoId: button[1], version: 1,
            action: button[2] as "confirm" | "correct" | "cancel",
          });
        }
        if (captures.length > 20) throw new PocError("WEBHOOK_EVENT_LIMIT");
  }
  return captures; // The WHOLE batch is validated before the caller emits logs.
}
