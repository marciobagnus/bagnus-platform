import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  extractionInstructions,
  intakeExtractionJsonSchema,
  intakeExtractionSchema,
  type IntakeExtraction,
} from "../application/intake-extraction.ts";

type Environment = Readonly<Record<string, string | undefined>>;
type Fetch = typeof globalThis.fetch;
type Provider = "groq" | "meta";
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const JSON_LIMIT = 256 * 1024;
const ERROR_DIAGNOSTIC_LIMIT = 64 * 1024;
const audioExtensions: Record<string, string> = {
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/flac": "flac",
  "audio/webm": "webm",
};

export class PocError extends Error {
  constructor(
    public readonly code: string,
    public readonly provider?: Provider,
    public readonly status?: number,
    public readonly retryAfterSeconds?: number,
    public readonly diagnostic?: GroqErrorDiagnostic,
  ) {
    // Never propagate provider bodies, URLs, credentials or input data.
    super(`POC: ${code}${provider ? ` (${provider})` : ""}${status ? ` HTTP ${status}` : ""}`);
  }
}

export type GroqErrorDiagnostic = {
  body: "json" | "non_json" | "unavailable";
  providerCode?: string | null;
  providerType?: string | null;
  parameter?: string | null;
  signals?: {
    jsonValidation: boolean;
    schema: boolean;
    tokenLimit: boolean;
    safetyOrRefusal: boolean;
    unsupportedParameter: boolean;
  };
  failedGenerationPresent?: boolean;
};

// Error messages can echo prompts, credentials or failed generations. Project only
// known metadata values and fixed signals; never return free text or reasoning.
async function groqErrorDiagnostic(response: Response): Promise<GroqErrorDiagnostic> {
  let bytes: Uint8Array;
  try { bytes = await limitedBody(response, ERROR_DIAGNOSTIC_LIMIT); }
  catch { return { body: "unavailable" }; }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return { body: "non_json" }; }
  const envelope = z.object({ error: z.object({
    code: z.unknown().optional(), type: z.unknown().optional(), param: z.unknown().optional(),
    message: z.unknown().optional(), failed_generation: z.unknown().optional(),
  }) }).safeParse(parsed);
  if (!envelope.success) return { body: "json" };
  const error = envelope.data.error;
  const known = (value: unknown, allowed: readonly string[]) =>
    value == null ? null : typeof value === "string" && allowed.includes(value) ? value : "unrecognized";
  const message = typeof error.message === "string" ? error.message : "";
  return {
    body: "json",
    providerCode: known(error.code, [
      "json_validate_failed", "invalid_json_schema", "context_length_exceeded",
      "content_policy_violation", "model_not_found", "invalid_api_key", "rate_limit_exceeded",
    ]),
    providerType: known(error.type, [
      "invalid_request_error", "invalid_request", "server_error", "permission_error",
      "authentication_error", "rate_limit_error",
    ]),
    parameter: known(error.param, [
      "model", "messages", "response_format", "response_format.json_schema",
      "response_format.json_schema.schema", "max_completion_tokens", "temperature",
      "reasoning_effort", "reasoning_format", "include_reasoning", "tools",
    ]),
    signals: {
      jsonValidation: error.code === "json_validate_failed" || /failed to (generate|validate) json|json.{0,40}validat/i.test(message),
      schema: /\bschema\b/i.test(message),
      tokenLimit: /max[_ -]?(completion[_ -]?)?tokens|token limit|context.{0,20}(length|limit)/i.test(message),
      safetyOrRefusal: /refus|safety|content[_ -]?filter|policy/i.test(message),
      unsupportedParameter: /unsupported|not supported|not permitted|not allowed|invalid parameter/i.test(message),
    },
    failedGenerationPresent: error.failed_generation !== undefined,
  };
}

export function configurationStatus(env: Environment) {
  return Object.fromEntries([
    "GROQ_API_KEY", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_API_VERSION", "WHATSAPP_TEST_RECIPIENT",
    "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_POC_MEDIA_ID",
    "POC_FREE_QUOTA_CONFIRMED", "POC_FICTITIOUS_DATA_CONFIRMED",
  ].map((key) => [key, Boolean(env[key]?.trim())]));
}

function required(env: Environment, name: string) {
  const value = env[name]?.trim();
  if (!value) throw new PocError(`MISSING_${name}`);
  return value;
}

