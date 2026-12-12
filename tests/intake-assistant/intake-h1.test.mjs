import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import net from "node:net";
import { intakeTestDatabase, assertIntakeTestIdentity } from "../helpers/intake-test-database.ts";
import { createIntakeWebhookHandlers } from "../../src/app/api/webhooks/whatsapp/intake-handlers.ts";
import { createIntakeRecoveryHandler } from "../../src/app/api/intake-assistant/recover/handlers.ts";
import { collectIntakeEvents, intakeConfiguration, processingFailure } from "../../src/modules/intake-assistant/infrastructure/intake-configuration.ts";
import { preparePreview, processIntakeOnce } from "../../src/modules/intake-assistant/application/intake-processing.ts";
import { MetaPocClient, metaConfiguration, PocError } from "../../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";

const now = new Date("2026-12-11T21:00:00Z");

const ciDatabase = {
  GITHUB_ACTIONS: "true", DATABASE_URL: "postgresql://bagnus:fictitious@127.0.0.1:5432/bagnus_ci?schema=public",
  INTAKE_CI_POSTGRES_SYSTEM_ID: "1234567890123456789",
};
test("identidad distingue la instancia local explícita del servicio descartable de GitHub Actions", () => {
  assert.equal(intakeTestDatabase(ciDatabase).mode, "github-actions");
  const local = intakeTestDatabase({ ...ciDatabase, INTAKE_TEST_DATABASE_URL: "postgresql://intake_test@127.0.0.1:5439/bagnus_intake_test_guard" });
  assert.equal(local.mode, "local");
  assert.equal(local.port, 5439);
});
test("CI rechaza base, usuario, puerto, huella o URL ajenos antes de abrir conexiones", () => {
  for (const overrides of [
    { GITHUB_ACTIONS: undefined }, { INTAKE_CI_POSTGRES_SYSTEM_ID: undefined }, { INTAKE_CI_POSTGRES_SYSTEM_ID: "invalid" },
    { DATABASE_URL: ciDatabase.DATABASE_URL.replace("bagnus_ci?", "bagnus_pilot?") },
    { DATABASE_URL: ciDatabase.DATABASE_URL.replace("127.0.0.1", "172.18.0.2") },
    { DATABASE_URL: ciDatabase.DATABASE_URL.replace("5432", "5439") },
    { DATABASE_URL: ciDatabase.DATABASE_URL.replace("//bagnus:", "//other:") },
    { DATABASE_URL: ciDatabase.DATABASE_URL + "&host=database.invalid" },
    { INTAKE_TEST_DATABASE_URL: ciDatabase.DATABASE_URL },
  ]) assert.throws(() => intakeTestDatabase({ ...ciDatabase, ...overrides }), /verified disposable loopback/);
});
test("CI admite la IP variable solo con identidad exacta del clúster, base, usuario y puerto esperados", () => {
  const config = intakeTestDatabase(ciDatabase);
  const identity = { db: "bagnus_ci", user: "bagnus", port: 5432, host: "172.18.0.2", systemIdentifier: ciDatabase.INTAKE_CI_POSTGRES_SYSTEM_ID };
  for (const host of ["172.18.0.2", "172.22.0.7"]) assert.doesNotThrow(() => assertIntakeTestIdentity(config, { ...identity, host }));
  for (const host of ["172.18.0.2", "10.0.0.4", "192.168.1.2", "127.0.0.1"]) {
    assert.throws(() => assertIntakeTestIdentity(config, { ...identity, host, systemIdentifier: "9876543210987654321" }));
  }
  for (const changes of [{ db: "bagnus_pilot" }, { user: "other" }, { port: 5439 }, { host: null }, { systemIdentifier: null }]) {
    assert.throws(() => assertIntakeTestIdentity(config, { ...identity, ...changes }));
  }
});
test("local conserva loopback estricto y compara base, usuario y puerto con su URL descartable", () => {
  const config = intakeTestDatabase({ INTAKE_TEST_DATABASE_URL: "postgresql://intake_test@127.0.0.1:5439/bagnus_intake_test_guard" });
  const identity = { db: "bagnus_intake_test_guard", user: "intake_test", port: 5439, host: "127.0.0.1", systemIdentifier: null };
  assert.doesNotThrow(() => assertIntakeTestIdentity(config, identity));
  for (const changes of [{ host: "172.18.0.2" }, { db: "bagnus_intake_test_other" }, { db: "bagnus_pilot" }, { port: 5432 }, { user: "other" }]) {
    assert.throws(() => assertIntakeTestIdentity(config, { ...identity, ...changes }));
  }
});

