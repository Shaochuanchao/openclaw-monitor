import { normalizeErrorSignature } from "./error-signature.js";
import { looksLikeInternalStartupText, looksLikeValidationError } from "./text-signals.js";
import type { NormalizedHistoryMessage } from "./types.js";

function classifyRole(raw: unknown): NormalizedHistoryMessage["role"] {
  const role = raw && typeof raw === "object" ? (raw as { role?: unknown }).role : undefined;
  return role === "user" || role === "assistant" || role === "toolResult" ? role : "other";
}

function extractSegments(raw: unknown): Array<{ kind: string; text: string }> {
  const content = raw && typeof raw === "object" ? (raw as { content?: unknown }).content : undefined;
  if (typeof content === "string") {
    return [{ kind: "text", text: content }];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const segments: Array<{ kind: string; text: string }> = [];
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    const type = (block as { type?: unknown }).type;
    if (type === "text" && typeof (block as { text?: unknown }).text === "string") {
      segments.push({ kind: "text", text: String((block as { text: string }).text) });
      continue;
    }
    if (type === "thinking" && typeof (block as { thinking?: unknown }).thinking === "string") {
      segments.push({ kind: "thinking", text: String((block as { thinking: string }).thinking) });
      continue;
    }
    if (type === "toolCall") {
      const name = typeof (block as { name?: unknown }).name === "string"
        ? String((block as { name: string }).name)
        : "unknown";
      segments.push({ kind: "toolCall", text: `toolCall:${name}` });
    }
  }
  return segments;
}

function extractToolName(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  if (typeof (raw as { toolName?: unknown }).toolName === "string") {
    return String((raw as { toolName: string }).toolName).trim() || undefined;
  }
  const content = (raw as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return undefined;
  }
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    if ((block as { type?: unknown }).type === "toolCall" && typeof (block as { name?: unknown }).name === "string") {
      return String((block as { name: string }).name).trim() || undefined;
    }
  }
  return undefined;
}

function extractToolCallId(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  if (typeof (raw as { toolCallId?: unknown }).toolCallId === "string") {
    return String((raw as { toolCallId: string }).toolCallId).trim() || undefined;
  }
  return undefined;
}

function extractSummaryKind(text: string): NormalizedHistoryMessage["summaryKind"] {
  if (!text.includes("<summary")) {
    return undefined;
  }
  const match = text.match(/kind="([^"]+)"/);
  const value = (match?.[1] ?? "").trim();
  return value === "leaf" || value === "condensed" ? value : "unknown";
}

export function normalizeHistoryMessages(messages: unknown[]): NormalizedHistoryMessage[] {
  return (Array.isArray(messages) ? messages : []).map((raw, index) => {
    const role = classifyRole(raw);
    const segments = extractSegments(raw);
    const text =
      segments.length > 0
        ? segments.map((segment) => segment.text).filter(Boolean).join("\n\n")
        : raw && typeof raw === "object" && typeof (raw as { content?: unknown }).content === "string"
          ? String((raw as { content: string }).content)
          : "";
    const toolName = extractToolName(raw);
    const toolCallId = extractToolCallId(raw);
    const isToolError =
      role === "toolResult" &&
      (((raw as { isError?: unknown })?.isError === true) || looksLikeValidationError(text) || /error|failed|exception/i.test(text));
    const errorSignature = isToolError ? normalizeErrorSignature(text) : undefined;
    const tags = [
      ...(segments.some((segment) => segment.kind === "thinking") ? ["has_thinking"] : []),
      ...(segments.some((segment) => segment.kind === "toolCall") ? ["has_tool_call"] : []),
      ...(text.includes("<summary") ? ["has_summary"] : []),
      ...(isToolError ? ["tool_error"] : []),
      ...(looksLikeValidationError(text) ? ["validation_error"] : []),
      ...(looksLikeInternalStartupText(text) ? ["startup_protocol"] : []),
      ...(text.includes("Expand for details about") ? ["expand_for_details_tail"] : []),
    ];
    return {
      index,
      role,
      raw,
      text,
      textChars: text.length,
      hasThinkingBlock: segments.some((segment) => segment.kind === "thinking"),
      hasToolCallBlock: segments.some((segment) => segment.kind === "toolCall"),
      hasSummaryTag: text.includes("<summary"),
      toolName,
      toolCallId,
      isToolError,
      errorSignature,
      summaryKind: extractSummaryKind(text),
      tags,
    };
  });
}
