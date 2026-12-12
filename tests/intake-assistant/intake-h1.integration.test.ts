import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { PrismaClient } from "../../src/generated/prisma/client.ts";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaIntakeStore } from "../../src/modules/intake-assistant/infrastructure/prisma-intake-store.ts";
import { preparePreview, processIntakeOnce, type IncomingIntakeEvent, type IntakeProviders } from "../../src/modules/intake-assistant/application/intake-processing.ts";
import { processingFailure } from "../../src/modules/intake-assistant/infrastructure/intake-configuration.ts";
import { PocError } from "../../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";

// No dotenv/global prisma import; fail closed before any network connection.
const url = process.env.INTAKE_TEST_DATABASE_URL ?? (process.env.GITHUB_ACTIONS === "true" ? process.env.DATABASE_URL : undefined);
if (!url) throw new Error("Use npm run test:intake:integration for a disposable local database");
const target = new URL(url);
if (!/^postgres(?:ql)?:$/.test(target.protocol) || target.hostname !== "127.0.0.1" || target.hash ||
    [...target.searchParams].some(([key, value]) => key !== "schema" || value !== "public") || target.searchParams.getAll("schema").length > 1 ||
    !(/^\/bagnus_intake_test_[a-z0-9_]+$/.test(target.pathname) || (process.env.GITHUB_ACTIONS === "true" && target.pathname === "/bagnus_ci"))) {
  throw new Error("A verified disposable loopback database is required");
}
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Real provider calls are forbidden in integration tests"); };
after(async () => { await client.$disconnect(); globalThis.fetch = originalFetch; });
const now = new Date("2026-12-11T21:00:00Z");
const complete = extractionCases.find(item => item.id === "complete")!.expected;
const preview = preparePreview(complete);
function event(key = randomUUID(), kind: "audio" | "unsupported" = "audio"): IncomingIntakeEvent {
  return { messageKey: createHash("sha256").update(key).digest("hex"), kind, mediaId: kind === "audio" ? "333" : null, sentAt: now };
}
async function fixture(work: (store: PrismaIntakeStore, userId: string) => Promise<void>) {
  const userId = randomUUID();
  await client.internalUser.create({ data: { id: userId, username: `intake-test-${userId}`, displayName: "Operador ficticio H1", passwordHash: "not-a-login-hash", active: true, role: "STAFF", createdAt: now, updatedAt: now } });
  try { await work(new PrismaIntakeStore(client, userId, () => true), userId); }
  finally {
    // Only records owned by this fixture, on the guarded disposable database.
    await client.intakeOutboxMessage.deleteMany({ where: { userId } });
    await client.intakeDraft.deleteMany({ where: { userId } });
    await client.intakeEvent.deleteMany({ where: { userId } });
    await client.internalUser.delete({ where: { id: userId } });
  }
}

test("H1 migrations install uniqueness, foreign keys and one-active-draft constraint on a disposable database", async () => {
  const identity = await client.$queryRaw<Array<{ db: string; host: string }>>`SELECT current_database() AS db, host(inet_server_addr()) AS host`;
  assert.equal(identity[0].host, "127.0.0.1");
  assert.ok(identity[0].db.startsWith("bagnus_intake_test_") || identity[0].db === "bagnus_ci");
  const indexes = await client.$queryRaw<Array<{ indexname: string }>>`SELECT indexname FROM pg_indexes WHERE tablename = 'intake_drafts'`;
  assert.ok(indexes.some(item => item.indexname === "intake_drafts_one_active_per_user"));
  const constraints = await client.$queryRaw<Array<{ conname: string }>>`SELECT conname FROM pg_constraint WHERE conname IN ('intake_events_valid_work', 'intake_drafts_positive_version', 'intake_outbox_valid_work')`;
  assert.equal(constraints.length, 3);
});

