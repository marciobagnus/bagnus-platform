import type { IntakeExtraction } from "../src/modules/intake-assistant/application/intake-extraction.ts";
import { type GroqPocClient, PocError } from "../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { extractionCases, differingFields } from "./fixtures/whatsapp-intake.ts";
import { diagnosticValue } from "./poc-diagnostic-values.ts";
import { contentTranscriptComparison } from "./poc-audio.ts";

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

function extractionDifferences(actual: IntakeExtraction, expected: IntakeExtraction, fields: readonly string[], secrets: readonly string[]) {
  return fields.map((field) => ({
    field, expected: diagnosticValue(fieldValue(expected, field), secrets),
    actual: diagnosticValue(fieldValue(actual, field), secrets),
  }));
}

function displayExtraction(value: IntakeExtraction, secrets: readonly string[]) {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    key === "customer" || key === "machine"
      ? Object.fromEntries(Object.entries(value[key]).map(([field, text]) => [field, diagnosticValue(text, secrets)]))
      : diagnosticValue(item, secrets),
  ]));
}

// This is diagnostic digit preservation, not domain phone normalization. Never
// discard a country/mobile prefix, a leading zero, letters or an extension.
function phoneDigits(value: string | null) {
  return value !== null && /^[+\d\s().-]+$/.test(value) && /\d/.test(value) ? value.replace(/\D/g, "") : null;
}

// Caller must require diagnostic + fictitious-audio consent before exposing media
// results. Schema validation and strict comparison always precede presentation.
export function extractionDiagnosticReport(actual: IntakeExtraction, expected: IntakeExtraction, secrets: readonly string[] = []) {
  const fields = differingFields(actual, expected);
  const expectedDigits = phoneDigits(expected.customer.phone), actualDigits = phoneDigits(actual.customer.phone);
  const digitsMatch = expectedDigits !== null && actualDigits !== null ? expectedDigits === actualDigits : null;
  const displayDigits = (phone: string | null, digits: string | null) =>
    diagnosticValue(phone, secrets) === phone ? diagnosticValue(digits, secrets) : "[REDACTED]";
  return {
    differingFields: fields,
    diagnostic: {
      expected: displayExtraction(expected, secrets), actual: displayExtraction(actual, secrets),
      differences: extractionDifferences(actual, expected, fields, secrets).map((difference) => {
        const expectedValue = fieldValue(expected, difference.field), actualValue = fieldValue(actual, difference.field);
        const formatOnly = difference.field === "customer.phone" ? digitsMatch === true
          : typeof expectedValue === "string" && typeof actualValue === "string" && contentTranscriptComparison(actualValue, expectedValue);
        return { ...difference, classification: formatOnly ? "format_only" : "content_or_missing" };
      }),
      phoneComparison: {
        strictMatch: actual.customer.phone === expected.customer.phone,
        expectedDigits: displayDigits(expected.customer.phone, expectedDigits),
        actualDigits: displayDigits(actual.customer.phone, actualDigits), digitsMatch,
      },
      requiresManualReview: fields.length > 0,
    },
  };
}

export function pocErrorReport(error: unknown, diagnostic = false) {
  return error instanceof PocError ? {
    error: error.code, provider: error.provider, status: error.status, retryAfterSeconds: error.retryAfterSeconds,
    ...(diagnostic && error.diagnostic ? { diagnostic: { providerError: error.diagnostic } } : {}),
  } : { error: "LOCAL_CONFIGURATION_OR_INPUT_ERROR" };
}

// This runner only accepts checked-in fixtures; media evaluation uses the consented CLI path.
// Comparison uses original values. Redaction/truncation affects display only.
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
          differences: extractionDifferences(result.value, item.expected, fields, secrets),
        } } : {}),
      });
    } catch (error) {
      const failure = pocErrorReport(error, options.diagnostic);
      report({
        case: item.id, elapsedMs: Math.round(performance.now() - start),
        ...failure,
        ...("diagnostic" in failure && failure.diagnostic ? { diagnostic: { fixtureOnly: true, ...failure.diagnostic } } : {}),
      });
      report({ extractionCalls: calls, casesWithDifferences: mismatches, stoppedOnError: true });
      return { failed: true }; // No retry and no inference for remaining fixtures.
    }
  }
  report({ extractionCalls: calls, casesWithDifferences: mismatches, stoppedOnError: false });
  return { failed: mismatches > 0 };
}
