// Presentation only: callers must compare original values before redaction.
export function diagnosticValue(value: unknown, secrets: readonly string[], maxLength = 512): unknown {
  if (value === null || typeof value === "number") return value;
  if (Array.isArray(value)) {
    const items = value.slice(0, 16).map((item) => diagnosticValue(item, secrets, maxLength));
    return value.length > 16 ? [...items, "[TRUNCATED]"] : items;
  }
  if (typeof value !== "string") return "[OMITTED]";
  let text = value;
  for (const secret of secrets) if (secret) text = text.replaceAll(secret, "[REDACTED]");
  text = text.replace(/\b(?:Bearer|Basic)\s+\S+/gi, "[REDACTED_AUTH]")
    .replace(/(?:https?:\/\/|postgres(?:ql)?:\/\/)\S+/gi, "[REDACTED_URL]")
    .replace(/\b(?:gsk_|sk-)[A-Za-z0-9_-]+/g, "[REDACTED_KEY]");
  return text.length > maxLength ? `${text.slice(0, maxLength)}[TRUNCATED]` : text;
}
