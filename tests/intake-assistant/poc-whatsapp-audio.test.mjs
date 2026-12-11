import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";

const script = fileURLToPath(new URL("../../scripts/poc-whatsapp-intake.ts", import.meta.url));
const diagnosticFlags = ["--diagnostic", "--confirm-fictitious-audio"];
const audioCalls = ["models", "number", "media", "download", "transcribe"];
const secrets = {
  GROQ_API_KEY: "fake-groq-key-for-whatsapp-test-only",
  WHATSAPP_ACCESS_TOKEN: "fake-meta-token-for-whatsapp-test-only",
  WHATSAPP_APP_SECRET: "fake-app-secret-for-whatsapp-test-only",
  WHATSAPP_VERIFY_TOKEN: "fake-verify-token-for-whatsapp-test-only",
};
const complete = extractionCases.find((item) => item.id === "complete");

async function runScenario({ command = "whatsapp", flags = diagnosticFlags, expected = "no arrastra la tela", actual = "No arrastra la tela.", env: overrides = {}, providerError = false, extracted = complete.expected, extractionError = false, phoneInAccount = true, sendError = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "bagnus-poc-whatsapp-audio-"));
  const preload = join(directory, "mock-fetch.mjs");
  const trace = join(directory, "calls.json");
  try {
    await writeFile(trace, "[]");
    await writeFile(preload, `
      import assert from "node:assert/strict";
      import { writeFileSync } from "node:fs";
      const calls = [];
      const audio = "OggS-fictitious-container";
      globalThis.fetch = async (url, init) => {
        const record = (name) => {
          calls.push(name);
          writeFileSync(process.env.POC_TEST_TRACE, JSON.stringify(calls));
        };
        if (url === "https://api.groq.com/openai/v1/models") {
          record("models");
          return Response.json({data:[{id:"whisper-large-v3"},{id:"openai/gpt-oss-20b"}]});
        }
        if (url === "https://graph.facebook.com/v22.0/111/phone_numbers?fields=id&limit=100") {
          record("number");
          assert.equal(init.method, "GET");
          return Response.json({data:[{id:${JSON.stringify(phoneInAccount ? "222" : "999")}}]});
        }
        if (url === "https://graph.facebook.com/v22.0/333?phone_number_id=222") {
          record("media");
          assert.equal(init.method, "GET");
          return Response.json({id:"333",url:"https://lookaside.fbsbx.com/whatsapp_business/attachments/?fake=1",mime_type:"audio/ogg; codecs=opus",file_size:Buffer.byteLength(audio)});
        }
        if (url === "https://lookaside.fbsbx.com/whatsapp_business/attachments/?fake=1") {
          record("download");
          assert.equal(init.headers.Authorization, "Bearer " + process.env.WHATSAPP_ACCESS_TOKEN);
          assert.equal(init.redirect, "error");
          return new Response(audio);
        }
        if (url === "https://api.groq.com/openai/v1/audio/transcriptions") {
          record("transcribe");
          assert.equal(init.method, "POST");
          const form = init.body;
          assert.deepEqual([...form.keys()].sort(), ["file","language","model","response_format","temperature"]);
          assert.equal(form.get("model"), "whisper-large-v3");
          assert.equal(form.get("language"), "es");
          assert.equal(form.get("temperature"), "0");
          assert.equal(form.get("response_format"), "verbose_json");
          assert.equal(form.get("file").type, "audio/ogg");
          assert.equal(await form.get("file").text(), audio);
          if (process.env.POC_TEST_PROVIDER_ERROR === "true") return Response.json({error:{message:process.env.POC_TEST_TRANSCRIPT}}, {status:401});
          return Response.json({text:process.env.POC_TEST_TRANSCRIPT,duration:19.173500928});
        }
        if (url === "https://api.groq.com/openai/v1/chat/completions") {
          record("extract");
          const body = JSON.parse(init.body);
          assert.equal(body.model, "openai/gpt-oss-20b");
          assert.equal(body.response_format.json_schema.strict, true);
          assert.equal(body.messages[1].content, process.env.POC_TEST_TRANSCRIPT);
          assert.equal(body.max_completion_tokens, 2048);
          if (${JSON.stringify(extractionError)}) return Response.json({error:{code:"json_validate_failed",message:"failed to validate JSON " + process.env.WHATSAPP_ACCESS_TOKEN,failed_generation:process.env.POC_TEST_TRANSCRIPT}}, {status:400});
          return Response.json({choices:[{finish_reason:"stop",message:{content:${JSON.stringify(JSON.stringify(extracted))}}}]});
        }
        if (url === "https://graph.facebook.com/v22.0/222/messages") {
          record("send");
          assert.equal(init.method, "POST");
          const body = JSON.parse(init.body);
          assert.equal(body.to, process.env.WHATSAPP_TEST_RECIPIENT);
          if (${JSON.stringify(command)} === "whatsapp-demo") {
            assert.ok(body.interactive.body.text.startsWith("DEMO TÉCNICA — DATOS FICTICIOS."));
            assert.ok(body.interactive.body.text.includes("Fixture complete; no es resultado del audio recibido."));
            assert.ok(body.interactive.body.text.includes("Cliente: Ana Ejemplo"));
            assert.ok(body.interactive.body.text.includes("phone: 0351 15 0000000"));
            assert.deepEqual(body.interactive.action.buttons.map(button => button.reply.title), ["Confirmar", "Corregir", "Cancelar"]);
          }
          if (${JSON.stringify(sendError)}) return Response.json({error:{message:process.env.WHATSAPP_ACCESS_TOKEN}}, {status:401});
          return Response.json({messages:[{id:"fake-wamid"}]});
        }
        record("unexpected");
        throw new Error("Unexpected request; real network disabled");
      };
    `);
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (/^(GROQ_|WHATSAPP_|POC_|DATABASE_URL$)/.test(name)) delete env[name];
    Object.assign(env, secrets, {
      WHATSAPP_API_VERSION: "v22.0", WHATSAPP_BUSINESS_ACCOUNT_ID: "111", WHATSAPP_PHONE_NUMBER_ID: "222",
      WHATSAPP_TEST_RECIPIENT: "5493510000000", WHATSAPP_POC_MEDIA_ID: "333",
      WHATSAPP_POC_EXPECTED_TRANSCRIPT: expected,
      POC_FREE_QUOTA_CONFIRMED: "true", POC_FICTITIOUS_DATA_CONFIRMED: "true",
      POC_TEST_TRANSCRIPT: actual, POC_TEST_TRACE: trace, POC_TEST_PROVIDER_ERROR: String(providerError),
    }, overrides);
    const child = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, "--import", "tsx", script, command, ...flags], { env, encoding: "utf8" });
    assert.equal(child.error, undefined);
    assert.equal(child.signal, null, child.stderr);
    return {
      ...child,
      output: child.stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)),
      calls: JSON.parse(await readFile(trace, "utf8")),
    };
  } finally {
    await rm(preload, { force: true });
    await rm(trace, { force: true });
    await rmdir(directory);
  }
}