test("configuración descartable rechaza parámetros que puedan desviar la conexión antes de abrir sockets", async () => {
  const previous = process.env.INTAKE_TEST_DATABASE_URL;
  const connect = net.Socket.prototype.connect;
  try {
    net.Socket.prototype.connect = () => { throw new Error("Test must not open sockets"); };
    for (const [index, suffix] of ["?host=database.invalid", "?port=5432", "?options=private", "?schema=public&schema=other", "#private"].entries()) {
      process.env.INTAKE_TEST_DATABASE_URL = `postgresql://test@127.0.0.1:9/bagnus_intake_test_guard${suffix}`;
      await assert.rejects(import(`../../prisma/disposable.config.ts?guard=${index}`), /Only a disposable loopback/);
      await assert.rejects(import(`./intake-h1.integration.test.ts?guard=${index}`), /verified disposable loopback/);
    }
    process.env.INTAKE_TEST_DATABASE_URL = "postgresql://test@127.0.0.1:9/bagnus_intake_test_guard?schema=public";
    const { default: config } = await import("../../prisma/disposable.config.ts?guard=valid");
    assert.ok(config);
  } finally {
    net.Socket.prototype.connect = connect;
    if (previous === undefined) delete process.env.INTAKE_TEST_DATABASE_URL; else process.env.INTAKE_TEST_DATABASE_URL = previous;
  }
});
const env = {
  INTAKE_ASSISTANT_ENABLED: "true", INTAKE_DRY_RUN: "true", INTAKE_OPERATOR_USER_ID: "550e8400-e29b-41d4-a716-446655440000",
  POC_FICTITIOUS_DATA_CONFIRMED: "true", POC_FREE_QUOTA_CONFIRMED: "true",
  WHATSAPP_VERIFY_TOKEN: "fictitious-verification-token-for-tests-only", WHATSAPP_APP_SECRET: "fictitious-app-secret-for-tests-only",
  WHATSAPP_BUSINESS_ACCOUNT_ID: "111", WHATSAPP_PHONE_NUMBER_ID: "222", WHATSAPP_TEST_RECIPIENT: "5493510000000",
  WHATSAPP_API_VERSION: "v22.0", WHATSAPP_ACCESS_TOKEN: "fake-meta-token", GROQ_API_KEY: "fake-groq-key",
};
const audio = () => ({ id: "fictitious-message", from: env.WHATSAPP_TEST_RECIPIENT, timestamp: String(now.getTime() / 1000), type: "audio", audio: { id: "333" } });
function envelope(messages = [audio()]) {
  return { object: "whatsapp_business_account", entry: [{ id: "111", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { phone_number_id: "222" }, messages,
  } }] }] };
}
function request(payload = envelope(), signed = true) {
  const body = JSON.stringify(payload);
  return new Request("https://example.invalid/api/webhooks/whatsapp", { method: "POST", body, headers: {
    "Content-Type": "application/json", ...(signed ? { "X-Hub-Signature-256": "sha256=" + createHmac("sha256", env.WHATSAPP_APP_SECRET).update(body).digest("hex") } : {}),
  } });
}
function harness(overrides = {}) {
  const calls = [], jobs = [];
  const store = { receive: async (events) => { calls.push(["persist", events]); } };
  const handlers = createIntakeWebhookHandlers({ env: () => env, now: () => now, open: async () => { calls.push(["open"]); return store; },
    enqueue: (job) => { calls.push(["scheduled"]); jobs.push(job); }, run: async () => { calls.push(["run"]); }, ...overrides });
  return { handlers, calls, jobs };
}

