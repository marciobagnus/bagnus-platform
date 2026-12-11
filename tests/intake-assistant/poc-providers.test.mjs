import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  intakeExtractionSchema, intakeExtractionJsonSchema,
} from "../../src/modules/intake-assistant/application/intake-extraction.ts";
import {
  configurationStatus, groqConfiguration, metaConfiguration, requireLiveChecks,
  GroqPocClient, MetaPocClient, PocError, MAX_AUDIO_BYTES,
  assertOfficialMediaUrl, assertDemoDestination, buildDemoMessage,
} from "../../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases, differingFields } from "../../scripts/fixtures/whatsapp-intake.ts";

const groqConfig = groqConfiguration({ GROQ_API_KEY: "fake-groq-secret" });
const metaConfig = metaConfiguration({
  WHATSAPP_ACCESS_TOKEN: "fake-meta-secret", WHATSAPP_API_VERSION: "v99.0",
  WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "456",
});
const json = (value, init) => Response.json(value, init);
const proposal = extractionCases[0].expected;
const completion = (value, extra = {}) => ({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }],
  usage: { prompt_tokens: 25, completion_tokens: 100, total_tokens: 125 }, ...extra,
});
const ogg = new TextEncoder().encode("OggS-test-container-OpusHead");
const media = (url = "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=test", overrides = {}) => ({
  id: "789", url, mime_type: "audio/ogg; codecs=opus", file_size: ogg.byteLength, ...overrides,
});

test("configuración informa presencia, nunca valores, y falla ante secretos ausentes", () => {
  const status = configurationStatus({ GROQ_API_KEY: "do-not-print" });
  assert.equal(status.GROQ_API_KEY, true);
  assert.equal(status.WHATSAPP_ACCESS_TOKEN, false);
  assert.ok(!JSON.stringify(status).includes("do-not-print"));
  assert.throws(() => groqConfiguration({}), /MISSING_GROQ_API_KEY/);
  assert.throws(() => metaConfiguration({ WHATSAPP_API_VERSION: "../bad", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_BUSINESS_ACCOUNT_ID: "456" }), /INVALID_META_CONFIGURATION/);
  assert.throws(() => requireLiveChecks({}), /FREE_QUOTA_NOT_CONFIRMED/);
  assert.throws(() => requireLiveChecks({ POC_FREE_QUOTA_CONFIRMED: "true" }), /FICTITIOUS_DATA_NOT_CONFIRMED/);
  requireLiveChecks({ POC_FREE_QUOTA_CONFIRMED: "true", POC_FICTITIOUS_DATA_CONFIRMED: "true" });
});

test("esquema es cerrado, nullable y no admite IDs ni campos ejecutables", () => {
  for (const item of extractionCases) intakeExtractionSchema.parse(item.expected);
  assert.equal(intakeExtractionSchema.safeParse({ ...proposal, sql: "DROP DATABASE" }).success, false);
  assert.equal(intakeExtractionSchema.safeParse({ ...proposal, customer: { ...proposal.customer, id: "invented" } }).success, false);
  assert.equal(intakeExtractionSchema.safeParse({ ...proposal, machine: { ...proposal.machine, brand: undefined } }).success, false);
  for (const schema of [intakeExtractionJsonSchema, intakeExtractionJsonSchema.properties.customer, intakeExtractionJsonSchema.properties.machine]) {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort());
  }
});

test("preflight verifica disponibilidad de ambos modelos sin inferencia", async () => {
  const calls = [];
  const client = new GroqPocClient(groqConfig, async (url, init) => {
    calls.push(url);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    return json({ data: [{ id: "whisper-large-v3" }, { id: "openai/gpt-oss-20b" }] });
  });
  assert.deepEqual(await client.verifyModels(), { transcribeAvailable: true, extractAvailable: true });
  assert.equal(calls.length, 1);
  await assert.rejects(new GroqPocClient(groqConfig, async () => json({ data: [] })).verifyModels(), /MODEL_UNAVAILABLE/);
});

test("extracción usa JSON Schema estricto y valida las cinco referencias simuladas", async () => {
  let index = 0;
  const client = new GroqPocClient(groqConfig, async (url, init) => {
    assert.ok(url.endsWith("/chat/completions"));
    const request = JSON.parse(init.body);
    assert.equal(request.model, "openai/gpt-oss-20b");
    assert.equal(request.response_format.json_schema.strict, true);
    assert.equal(request.messages[1].content, extractionCases[index].text);
    assert.equal("tools" in request, false);
    return json(completion(extractionCases[index++].expected));
  });
  for (const item of extractionCases) {
    const result = await client.extract(item.text);
    assert.deepEqual(differingFields(result.value, item.expected), []);
    assert.equal(result.usage.total_tokens, 125);
  }
  assert.equal(index, 5);
});

