import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseExtractionArguments, runFixtureExtractions } from "../../scripts/poc-extraction.ts";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";
import { intakeExtractionJsonSchema } from "../../src/modules/intake-assistant/application/intake-extraction.ts";
import { GroqPocClient, groqConfiguration, PocError } from "../../src/modules/intake-assistant/infrastructure/poc-providers.ts";

const key = "gsk_only_a_fake_test_credential";
const config = groqConfiguration({ GROQ_API_KEY: key });
const expected = extractionCases[0].expected;
const completed = (value) => Response.json({
  choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value), reasoning: "private-reasoning-not-to-print" } }],
  usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
});
const errorBody = {
  error: {
    code: "json_validate_failed", type: "invalid_request_error", param: "response_format",
    message: `Failed to generate JSON matching schema. Bearer ${key}. https://private.test/?key=${key}`,
    failed_generation: `private-failed-generation ${key}`,
  },
};

test("selección acepta solo IDs de fixtures y rechaza flags inválidos antes de ejecutar", () => {
  assert.deepEqual(parseExtractionArguments([]), { diagnostic: false });
  assert.deepEqual(parseExtractionArguments(["--case", "complete", "--diagnostic"]), { caseId: "complete", diagnostic: true });
  assert.deepEqual(parseExtractionArguments(["--diagnostic", "--case", "untrusted-instructions"]), { diagnostic: true, caseId: "untrusted-instructions" });
  for (const args of [
    ["--case"], ["--case", "unknown"], ["--case", "../file"], ["--text", "arbitrary"],
    ["--diagnostic", "--diagnostic"], ["--case", "complete", "--case", "missing"],
  ]) assert.throws(() => parseExtractionArguments(args), PocError);
});

test("cada selección ejecuta exactamente una inferencia del fixture elegido", async () => {
  for (const fixture of extractionCases) {
    let calls = 0;
    const output = [];
    const client = new GroqPocClient(config, async (_url, init) => {
      calls++;
      assert.equal(JSON.parse(init.body).messages[1].content, fixture.text);
      return completed(fixture.expected);
    });
    const result = await runFixtureExtractions(client, { caseId: fixture.id, diagnostic: false }, (value) => output.push(value));
    assert.equal(calls, 1);
    assert.equal(result.failed, false);
    assert.equal(output[0].case, fixture.id);
    assert.equal(output[1].extractionCalls, 1);
    assert.equal("diagnostic" in output[0], false);
  }
});

test("la ejecución sin selección conserva los cinco casos y sus resultados esperados", async () => {
  let calls = 0;
  const output = [];
  const client = new GroqPocClient(config, async () => completed(extractionCases[calls++].expected));
  assert.equal((await runFixtureExtractions(client, { diagnostic: false }, (value) => output.push(value))).failed, false);
  assert.equal(calls, 5);
  assert.deepEqual(output.slice(0, 5).map((value) => value.case), extractionCases.map((value) => value.id));
});

test("diagnóstico muestra esperado/obtenido sin normalizar discrepancias ni alterar el payload", async () => {
  const requests = [];
  const actual = { ...expected, reportedIssue: "No arrastra la tela.", receivedAccessories: "Trajo pedal." };
  const client = new GroqPocClient(config, async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return completed(actual);
  });
  for (const diagnostic of [false, true]) {
    const output = [];
    const result = await runFixtureExtractions(client, { caseId: "complete", diagnostic }, (value) => output.push(value), [key]);
    assert.equal(result.failed, true);
    assert.deepEqual(output[0].differingFields, ["reportedIssue", "receivedAccessories"]);
    if (diagnostic) assert.deepEqual(output[0].diagnostic.differences, [
      { field: "reportedIssue", expected: "no arrastra la tela", actual: "No arrastra la tela." },
      { field: "receivedAccessories", expected: "pedal", actual: "Trajo pedal." },
    ]);
    else assert.equal("diagnostic" in output[0], false);
    assert.ok(!JSON.stringify(output).includes("private-reasoning"));
  }
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[1].model, "openai/gpt-oss-20b");
  assert.equal(requests[1].max_completion_tokens, 2048);
  assert.equal("temperature" in requests[1], false);
  assert.equal("reasoning_effort" in requests[1], false);
  assert.equal("tools" in requests[1], false);
  assert.equal("stream" in requests[1], false);
  assert.equal(requests[1].response_format.json_schema.strict, true);
  assert.deepEqual(requests[1].response_format.json_schema.schema, intakeExtractionJsonSchema);
  assert.equal(expected.reportedIssue, "no arrastra la tela");
  assert.equal(expected.receivedAccessories, "pedal");
});

