import { PocError } from "../src/modules/intake-assistant/infrastructure/poc-providers.ts";
import { diagnosticValue } from "./poc-diagnostic-values.ts";

type AudioOptions = { diagnostic: boolean; fictitiousAudioConfirmed: boolean };
type Edit = { operation: "substitution" | "deletion" | "insertion"; expectedWord: number | null; actualWord: number | null };
const MAX_DIAGNOSTIC_CHARACTERS = 16_000;
const MAX_DIAGNOSTIC_WORDS = 1_000;

function assertConfirmation(options: AudioOptions) {
  if (options.diagnostic && !options.fictitiousAudioConfirmed) throw new PocError("FICTITIOUS_AUDIO_CONFIRMATION_REQUIRED");
  if (!options.diagnostic && options.fictitiousAudioConfirmed) throw new PocError("INVALID_AUDIO_ARGUMENTS");
}

export function parseAudioArguments(args: readonly string[]): AudioOptions {
  const options = { diagnostic: false, fictitiousAudioConfirmed: false };
  for (const arg of args) {
    if (arg === "--diagnostic" && !options.diagnostic) options.diagnostic = true;
    else if (arg === "--confirm-fictitious-audio" && !options.fictitiousAudioConfirmed) options.fictitiousAudioConfirmed = true;
    else throw new PocError("INVALID_AUDIO_ARGUMENTS");
  }
  assertConfirmation(options);
  return options;
}

// Preserve the existing acceptance criterion exactly, also used by whatsapp mode.
function normalize(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}

export function transcriptComparison(actual: string, expected: string) {
  return { matchesReference: normalize(actual) === normalize(expected) };
}

function words(value: string) { return normalize(value).split(" ").filter(Boolean); }

export function assertAudioDiagnosticReference(value: string) {
  if (value.length > MAX_DIAGNOSTIC_CHARACTERS || words(value).length > MAX_DIAGNOSTIC_WORDS) {
    throw new PocError("AUDIO_DIAGNOSTIC_TEXT_LIMIT");
  }
}

