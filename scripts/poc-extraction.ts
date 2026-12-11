import type { IntakeExtraction } from "../src/modules/intake-assistant/application/intake-extraction.ts";
import { type GroqPocClient, PocError } from "../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases, differingFields } from "./fixtures/whatsapp-intake.ts";
import { diagnosticValue } from "./poc-diagnostic-values.ts";

type ExtractionOptions = { caseId?: string; diagnostic: boolean };

function selectedFixtures(caseId?: string) {
  if (caseId === undefined) return extractionCases;
  const fixture = extractionCases.find((item) => item.id === caseId);
  if (!fixture) throw new PocError("INVALID_EXTRACTION_CASE");
  return [fixture];
}

export function parseExtractionArguments(args: readonly string[]): ExtractionOptions {
  const options: ExtractionOptions = { diagnostic: false };
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--diagnostic" && !options.diagnostic) options.diagnostic = true;
    else if (args[index] === "--case" && options.caseId === undefined && args[index + 1]) options.caseId = args[++index];
    else throw new PocError("INVALID_EXTRACTION_ARGUMENTS");
  }
  selectedFixtures(options.caseId); // Reject typos before config/model preflight or inference.
  return options;
}

function fieldValue(value: IntakeExtraction, field: string) {
  const [group, key] = field.split(".");
  return key ? (value[group as "customer" | "machine"] as Record<string, unknown>)[key]
    : value[group as keyof IntakeExtraction];
}

// Only checked-in fixtures can reach the verbose path: no text/file/media inputs.
// Comparison always uses original values. Redaction/truncation affects display only.
export async function runFixtureExtractions(
  client: Pick<GroqPocClient, "extract">,
  options: ExtractionOptions,
  report: (value: object) => void,
  secrets: readonly string[] = [],
) {
  const fixtures = selectedFixtures(options.caseId);
  let mismatches = 0;
  let calls = 0;
  for (const item of fixtures) {
    const start = performance.now();
    calls++;
    try {
      const result = await client.extract(item.text, options.diagnostic);
      const fields = differingFields(result.value, item.expected);
      if (fields.length) mismatches++;
      report({
        case: item.id, elapsedMs: result.elapsedMs, usage: result.usage, differingFields: fields,
        ...(options.diagnostic ? { diagnostic: {
          fixtureOnly: true,
          differences: fields.map((field) => ({
            field,
            expected: diagnosticValue(fieldValue(item.expected, field), secrets),
            actual: diagnosticValue(fieldValue(result.value, field), secrets),
          })),
        } } : {}),
      });
    } catch (error) {
      report({
        case: item.id, elapsedMs: Math.round(performance.now() - start),
        ...(error instanceof PocError ? {
          error: error.code, provider: error.provider, status: error.status, retryAfterSeconds: error.retryAfterSeconds,
          ...(options.diagnostic && error.diagnostic ? { diagnostic: { fixtureOnly: true, providerError: error.diagnostic } } : {}),
        } : { error: "LOCAL_CONFIGURATION_OR_INPUT_ERROR" }),
      });
      report({ extractionCalls: calls, casesWithDifferences: mismatches, stoppedOnError: true });
      return { failed: true }; // No retry and no inference for remaining fixtures.
    }
  }
  report({ extractionCalls: calls, casesWithDifferences: mismatches, stoppedOnError: false });
  return { failed: mismatches > 0 };
}