test("WhatsApp exige consentimiento y flags válidos antes de cualquier solicitud", async () => {
  for (const [flags, code] of [
    [["--diagnostic"], "FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED"],
    [["--confirm-fictitious-audio"], "INVALID_AUDIO_ARGUMENTS"],
    [[...diagnosticFlags, "--diagnostic"], "INVALID_AUDIO_ARGUMENTS"],
    [[...diagnosticFlags, "--confirm-fictitious-audio"], "INVALID_AUDIO_ARGUMENTS"],
    [[...diagnosticFlags, "--case", "complete"], "INVALID_AUDIO_ARGUMENTS"],
    [["--evaluate-extraction"], "INVALID_WHATSAPP_ARGUMENTS"],
    [["--diagnostic", "--evaluate-extraction"], "FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED"],
    [[...diagnosticFlags, "--evaluate-extraction", "--evaluate-extraction"], "INVALID_WHATSAPP_ARGUMENTS"],
  ]) {
    const result = await runScenario({ flags });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.output, [{ error: code }]);
  }
});

test("diagnóstico WhatsApp conserva las declaraciones globales de cuota y datos ficticios", async () => {
  for (const [name, code] of [
    ["POC_FREE_QUOTA_CONFIRMED", "FREE_QUOTA_NOT_CONFIRMED"],
    ["POC_FICTITIOUS_DATA_CONFIRMED", "FICTITIOUS_DATA_NOT_CONFIRMED"],
  ]) {
    const result = await runScenario({ env: { [name]: "false" } });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.output, [{ error: code }]);
  }
});

test("diagnóstico WhatsApp muestra ambos textos y WER sin aprobar diferencias de puntuación", async () => {
  const result = await runScenario();
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  assert.equal(result.output.length, 3);
  const report = result.output[2];
  assert.equal(report.step, "whatsapp-audio");
  assert.equal(report.durationSeconds, 19.173500928);
  assert.equal(report.mimeType, "audio/ogg");
  assert.equal(report.matchesReference, false);
  assert.equal(report.diagnostic.expected, "no arrastra la tela");
  assert.equal(report.diagnostic.actual, "No arrastra la tela.");
  assert.equal(report.diagnostic.strictWer.wer, 1 / 4);
  assert.equal(report.diagnostic.contentWer.wer, 0);
  assert.equal(report.diagnostic.classification, "boundary_punctuation_only");
  assert.deepEqual(report.diagnostic.criticalDifferences, []);
  assert.equal(report.diagnostic.requiresManualReview, true);
});