test("H1 duplicate deliveries received concurrently persist one event and grant one lease", async () => fixture(async (store, userId) => {
  const input = event();
  await Promise.all(Array.from({ length: 8 }, () => store.receive([input, input], now)));
  assert.equal(await client.intakeEvent.count({ where: { userId } }), 1);
  const leases = await Promise.all(Array.from({ length: 8 }, () => store.claimEvent(now)));
  assert.equal(leases.filter(Boolean).length, 1);
  assert.equal(leases.find(Boolean)!.attempts, 1);
}));

test("H1 expired leases recover; late workers cannot checkpoint, apply a draft or overwrite the new owner", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  const old = (await store.claimEvent(now))!;
  assert.equal(await store.claimEvent(new Date(now.getTime() + 1000)), null);
  const later = new Date(now.getTime() + 180001);
  const renewed = (await store.claimEvent(later))!;
  assert.notEqual(renewed.leaseToken, old.leaseToken);
  assert.equal(renewed.attempts, 2);
  assert.equal(await store.checkpoint(old, "stale", later), false);
  assert.equal(await store.finish(old, preview, preview.body, later), false);
  await store.failEvent(old, "STALE_ERROR", null, later);
  assert.equal(await store.finish(renewed, preview, preview.body, later), true);
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 1);
  assert.equal(await client.intakeOutboxMessage.count({ where: { userId } }), 1);
  assert.equal(await store.finish(renewed, preview, preview.body, later), false);
}));

test("H1 applying a proposal rolls back draft, outbox and event transition together on a write failure", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  const lease = (await store.claimEvent(now))!;
  await assert.rejects(store.finish(lease, preview, "x".repeat(4097), now));
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
  assert.equal(await client.intakeOutboxMessage.count({ where: { userId } }), 0);
  assert.equal((await client.intakeEvent.findUniqueOrThrow({ where: { id: lease.id } })).state, "PROCESSING");
  assert.equal(await store.finish(lease, preview, preview.body, now), true);
}));

test("H1 extraction retry resumes Whisper checkpoint and creates one preview/response without business writes", async () => fixture(async (store, userId) => {
  const before = await Promise.all([client.customer.count(), client.machine.count(), client.repairOrder.count(), client.repairStatusHistory.count()]);
  await store.receive([event()], now);
  let transcriptions = 0, extractions = 0, sends = 0, time = now;
  const providers: IntakeProviders = {
    transcribe: async () => { transcriptions++; return "Audio de prueba ficticio"; },
    extract: async () => { extractions++; if (extractions === 1) throw new PocError("HTTP_ERROR", "groq", 429, 30); return complete; },
    send: async () => { sends++; },
  };
  const run = () => processIntakeOnce({ store, providers, classify: processingFailure, enabled: () => true, now: () => time });
  await run();
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
  await run(); assert.equal(extractions, 1); // Backoff: don't consume another inference yet.
  time = new Date(now.getTime() + 30001);
  await Promise.all([run(), run(), run()]);
  assert.equal(transcriptions, 1); assert.equal(extractions, 2); assert.equal(sends, 1);
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 1);
  assert.equal((await client.intakeOutboxMessage.findFirstOrThrow({ where: { userId } })).state, "SENT");
  const after = await Promise.all([client.customer.count(), client.machine.count(), client.repairOrder.count(), client.repairStatusHistory.count()]);
  assert.deepEqual(after, before);
}));

test("H1 FIFO and retry backoff prevent a later message overtaking an earlier in-flight event", async () => fixture(async (store) => {
  const a = event(), b = event(); await store.receive([a, b], now);
  const lease = (await store.claimEvent(now))!; assert.equal(lease.messageKey, a.messageKey);
  await store.failEvent(lease, "TEST_RETRY", new Date(now.getTime() + 30000), now);
  assert.equal(await store.claimEvent(now), null);
  const later = new Date(now.getTime() + 30001), again = (await store.claimEvent(later))!;
  assert.equal(again.messageKey, a.messageKey);
  await store.finish(again, null, "primera respuesta ficticia", later);
  assert.equal((await store.claimEvent(later))!.messageKey, b.messageKey);
}));