export function requireLiveChecks(env: Environment) {
  if (env.POC_FREE_QUOTA_CONFIRMED !== "true") throw new PocError("FREE_QUOTA_NOT_CONFIRMED");
  if (env.POC_FICTITIOUS_DATA_CONFIRMED !== "true") throw new PocError("FICTITIOUS_DATA_NOT_CONFIRMED");
}

export function groqConfiguration(env: Environment) {
  return {
    apiKey: required(env, "GROQ_API_KEY"),
    transcribeModel: env.GROQ_TRANSCRIBE_MODEL?.trim() || "whisper-large-v3",
    extractModel: env.GROQ_EXTRACT_MODEL?.trim() || "openai/gpt-oss-20b",
  };
}

export function metaConfiguration(env: Environment) {
  const apiVersion = required(env, "WHATSAPP_API_VERSION");
  const phoneNumberId = required(env, "WHATSAPP_PHONE_NUMBER_ID");
  const businessAccountId = required(env, "WHATSAPP_BUSINESS_ACCOUNT_ID");
  if (!/^v\d+\.\d+$/.test(apiVersion) || !/^\d{1,30}$/.test(phoneNumberId) || !/^\d{1,30}$/.test(businessAccountId)) {
    throw new PocError("INVALID_META_CONFIGURATION");
  }
  return { apiVersion, phoneNumberId, businessAccountId, accessToken: required(env, "WHATSAPP_ACCESS_TOKEN") };
}