test("H1 exige habilitación explícita, dry run y configuración completa; Preview permanece cerrado", async () => {
  for (const settings of [{}, { ...env, INTAKE_ASSISTANT_ENABLED: "false" }, { ...env, VERCEL_ENV: "preview" }, { ...env, VERCEL_ENV: "development" }]) {
    const h = harness({ env: () => settings });
    assert.equal((await h.handlers.POST(request())).status, 404);
    assert.deepEqual(h.calls, []);
  }
  for (const overrides of [{ INTAKE_DRY_RUN: "false" }, { INTAKE_DRY_RUN: undefined }, { INTAKE_OPERATOR_USER_ID: "invalid" },
    { POC_FREE_QUOTA_CONFIRMED: undefined }, { GROQ_API_KEY: undefined }, { WHATSAPP_ACCESS_TOKEN: undefined }]) {
    const h = harness({ env: () => ({ ...env, ...overrides }) });
    assert.equal((await h.handlers.POST(request())).status, 503);
    assert.deepEqual(h.calls, []);
  }
});

test("H1 persiste antes del ACK y solo agenda el procesamiento después de confirmar persistencia", async () => {
  let release, entered;
  const commit = new Promise(resolve => { release = resolve; });
  const receiving = new Promise(resolve => { entered = resolve; });
  const h = harness({ open: async () => ({ receive: async (events) => {
    h.calls.push(["persist", events]); entered(); await commit;
  } }) });
  let acknowledged = false;
  const pending = h.handlers.POST(request()).then(response => { acknowledged = true; return response; });
  await receiving;
  assert.equal(acknowledged, false);
  assert.equal(h.jobs.length, 0);
  assert.deepEqual(h.calls.map(([name]) => name), ["persist"]);
  release();
  const response = await pending;
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls.map(([name]) => name), ["persist", "scheduled"]);
  assert.equal(h.calls[0][1][0].messageKey.length, 64);
  assert.ok(!(await response.text()).includes("333"));
  await h.jobs[0]();
  assert.equal(h.calls.at(-1)[0], "run");
});

test("H1 falla sin ACK exitoso si PostgreSQL no confirma; no inicia proveedores ni agenda", async () => {
  const h = harness({ open: async () => ({ receive: async () => { throw new Error("fake secret in database error"); } }) });
  const response = await h.handlers.POST(request());
  assert.equal(response.status, 500);
  assert.ok(!(await response.text()).includes("secret"));
  assert.deepEqual(h.calls, []);
});

test("H1 conserva HMAC y autorización de todo el lote; no abre PostgreSQL ante firma o remitente inválidos", async () => {
  const h = harness();
  assert.equal((await h.handlers.POST(request(envelope(), false))).status, 401);
  assert.equal((await h.handlers.POST(request(envelope([audio(), { ...audio(), from: "00000000" }])))).status, 403);
  const payload = envelope(); payload.entry[0].id = "999";
  assert.equal((await h.handlers.POST(request(payload))).status, 403);
  assert.deepEqual(h.calls, []);
});

test("H1 ignora estados sin base; textos y botones se proyectan como no soportados sin guardar su contenido", async () => {
  const h = harness();
  assert.equal((await h.handlers.POST(request(envelope([])))).status, 200);
  assert.deepEqual(h.calls, []);
  const message = { ...audio(), type: "text", text: { body: "do-not-persist-correction" }, contacts: "private" };
  const events = collectIntakeEvents(envelope([message]), intakeConfiguration(env), now);
  assert.equal(events[0].kind, "unsupported");
  assert.ok(!JSON.stringify(events).includes("do-not-persist"));
  assert.equal(events[0].mediaId, null);
});

test("H1 hash estable incluye namespace, limita lote y rechaza medios o tiempos futuros inválidos", () => {
  const config = intakeConfiguration(env);
  assert.deepEqual(collectIntakeEvents(envelope(), config, now), collectIntakeEvents(envelope(), config, now));
  assert.throws(() => collectIntakeEvents(envelope([{ ...audio(), audio: { id: "../private" } }]), config, now));
  assert.throws(() => collectIntakeEvents(envelope([{ ...audio(), timestamp: String(now.getTime() / 1000 + 31) }]), config, now));
  assert.throws(() => collectIntakeEvents({ object: "whatsapp_business_account", entry: [{ id: "111", changes: [
    ...envelope().entry[0].changes, ...envelope(Array.from({ length: 20 }, audio)).entry[0].changes,
  ] }] }, config, now));
});