// Remove sentence punctuation at token boundaries only. Keep internal punctuation,
// accents, digits, signs, hyphens and slashes: identifiers are never canonicalized.
function withoutBoundaryPunctuation(value: string) {
  return value.replace(/^[¿¡«“"'([{]+|[.,;:!?»”"')\]}]+$/gu, "");
}

function contentWords(value: string) {
  return words(value).map(withoutBoundaryPunctuation).filter(Boolean);
}

// Auxiliary format comparison only; never replaces matchesReference.
export function contentTranscriptComparison(actual: string, expected: string) {
  return contentWords(actual).join(" ") === contentWords(expected).join(" ");
}

function alignment(reference: readonly string[], actual: readonly string[]) {
  const width = actual.length + 1;
  const distance = new Uint16Array((reference.length + 1) * width);
  for (let r = 0; r <= reference.length; r++) distance[r * width] = r;
  for (let a = 0; a <= actual.length; a++) distance[a] = a;
  for (let r = 1; r <= reference.length; r++) {
    for (let a = 1; a <= actual.length; a++) {
      distance[r * width + a] = Math.min(
        distance[(r - 1) * width + a - 1] + Number(reference[r - 1] !== actual[a - 1]),
        distance[(r - 1) * width + a] + 1,
        distance[r * width + a - 1] + 1,
      );
    }
  }
  const differences: Edit[] = [];
  let r = reference.length, a = actual.length;
  // Stable tie order: match, substitution, deletion, insertion. Indices are 1-based.
  while (r || a) {
    if (r && a && reference[r - 1] === actual[a - 1]) { r--; a--; }
    else if (r && a && distance[r * width + a] === distance[(r - 1) * width + a - 1] + 1) {
      differences.push({ operation: "substitution", expectedWord: r--, actualWord: a-- });
    } else if (r && distance[r * width + a] === distance[(r - 1) * width + a] + 1) {
      differences.push({ operation: "deletion", expectedWord: r--, actualWord: null });
    } else differences.push({ operation: "insertion", expectedWord: null, actualWord: a-- });
  }
  differences.reverse();
  const substitutions = differences.filter((edit) => edit.operation === "substitution").length;
  const deletions = differences.filter((edit) => edit.operation === "deletion").length;
  const insertions = differences.filter((edit) => edit.operation === "insertion").length;
  const errors = substitutions + deletions + insertions;
  return {
    referenceWords: reference.length, actualWords: actual.length,
    substitutions, deletions, insertions, errors,
    wer: reference.length ? errors / reference.length : null,
    differences,
  };
}

// Conservative hints, not an identity resolver or a Spanish number parser.
const numberWords = /^(?:cero|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veint\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|\p{L}+cientos|\p{L}+cientas|mil|millón|millones)$/u;
const identifierLabels = new Set(["teléfono", "telefono", "celular", "dni", "documento", "modelo", "serie", "serial"]);

function criticalReasons(edit: Edit, reference: readonly string[], actual: readonly string[]) {
  const values = [
    edit.expectedWord === null ? "" : reference[edit.expectedWord - 1],
    edit.actualWord === null ? "" : actual[edit.actualWord - 1],
  ];
  const reasons: string[] = [];
  if (values.some((value) => /\p{N}/u.test(value))) reasons.push("digits_or_alphanumeric_identifier");
  if (values.some((value) => numberWords.test(value))) reasons.push("spoken_number");
  const context = [
    ...(edit.expectedWord === null ? [] : reference.slice(Math.max(0, edit.expectedWord - 4), edit.expectedWord)),
    ...(edit.actualWord === null ? [] : actual.slice(Math.max(0, edit.actualWord - 4), edit.actualWord)),
  ];
  if (context.some((value) => identifierLabels.has(withoutBoundaryPunctuation(value)))) reasons.push("identifier_context");
  return reasons;
}

export function audioComparisonReport(
  actual: string, expected: string, options: AudioOptions, secrets: readonly string[] = [],
) {
  assertConfirmation(options);
  const comparison = transcriptComparison(actual, expected);
  if (!options.diagnostic) return comparison;
  assertAudioDiagnosticReference(expected);
  assertAudioDiagnosticReference(actual);
  const referenceWords = words(expected), actualWords = words(actual);
  const strictWer = alignment(referenceWords, actualWords);
  const referenceContent = contentWords(expected);
  const actualContent = contentWords(actual);
  const contentWer = alignment(referenceContent, actualContent);
  const criticalDifferences = contentWer.differences.map((edit) => ({
    ...edit, reasons: criticalReasons(edit, referenceContent, actualContent),
  })).filter((edit) => edit.reasons.length > 0);
  const displayExpected = diagnosticValue(expected, secrets, MAX_DIAGNOSTIC_CHARACTERS);
  const displayActual = diagnosticValue(actual, secrets, MAX_DIAGNOSTIC_CHARACTERS);
  const displayEdit = (edit: Edit, reference: readonly string[], hypothesis: readonly string[]) => ({
    ...edit,
    // If full-text redaction occurred, hide ALL fragments from that side. This
    // prevents splitting an authorization pattern from exposing its secret.
    expected: edit.expectedWord === null ? null : displayExpected === expected ? reference[edit.expectedWord - 1] : "[REDACTED]",
    actual: edit.actualWord === null ? null : displayActual === actual ? hypothesis[edit.actualWord - 1] : "[REDACTED]",
  });
  return {
    ...comparison,
    diagnostic: {
      fictitiousAudioConfirmed: true,
      expected: displayExpected,
      actual: displayActual,
      strictWer: { ...strictWer, differences: strictWer.differences.map((edit) => displayEdit(edit, referenceWords, actualWords)) },
      contentWer: { ...contentWer, differences: contentWer.differences.map((edit) => displayEdit(edit, referenceContent, actualContent)) },
      classification: comparison.matchesReference ? "matches_reference"
        : contentWer.errors === 0 ? "boundary_punctuation_only" : "content_differences",
      criticalDifferences: criticalDifferences.map((edit) => ({ ...displayEdit(edit, referenceContent, actualContent), reasons: edit.reasons })),
      requiresManualReview: !comparison.matchesReference,
    },
  };
}
