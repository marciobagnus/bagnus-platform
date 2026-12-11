import { open } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";
import {
  configurationStatus, groqConfiguration, metaConfiguration, requireLiveChecks,
  GroqPocClient, MetaPocClient, MAX_AUDIO_BYTES, PocError, assertDemoDestination,
} from "../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { differingFields, extractionCases } from "./fixtures/whatsapp-intake.ts";
import { parseExtractionArguments, runFixtureExtractions, extractionDiagnosticReport, pocErrorReport } from "./poc-extraction.ts";
import { parseAudioArguments, assertAudioDiagnosticReference, audioComparisonReport } from "./poc-audio.ts";

// No dotenv, Prisma, application server or environment file is loaded by this CLI.
const commands = ["config", "preflight", "extract", "audio", "whatsapp", "whatsapp-demo"] as const;
const audioCasesSchema = z.array(z.strictObject({
  path: z.string().min(1), expectedTranscript: z.string().min(1),
})).min(1).max(3);
const extensions: Record<string, string> = {
  ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4",
  ".wav": "audio/wav", ".flac": "audio/flac", ".webm": "audio/webm",
};

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new PocError(`MISSING_${name}`);
  return value;
}

function report(value: object) { console.log(JSON.stringify(value)); }

function parseWhatsAppArguments(args: readonly string[]) {
  const evaluations = args.filter((arg) => arg === "--evaluate-extraction").length;
  if (evaluations > 1 || (evaluations && !args.includes("--diagnostic"))) throw new PocError("INVALID_WHATSAPP_ARGUMENTS");
  return { ...parseAudioArguments(args.filter((arg) => arg !== "--evaluate-extraction")), evaluateExtraction: evaluations === 1 };
}

async function localAudio(path: string) {
  const mimeType = extensions[extname(path).toLowerCase()];
  if (!mimeType) throw new PocError("UNSUPPORTED_AUDIO_FORMAT");
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > MAX_AUDIO_BYTES) throw new PocError("AUDIO_SIZE_LIMIT");
    // Read at most the limit + 1 even if the file grows after stat().
    const bytes = new Uint8Array(MAX_AUDIO_BYTES + 1);
    let size = 0;
    while (size < bytes.byteLength) {
      const { bytesRead } = await file.read(bytes, size, bytes.byteLength - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_AUDIO_BYTES) throw new PocError("AUDIO_SIZE_LIMIT");
    return { bytes: bytes.slice(0, size), mimeType };
  } finally { await file.close(); }
}

