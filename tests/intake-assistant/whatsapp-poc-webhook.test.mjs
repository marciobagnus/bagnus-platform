import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createWhatsAppPocWebhookHandlers, MAX_WEBHOOK_BYTES } from "../../src/app/api/webhooks/whatsapp/handlers.ts";
import { pocWebhookConfiguration, verifyWebhookSignature } from "../../src/modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts";
import { buildDemoMessage } from "../../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";

const configuration = {
  WHATSAPP_POC_WEBHOOK_ENABLED: "true", POC_FICTITIOUS_DATA_CONFIRMED: "true",
  WHATSAPP_VERIFY_TOKEN: "poc-verification-token-for-unit-tests-only",
  WHATSAPP_APP_SECRET: "poc-app-secret-for-unit-tests-only",
  WHATSAPP_BUSINESS_ACCOUNT_ID: "111", WHATSAPP_PHONE_NUMBER_ID: "222",
  WHATSAPP_TEST_RECIPIENT: "5493510000000",
};
const url = "https://bagnus-platform-pilot.vercel.app/api/webhooks/whatsapp";
const audio = () => ({
  from: configuration.WHATSAPP_TEST_RECIPIENT, id: "wamid.fictitious-message-id",
  timestamp: "1797000000", type: "audio",
  audio: { id: "333", mime_type: "audio/ogg; codecs=opus", voice: true, sha256: "not-needed" },
});
function envelope(messages = [audio()]) {
  return { object: "whatsapp_business_account", entry: [{
    id: configuration.WHATSAPP_BUSINESS_ACCOUNT_ID,
    changes: [{ field: "messages", value: {
      messaging_product: "whatsapp",
      metadata: { phone_number_id: configuration.WHATSAPP_PHONE_NUMBER_ID, display_phone_number: "do-not-log-number" },
      contacts: [{ profile: { name: "do-not-log-contact" }, wa_id: "do-not-log-wa-id" }], messages,
    } }],
  }] };
}
const signature = (body, secret = configuration.WHATSAPP_APP_SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
function post(body, headers = {}) {
  return new Request(url, { method: "POST", body,
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature(body), ...headers } });
}
function harness(env = { ...configuration }, extra = {}) {
  const captured = [];
  const handlers = createWhatsAppPocWebhookHandlers({ env: () => env, capture: (event) => captured.push(event), ...extra });
  return { ...handlers, captured };
}
function verification(params = {}) {
  const query = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": configuration.WHATSAPP_VERIFY_TOKEN, "hub.challenge": "123456", ...params });
  return new Request(`${url}?${query}`);
}

test("webhook apagado por defecto y cerrado en Preview/Development aun con flags copiados", async () => {
  for (const env of [{}, { ...configuration, WHATSAPP_POC_WEBHOOK_ENABLED: "false" },
    { ...configuration, VERCEL_ENV: "preview" }, { ...configuration, VERCEL_ENV: "development" }]) {
    const handler = harness(env);
    assert.equal(handler.GET(verification()).status, 404);
    assert.equal((await handler.POST(post(JSON.stringify(envelope())))).status, 404);
    assert.deepEqual(handler.captured, []);
  }
  assert.ok(pocWebhookConfiguration({ ...configuration, VERCEL_ENV: "production" }));
});

test("configuración incompleta, débil o sin declaración ficticia falla cerrada sin revelar secretos", async () => {
  for (const overrides of [
    { WHATSAPP_VERIFY_TOKEN: undefined }, { WHATSAPP_VERIFY_TOKEN: "weak" },
    { WHATSAPP_APP_SECRET: undefined }, { WHATSAPP_BUSINESS_ACCOUNT_ID: "../wrong" },
    { WHATSAPP_PHONE_NUMBER_ID: undefined }, { WHATSAPP_TEST_RECIPIENT: "+5493510000000" },
    { POC_FICTITIOUS_DATA_CONFIRMED: undefined },
  ]) {
    const handler = harness({ ...configuration, ...overrides });
    const response = await handler.POST(post(JSON.stringify(envelope())));
    assert.equal(response.status, 503);
    assert.equal(handler.GET(verification()).status, 503);
    assert.ok(!(await response.text()).includes(configuration.WHATSAPP_APP_SECRET));
    assert.deepEqual(handler.captured, []);
  }
});