test("H1 one active draft rejects a second draft and expiry allows a new audio preview", async () => fixture(async (store, userId) => {
  await store.receive([event(), event()], now);
  await store.finish((await store.claimEvent(now))!, preview, preview.body, now);
  const second = (await store.claimEvent(now))!;
  await assert.rejects(store.finish(second, preview, preview.body, now));
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 1);
  assert.equal(await store.hasActiveDraft(new Date(now.getTime() + 3600001)), false);
  await store.receive([{ ...event(), sentAt: new Date(now.getTime() + 3600001) }], new Date(now.getTime() + 3600001));
  // A crashed second event recovers but must not create more than one active draft.
  const later = new Date(now.getTime() + 3600001);
  const recovered = (await store.claimEvent(later))!;
  await store.finish(recovered, preview, preview.body, later);
  assert.equal(await client.intakeDraft.count({ where: { userId, state: { in: ["COLLECTING", "AWAITING_CONFIRMATION"] } } }), 1);
}));

test("H1 uncertain/interrupted sends are not replayed; old outbox leases cannot settle new state", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  await store.finish((await store.claimEvent(now))!, preview, preview.body, now);
  const first = (await store.claimOutbox(now))!;
  assert.equal(await store.claimOutbox(now), null);
  const later = new Date(now.getTime() + 180001);
  assert.equal(await store.claimOutbox(later), null);
  assert.equal((await client.intakeOutboxMessage.findUniqueOrThrow({ where: { id: first.id } })).state, "UNKNOWN");
  await store.settleOutbox(first, "SENT", null, null, later);
  assert.equal((await client.intakeOutboxMessage.findUniqueOrThrow({ where: { id: first.id } })).state, "UNKNOWN");
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 1);
  assert.equal(await store.claimOutbox(later), null);
}));

test("H1 explicit 429 retry keeps outbox contents, allows one sender and respects attempts/backoff", async () => fixture(async (store) => {
  await store.receive([event()], now); await store.finish((await store.claimEvent(now))!, preview, preview.body, now);
  const first = (await store.claimOutbox(now))!;
  const later = new Date(now.getTime() + 30001);
  await store.settleOutbox(first, "PENDING", "PROVIDER_HTTP_429", later, now);
  assert.equal(await store.claimOutbox(now), null);
  const claims = await Promise.all([store.claimOutbox(later), store.claimOutbox(later)]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(claims.find(Boolean)!.body, first.body);
  assert.equal(claims.find(Boolean)!.attempts, 2);
}));

test("H1 inactive actors and disabled flags reject receipt and final application", async () => fixture(async (store, userId) => {
  await store.receive([event()], now); const lease = (await store.claimEvent(now))!;
  await client.internalUser.update({ where: { id: userId }, data: { active: false } });
  await assert.rejects(store.receive([event()], now));
  await assert.rejects(store.finish(lease, preview, preview.body, now));
  await client.internalUser.update({ where: { id: userId }, data: { active: true } });
  const disabled = new PrismaIntakeStore(client, userId, () => false);
  await assert.rejects(disabled.receive([event()], now));
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
}));

test("H1 permanently failed inference has a safe reply; old events cannot trigger inference or expired-window sends", async () => fixture(async (store, userId) => {
  const old = { ...event(), sentAt: new Date(now.getTime() - 86400001) };
  await store.receive([old], now); assert.equal(await store.claimEvent(now), null);
  await store.receive([event()], now);
  const lease = (await store.claimEvent(now))!;
  await store.failEvent(lease, "INVALID_INPUT_OR_PROCESSING_ERROR", null, now);
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
  assert.ok((await client.intakeOutboxMessage.findFirstOrThrow({ where: { userId } })).body.includes("No se registró ningún ingreso"));
  assert.equal(await store.claimOutbox(new Date(now.getTime() + 86400001)), null);
}));

test("H1 daily quota permits duplicates but rejects an excessive fresh batch atomically", async () => fixture(async (store, userId) => {
  const first = Array.from({ length: 49 }, () => event()); await store.receive(first, now);
  await store.receive(first, now);
  await assert.rejects(store.receive([event(), event()], now));
  assert.equal(await client.intakeEvent.count({ where: { userId } }), 49);
}));

test("H1 expired previews are not sent even when another message refreshes the conversation window", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  await store.finish((await store.claimEvent(now))!, preview, preview.body, now);
  const later = new Date(now.getTime() + 3600001);
  await store.receive([{ ...event(), sentAt: later }], later);
  assert.equal(await store.claimOutbox(later), null);
  assert.equal((await client.intakeOutboxMessage.findFirstOrThrow({ where: { userId } })).lastErrorCode, "STALE_RESPONSE");
}));