test("diagnóstico WhatsApp señala cambios en teléfono, DNI, modelo y serie sin normalizarlos", async () => {
  const expected = "teléfono 000123 DNI 00.000.001 modelo 4423 serie DEMO-0001";
  const actual = "teléfono 00123 DNI 00.000.002 modelo 4432 serie DEMO-0002";
  const result = await runScenario({ expected, actual });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  const report = result.output[2];
  assert.equal(report.matchesReference, false);
  assert.equal(report.diagnostic.expected, expected);
  assert.equal(report.diagnostic.actual, actual);
  assert.equal(report.diagnostic.contentWer.wer, 4 / 8);
  assert.deepEqual(report.diagnostic.criticalDifferences.map((edit) => edit.expected), ["000123", "00.000.001", "4423", "demo-0001"]);
  assert.ok(report.diagnostic.criticalDifferences.every((edit) => edit.reasons.includes("digits_or_alphanumeric_identifier")));
});

test("diagnóstico no extrae ni envía con coincidencia exacta y POC_SEND_DEMO=true", async () => {
  const result = await runScenario({ expected: complete.text, actual: complete.text, env: {
    POC_SEND_DEMO: "true", WHATSAPP_TEST_RECIPIENT: "invalid-recipient",
    WHATSAPP_POC_LAST_INBOUND_AT: "invalid-date", WHATSAPP_POC_REFERENCE_CASE: "not-needed",
  } });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  assert.equal(result.output.length, 3);
  assert.equal(result.output[2].matchesReference, true);
  assert.equal(result.output[2].diagnostic.strictWer.wer, 0);
});

test("diagnóstico WhatsApp redacta claves Groq/Meta y secretos webhook también en fragmentos", async () => {
  const sensitive = Object.values(secrets).join(" ") + " Bearer fake-auth-value https://example.invalid/private";
  const result = await runScenario({ expected: "referencia " + sensitive, actual: "otro " + sensitive });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  const diagnostic = result.output[2].diagnostic;
  for (const secret of [...Object.values(secrets), "fake-auth-value", "https://example.invalid/private"]) {
    assert.ok(!(result.stdout + result.stderr).includes(secret));
  }
  assert.match(diagnostic.expected, /REDACTED/);
  assert.match(diagnostic.actual, /REDACTED/);
  for (const edit of [...diagnostic.strictWer.differences, ...diagnostic.contentWer.differences, ...diagnostic.criticalDifferences]) {
    for (const side of ["expected", "actual"]) assert.ok(edit[side] === null || edit[side] === "[REDACTED]");
  }
});

test("diagnóstico WhatsApp limita la referencia antes del preflight y la salida antes de mostrarla", async () => {
  for (const expected of ["x".repeat(16_001), "a ".repeat(1_001)]) {
    const result = await runScenario({ expected });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.output, [{ error: "AUDIO_DIAGNOSTIC_TEXT_LIMIT" }]);
  }
  const result = await runScenario({ actual: "x".repeat(16_001) });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  assert.deepEqual(result.output[2], { error: "AUDIO_DIAGNOSTIC_TEXT_LIMIT" });
  assert.ok(!result.stdout.includes("x".repeat(100)));
});

test("modo normal conserva privacidad, comparación estricta y envío solo tras ambas coincidencias", async () => {
  const differing = await runScenario({ flags: [] });
  assert.equal(differing.status, 1, differing.stderr);
  assert.deepEqual(differing.calls, audioCalls);
  assert.equal(differing.output.length, 3);
  assert.equal(differing.output[2].matchesReference, false);
  assert.equal("diagnostic" in differing.output[2], false);
  assert.ok(!differing.stdout.includes("arrastra"));
  for (const send of [false, true]) {
    const result = await runScenario({ flags: [], expected: complete.text, actual: complete.text, env: {
      POC_SEND_DEMO: String(send), WHATSAPP_POC_LAST_INBOUND_AT: new Date(Date.now() - 60_000).toISOString(),
    } });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [...audioCalls, "extract", ...(send ? ["send"] : [])]);
    assert.equal(result.output.length, 5);
    assert.equal(result.output[3].step, "whatsapp-extraction");
    assert.deepEqual(result.output[3].differingFields, []);
    assert.equal(result.output[4][send ? "accepted" : "skipped"], true);
    assert.ok(result.output.every((report) => !("diagnostic" in report)));
    assert.ok(!result.stdout.includes(complete.text));
  }
});

