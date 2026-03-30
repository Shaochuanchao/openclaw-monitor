function normalizeWhitespace(text: string) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function looksLikeInternalStartupText(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("session startup") ||
    normalized.includes("/new or /reset") ||
    normalized.includes("i need to run my") ||
    normalized.includes("let me start by reading") ||
    normalized.includes("thinkingsignature")
  );
}

export function looksLikeValidationError(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("missing required") ||
    normalized.includes("required property") ||
    normalized.includes("is required") ||
    normalized.includes("invalid arguments") ||
    normalized.includes("validation failed")
  );
}

export function looksLikeRetrySelfTalk(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("i need to add") ||
    normalized.includes("forgot to") ||
    normalized.includes("let me retry") ||
    normalized.includes("retry") ||
    normalized.includes("我需要加") ||
    normalized.includes("我又忘了") ||
    normalized.includes("忘记加")
  );
}

export function looksLikeFailureHeavySummary(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized || !normalized.includes("<summary")) {
    return false;
  }
  return (
    normalized.includes("consecutive failed") ||
    normalized.includes("validation error") ||
    normalized.includes("empty arguments") ||
    normalized.includes("failed tool calls") ||
    normalized.includes("retry sequences")
  );
}

export function looksLikeInternalArtifactLeak(text: string): boolean {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("thinking signature") ||
    normalized.includes("thinkingsignature") ||
    normalized.includes("recursive thinking loop") ||
    normalized.includes("self-encouragement") ||
    normalized.includes("apology variations") ||
    normalized.includes("garbled thinking") ||
    normalized.includes("expand for details about")
  );
}