test("GET devuelve challenge textual exacto y sin caché solo con token correcto", async () => {
  const handler = harness();
  const response = handler.GET(verification());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "123456");
  assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(handler.GET(verification({ "hub.verify_token": "wrong" })).status, 403);
  assert.deepEqual(handler.captured, []);
});

test("GET rechaza parámetros faltantes, duplicados, modo ajeno y challenge excesivo", () => {
  const handler = harness();
  for (const params of [
    { "hub.mode": "other" }, { "hub.challenge": "" }, { "hub.challenge": "x".repeat(257) },
    { "hub.verify_token": "x".repeat(257) },
  ]) assert.equal(handler.GET(verification(params)).status, 400);
  assert.equal(handler.GET(new Request(url)).status, 400);
  for (const param of ["hub.mode", "hub.challenge", "hub.verify_token"]) {
    assert.equal(handler.GET(new Request(`${verification().url}&${param}=duplicate`)).status, 400);
  }
});

test("firmas ausentes, malformadas, duplicadas o de otro secreto se rechazan sin excepciones", async () => {
  const body = JSON.stringify(envelope());
  for (const value of [null, "", "sha1=00", "sha256=gg", "sha256=00", `sha256=${"0".repeat(64)}`, `${signature(body)}, ${signature(body)}`, signature(body, "wrong-secret")]) {
    assert.equal(verifyWebhookSignature(new TextEncoder().encode(body), value, configuration.WHATSAPP_APP_SECRET), false);
    const request = post(body);
    if (value === null) request.headers.delete("x-hub-signature-256");
    else request.headers.set("x-hub-signature-256", value);
    const handler = harness();
    assert.equal((await handler.POST(request)).status, 401);
    assert.deepEqual(handler.captured, []);
  }
});

test("firma usa bytes originales, incluido Unicode y espacios; reserializar o modificar invalida", async () => {
  const payload = envelope();
  payload.entry[0].changes[0].value.contacts[0].profile.name = "Ñandú ficticio";
  const pretty = JSON.stringify(payload, null, 2);
  const compact = JSON.stringify(payload);
  const handler = harness();
  assert.equal((await handler.POST(post(pretty))).status, 200);
  assert.equal((await handler.POST(post(compact, { "X-Hub-Signature-256": signature(pretty) }))).status, 401);
  assert.equal((await handler.POST(post(`${pretty} `, { "X-Hub-Signature-256": signature(pretty) }))).status, 401);
  assert.equal(handler.captured.length, 1);
});

test("POST captura media ID y referencia hash sin exponer datos en respuesta o logs", async () => {
  const handler = harness();
  const response = await handler.POST(post(JSON.stringify(envelope())));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "EVENT_RECEIVED");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(handler.captured.length, 1);
  assert.deepEqual(Object.keys(handler.captured[0]).sort(), ["event", "mediaId", "messageRef", "sentAt"]);
  assert.equal(handler.captured[0].event, "whatsapp_poc_audio");
  assert.equal(handler.captured[0].mediaId, "333");
  assert.match(handler.captured[0].messageRef, /^[a-f0-9]{24}$/);
  assert.equal(handler.captured[0].sentAt, new Date(1_797_000_000_000).toISOString());
  const output = JSON.stringify(handler.captured);
  for (const forbidden of [configuration.WHATSAPP_APP_SECRET, configuration.WHATSAPP_VERIFY_TOKEN,
    configuration.WHATSAPP_TEST_RECIPIENT, "do-not-log", "wamid.fictitious-message-id"]) assert.ok(!output.includes(forbidden));
});

test("cuenta, número y operador no autorizados se rechazan antes de cualquier captura del lote", async () => {
  for (const modify of [
    (payload) => { payload.entry[0].id = "999"; },
    (payload) => { payload.entry[0].changes[0].value.metadata.phone_number_id = "999"; },
    (payload) => { payload.entry[0].changes[0].value.messages[0].from = "5493510000001"; },
    (payload) => { payload.entry[0].changes[0].value.messages.push({ ...audio(), from: "5493510000001" }); },
    (payload) => { payload.entry.push({ ...structuredClone(payload.entry[0]), id: "999" }); },
  ]) {
    const payload = envelope();
    modify(payload);
    const handler = harness();
    assert.equal((await handler.POST(post(JSON.stringify(payload)))).status, 403);
    assert.deepEqual(handler.captured, []);
  }
});