test("H1 crashed inference eventually exhausts three attempts rather than retrying indefinitely", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const lease = (await store.claimEvent(new Date(now.getTime() + (attempt - 1) * 180001)))!;
    assert.equal(lease.attempts, attempt);
  }
  assert.equal(await store.claimEvent(new Date(now.getTime() + 3 * 180001)), null);
  assert.equal((await client.intakeEvent.findFirstOrThrow({ where: { userId } })).state, "FAILED");
}));

test("H1 retention removes old content while preserving the event deduplication key", async () => fixture(async (store, userId) => {
  const input = event(); await store.receive([input], now);
  const lease = (await store.claimEvent(now))!;
  await store.checkpoint(lease, "transcripción ficticia", now); await store.finish(lease, preview, preview.body, now);
  const later = new Date(now.getTime() + 8 * 86400000);
  await store.claimEvent(later);
  const retained = await client.intakeEvent.findFirstOrThrow({ where: { userId } });
  assert.equal(retained.messageKey, input.messageKey); assert.equal(retained.transcript, null); assert.equal(retained.mediaId, null);
  assert.deepEqual((await client.intakeDraft.findFirstOrThrow({ where: { userId } })).proposal, {});
  await store.receive([input], later);
  assert.equal(await client.intakeEvent.count({ where: { userId } }), 1);
}));

test("H1 composite foreign keys reject drafts and outbox assigned to a different event operator", async () => fixture(async (store, userId) => fixture(async (_otherStore, otherUserId) => {
  await store.receive([event()], now);
  const lease = (await store.claimEvent(now))!;
  const draftId = randomUUID(), outboxId = randomUUID();
  await assert.rejects(client.intakeDraft.create({ data: {
    id: draftId, userId: otherUserId, sourceEventId: lease.id, proposal: preview.proposal,
    missingFields: [], state: "AWAITING_CONFIRMATION", expiresAt: new Date(now.getTime() + 3600000),
  } }), { code: "P2003" });
  await assert.rejects(client.intakeOutboxMessage.create({ data: {
    id: outboxId, userId: otherUserId, sourceEventId: lease.id, body: "vista previa ficticia",
  } }), { code: "P2003" });
  const other = new PrismaIntakeStore(client, otherUserId, () => true);
  assert.equal(await other.checkpoint(lease, "foreign transcript", now), false);
  assert.equal(await other.finish(lease, preview, preview.body, now), false);
  await other.failEvent(lease, "FOREIGN_FAILURE", null, now);
  assert.equal((await client.intakeEvent.findUniqueOrThrow({ where: { id: lease.id } })).state, "PROCESSING");
  assert.equal(await store.finish(lease, preview, preview.body, now), true);
  for (const record of [await client.intakeDraft.findUniqueOrThrow({ where: { sourceEventId: lease.id } }),
    await client.intakeOutboxMessage.findUniqueOrThrow({ where: { sourceEventId: lease.id } })]) assert.equal(record.userId, userId);
})));

