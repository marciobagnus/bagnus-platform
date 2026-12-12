import { intakeExtractionSchema, type IntakeExtraction } from "./intake-extraction.ts";

export type IncomingIntakeEvent = { messageKey: string; kind: "audio" | "unsupported"; mediaId: string | null; sentAt: Date };
export type EventLease = IncomingIntakeEvent & { id: string; leaseToken: string; attempts: number; transcript: string | null };
export type OutboxLease = { id: string; leaseToken: string; attempts: number; body: string; lastInboundAt: Date };
export type Preview = { proposal: IntakeExtraction; missingFields: string[]; body: string };
export interface IntakeStore {
  receive(events: IncomingIntakeEvent[], now: Date): Promise<void>;
  claimEvent(now: Date): Promise<EventLease | null>;
  checkpoint(lease: EventLease, transcript: string, now: Date): Promise<boolean>;
  finish(lease: EventLease, preview: Preview | null, body: string, now: Date): Promise<boolean>;
  failEvent(lease: EventLease, code: string, retryAt: Date | null, now: Date): Promise<void>;
  claimOutbox(now: Date): Promise<OutboxLease | null>;
  settleOutbox(lease: OutboxLease, state: "SENT" | "FAILED" | "UNKNOWN" | "PENDING", code: string | null, retryAt: Date | null, now: Date): Promise<void>;
  hasActiveDraft(now: Date): Promise<boolean>;
}
export interface IntakeProviders {
  transcribe(mediaId: string): Promise<string>;
  extract(text: string): Promise<IntakeExtraction>;
  send(body: string, lastInboundAt: Date): Promise<void>;
}
export type ProcessingFailure = { code: string; transient: boolean; uncertainSend: boolean; retryAfterSeconds: number };

export function preparePreview(value: IntakeExtraction): Preview {
  const proposal = intakeExtractionSchema.parse(value);
  const fields = [
    ["nombre", proposal.customer.name], ["apellido", proposal.customer.lastName], ["teléfono", proposal.customer.phone],
    ["marca", proposal.machine.brand], ["tipo", proposal.machine.type], ["falla informada", proposal.reportedIssue],
  ];
  const missingFields = fields.filter(([, text]) => !text?.trim()).map(([label]) => label!);
  const show = (text: string | null) => text?.trim() || "sin informar";
  const body = [
    "VISTA PREVIA — DATOS FICTICIOS. No se registró ningún ingreso.",
    `Cliente: ${show(proposal.customer.name)} ${show(proposal.customer.lastName)}`,
    ...[
      ["DNI", proposal.customer.dni], ["Teléfono", proposal.customer.phone], ["Email", proposal.customer.email], ["Dirección", proposal.customer.address],
      ["Marca", proposal.machine.brand], ["Tipo", proposal.machine.type], ["Modelo", proposal.machine.model], ["Serie", proposal.machine.serialNumber],
    ].map(([label, text]) => `${label}: ${show(text)}`),
    `Falla: ${show(proposal.reportedIssue)}`, `Accesorios: ${show(proposal.receivedAccessories)}`,
    `Datos obligatorios faltantes: ${missingFields.join(", ") || "ninguno"}.`,
    "Revisá especialmente nombres y números. Esta versión de prueba todavía no permite completar, corregir ni confirmar ingresos.",
  ].join("\n");
  if (body.length > 4096) throw new Error("PREVIEW_SIZE_LIMIT");
  return { proposal, missingFields, body };
}

const unavailable = "Esta versión de prueba solo prepara una vista previa de un audio. Todavía no permite completar, corregir ni confirmar ingresos. No se registró ningún ingreso.";
const busy = "Ya hay una vista previa pendiente. Esta versión de prueba no inicia otro ingreso hasta que venza la anterior. No se registró ningún ingreso.";

// One bounded event + one outgoing message per invocation; no timers/polling loop.
export async function processIntakeOnce(deps: {
  store: IntakeStore; providers: IntakeProviders; enabled: () => boolean;
  classify: (error: unknown) => ProcessingFailure; now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  if (!deps.enabled()) return;
  const lease = await deps.store.claimEvent(now());
  if (lease) {
    try {
      if (lease.kind !== "audio") await deps.store.finish(lease, null, unavailable, now());
      else if (await deps.store.hasActiveDraft(now())) await deps.store.finish(lease, null, busy, now());
      else {
        let transcript = lease.transcript;
        if (transcript === null) {
          if (!deps.enabled()) return;
          transcript = await deps.providers.transcribe(lease.mediaId!);
          if (!transcript.trim() || transcript.length > 8000) throw new Error("TRANSCRIPT_SIZE_LIMIT");
          if (!deps.enabled() || !await deps.store.checkpoint(lease, transcript, now())) return;
        }
        if (!deps.enabled()) return;
        const preview = preparePreview(await deps.providers.extract(transcript));
        if (!deps.enabled()) return;
        await deps.store.finish(lease, preview, preview.body, now());
      }
    } catch (error) {
      const failure = deps.classify(error);
      await deps.store.failEvent(lease, failure.code,
        failure.transient && lease.attempts < 3 ? new Date(now().getTime() + Math.max(30, failure.retryAfterSeconds) * 1000) : null, now());
    }
  }
  if (!deps.enabled()) return;
  const outgoing = await deps.store.claimOutbox(now());
  if (!outgoing) return;
  let accepted = false;
  try {
    if (!deps.enabled()) return; // A claimed send becomes UNKNOWN if its lease expires.
    await deps.providers.send(outgoing.body, outgoing.lastInboundAt);
    accepted = true;
    await deps.store.settleOutbox(outgoing, "SENT", null, null, now());
  } catch (error) {
    const failure = deps.classify(error);
    // A DB failure recording acceptance must NEVER replay the external send.
    const uncertain = accepted || failure.uncertainSend;
    const retry = failure.transient && !uncertain && outgoing.attempts < 3;
    await deps.store.settleOutbox(outgoing, uncertain ? "UNKNOWN" : retry ? "PENDING" : "FAILED", failure.code,
      retry ? new Date(now().getTime() + Math.max(30, failure.retryAfterSeconds) * 1000) : null, now());
  }
}