async function main() {
  const command = process.argv[2] ?? "config";
  if (!commands.includes(command as typeof commands[number]) || (!["extract", "audio", "whatsapp"].includes(command) && process.argv.length > 3)) throw new PocError("INVALID_COMMAND");
  const extractionOptions = command === "extract" ? parseExtractionArguments(process.argv.slice(3)) : null;
  const whatsappOptions = command === "whatsapp" ? parseWhatsAppArguments(process.argv.slice(3)) : null;
  const audioOptions = command === "audio" ? parseAudioArguments(process.argv.slice(3)) : whatsappOptions;
  if (command === "config") {
    report({ command, networkCalls: 0, configuration: configurationStatus(process.env) });
    return;
  }
  // Manual assertions refer to checks performed in provider consoles, not API guarantees.
  requireLiveChecks(process.env);
  if (command === "whatsapp-demo") {
    if (process.env.POC_SEND_DEMO !== "true") throw new PocError("DEMO_SEND_NOT_ENABLED");
    const meta = new MetaPocClient(metaConfiguration(process.env));
    const recipient = required("WHATSAPP_TEST_RECIPIENT"), inboundAt = required("WHATSAPP_POC_LAST_INBOUND_AT");
    assertDemoDestination(recipient, inboundAt);
    const fixture = extractionCases.find((item) => item.id === "complete")!;
    report({ step: "number", ...await meta.verifyNumber() });
    const response = await meta.sendDemo(fixture.expected, recipient, inboundAt, Date.now(), "fixture-complete");
    report({ step: "send", source: "fixture-complete", technicalDemo: true, accepted: response.accepted, deliveryVerified: false, webhookReplyVerified: false });
    return; // No Groq configuration, model lookup, audio or extraction in this command.
  }
  const groqConfig = groqConfiguration(process.env);
  const groq = new GroqPocClient(groqConfig);
  // Validate inputs before any provider call; a typo must not consume inference.
  const metaConfig = command === "preflight" || command === "whatsapp" ? metaConfiguration(process.env) : null;
  const meta = metaConfig ? new MetaPocClient(metaConfig) : null;
  const audioCases = command === "audio" ? audioCasesSchema.parse(JSON.parse(required("POC_AUDIO_CASES_JSON"))) : [];
  if (audioOptions?.diagnostic) for (const item of audioCases) assertAudioDiagnosticReference(item.expectedTranscript);
  const mediaId = command === "whatsapp" ? required("WHATSAPP_POC_MEDIA_ID") : "";
  if (mediaId && !/^\d{1,30}$/.test(mediaId)) throw new PocError("INVALID_MEDIA_ID");
  const expectedTranscript = command === "whatsapp" ? required("WHATSAPP_POC_EXPECTED_TRANSCRIPT") : "";
  if (command === "whatsapp" && audioOptions?.diagnostic) assertAudioDiagnosticReference(expectedTranscript);
  // Diagnostics never need a destination/service window and cannot opt into sending.
  const send = command === "whatsapp" && !audioOptions?.diagnostic && process.env.POC_SEND_DEMO === "true";
  const recipient = send ? required("WHATSAPP_TEST_RECIPIENT") : "";
  const inboundAt = send ? required("WHATSAPP_POC_LAST_INBOUND_AT") : "";
  if (send) assertDemoDestination(recipient, inboundAt);
  const reference = extractionCases.find((item) => item.id === (process.env.WHATSAPP_POC_REFERENCE_CASE ?? "complete"));
  if (command === "whatsapp" && (!audioOptions?.diagnostic || whatsappOptions?.evaluateExtraction) && !reference) throw new PocError("INVALID_REFERENCE_CASE");
  report({ step: "models", ...await groq.verifyModels() });
  if (meta) report({ step: "number", ...await meta.verifyNumber() });
  if (command === "preflight") {
    report({ inferenceCalls: 0, accountIsTestResource: "manual-verification-required", freeQuota: "manual-assertion-only" });
  } else if (command === "extract" && extractionOptions) {
    const result = await runFixtureExtractions(groq, extractionOptions, report, [groqConfig.apiKey]);
    if (result.failed) process.exitCode = 1;
  } else if (command === "audio" && audioOptions) {
    for (const [index, item] of audioCases.entries()) {
      const { text, ...metrics } = await groq.transcribe(await localAudio(item.path));
      const comparison = audioComparisonReport(text, item.expectedTranscript, audioOptions, [groqConfig.apiKey]);
      report({ audio: index + 1, ...metrics, ...comparison });
      if (!comparison.matchesReference) process.exitCode = 1;
    }
  } else if (command === "whatsapp" && meta && metaConfig && audioOptions) {
    const { text, ...metrics } = await groq.transcribe(await meta.downloadAudio(mediaId));
    const secrets = [
      groqConfig.apiKey, metaConfig.accessToken,
      process.env.WHATSAPP_APP_SECRET ?? "", process.env.WHATSAPP_VERIFY_TOKEN ?? "",
    ];
    const comparison = audioComparisonReport(text, expectedTranscript, audioOptions, secrets);
    report({ step: "whatsapp-audio", ...metrics, ...comparison });
    if (whatsappOptions?.evaluateExtraction) {
      if (!comparison.matchesReference) process.exitCode = 1;
      try {
        const result = await groq.extract(text, true);
        const extraction = extractionDiagnosticReport(result.value, reference!.expected, secrets);
        report({ step: "whatsapp-extraction", source: "whisper-transcript", referenceCase: reference!.id,
          elapsedMs: result.elapsedMs, usage: result.usage, schemaValid: true, ...extraction });
        if (extraction.differingFields.length) process.exitCode = 1;
      } catch (error) {
        report({ step: "whatsapp-extraction", source: "whisper-transcript", referenceCase: reference!.id, ...pocErrorReport(error, true) });
        process.exitCode = 1;
      }
      return; // Extraction evaluation never sends, even when both comparisons match.
    }
    if (!comparison.matchesReference) {
      process.exitCode = 1;
      return; // Do not send a summary when the reference transcript differs.
    }
    if (audioOptions.diagnostic) return; // Stop before extraction and sending, even on an exact match.
    const result = await groq.extract(text);
    const fields = differingFields(result.value, reference!.expected);
    report({ step: "whatsapp-extraction", elapsedMs: result.elapsedMs, usage: result.usage, schemaValid: true, differingFields: fields });
    if (fields.length) { process.exitCode = 1; return; }
    if (send) {
      const response = await meta.sendDemo(result.value, recipient, inboundAt);
      report({ step: "send", accepted: response.accepted, deliveryVerified: false, webhookReplyVerified: false });
    } else report({ step: "send", skipped: true });
  }
}

main().catch((error: unknown) => {
  report(pocErrorReport(error));
  process.exitCode = 1;
});