async function limitedBody(response: Response, limit: number): Promise<Uint8Array> {
  const length = Number(response.headers.get("content-length"));
  if (length > limit) {
    await response.body?.cancel();
    throw new PocError("RESPONSE_TOO_LARGE");
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new PocError("RESPONSE_TOO_LARGE");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function request(
  provider: Provider, url: string, init: RequestInit, fetcher: Fetch,
  options: { timeoutMs: number; limit: number; diagnostic?: boolean } = { timeoutMs: 15_000, limit: JSON_LIMIT },
) {
  try {
    const response = await fetcher(url, {
      ...init, redirect: "error", signal: AbortSignal.timeout(options.timeoutMs),
    });
    if (!response.ok) {
      const header = response.headers.get("retry-after");
      const seconds = header === null ? undefined : /^\d+$/.test(header)
        ? Number(header) : Math.max(0, Math.ceil((Date.parse(header) - Date.now()) / 1000));
      const diagnostic = provider === "groq" && options.diagnostic
        ? await groqErrorDiagnostic(response) : undefined;
      if (!diagnostic) await response.body?.cancel();
      throw new PocError("HTTP_ERROR", provider, response.status, Number.isFinite(seconds) ? seconds : undefined, diagnostic);
    }
    return await limitedBody(response, options.limit);
  } catch (error) {
    if (error instanceof PocError) throw error;
    throw new PocError("NETWORK_OR_TIMEOUT", provider);
  }
}

function decode<T>(bytes: Uint8Array, schema: z.ZodType<T>, provider: Provider): T {
  try {
    return schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new PocError("INVALID_RESPONSE", provider);
  }
}

export type PocAudio = { bytes: Uint8Array; mimeType: string };

export function validateAudio(audio: PocAudio) {
  const mimeType = audio.mimeType.split(";", 1)[0].trim().toLowerCase();
  if (!audio.bytes.byteLength || audio.bytes.byteLength > MAX_AUDIO_BYTES) throw new PocError("AUDIO_SIZE_LIMIT");
  if (!audioExtensions[mimeType]) throw new PocError("UNSUPPORTED_AUDIO_FORMAT");
  if (mimeType === "audio/ogg" && new TextDecoder().decode(audio.bytes.slice(0, 4)) !== "OggS") {
    throw new PocError("INVALID_OGG_CONTAINER");
  }
  return { mimeType, extension: audioExtensions[mimeType] };
}

export class GroqPocClient {
  constructor(private readonly config: ReturnType<typeof groqConfiguration>, private readonly fetcher: Fetch = fetch) {}

  private call(path: string, body?: BodyInit, json = false, timeoutMs = 15_000, diagnostic = false) {
    return request("groq", `https://api.groq.com/openai/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${this.config.apiKey}`, ...(json ? { "Content-Type": "application/json" } : {}) },
      body,
    }, this.fetcher, { timeoutMs, limit: JSON_LIMIT, diagnostic });
  }

  async verifyModels() {
    const response = decode(await this.call("models"), z.object({ data: z.array(z.object({ id: z.string() })) }), "groq");
    const ids = new Set(response.data.map((model) => model.id));
    if (!ids.has(this.config.transcribeModel) || !ids.has(this.config.extractModel)) throw new PocError("MODEL_UNAVAILABLE", "groq");
    return { transcribeAvailable: true, extractAvailable: true };
  }

  async transcribe(audio: PocAudio) {
    const { mimeType, extension } = validateAudio(audio);
    const form = new FormData();
    form.set("file", new Blob([Uint8Array.from(audio.bytes).buffer], { type: mimeType }), `poc.${extension}`);
    form.set("model", this.config.transcribeModel);
    form.set("language", "es");
    form.set("response_format", "verbose_json");
    form.set("temperature", "0");
    const start = performance.now();
    const value = decode(await this.call("audio/transcriptions", form, false, 45_000), z.object({
      text: z.string(), duration: z.number().nonnegative().optional(),
    }), "groq");
    if (!value.text.trim()) throw new PocError("EMPTY_TRANSCRIPT", "groq");
    return { text: value.text, durationSeconds: value.duration ?? null, mimeType, elapsedMs: Math.round(performance.now() - start) };
  }

  async extract(text: string, diagnostic = false) {
    if (!text.trim() || text.length > 8_000) throw new PocError("TEXT_SIZE_LIMIT");
    const start = performance.now();
    const response = decode(await this.call("chat/completions", JSON.stringify({
      model: this.config.extractModel,
      messages: [{ role: "system", content: extractionInstructions }, { role: "user", content: text }],
      response_format: { type: "json_schema", json_schema: { name: "intake_proposal_v1", strict: true, schema: intakeExtractionJsonSchema } },
      max_completion_tokens: 2_048,
    }), true, 30_000, diagnostic), z.object({
      choices: z.array(z.object({ finish_reason: z.string(), message: z.object({ content: z.string().nullable() }) })).length(1),
      usage: z.object({ prompt_tokens: z.number().nonnegative(), completion_tokens: z.number().nonnegative(), total_tokens: z.number().nonnegative() }).optional(),
    }), "groq");
    if (response.choices[0].finish_reason !== "stop" || !response.choices[0].message.content) throw new PocError("INCOMPLETE_EXTRACTION", "groq");
    const value = decode(new TextEncoder().encode(response.choices[0].message.content), intakeExtractionSchema, "groq");
    for (const field of value.clearFields) {
      const [group, key] = field.split(".");
      const current: Record<string, unknown> = key ? value[group as "customer" | "machine"] : value;
      if (current[key ?? group] !== null) throw new PocError("CONTRADICTORY_EXTRACTION", "groq");
    }
    return { value, usage: response.usage ?? null, elapsedMs: Math.round(performance.now() - start) };
  }
}

export function assertOfficialMediaUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new PocError("UNSAFE_MEDIA_URL"); }
  if (url.protocol !== "https:" || url.hostname !== "lookaside.fbsbx.com" ||
      url.username || url.password || (url.port && url.port !== "443") ||
      !url.pathname.startsWith("/whatsapp_business/attachments/")) throw new PocError("UNSAFE_MEDIA_URL");
  return url.toString();
}

type DemoSource = "audio" | "fixture-complete";

export function buildDemoMessage(value: IntakeExtraction, source: DemoSource = "audio") {
  const show = (text: string | null) => text ?? "sin informar";
  const body = [
    source === "fixture-complete"
      ? "DEMO TÉCNICA — DATOS FICTICIOS. Fixture complete; no es resultado del audio recibido. No registra ingresos."
      : "DEMO — DATOS FICTICIOS. No registra ingresos.",
    `Cliente: ${show(value.customer.name)} ${show(value.customer.lastName)}`,
    ...["dni", "phone", "email", "address"].map((key) => `${key}: ${show(value.customer[key as keyof typeof value.customer])}`),
    ...Object.entries(value.machine).map(([key, text]) => `${key}: ${show(text)}`),
    `Falla: ${show(value.reportedIssue)}`, `Accesorios: ${show(value.receivedAccessories)}`,
    `Eliminar explícitamente: ${value.clearFields.join(", ") || "ningún campo"}`,
  ].join("\n");
  if (body.length > 1024) throw new PocError("DEMO_MESSAGE_TOO_LONG");
  const id = randomUUID();
  return {
    type: "interactive", interactive: {
      type: "button", body: { text: body },
      footer: { text: "Los botones son de prueba; no crean una orden." },
      action: { buttons: [
        ["confirm", "Confirmar"], ["correct", "Corregir"], ["cancel", "Cancelar"],
      ].map(([action, title]) => ({ type: "reply", reply: { id: `poc:${id}:1:${action}`, title } })) },
    },
  };
}

