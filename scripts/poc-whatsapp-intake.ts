import { open } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";
import {
  configurationStatus, groqConfiguration, metaConfiguration, requireLiveChecks,
  GroqPocClient, MetaPocClient, MAX_AUDIO_BYTES, PocError, assertDemoDestination,
} from "../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { differingFields, extractionCases } from "./fixtures/whatsapp-intake.ts";
import { parseExtractionArguments, runFixtureExtractions } from "./poc-extraction.ts";
import { parseAudioArguments, assertAudioDiagnosticReference, audioComparisonReport, transcriptComparison } from "./poc-audio.ts";

// No dotenv, Prisma, application server or environment file is loaded by this CLI.
const commands = ["config", "preflight", "extract", "audio", "whatsapp"] as const;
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
  if (!commands.includes(command as typeof commands[number]) || (!["extract", "audio"].includes(command) && process.argv.length > 3)) throw new PocError("INVALID_COMMAND");
  const extractionOptions = command === "extract" ? parseExtractionArguments(process.argv.slice(3)) : null;
  const audioOptions = command === "audio" ? parseAudioArguments(process.argv.slice(3)) : null;
  if (command === "config") {
    report({ command, networkCalls: 0, configuration: configurationStatus(process.env) });
    return;
  }
  // Manual assertions refer to checks performed in provider consoles, not API guarantees.
  requireLiveChecks(process.env);
  const groqConfig = groqConfiguration(process.env);
  const groq = new GroqPocClient(groqConfig);
  // Validate inputs before any provider call; a typo must not consume inference.
  const meta = command === "preflight" || command === "whatsapp"
    ? new MetaPocClient(metaConfiguration(process.env)) : null;
  const audioCases = command === "audio" ? audioCasesSchema.parse(JSON.parse(required("POC_AUDIO_CASES_JSON"))) : [];
  if (audioOptions?.diagnostic) for (const item of audioCases) assertAudioDiagnosticReference(item.expectedTranscript);
  const mediaId = command === "whatsapp" ? required("WHATSAPP_POC_MEDIA_ID") : "";
  if (mediaId && !/^\d{1,30}$/.test(mediaId)) throw new PocError("INVALID_MEDIA_ID");
  const expectedTranscript = command === "whatsapp" ? required("WHATSAPP_POC_EXPECTED_TRANSCRIPT") : "";
  const send = command === "whatsapp" && process.env.POC_SEND_DEMO === "true";
  const recipient = send ? required("WHATSAPP_TEST_RECIPIENT") : "";
  const inboundAt = send ? required("WHATSAPP_POC_LAST_INBOUND_AT") : "";
  if (send) assertDemoDestination(recipient, inboundAt);
  const reference = extractionCases.find((item) => item.id === (process.env.WHATSAPP_POC_REFERENCE_CASE ?? "complete"));
  if (command === "whatsapp" && !reference) throw new PocError("INVALID_REFERENCE_CASE");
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
  } else if (command === "whatsapp" && meta) {
    const { text, ...metrics } = await groq.transcribe(await meta.downloadAudio(mediaId));
    const comparison = transcriptComparison(text, expectedTranscript);
    report({ step: "whatsapp-audio", ...metrics, ...comparison });
    if (!comparison.matchesReference) {
      process.exitCode = 1;
      return; // Do not send a summary when the reference transcript differs.
    }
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
  report(error instanceof PocError
    ? { error: error.code, provider: error.provider, status: error.status, retryAfterSeconds: error.retryAfterSeconds }
    : { error: "LOCAL_CONFIGURATION_OR_INPUT_ERROR" });
  process.exitCode = 1;
});