test("identidad es from exacto, nunca contacts, prefijos aproximados o BSUID sin autorización", async () => {
  for (const from of [undefined, "3510000000", "5493510000001"]) {
    const payload = envelope([{ ...audio(), from, from_user_id: "US.fictitious" }]);
    payload.entry[0].changes[0].value.contacts = [{ wa_id: configuration.WHATSAPP_TEST_RECIPIENT }];
    const handler = harness();
    assert.ok([400, 403].includes((await handler.POST(post(JSON.stringify(payload)))).status));
    assert.deepEqual(handler.captured, []);
  }
});

test("reconoce los tres botones de la utilidad existente sin interpretar título ni ejecutar acciones", async () => {
  const demo = buildDemoMessage(extractionCases[0].expected);
  for (const button of demo.interactive.action.buttons) {
    const handler = harness();
    const message = { ...audio(), type: "interactive", interactive: {
      type: "button_reply", button_reply: { id: button.reply.id, title: "do-not-log-title-or-command" },
    } };
    delete message.audio;
    assert.equal((await handler.POST(post(JSON.stringify(envelope([message]))))).status, 200);
    assert.equal(handler.captured[0].event, "whatsapp_poc_button");
    assert.equal(handler.captured[0].action, button.reply.id.split(":").at(-1));
    assert.equal(handler.captured[0].demoId, button.reply.id.split(":")[1]);
    assert.equal(handler.captured[0].version, 1);
    assert.ok(!JSON.stringify(handler.captured).includes("do-not-log"));
  }
});

test("botones ajenos/versiones no admitidas, texto y estados se ignoran con ACK sin capturar payload", async () => {
  const handler = harness();
  for (const id of ["confirm", "poc:not-a-uuid:1:confirm", "poc:00000000-0000-4000-8000-000000000000:2:confirm"]) {
    const message = { ...audio(), type: "interactive", interactive: { type: "button_reply", button_reply: { id } } };
    assert.equal((await handler.POST(post(JSON.stringify(envelope([message]))))).status, 200);
  }
  assert.equal((await handler.POST(post(JSON.stringify(envelope([{ ...audio(), type: "text", text: { body: "do-not-log" } }]))))).status, 200);
  const status = envelope();
  delete status.entry[0].changes[0].value.messages;
  status.entry[0].changes[0].value.statuses = [{ recipient_id: "do-not-log", status: "delivered" }];
  assert.equal((await handler.POST(post(JSON.stringify(status)))).status, 200);
  const otherField = envelope();
  otherField.entry[0].changes[0] = { field: "account_update", value: { private: "do-not-log" } };
  assert.equal((await handler.POST(post(JSON.stringify(otherField)))).status, 200);
  assert.deepEqual(handler.captured, []);
});

test("payloads malformados o campos relevantes inválidos se rechazan después de validar firma", async () => {
  for (const body of ["not-json", "{}", JSON.stringify({ object: "other", entry: [] }),
    JSON.stringify(envelope([{ ...audio(), audio: { id: "https://private.invalid/media" } }])),
    JSON.stringify(envelope([{ ...audio(), timestamp: "not-a-timestamp" }])),
    JSON.stringify(envelope([{ ...audio(), type: "interactive", interactive: { type: "button_reply" } }])),
    Buffer.from([0xff, 0xfe]),
  ]) {
    const handler = harness();
    assert.equal((await handler.POST(post(body))).status, 400);
    assert.deepEqual(handler.captured, []);
  }
});

test("cuerpo limita Content-Length y bytes en streaming aun con tamaño falso o ausente", async () => {
  for (const headers of [{}, { "Content-Length": "1" }, { "Content-Length": String(MAX_WEBHOOK_BYTES + 1) }]) {
    const handler = harness();
    assert.equal((await handler.POST(post("x".repeat(MAX_WEBHOOK_BYTES + 1), headers))).status, 413);
    assert.deepEqual(handler.captured, []);
  }
  assert.equal((await harness().POST(post(""))).status, 400);
});

