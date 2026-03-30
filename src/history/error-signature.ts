function normalizeWhitespace(text: string) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function normalizeErrorSignature(text: string): string | undefined {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return undefined;
  }
  if (
    normalized.includes("missing required") ||
    normalized.includes("required property") ||
    normalized.includes("is required")
  ) {
    return "validation.missing_required_parameter";
  }
  if (
    normalized.includes("invalid arguments") ||
    normalized.includes("invalid params") ||
    normalized.includes("validation failed")
  ) {
    return "validation.invalid_arguments";
  }
  if (normalized.includes("schema") && normalized.includes("missing")) {
    return "validation.schema_missing_field";
  }
  if (normalized.includes("unexpected tool_use_id") || normalized.includes("tool_result")) {
    return "tool.pairing_error";
  }
  if (normalized.includes("rate limit")) {
    return "provider.rate_limit";
  }
  if (normalized.includes("timeout")) {
    return "runtime.timeout";
  }
  if (
    normalized.includes("error") ||
    normalized.includes("failed") ||
    normalized.includes("exception")
  ) {
    return "error.other";
  }
  return undefined;
}