export function assertDemoDestination(recipient: string, lastInboundAt: string, now = Date.now()) {
  if (!/^\d{8,15}$/.test(recipient)) throw new PocError("INVALID_TEST_RECIPIENT");
  const last = Date.parse(lastInboundAt);
  if (!Number.isFinite(last) || last > now || now - last >= 24 * 60 * 60 * 1000) throw new PocError("SERVICE_WINDOW_NOT_CONFIRMED");
}

export class MetaPocClient {
  constructor(private readonly config: ReturnType<typeof metaConfiguration>, private readonly fetcher: Fetch = fetch) {}

  private call(path: string, body?: object) {
    return request("meta", `https://graph.facebook.com/${this.config.apiVersion}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${this.config.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }, this.fetcher);
  }

  async verifyNumber() {
    const response = decode(await this.call(`${this.config.businessAccountId}/phone_numbers?fields=id&limit=100`),
      z.object({ data: z.array(z.object({ id: z.string() })) }), "meta");
    if (!response.data.some((number) => number.id === this.config.phoneNumberId)) throw new PocError("PHONE_NOT_IN_ACCOUNT", "meta");
    return { phoneInAccount: true };
  }

  async downloadAudio(mediaId: string): Promise<PocAudio> {
    if (!/^\d{1,30}$/.test(mediaId)) throw new PocError("INVALID_MEDIA_ID");
    const metadata = decode(await this.call(`${mediaId}?phone_number_id=${this.config.phoneNumberId}`), z.object({
      id: z.string(), url: z.string(), mime_type: z.string(), file_size: z.number().int().positive(),
    }), "meta");
    if (metadata.id !== mediaId || metadata.file_size > MAX_AUDIO_BYTES) throw new PocError("INVALID_MEDIA_METADATA", "meta");
    const mimeType = metadata.mime_type.split(";", 1)[0].trim().toLowerCase();
    if (!audioExtensions[mimeType]) throw new PocError("UNSUPPORTED_AUDIO_FORMAT");
    const bytes = await request("meta", assertOfficialMediaUrl(metadata.url), {
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
    }, this.fetcher, { timeoutMs: 20_000, limit: MAX_AUDIO_BYTES });
    if (bytes.byteLength !== metadata.file_size) throw new PocError("MEDIA_SIZE_MISMATCH", "meta");
    const audio = { bytes, mimeType };
    validateAudio(audio);
    return audio;
  }

  async sendDemo(value: IntakeExtraction, recipient: string, lastInboundAt: string, now = Date.now(), source: DemoSource = "audio") {
    assertDemoDestination(recipient, lastInboundAt, now);
    const parsed = intakeExtractionSchema.safeParse(value);
    if (!parsed.success) throw new PocError("INVALID_DEMO_PROPOSAL");
    const response = decode(await this.call(`${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp", recipient_type: "individual", to: recipient,
      ...buildDemoMessage(parsed.data, source),
    }), z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) }), "meta");
    // Acceptance is not evidence of delivery. Keep the identifier in memory only.
    return { accepted: true, messageId: response.messages[0].id };
  }

  async sendPreview(body: string, recipient: string, lastInboundAt: Date, now = Date.now()) {
    assertDemoDestination(recipient, lastInboundAt.toISOString(), now);
    if (!body.trim() || body.length > 4096) throw new PocError("PREVIEW_SIZE_LIMIT");
    decode(await this.call(`${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp", recipient_type: "individual", to: recipient,
      type: "text", text: { body, preview_url: false },
    }), z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) }), "meta");
  }
}