test("cuerpo lento se cancela con límite y formatos comprimidos o no JSON se rechazan", async () => {
  let cancelled = false;
  const request = new Request(url, {
    method: "POST", body: new ReadableStream({ cancel() { cancelled = true; } }), duplex: "half",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature("") },
  });
  const handler = harness(undefined, { bodyReadTimeoutMs: 10 });
  assert.equal((await handler.POST(request)).status, 408);
  assert.equal(cancelled, true);
  for (const headers of [{ "Content-Type": "text/plain" }, { "Content-Encoding": "gzip" }]) {
    assert.equal((await handler.POST(post(JSON.stringify(envelope()), headers))).status, 415);
  }
  assert.deepEqual(handler.captured, []);
});

test("lotes mayores al límite de POC fallan completos sin emitir capturas parciales", async () => {
  const payload = envelope(Array.from({ length: 20 }, () => audio()));
  payload.entry[0].changes.push(structuredClone(payload.entry[0].changes[0]));
  const handler = harness();
  assert.equal((await handler.POST(post(JSON.stringify(payload)))).status, 413);
  assert.deepEqual(handler.captured, []);
});

test("reentregas repiten solo observaciones, con hash estable y sin promesa de deduplicación", async () => {
  const handler = harness();
  const body = JSON.stringify(envelope());
  assert.equal((await handler.POST(post(body))).status, 200);
  assert.equal((await handler.POST(post(body))).status, 200);
  assert.equal(handler.captured.length, 2);
  assert.deepEqual(handler.captured[0], handler.captured[1]);
});

test("fallo del sink devuelve 500 sanitizado y permite reentrega sin afirmar persistencia", async () => {
  const handler = harness(undefined, { capture() { throw new Error(`private ${configuration.WHATSAPP_APP_SECRET}`); } });
  const response = await handler.POST(post(JSON.stringify(envelope())));
  assert.equal(response.status, 500);
  assert.equal(await response.text(), "Webhook request rejected");
});

test("ruta real exporta Node/GET/POST, valida sin sesión ni importar PostgreSQL y emite solo metadatos", async () => {
  registerHooks({ load(url, context, nextLoad) {
    if (/\/(?:lib\/prisma|lib\/current-internal-user|modules\/users\/infrastructure\/prisma-)/.test(url)) throw new Error("Webhook must not import database/auth repositories");
    return nextLoad(url, context);
  } });
  const route = await import("../../src/app/api/webhooks/whatsapp/route.ts");
  assert.equal(route.runtime, "nodejs");
  assert.equal(route.dynamic, "force-dynamic");
  assert.deepEqual(Object.keys(route).sort(), ["GET", "POST", "dynamic", "maxDuration", "runtime"]);
  assert.equal(route.maxDuration, 180);
  const before = Object.fromEntries(Object.keys(configuration).map((key) => [key, process.env[key]]));
  const priorVercelEnv = process.env.VERCEL_ENV;
  const priorIntakeFlag = process.env.INTAKE_ASSISTANT_ENABLED;
  const priorInfo = console.info, priorFetch = globalThis.fetch;
  const logs = [];
  try {
    Object.assign(process.env, configuration);
    delete process.env.VERCEL_ENV;
    delete process.env.INTAKE_ASSISTANT_ENABLED;
    console.info = (line) => logs.push(JSON.parse(line));
    globalThis.fetch = () => { throw new Error("No provider calls permitted"); };
    assert.equal(route.GET(verification()).status, 200);
    assert.equal((await route.POST(post(JSON.stringify(envelope())))).status, 200);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].mediaId, "333");
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    if (priorVercelEnv === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = priorVercelEnv;
    if (priorIntakeFlag === undefined) delete process.env.INTAKE_ASSISTANT_ENABLED; else process.env.INTAKE_ASSISTANT_ENABLED = priorIntakeFlag;
    console.info = priorInfo;
    globalThis.fetch = priorFetch;
  }
});
