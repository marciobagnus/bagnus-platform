import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  parseAudioArguments, transcriptComparison, audioComparisonReport, assertAudioDiagnosticReference,
} from "../../scripts/poc-audio.ts";

const options = parseAudioArguments(["--diagnostic", "--confirm-fictitious-audio"]);
const diagnostic = (expected, actual) => audioComparisonReport(actual, expected, options).diagnostic;
const script = fileURLToPath(new URL("../../scripts/poc-whatsapp-intake.ts", import.meta.url));
function cleanEnvironment() {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^(GROQ_|WHATSAPP_|POC_|DATABASE_URL$)/.test(name)) delete env[name];
  return env;
}

test("diagnóstico exige confirmación manual y rechaza argumentos duplicados o ajenos", () => {
  assert.deepEqual(parseAudioArguments([]), { diagnostic: false, fictitiousAudioConfirmed: false });
  assert.throws(() => parseAudioArguments(["--diagnostic"]), /FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED/);
  assert.throws(() => audioComparisonReport("a", "a", { diagnostic: true, fictitiousAudioConfirmed: false }), /FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED/);
  for (const args of [
    ["--confirm-fictitious-audio"], ["--diagnostic", "--diagnostic"],
    ["--diagnostic", "--confirm-fictitious-audio", "--confirm-fictitious-audio"],
    ["--case", "complete"], ["--text", "arbitrary"],
  ]) assert.throws(() => parseAudioArguments(args));
});

test("comparador original conserva NFC, espacios y mayúsculas pero exige puntuación y dígitos", () => {
  assert.deepEqual(transcriptComparison("  TELE\u0301FONO\n0001  ", "teléfono 0001"), { matchesReference: true });
  assert.equal(transcriptComparison("texto.", "texto").matchesReference, false);
  assert.equal(transcriptComparison("teléfono 0002", "teléfono 0001").matchesReference, false);
  assert.equal(transcriptComparison("0351150000000", "0351 15 0000000").matchesReference, false);
  assert.deepEqual(audioComparisonReport("obtenido", "esperado", parseAudioArguments([])), { matchesReference: false });
});

test("WER calcula sustituciones, eliminaciones e inserciones con índices desde uno", () => {
  const cases = [
    ["ana trajo pedal", "ana dejó pedal", { substitutions: 1, deletions: 0, insertions: 0 }],
    ["ana trajo pedal", "ana pedal", { substitutions: 0, deletions: 1, insertions: 0 }],
    ["ana trajo pedal", "ana también trajo pedal", { substitutions: 0, deletions: 0, insertions: 1 }],
  ];
  for (const [expected, actual, counts] of cases) {
    const result = diagnostic(expected, actual).strictWer;
    for (const [key, value] of Object.entries(counts)) assert.equal(result[key], value);
    assert.equal(result.errors, 1);
    assert.equal(result.referenceWords, 3);
    assert.equal(result.wer, 1 / 3);
    assert.equal(result.differences.length, 1);
  }
  assert.deepEqual(diagnostic("ana trajo pedal", "ana dejó pedal").strictWer.differences, [
    { operation: "substitution", expectedWord: 2, actualWord: 2, expected: "trajo", actual: "dejó" },
  ]);
});

test("WER conserva valores mayores a uno y evita dividir por referencia vacía", () => {
  assert.equal(diagnostic("ana", "ana trajo un pedal").strictWer.wer, 3);
  const empty = diagnostic(" ", "ana").strictWer;
  assert.equal(empty.wer, null);
  assert.equal(empty.insertions, 1);
  const deleted = diagnostic("ana trajo", "").strictWer;
  assert.equal(deleted.wer, 1);
  assert.equal(deleted.deletions, 2);
});

test("puntuación exterior se distingue sin aprobar coincidencias estrictas fallidas", () => {
  const result = audioComparisonReport("¿No arrastra la tela?", "no arrastra la tela", options);
  assert.equal(result.matchesReference, false);
  assert.equal(result.diagnostic.expected, "no arrastra la tela");
  assert.equal(result.diagnostic.actual, "¿No arrastra la tela?");
  assert.equal(result.diagnostic.strictWer.errors, 2);
  assert.equal(result.diagnostic.contentWer.wer, 0);
  assert.equal(result.diagnostic.classification, "boundary_punctuation_only");
  assert.deepEqual(result.diagnostic.criticalDifferences, []);
  assert.equal(result.diagnostic.requiresManualReview, true);
  assert.equal(diagnostic("Texto", "  TEXTO\n").classification, "matches_reference");
});

test("teléfono, DNI, modelo y serie conservan todos los dígitos y caracteres", () => {
  for (const [expected, actual] of [
    ["teléfono 0351 15 0000000", "teléfono 0351 15 0000001"],
    ["dni 00.000.001", "dni 00.000.002"],
    ["modelo 4423", "modelo 4432"],
    ["serie DEMO-0001", "serie DENO-0001"],
    ["modelo HD", "modelo HE"],
  ]) {
    const result = diagnostic(expected, actual);
    assert.equal(result.classification, "content_differences");
    assert.equal(result.contentWer.errors, 1);
    assert.equal(result.criticalDifferences.length, 1);
    assert.ok(result.criticalDifferences[0].reasons.includes("identifier_context"));
    assert.equal(result.requiresManualReview, true);
  }
});