test("errores del proveedor en diagnóstico WhatsApp no exponen cuerpos, tokens ni transcripciones", async () => {
  const result = await runScenario({ providerError: true, actual: "fake-private-transcript " + Object.values(secrets).join(" ") });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, audioCalls);
  assert.deepEqual(result.output[2], { error: "HTTP_ERROR", provider: "groq", status: 401 });
  assert.ok(!result.stdout.includes("fake-private-transcript"));
  for (const secret of Object.values(secrets)) assert.ok(!(result.stdout + result.stderr).includes(secret));
});

test("evaluación explícita ejecuta GPT-OSS sobre el texto original divergente, registra ambos pasos y nunca envía", async () => {
  const extracted = structuredClone(complete.expected);
  extracted.customer.name = "A";
  extracted.customer.phone = "0351-15-0000000";
  const result = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], actual: "Ingresó A Ejemplo, teléfono 0351-15-0000000.", extracted, env: { POC_SEND_DEMO: "true" } });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, [...audioCalls, "extract"]);
  assert.equal(result.output.length, 4);
  assert.equal(result.output[2].matchesReference, false);
  const extraction = result.output[3];
  assert.equal(extraction.step, "whatsapp-extraction");
  assert.equal(extraction.source, "whisper-transcript");
  assert.equal(extraction.referenceCase, "complete");
  assert.equal(extraction.schemaValid, true);
  assert.equal(extraction.diagnostic.expected.customer.name, "Ana");
  assert.equal(extraction.diagnostic.actual.customer.name, "A");
  assert.deepEqual(extraction.differingFields, ["customer.name", "customer.phone"]);
  assert.deepEqual(extraction.diagnostic.differences.map((item) => item.classification), ["content_or_missing", "format_only"]);
  assert.equal(extraction.diagnostic.phoneComparison.digitsMatch, true);
});

test("evaluación registra extracción exacta sin ocultar Whisper fallido y no envía aun con ambos exactos", async () => {
  for (const exactAudio of [false, true]) {
    const result = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], expected: complete.text, actual: exactAudio ? complete.text : "Texto divergente.", env: { POC_SEND_DEMO: "true" } });
    assert.equal(result.status, exactAudio ? 0 : 1, result.stderr);
    assert.deepEqual(result.calls, [...audioCalls, "extract"]);
    assert.equal(result.output[2].matchesReference, exactAudio);
    assert.deepEqual(result.output[3].differingFields, []);
  }
});

test("evaluación exige fixture válido antes del preflight y conserva validación estricta del proveedor", async () => {
  const invalidReference = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], env: { WHATSAPP_POC_REFERENCE_CASE: "unknown" } });
  assert.equal(invalidReference.status, 1);
  assert.deepEqual(invalidReference.calls, []);
  assert.equal(invalidReference.output[0].error, "INVALID_REFERENCE_CASE");
  const invalidSchema = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], extracted: { ...complete.expected, internalId: "forbidden" } });
  assert.equal(invalidSchema.status, 1);
  assert.deepEqual(invalidSchema.calls, [...audioCalls, "extract"]);
  assert.equal(invalidSchema.output[3].step, "whatsapp-extraction");
  assert.ok(invalidSchema.output[3].error);
  assert.equal("diagnostic" in invalidSchema.output[3], false);
});

test("evaluación redacta salida y HTTP 400 por separado sin exponer generación fallida ni reintentar", async () => {
  const extracted = structuredClone(complete.expected);
  extracted.customer.name = secrets.WHATSAPP_ACCESS_TOKEN;
  const result = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], extracted });
  assert.equal(result.status, 1);
  assert.match(result.output[3].diagnostic.actual.customer.name, /REDACTED/);
  for (const secret of Object.values(secrets)) assert.ok(!(result.stdout + result.stderr).includes(secret));
  const failure = await runScenario({ flags: [...diagnosticFlags, "--evaluate-extraction"], extractionError: true });
  assert.equal(failure.status, 1);
  assert.deepEqual(failure.calls, [...audioCalls, "extract"]);
  assert.equal(failure.output[3].step, "whatsapp-extraction");
  assert.equal(failure.output[3].error, "HTTP_ERROR");
  assert.equal(failure.output[3].status, 400);
  assert.equal(failure.output[3].diagnostic.providerError.providerCode, "json_validate_failed");
  assert.equal(failure.output[3].diagnostic.providerError.failedGenerationPresent, true);
  assert.ok(!failure.stdout.includes(secrets.WHATSAPP_ACCESS_TOKEN));
});

