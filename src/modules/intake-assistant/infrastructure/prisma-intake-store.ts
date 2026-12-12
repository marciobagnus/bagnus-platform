import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "../../../generated/prisma/client.ts";
import type { IntakeStore, IncomingIntakeEvent, EventLease, OutboxLease, Preview } from "../application/intake-processing.ts";
import { PocError } from "./poc-providers.ts";

const leaseMs = 180_000;
const windowMs = 24 * 60 * 60 * 1000;
const pending = ["RECEIVED", "RETRY_PENDING", "PROCESSING"] as const;

// All short state transitions serialize on the configured existing internal user.
// No transaction is held during provider calls. A lease token fences late workers.
export class PrismaIntakeStore implements IntakeStore {
  constructor(private readonly client: PrismaClient, private readonly userId: string, private readonly enabled: () => boolean) {}

  private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (!this.enabled()) throw new PocError("INTAKE_DISABLED");
    return this.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM internal_users WHERE id = ${this.userId}::uuid FOR UPDATE`;
      const actor = await tx.internalUser.findUnique({ where: { id: this.userId }, select: { active: true, role: true } });
      if (!this.enabled()) throw new PocError("INTAKE_DISABLED");
      if (!actor?.active || !["ADMIN", "STAFF"].includes(actor.role)) throw new PocError("WEBHOOK_OPERATOR_FORBIDDEN");
      return work(tx);
    });
  }

  async receive(events: IncomingIntakeEvent[], now: Date) {
    await this.transaction(async (tx) => {
      const existing = await tx.intakeEvent.findMany({ where: { messageKey: { in: events.map(e => e.messageKey) } }, select: { messageKey: true } });
      const keys = new Set(existing.map(e => e.messageKey));
      const fresh = events.filter(e => { if (keys.has(e.messageKey)) return false; keys.add(e.messageKey); return true; });
      const daily = await tx.intakeEvent.count({ where: { userId: this.userId, receivedAt: { gte: new Date(now.getTime() - windowMs) } } });
      if (daily + fresh.length > 50) throw new PocError("WEBHOOK_RATE_LIMIT");
      await tx.intakeEvent.createMany({ data: fresh.map(event => ({ ...event, id: randomUUID(), userId: this.userId,
        receivedAt: now, nextAttemptAt: now, state: now.getTime() - event.sentAt.getTime() >= windowMs ? "FAILED" : "RECEIVED",
        lastErrorCode: now.getTime() - event.sentAt.getTime() >= windowMs ? "EXPIRED_EVENT" : null,
      })), skipDuplicates: true });
    });
  }

  private async owns(tx: Prisma.TransactionClient, lease: EventLease, now: Date) {
    return await tx.intakeEvent.count({ where: { id: lease.id, userId: this.userId, state: "PROCESSING", leaseToken: lease.leaseToken, leaseUntil: { gt: now } } }) === 1;
  }
  private async expireDrafts(tx: Prisma.TransactionClient, now: Date) {
    await tx.intakeDraft.updateMany({ where: { userId: this.userId, state: { in: ["COLLECTING", "AWAITING_CONFIRMATION"] }, expiresAt: { lte: now } }, data: { state: "EXPIRED" } });
  }

  async claimEvent(now: Date): Promise<EventLease | null> {
    return this.transaction(async (tx) => {
      await this.expireDrafts(tx, now);
      // Content retention is independent of deduplication keys (kept for the pilot).
      const cutoff = new Date(now.getTime() - 7 * windowMs);
      await tx.intakeEvent.updateMany({ where: { userId: this.userId, receivedAt: { lt: cutoff } }, data: { transcript: null, mediaId: null } });
      await tx.intakeDraft.updateMany({ where: { userId: this.userId, state: "EXPIRED", createdAt: { lt: cutoff } }, data: { proposal: {}, missingFields: [] } });
      await tx.intakeOutboxMessage.updateMany({ where: { userId: this.userId, createdAt: { lt: cutoff } }, data: { body: "Contenido retirado por retención." } });
      const event = await tx.intakeEvent.findFirst({ where: { userId: this.userId, state: { in: [...pending] } }, orderBy: { sequence: "asc" } });
      if (!event || event.nextAttemptAt > now || (event.leaseUntil && event.leaseUntil > now)) return null;
      if (event.attempts >= 3 || now.getTime() - event.sentAt.getTime() >= windowMs) {
        await tx.intakeEvent.update({ where: { id: event.id }, data: { state: "FAILED", leaseToken: null, leaseUntil: null, lastErrorCode: "ATTEMPTS_OR_WINDOW_EXHAUSTED" } });
        return null;
      }
      const token = randomUUID();
      await tx.intakeEvent.update({ where: { id: event.id }, data: { state: "PROCESSING", attempts: { increment: 1 }, leaseToken: token, leaseUntil: new Date(now.getTime() + leaseMs) } });
      return { id: event.id, messageKey: event.messageKey, kind: event.kind === "audio" ? "audio" : "unsupported",
        mediaId: event.mediaId, sentAt: event.sentAt, transcript: event.transcript, leaseToken: token, attempts: event.attempts + 1 };
    });
  }

  async checkpoint(lease: EventLease, transcript: string, now: Date) {
    return this.transaction(async (tx) => {
      if (!await this.owns(tx, lease, now)) return false;
      await tx.intakeEvent.update({ where: { id: lease.id }, data: { transcript } });
      return true;
    });
  }

  async hasActiveDraft(now: Date) {
    return this.transaction(async (tx) => {
      await this.expireDrafts(tx, now);
      return await tx.intakeDraft.count({ where: { userId: this.userId, state: { in: ["COLLECTING", "AWAITING_CONFIRMATION"] } } }) > 0;
    });
  }

  async finish(lease: EventLease, preview: Preview | null, body: string, now: Date) {
    return this.transaction(async (tx) => {
      if (!await this.owns(tx, lease, now)) return false;
      if (preview) {
        await this.expireDrafts(tx, now);
        await tx.intakeDraft.create({ data: { id: randomUUID(), userId: this.userId, sourceEventId: lease.id,
          proposal: preview.proposal, missingFields: preview.missingFields, createdAt: now,
          state: preview.missingFields.length ? "COLLECTING" : "AWAITING_CONFIRMATION", expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
        } });
      }
      await tx.intakeOutboxMessage.create({ data: { id: randomUUID(), userId: this.userId, sourceEventId: lease.id, body, createdAt: now, nextAttemptAt: now } });
      await tx.intakeEvent.update({ where: { id: lease.id }, data: { state: "PROCESSED", leaseUntil: null, leaseToken: null, lastErrorCode: null } });
      return true;
    });
  }

  async failEvent(lease: EventLease, code: string, retryAt: Date | null, now: Date) {
    await this.transaction(async (tx) => {
      if (!await this.owns(tx, lease, now)) return;
      await tx.intakeEvent.update({ where: { id: lease.id }, data: { state: retryAt ? "RETRY_PENDING" : "FAILED",
        nextAttemptAt: retryAt ?? now, lastErrorCode: code, leaseToken: null, leaseUntil: null } });
      if (!retryAt && now.getTime() - lease.sentAt.getTime() < windowMs) {
        await tx.intakeOutboxMessage.create({ data: { id: randomUUID(), userId: this.userId, sourceEventId: lease.id,
          body: "No pude preparar la vista previa. No se registró ningún ingreso. Podés enviar otro audio ficticio más breve.", nextAttemptAt: now, createdAt: now } });
      }
    });
  }

  async claimOutbox(now: Date): Promise<OutboxLease | null> {
    return this.transaction(async (tx) => {
      const item = await tx.intakeOutboxMessage.findFirst({ where: { userId: this.userId, state: { in: ["PENDING", "SENDING"] } },
        include: { sourceEvent: { select: { sentAt: true, draft: { select: { expiresAt: true } } } } },
        orderBy: { sourceEvent: { sequence: "asc" } } });
      if (!item || item.nextAttemptAt > now || (item.leaseUntil && item.leaseUntil > now)) return null;
      if (item.state === "SENDING") {
        await tx.intakeOutboxMessage.update({ where: { id: item.id }, data: { state: "UNKNOWN", lastErrorCode: "SEND_INTERRUPTED", leaseToken: null, leaseUntil: null } });
        return null; // Never automatically replay a send of uncertain outcome.
      }
      if ((item.sourceEvent.draft && item.sourceEvent.draft.expiresAt <= now) || now.getTime() - item.sourceEvent.sentAt.getTime() >= windowMs) {
        await tx.intakeOutboxMessage.update({ where: { id: item.id }, data: { state: "FAILED", lastErrorCode: "STALE_RESPONSE" } });
        return null;
      }
      const last = await tx.intakeEvent.aggregate({ where: { userId: this.userId }, _max: { sentAt: true } });
      const lastInboundAt = last._max.sentAt!;
      if (now.getTime() - lastInboundAt.getTime() >= windowMs || lastInboundAt > now || item.attempts >= 3) {
        await tx.intakeOutboxMessage.update({ where: { id: item.id }, data: { state: "FAILED", lastErrorCode: "SERVICE_WINDOW_OR_ATTEMPTS" } });
        return null;
      }
      const token = randomUUID();
      await tx.intakeOutboxMessage.update({ where: { id: item.id }, data: { state: "SENDING", attempts: { increment: 1 }, leaseToken: token, leaseUntil: new Date(now.getTime() + leaseMs) } });
      return { id: item.id, body: item.body, attempts: item.attempts + 1, leaseToken: token, lastInboundAt };
    });
  }

  async settleOutbox(lease: OutboxLease, state: "SENT" | "FAILED" | "UNKNOWN" | "PENDING", code: string | null, retryAt: Date | null, now: Date) {
    await this.transaction(async (tx) => {
      await tx.intakeOutboxMessage.updateMany({ where: { id: lease.id, userId: this.userId, state: "SENDING", leaseToken: lease.leaseToken, leaseUntil: { gt: now } },
        data: { state, lastErrorCode: code, nextAttemptAt: retryAt ?? now, leaseToken: null, leaseUntil: null } });
    });
  }
}