test("recuperación exige flags, Production y secreto; no confía en headers de Vercel ni expone errores", async () => {
  let calls = 0;
  const settings = { ...env, INTAKE_RECOVERY_ENABLED: "true", CRON_SECRET: "fictitious-recovery-secret-for-tests-only" };
  const make = (overrides = {}, run = async () => { calls++; }) => createIntakeRecoveryHandler({ env: () => ({ ...settings, ...overrides }), run });
  const req = (token = settings.CRON_SECRET) => new Request("https://example.invalid/api/intake-assistant/recover", { method: "POST", headers: { Authorization: `Bearer ${token}`, "x-vercel-schedule-id": "not-authentication" } });
  for (const overrides of [{ INTAKE_RECOVERY_ENABLED: "false" }, { VERCEL_ENV: "preview" }, { INTAKE_ASSISTANT_ENABLED: "false" }]) assert.equal((await make(overrides)(req())).status, 404);
  assert.equal((await make({ CRON_SECRET: "weak" })(req())).status, 503);
  assert.equal((await make()(req("wrong"))).status, 401);
  assert.equal(calls, 0);
  assert.equal((await make()(req())).status, 200);
  assert.equal(calls, 1);
  const failure = await make({}, async () => { throw new Error("private"); })(req());
  assert.equal(failure.status, 503);
  assert.ok(!(await failure.text()).includes("private"));
});

const complete = extractionCases.find(item => item.id === "complete").expected;
test("vista previa conserva datos originales, detecta faltantes y no ofrece confirmación ejecutable", () => {
  const before = structuredClone(complete), preview = preparePreview(complete);
  assert.deepEqual(preview.missingFields, []);
  assert.deepEqual(complete, before);
  assert.match(preview.body, /No se registró ningún ingreso/);
  const missing = structuredClone(complete); missing.customer.name = null; missing.customer.lastName = " ";
  assert.deepEqual(preparePreview(missing).missingFields, ["nombre", "apellido"]);
  assert.throws(() => preparePreview({ ...complete, internalId: "not-allowed" }));
  assert.throws(() => preparePreview({ ...complete, reportedIssue: "x".repeat(5000) }));
});

test("adaptador Meta envía texto sin botones, con destino y ventana validados; nunca imprime la aceptación", async () => {
  const calls = [];
  const meta = new MetaPocClient(metaConfiguration(env), async (url, init) => { calls.push([url, JSON.parse(init.body)]); return Response.json({ messages: [{ id: "fake-message" }] }); });
  await meta.sendPreview("vista ficticia", env.WHATSAPP_TEST_RECIPIENT, now, now.getTime());
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].type, "text");
  assert.equal("interactive" in calls[0][1], false);
  await assert.rejects(meta.sendPreview("vista", "+123", now, now.getTime()));
  await assert.rejects(meta.sendPreview("vista", env.WHATSAPP_TEST_RECIPIENT, new Date(now.getTime() - 86400000), now.getTime()));
  assert.equal(calls.length, 1);
});