const demoScenario = (options = {}) => runScenario({ command: "whatsapp-demo", flags: [], ...options, env: {
  GROQ_API_KEY: "", POC_SEND_DEMO: "true", WHATSAPP_POC_MEDIA_ID: "", WHATSAPP_POC_EXPECTED_TRANSCRIPT: "",
  WHATSAPP_POC_REFERENCE_CASE: "ignored", WHATSAPP_POC_LAST_INBOUND_AT: new Date(Date.now() - 60_000).toISOString(),
  ...options.env,
} });

test("whatsapp-demo usa solo complete, valida WABA/número y envía botones etiquetados sin audio ni Groq", async () => {
  const result = await demoScenario();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, ["number", "send"]);
  assert.deepEqual(result.output, [
    { step: "number", phoneInAccount: true },
    { step: "send", source: "fixture-complete", technicalDemo: true, accepted: true, deliveryVerified: false, webhookReplyVerified: false },
  ]);
  assert.ok(!result.stdout.includes("0351 15 0000000"));
  for (const secret of Object.values(secrets)) assert.ok(!(result.stdout + result.stderr).includes(secret));
});

test("whatsapp-demo exige autorización de envío, cuota y declaración ficticia antes de llamar Meta", async () => {
  for (const [name, error] of [
    ["POC_SEND_DEMO", "DEMO_SEND_NOT_ENABLED"],
    ["POC_FREE_QUOTA_CONFIRMED", "FREE_QUOTA_NOT_CONFIRMED"],
    ["POC_FICTITIOUS_DATA_CONFIRMED", "FICTITIOUS_DATA_NOT_CONFIRMED"],
  ]) {
    const result = await demoScenario({ env: { [name]: "false" } });
    assert.equal(result.status, 1);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.output, [{ error }]);
  }
  const flags = await demoScenario({ flags: ["--diagnostic"] });
  assert.equal(flags.status, 1);
  assert.deepEqual(flags.calls, []);
  assert.equal(flags.output[0].error, "INVALID_COMMAND");
});

test("whatsapp-demo conserva destinatario, configuración y ventana de atención sin permitir valores inválidos", async () => {
  for (const [env, error] of [
    [{ WHATSAPP_TEST_RECIPIENT: "" }, "MISSING_WHATSAPP_TEST_RECIPIENT"],
    [{ WHATSAPP_TEST_RECIPIENT: "+5493510000000" }, "INVALID_TEST_RECIPIENT"],
    [{ WHATSAPP_POC_LAST_INBOUND_AT: "" }, "MISSING_WHATSAPP_POC_LAST_INBOUND_AT"],
    [{ WHATSAPP_POC_LAST_INBOUND_AT: "invalid" }, "SERVICE_WINDOW_NOT_CONFIRMED"],
    [{ WHATSAPP_POC_LAST_INBOUND_AT: new Date(Date.now() - 25 * 60 * 60_000).toISOString() }, "SERVICE_WINDOW_NOT_CONFIRMED"],
    [{ WHATSAPP_POC_LAST_INBOUND_AT: new Date(Date.now() + 60_000).toISOString() }, "SERVICE_WINDOW_NOT_CONFIRMED"],
    [{ WHATSAPP_BUSINESS_ACCOUNT_ID: "invalid" }, "INVALID_META_CONFIGURATION"],
    [{ WHATSAPP_PHONE_NUMBER_ID: "invalid" }, "INVALID_META_CONFIGURATION"],
    [{ WHATSAPP_ACCESS_TOKEN: "" }, "MISSING_WHATSAPP_ACCESS_TOKEN"],
  ]) {
    const result = await demoScenario({ env });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(result.calls, []);
    assert.deepEqual(result.output, [{ error }]);
  }
});

test("whatsapp-demo no envía si el número no pertenece a la WABA ni reintenta errores de envío", async () => {
  const unauthorized = await demoScenario({ phoneInAccount: false });
  assert.equal(unauthorized.status, 1);
  assert.deepEqual(unauthorized.calls, ["number"]);
  assert.deepEqual(unauthorized.output, [{ error: "PHONE_NOT_IN_ACCOUNT", provider: "meta" }]);
  const failure = await demoScenario({ sendError: true });
  assert.equal(failure.status, 1);
  assert.deepEqual(failure.calls, ["number", "send"]);
  assert.deepEqual(failure.output[1], { error: "HTTP_ERROR", provider: "meta", status: 401 });
  assert.ok(!failure.stdout.includes(secrets.WHATSAPP_ACCESS_TOKEN));
});