test("comparación detecta omisiones, invenciones y correcciones sin imprimir datos", () => {
  const changed = { ...proposal, customer: { ...proposal.customer, phone: "invented" }, reportedIssue: null };
  assert.deepEqual(differingFields(changed, proposal), ["customer.phone", "reportedIssue"]);
});

test("rechaza JSON inválido, campos inventados, truncamiento y eliminaciones contradictorias", async () => {
  for (const response of [
    { choices: [{ finish_reason: "stop", message: { content: "invalid JSON" } }] },
    completion({ ...proposal, repairStatus: "DELIVERED" }),
    { choices: [{ finish_reason: "length", message: { content: JSON.stringify(proposal) } }] },
    completion({ ...proposal, clearFields: ["machine.model"] }),
  ]) {
    let calls = 0;
    await assert.rejects(new GroqPocClient(groqConfig, async () => { calls++; return json(response); }).extract("Texto ficticio"), PocError);
    assert.equal(calls, 1);
  }
});

test("transcripción envía OGG sin conversión, idioma es y devuelve métricas", async () => {
  const client = new GroqPocClient(groqConfig, async (url, init) => {
    assert.ok(url.endsWith("/audio/transcriptions"));
    assert.equal(init.body.get("language"), "es");
    assert.equal(init.body.get("response_format"), "verbose_json");
    assert.equal(init.body.get("file").name, "poc.ogg");
    assert.deepEqual(new Uint8Array(await init.body.get("file").arrayBuffer()), ogg);
    assert.equal("Content-Type" in init.headers, false); // fetch supplies multipart boundary
    return json({ text: "Texto de prueba", duration: 3.5 });
  });
  const result = await client.transcribe({ bytes: ogg, mimeType: "audio/ogg; codecs=opus" });
  assert.equal(result.text, "Texto de prueba");
  assert.equal(result.durationSeconds, 3.5);
  assert.equal(result.mimeType, "audio/ogg");
  assert.ok(result.elapsedMs >= 0);
});

test("límites y formatos inválidos se rechazan antes de consumir APIs", async () => {
  const client = new GroqPocClient(groqConfig, async () => assert.fail("No debe llamar a la red"));
  for (const audio of [
    { bytes: new Uint8Array(), mimeType: "audio/ogg" },
    { bytes: new Uint8Array(MAX_AUDIO_BYTES + 1), mimeType: "audio/ogg" },
    { bytes: ogg, mimeType: "text/html" },
    { bytes: new TextEncoder().encode("not-ogg"), mimeType: "audio/ogg" },
  ]) await assert.rejects(client.transcribe(audio), PocError);
  await assert.rejects(client.extract(" "), /TEXT_SIZE_LIMIT/);
  await assert.rejects(client.extract("x".repeat(8_001)), /TEXT_SIZE_LIMIT/);
});