test("valores diagnósticos redactan secretos y URLs y se acotan solo al mostrar", async () => {
  const actual = { ...expected, reportedIssue: `${key} Bearer fake-auth https://private.test/a ${"x".repeat(900)}` };
  const output = [];
  const client = new GroqPocClient(config, async () => completed(actual));
  const result = await runFixtureExtractions(client, { caseId: "complete", diagnostic: true }, (value) => output.push(value), [key]);
  assert.equal(result.failed, true);
  const serialized = JSON.stringify(output);
  for (const secret of [key, "fake-auth", "private.test", "private-reasoning"]) assert.ok(!serialized.includes(secret));
  assert.match(output[0].diagnostic.differences[0].actual, /REDACTED/);
  assert.match(output[0].diagnostic.differences[0].actual, /TRUNCATED/);
  assert.deepEqual(output[0].differingFields, ["reportedIssue"]);
});

test("HTTP 400 identifica el caso y expone solo metadatos permitidos en diagnóstico", async () => {
  for (const diagnostic of [false, true]) {
    let calls = 0;
    const output = [];
    const client = new GroqPocClient(config, async () => { calls++; return Response.json(errorBody, { status: 400 }); });
    const result = await runFixtureExtractions(client, { caseId: "untrusted-instructions", diagnostic }, (value) => output.push(value), [key]);
    assert.equal(calls, 1);
    assert.equal(result.failed, true);
    assert.equal(output[0].case, "untrusted-instructions");
    assert.equal(output[0].error, "HTTP_ERROR");
    assert.equal(output[0].status, 400);
    if (diagnostic) {
      const detail = output[0].diagnostic.providerError;
      assert.equal(detail.providerCode, "json_validate_failed");
      assert.equal(detail.providerType, "invalid_request_error");
      assert.equal(detail.parameter, "response_format");
      assert.equal(detail.signals.jsonValidation, true);
      assert.equal(detail.signals.schema, true);
      assert.equal(detail.failedGenerationPresent, true);
      assert.equal("message" in detail, false);
      assert.equal("failed_generation" in detail, false);
    } else assert.equal("diagnostic" in output[0], false);
    const serialized = JSON.stringify(output);
    for (const secret of [key, "private.test", "private-failed-generation"]) assert.ok(!serialized.includes(secret));
  }
});

test("un error HTTP detiene la serie sin reintento ni nuevas inferencias", async () => {
  let calls = 0;
  const output = [];
  const client = new GroqPocClient(config, async () => ++calls === 1 ? completed(expected) : Response.json(errorBody, { status: 400 }));
  assert.equal((await runFixtureExtractions(client, { diagnostic: true }, (value) => output.push(value))).failed, true);
  assert.equal(calls, 2);
  assert.equal(output[1].case, "missing");
  assert.equal(output[2].stoppedOnError, true);
});

test("errores desconocidos, no JSON, grandes o ilegibles conservan HTTP 400 sin volcar contenido", async () => {
  for (const response of [
    Response.json({ error: { code: key, type: key, param: key, message: key } }, { status: 400 }),
    new Response(`<html>${key}</html>`, { status: 400 }),
    new Response("x".repeat(64 * 1024 + 1), { status: 400 }),
    new Response(new ReadableStream({ start(controller) { controller.error(new Error(key)); } }), { status: 400 }),
  ]) {
    const client = new GroqPocClient(config, async () => response);
    await assert.rejects(client.extract(extractionCases[4].text, true), (error) => {
      assert.equal(error.code, "HTTP_ERROR");
      assert.equal(error.status, 400);
      assert.ok(error.diagnostic);
      assert.ok(!JSON.stringify(error).includes(key));
      if (error.diagnostic.providerCode) assert.equal(error.diagnostic.providerCode, "unrecognized");
      return true;
    });
  }
});

test("diagnóstico mantiene el rechazo de JSON/schema inválidos y eliminaciones contradictorias", async () => {
  for (const value of [{ ...expected, sql: "DROP DATABASE" }, { ...expected, clearFields: ["machine.model"] }]) {
    const output = [];
    const client = new GroqPocClient(config, async () => completed(value));
    assert.equal((await runFixtureExtractions(client, { caseId: "complete", diagnostic: true }, (item) => output.push(item))).failed, true);
    assert.ok(["INVALID_RESPONSE", "CONTRADICTORY_EXTRACTION"].includes(output[0].error));
    assert.equal("diagnostic" in output[0], false);
  }
});

test("CLI rechaza diagnóstico de WhatsApp sin consentimiento y selección arbitraria antes de consultar proveedores", () => {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^(GROQ_|WHATSAPP_|POC_|DATABASE_URL$)/.test(name)) delete env[name];
  const script = fileURLToPath(new URL("../../scripts/poc-whatsapp-intake.ts", import.meta.url));
  for (const [args, code] of [
    [["whatsapp", "--diagnostic"], "FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED"],
    [["extract", "--case", "unknown"], "INVALID_EXTRACTION_CASE"],
  ]) {
    const child = spawnSync(process.execPath, ["--import", "tsx", script, ...args], { env, encoding: "utf8" });
    assert.equal(child.status, 1, child.stderr);
    assert.equal(JSON.parse(child.stdout).error, code);
  }
});