test("H1 expired leases reject every event/output completion even before another worker recovers", async () => fixture(async (store, userId) => {
  await store.receive([event()], now);
  const lease = (await store.claimEvent(now))!;
  const expired = new Date(now.getTime() + 180000);
  assert.equal(await store.checkpoint(lease, "expired transcript", expired), false);
  assert.equal(await store.finish(lease, preview, preview.body, expired), false);
  await store.failEvent(lease, "EXPIRED_FAILURE", null, expired);
  assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
  assert.equal(await client.intakeOutboxMessage.count({ where: { userId } }), 0);
  const renewed = (await store.claimEvent(expired))!;
  await store.finish(renewed, preview, preview.body, expired);
  const output = (await store.claimOutbox(expired))!;
  const outputExpired = new Date(expired.getTime() + 180000);
  for (const state of ["SENT", "FAILED", "UNKNOWN", "PENDING"] as const) {
    await store.settleOutbox(output, state, "EXPIRED_FAILURE", null, outputExpired);
    assert.equal((await client.intakeOutboxMessage.findUniqueOrThrow({ where: { id: output.id } })).state, "SENDING");
  }
  assert.equal(await store.claimOutbox(outputExpired), null);
  assert.equal((await client.intakeOutboxMessage.findUniqueOrThrow({ where: { id: output.id } })).state, "UNKNOWN");
}));

for (const during of ["transcribe", "extract"] as const) {
  test(`H1 revocation during ${during} prevents subsequent work, drafts and replies`, async () => fixture(async (store, userId) => {
    await store.receive([event()], now);
    const calls: string[] = [];
    const revoke = async (stage: string) => {
      calls.push(stage);
      if (stage === during) await client.internalUser.update({ where: { id: userId }, data: { active: false } });
    };
    await assert.rejects(processIntakeOnce({ store, enabled: () => true, classify: processingFailure, now: () => now,
      providers: {
        transcribe: async () => { await revoke("transcribe"); return "audio ficticio"; },
        extract: async () => { await revoke("extract"); return complete; },
        send: async () => { calls.push("send"); },
      },
    }), { code: "WEBHOOK_OPERATOR_FORBIDDEN" });
    assert.deepEqual(calls, during === "transcribe" ? ["transcribe"] : ["transcribe", "extract"]);
    assert.equal(await client.intakeDraft.count({ where: { userId } }), 0);
    assert.equal(await client.intakeOutboxMessage.count({ where: { userId } }), 0);
    await assert.rejects(store.claimOutbox(now), { code: "WEBHOOK_OPERATOR_FORBIDDEN" });
  }));
}

test("H1 migration rolls back all technical objects on a late SQL failure", async () => {
  const connection = new pg.Client({ connectionString: url });
  const schema = `intake_migration_fault_${randomUUID().replaceAll("-", "")}`;
  const migration = readFileSync(new URL("../../prisma/migrations/20261211220000_whatsapp_intake_h1/migration.sql", import.meta.url), "utf8");
  await connection.connect();
  try {
    // Isolated namespace on the verified disposable cluster; no business rows.
    await connection.query(`CREATE SCHEMA "${schema}"`);
    await connection.query(`SET search_path TO "${schema}"`);
    await connection.query('CREATE TABLE internal_users (id UUID PRIMARY KEY)');
    assert.match(migration, /\bBEGIN;/);
    assert.match(migration, /COMMIT;\s*$/);
    await assert.rejects(connection.query(migration.replace(/COMMIT;\s*$/, "SELECT 1 / 0;\nCOMMIT;")), { code: "22012" });
    await connection.query("ROLLBACK");
    const tables = await connection.query("SELECT tablename FROM pg_tables WHERE schemaname = $1", [schema]);
    assert.deepEqual(tables.rows.map(row => row.tablename), ["internal_users"]);
    const types = await connection.query("SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = $1 AND t.typtype = 'e'", [schema]);
    assert.equal(types.rowCount, 0);
    await connection.query(migration); // The unchanged migration succeeds after rollback.
    const installed = await connection.query("SELECT tablename FROM pg_tables WHERE schemaname = $1", [schema]);
    assert.equal(installed.rowCount, 4);
  } finally {
    await connection.query("ROLLBACK");
    await connection.query("SET search_path TO public");
    await connection.query(`DROP SCHEMA "${schema}" CASCADE`);
    await connection.end();
  }
});