test("errores HTTP se sanitizan, incluyen Retry-After y no se reintentan", async () => {
  for (const status of [401, 403, 429, 503]) {
    let calls = 0;
    const client = new GroqPocClient(groqConfig, async () => {
      calls++;
      return json({ error: "fake-secret provider body" }, { status, headers: { "retry-after": "20" } });
    });
    await assert.rejects(client.verifyModels(), (error) => {
      assert.equal(error.status, status);
      assert.equal(error.retryAfterSeconds, 20);
      assert.ok(!String(error).includes("fake-secret"));
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("timeout y errores de red no revelan URL ni secretos", async () => {
  for (const failure of [new DOMException("fake-secret", "TimeoutError"), new Error("https://example.test/?token=fake-secret")]) {
    const client = new GroqPocClient(groqConfig, async () => { throw failure; });
    await assert.rejects(client.verifyModels(), (error) => error.code === "NETWORK_OR_TIMEOUT" && !String(error).includes("fake-secret"));
  }
});

test("respuestas grandes se limitan también sin Content-Length", async () => {
  const client = new GroqPocClient(groqConfig, async () => new Response("x".repeat(256 * 1024 + 1)));
  await assert.rejects(client.verifyModels(), /RESPONSE_TOO_LARGE/);
});

test("Meta verifica pertenencia del número a la cuenta configurada", async () => {
  const client = new MetaPocClient(metaConfig, async (url) => {
    assert.ok(url.includes("/456/phone_numbers?fields=id"));
    return json({ data: [{ id: "123" }] });
  });
  assert.deepEqual(await client.verifyNumber(), { phoneInAccount: true });
  await assert.rejects(new MetaPocClient(metaConfig, async () => json({ data: [{ id: "999" }] })).verifyNumber(), /PHONE_NOT_IN_ACCOUNT/);
});

test("descarga audio mediante ID y URL oficial sin seguir redirecciones", async () => {
  let calls = 0;
  const client = new MetaPocClient(metaConfig, async (url, init) => {
    assert.equal(init.redirect, "error");
    if (++calls === 1) {
      assert.ok(url.endsWith("/789?phone_number_id=123"));
      return json(media());
    }
    assert.equal(new URL(url).hostname, "lookaside.fbsbx.com");
    return new Response(ogg);
  });
  assert.deepEqual(await client.downloadAudio("789"), { bytes: ogg, mimeType: "audio/ogg" });
  assert.equal(calls, 2);
});

test("URLs arbitrarias, credenciales incrustadas y hosts parecidos se rechazan", async () => {
  for (const url of [
    "http://lookaside.fbsbx.com/whatsapp_business/attachments/a",
    "https://lookaside.fbsbx.com.evil.test/whatsapp_business/attachments/a",
    "https://lookaside.fbsbx.com@evil.test/whatsapp_business/attachments/a",
    "https://lookaside.fbsbx.com:444/whatsapp_business/attachments/a",
    "https://lookaside.fbsbx.com/other/a", "http://127.0.0.1/", "not-a-url",
  ]) {
    assert.throws(() => assertOfficialMediaUrl(url), /UNSAFE_MEDIA_URL/);
    let calls = 0;
    const client = new MetaPocClient(metaConfig, async () => { calls++; return json(media(url)); });
    await assert.rejects(client.downloadAudio("789"), /UNSAFE_MEDIA_URL/);
    assert.equal(calls, 1);
  }
});

test("medios excedidos, inconsistentes o no audio no se transcriben", async () => {
  for (const metadata of [media(undefined, { file_size: MAX_AUDIO_BYTES + 1 }), media(undefined, { id: "999" }), media(undefined, { mime_type: "text/html" })]) {
    let calls = 0;
    await assert.rejects(new MetaPocClient(metaConfig, async () => { calls++; return json(metadata); }).downloadAudio("789"), PocError);
    assert.equal(calls, 1);
  }
  let calls = 0;
  await assert.rejects(new MetaPocClient(metaConfig, async () => ++calls === 1 ? json(media()) : new Response("short")).downloadAudio("789"), /MEDIA_SIZE_MISMATCH/);
});

test("resumen de demo conserva campos y botones inertes con IDs diferenciados", () => {
  const message = buildDemoMessage(proposal);
  assert.match(message.interactive.body.text, /DEMO/);
  assert.match(message.interactive.body.text, /No registra ingresos/);
  const buttons = message.interactive.action.buttons;
  assert.deepEqual(buttons.map((button) => button.reply.title), ["Confirmar", "Corregir", "Cancelar"]);
  assert.equal(new Set(buttons.map((button) => button.reply.id)).size, 3);
  assert.throws(() => buildDemoMessage({ ...proposal, reportedIssue: "x".repeat(1024) }), /DEMO_MESSAGE_TOO_LONG/);
});

test("envío exige destinatario válido y ventana vigente; aceptación no implica entrega", async () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const previousHour = "2026-12-11T11:00:00Z";
  for (const when of ["invalid", "2026-12-10T12:00:00Z", "2026-12-11T13:00:00Z"]) {
    assert.throws(() => assertDemoDestination("5493510000000", when, now), /SERVICE_WINDOW_NOT_CONFIRMED/);
  }
  let calls = 0;
  const client = new MetaPocClient(metaConfig, async (url, init) => {
    calls++;
    assert.ok(url.endsWith("/123/messages"));
    const body = JSON.parse(init.body);
    assert.equal(body.to, "5493510000000");
    assert.equal(body.type, "interactive");
    assert.equal("template" in body, false);
    return json({ messages: [{ id: "fake-wamid" }] });
  });
  await assert.rejects(client.sendDemo(proposal, "local-number", previousHour, now), /INVALID_TEST_RECIPIENT/);
  assert.equal(calls, 0);
  assert.deepEqual(await client.sendDemo(proposal, "5493510000000", previousHour, now), { accepted: true, messageId: "fake-wamid" });
  assert.equal(calls, 1);
});

test("CLI config funciona sin credenciales ni DATABASE_URL; llamadas reales quedan cerradas", () => {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(GROQ_|WHATSAPP_|POC_|DATABASE_URL$)/.test(key)) delete env[key];
  const script = fileURLToPath(new URL("../../scripts/poc-whatsapp-intake.ts", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", "tsx", script, "config"], { env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).networkCalls, 0);
  const blocked = spawnSync(process.execPath, ["--import", "tsx", script, "extract"], { env, encoding: "utf8" });
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).error, "FREE_QUOTA_NOT_CONFIRMED");
});