function processor(overrides = {}) {
  const calls = [];
  const lease = { id: "fake-event", leaseToken: "fake-lease", kind: "audio", mediaId: "333", transcript: null, attempts: 1 };
  const outgoing = { id: "fake-outbox", leaseToken: "fake-lease", attempts: 1, body: "fictitious", lastInboundAt: now };
  const store = {
    claimEvent: async () => lease, hasActiveDraft: async () => false,
    checkpoint: async (...args) => { calls.push(["checkpoint", ...args]); return true; },
    finish: async (...args) => { calls.push(["finish", ...args]); return true; },
    failEvent: async (...args) => calls.push(["fail", ...args]),
    claimOutbox: async () => outgoing, settleOutbox: async (...args) => calls.push(["settle", ...args]),
  };
  const providers = { transcribe: async () => { calls.push(["transcribe"]); return "texto ficticio"; }, extract: async () => { calls.push(["extract"]); return complete; }, send: async () => calls.push(["send"]) };
  return { calls, lease, outgoing, store, providers, run: () => processIntakeOnce({ store, providers, enabled: () => true, classify: processingFailure, now: () => now, ...overrides }) };
}
test("procesador ejecuta audio, checkpoint, extracción y salida una vez y conserva el guardado atómico", async () => {
  const p = processor(); await p.run();
  assert.deepEqual(p.calls.map(([name]) => name), ["transcribe", "checkpoint", "extract", "finish", "send", "settle"]);
  assert.equal(p.calls.at(-1)[2], "SENT");
});
test("procesador recupera desde transcripción persistida y detiene un worker cuyo lease ya no le pertenece", async () => {
  const p = processor(); p.lease.transcript = "checkpoint anterior"; await p.run();
  assert.ok(!p.calls.some(([name]) => name === "transcribe"));
  const stale = processor(); stale.store.checkpoint = async () => false; await stale.run();
  assert.deepEqual(stale.calls.map(([name]) => name), ["transcribe"]);
});
test("flag apagado y borrador activo no consumen inferencias; no hay confirmación de negocio para texto/botón", async () => {
  const off = processor({ enabled: () => false }); await off.run(); assert.deepEqual(off.calls, []);
  for (const state of ["busy", "unsupported"]) {
    const p = processor(); if (state === "busy") p.store.hasActiveDraft = async () => true; else p.lease.kind = "unsupported";
    await p.run(); assert.ok(!p.calls.some(([name]) => ["transcribe", "extract"].includes(name)));
    assert.equal(p.calls[0][2], null);
  }
});
test("reintentos limitados respetan Retry-After; errores y salidas inciertas no filtran mensajes libres", async () => {
  const p = processor(); p.providers.extract = async () => { throw new PocError("HTTP_ERROR", "groq", 429, 180); };
  await p.run(); assert.equal(p.calls.find(([name]) => name === "fail")[3].getTime(), now.getTime() + 180000);
  for (const error of [new PocError("NETWORK_OR_TIMEOUT", "meta"), new PocError("HTTP_ERROR", "meta", 503)]) {
    const item = processor(); item.store.claimEvent = async () => null; item.providers.send = async () => { throw error; };
    await item.run(); assert.equal(item.calls.at(-1)[2], "UNKNOWN");
  }
  assert.deepEqual(processingFailure(new Error("fake-private-token")), { code: "INVALID_INPUT_OR_PROCESSING_ERROR", transient: false, uncertainSend: false, retryAfterSeconds: 0 });
});

test("apagar el flag durante una inferencia impide aplicar el borrador y enviar la respuesta", async () => {
  let enabled = true;
  const p = processor({ enabled: () => enabled });
  p.providers.extract = async () => { enabled = false; return complete; };
  await p.run();
  assert.ok(p.calls.some(([name]) => name === "checkpoint"));
  assert.ok(!p.calls.some(([name]) => ["finish", "send"].includes(name)));
});

test("un conflicto transaccional reintentable conserva el checkpoint y no se trata como error permanente de IA", async () => {
  const p = processor(); p.store.finish = async () => { throw Object.assign(new Error("private database detail"), { code: "P2034" }); };
  await p.run();
  const failure = p.calls.find(([name]) => name === "fail");
  assert.equal(failure[2], "PERSISTENCE_RETRY");
  assert.equal(failure[3].getTime(), now.getTime() + 30000);
  assert.ok(p.calls.some(([name]) => name === "checkpoint"));
});

test("fallar al guardar la aceptación de Meta nunca convierte un envío exitoso en reintento automático", async () => {
  const p = processor(); p.store.claimEvent = async () => null;
  const states = [];
  p.store.settleOutbox = async (_lease, state) => {
    states.push(state);
    if (states.length === 1) throw Object.assign(new Error("private"), { code: "P2034" });
  };
  await p.run();
  assert.deepEqual(states, ["SENT", "UNKNOWN"]);
  assert.equal(p.calls.filter(([name]) => name === "send").length, 1);
});
