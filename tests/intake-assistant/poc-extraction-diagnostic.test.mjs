import assert from "node:assert/strict";
import { test } from "node:test";
import { extractionCases } from "../../scripts/fixtures/whatsapp-intake.ts";
import { extractionDiagnosticReport } from "../../scripts/poc-extraction.ts";

const expected = extractionCases.find((item) => item.id === "complete").expected;

test("diagnóstico conserva diferencias estrictas y separa Ana/A de formato de teléfono/puntuación", () => {
  const actual = structuredClone(expected);
  actual.customer.name = "A";
  actual.customer.phone = "0351-15-0000000";
  actual.reportedIssue = "No arrastra la tela.";
  const before = structuredClone(actual);
  const report = extractionDiagnosticReport(actual, expected);
  assert.deepEqual(report.differingFields, ["customer.name", "customer.phone", "reportedIssue"]);
  assert.deepEqual(report.diagnostic.differences.map(({ field, classification }) => ({ field, classification })), [
    { field: "customer.name", classification: "content_or_missing" },
    { field: "customer.phone", classification: "format_only" },
    { field: "reportedIssue", classification: "format_only" },
  ]);
  assert.deepEqual(report.diagnostic.expected, expected);
  assert.deepEqual(report.diagnostic.actual, actual);
  assert.deepEqual(report.diagnostic.phoneComparison, { strictMatch: false, expectedDigits: "0351150000000", actualDigits: "0351150000000", digitsMatch: true });
  assert.equal(report.diagnostic.requiresManualReview, true);
  assert.deepEqual(actual, before);
  assert.equal(expected.customer.name, "Ana");
  assert.equal(expected.customer.phone, "0351 15 0000000");
});

test("dígitos auxiliares conservan ceros y prefijos y nunca ignoran letras, extensiones o ausencia", () => {
  for (const phone of ["351150000000", "5493510000000", "0351 15 0000001", "0351 15 0000000 int 2", "0351-15-0000000x", "", null]) {
    const actual = structuredClone(expected);
    actual.customer.phone = phone;
    const report = extractionDiagnosticReport(actual, expected);
    assert.equal(report.diagnostic.differences[0].classification, "content_or_missing");
    assert.notEqual(report.diagnostic.phoneComparison.digitsMatch, true);
    assert.equal(report.diagnostic.requiresManualReview, true);
  }
  const missing = structuredClone(expected);
  missing.customer.phone = null;
  const identical = extractionDiagnosticReport(missing, missing);
  assert.equal(identical.diagnostic.phoneComparison.strictMatch, true);
  assert.equal(identical.diagnostic.phoneComparison.digitsMatch, null);
});

test("sin cambios estrictos no hay diferencias; solo NFC, espacios, mayúsculas y puntuación exterior son formato", () => {
  const exact = extractionDiagnosticReport(expected, expected);
  assert.deepEqual(exact.differingFields, []);
  assert.equal(exact.diagnostic.requiresManualReview, false);
  for (const [value, classification] of [["  ANA  ", "format_only"], ["¿Ana?", "format_only"], ["Aná", "content_or_missing"], [null, "content_or_missing"]]) {
    const actual = structuredClone(expected);
    actual.customer.name = value;
    assert.equal(extractionDiagnosticReport(actual, expected).diagnostic.differences[0].classification, classification);
  }
});

test("se redactan todos los campos y diferencias; los dígitos derivados tampoco revelan secretos", () => {
  const secret = "fake-meta-token-for-diagnostic-only";
  const numericSecret = "0351150000000";
  const actual = structuredClone(expected);
  actual.customer.name = secret;
  actual.customer.address = "https://example.invalid/private Bearer fake-auth";
  actual.customer.phone = numericSecret;
  actual.machine.serialNumber = secret;
  const report = extractionDiagnosticReport(actual, expected, [secret, numericSecret]);
  const output = JSON.stringify(report);
  for (const value of [secret, numericSecret, "https://example.invalid/private", "fake-auth"]) assert.ok(!output.includes(value));
  assert.equal(report.diagnostic.phoneComparison.actualDigits, "[REDACTED]");
  assert.equal(report.diagnostic.phoneComparison.expectedDigits, "[REDACTED]");
  assert.deepEqual(report.differingFields, ["customer.name", "customer.phone", "customer.address", "machine.serialNumber"]);
});