test("agrupación numérica, guiones, puntos internos y números dictados no se equiparan", () => {
  for (const [expected, actual] of [
    ["teléfono 0351 15 0000000", "teléfono 0351150000000"],
    ["dni 00.000.001", "dni 00000001"],
    ["serie DEMO-0001", "serie DEMO0001"],
    ["modelo 04423", "modelo 4423"],
    ["cero cero uno", "001"],
    ["cuatro", "cinco"],
  ]) {
    const result = diagnostic(expected, actual);
    assert.ok(result.contentWer.errors > 0);
    assert.ok(result.criticalDifferences.length > 0);
  }
  assert.ok(diagnostic("cuatro", "cinco").criticalDifferences[0].reasons.includes("spoken_number"));
  assert.equal(diagnostic("café", "cafe").contentWer.errors, 1);
});

test("diagnóstico acota memoria y sanitiza textos sin modificar la comparación", () => {
  assert.throws(() => assertAudioDiagnosticReference("x".repeat(16_001)), /AUDIO_DIAGNOSTIC_TEXT_LIMIT/);
  assert.throws(() => assertAudioDiagnosticReference("a ".repeat(1_001)), /AUDIO_DIAGNOSTIC_TEXT_LIMIT/);
  assert.throws(() => diagnostic("a", "a ".repeat(1_001)), /AUDIO_DIAGNOSTIC_TEXT_LIMIT/);
  const text = "gsk_fake_test_key Bearer fake-authorization https://private.test/?x=1 postgres://private.test/db custom-secret";
  const result = audioComparisonReport(text, "referencia ficticia", options, ["custom-secret"]);
  const output = JSON.stringify(result);
  for (const secret of ["gsk_fake_test_key", "fake-authorization", "private.test", "custom-secret"]) assert.ok(!output.includes(secret));
  assert.equal(result.matchesReference, false);
  assert.match(result.diagnostic.actual, /REDACTED/);
  // A redacted transcript cannot leak the authorization value via individual words.
  assert.ok(result.diagnostic.strictWer.differences.every((edit) => edit.actual === null || edit.actual === "[REDACTED]"));
});

test("CLI rechaza falta de confirmación o de garantías globales antes de llamar proveedores", () => {
  for (const [args, code] of [
    [["audio", "--diagnostic"], "FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED"],
    [["audio", "--diagnostic", "--confirm-fictitious-audio"], "FREE_QUOTA_NOT_CONFIRMED"],
  ]) {
    const child = spawnSync(process.execPath, ["--import", "tsx", script, ...args], { env: cleanEnvironment(), encoding: "utf8" });
    assert.equal(child.status, 1, child.stderr);
    assert.equal(JSON.parse(child.stdout).error, code);
  }
});

test("CLI simulado mantiene Whisper/payload, privacidad normal y salida 1 aun con WER de contenido cero", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bagnus-poc-audio-"));
  try {
    const audio = join(directory, "fictitious.ogg");
    const preload = join(directory, "mock-fetch.mjs");
    await writeFile(audio, "OggS-fictitious-container");
    await writeFile(preload, `
      import assert from "node:assert/strict";
      let models = 0, transcriptions = 0;
      globalThis.fetch = async (url, init) => {
        if (url === "https://api.groq.com/openai/v1/models") {
          assert.equal(++models, 1);
          return Response.json({data:[{id:"whisper-large-v3"},{id:"openai/gpt-oss-20b"}]});
        }
        assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
        assert.equal(++transcriptions, 1);
        const form = init.body;
        assert.deepEqual([...form.keys()].sort(), ["file","language","model","response_format","temperature"]);
        assert.equal(form.get("model"), "whisper-large-v3");
        assert.equal(form.get("language"), "es");
        assert.equal(form.get("temperature"), "0");
        assert.equal(form.get("response_format"), "verbose_json");
        assert.equal(await form.get("file").text(), "OggS-fictitious-container");
        return Response.json({text:"No arrastra la tela.",duration:24.253499392});
      };
    `);
    const env = {
      ...cleanEnvironment(), GROQ_API_KEY: "gsk_fake_test_key",
      POC_FREE_QUOTA_CONFIRMED: "true", POC_FICTITIOUS_DATA_CONFIRMED: "true",
      POC_AUDIO_CASES_JSON: JSON.stringify([{ path: audio, expectedTranscript: "no arrastra la tela" }]),
    };
    for (const flags of [[], ["--diagnostic", "--confirm-fictitious-audio"]]) {
      const child = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, "--import", "tsx", script, "audio", ...flags], { env, encoding: "utf8" });
      assert.equal(child.status, 1, child.stderr);
      assert.ok(child.stdout.trim(), child.stderr);
      const output = child.stdout.trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(output.length, 2);
      assert.equal(output[0].transcribeAvailable, true);
      assert.equal(output[1].matchesReference, false);
      assert.equal(output[1].durationSeconds, 24.253499392);
      assert.equal(output[1].mimeType, "audio/ogg");
      if (flags.length) {
        assert.equal(output[1].diagnostic.expected, "no arrastra la tela");
        assert.equal(output[1].diagnostic.actual, "No arrastra la tela.");
        assert.equal(output[1].diagnostic.contentWer.wer, 0);
      } else {
        assert.equal("diagnostic" in output[1], false);
        assert.ok(!child.stdout.includes("arrastra"));
      }
      assert.ok(!child.stdout.includes(env.GROQ_API_KEY));
    }
  } finally {
    await rm(join(directory, "fictitious.ogg"), { force: true });
    await rm(join(directory, "mock-fetch.mjs"), { force: true });
    await rmdir(directory);
  }
});
