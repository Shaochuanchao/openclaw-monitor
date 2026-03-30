import { normalizeErrorSignature } from "./error-signature.js";
import {
  looksLikeFailureHeavySummary,
  looksLikeInternalArtifactLeak,
  looksLikeInternalStartupText,
  looksLikeValidationError,
} from "./text-signals.js";
import { rewriteSummaryText } from "./summary-cleanup.js";

type MessageLike = Record<string, unknown>;
type ContentBlock = Record<string, unknown>;
type WriteResult = { block?: boolean; message?: MessageLike } | undefined;

function asMessage(value: unknown): MessageLike | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as MessageLike)
    : null;
}

function asContentBlock(value: unknown): ContentBlock | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as ContentBlock)
    : null;
}

function extractText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (!Array.isArray(value)) {
    return "";
  }
  return value
    .map((entry) => {
      if (typeof entry === "string") {
        return entry;
      }
      const block = asContentBlock(entry);
      if (!block) {
        return "";
      }
      return typeof block.text === "string" ? block.text : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function hasToolCallBlock(content: unknown): boolean {
  if (!Array.isArray(content)) {
    return false;
  }
  return content.some((entry) => {
    const block = asContentBlock(entry);
    const type = typeof block?.type === "string" ? block.type : "";
    return type === "toolCall" || type === "toolUse";
  });
}

function replaceMessageText(message: MessageLike, text: string): MessageLike {
  if (typeof message.content === "string") {
    return { ...message, content: text };
  }
  return {
    ...message,
    content: [{ type: "text", text }],
  };
}

function stripThinkingBlocks(message: MessageLike): { message: MessageLike; changed: boolean } {
  if (!Array.isArray(message.content)) {
    return { message, changed: false };
  }
  let changed = false;
  const nextContent = message.content.filter((entry) => {
    const block = asContentBlock(entry);
    const type = typeof block?.type === "string" ? block.type : "";
    if (type === "thinking") {
      changed = true;
      return false;
    }
    return true;
  });
  return changed ? { message: { ...message, content: nextContent }, changed: true } : { message, changed: false };
}

function removeDetailsField(message: MessageLike): { message: MessageLike; changed: boolean } {
  if (!Object.hasOwn(message, "details")) {
    return { message, changed: false };
  }
  const { details: _details, ...rest } = message;
  return { message: rest, changed: true };
}

function buildValidationFailureText(toolName: string | undefined, count: number) {
  const label = toolName?.trim() || "tool";
  if (count <= 1) {
    return `${label} validation failed. Persisted a compact error summary to reduce transcript noise.`;
  }
  return `Repeated ${label} validation failure (${count} similar errors persisted compactly).`;
}

function hasMeaningfulText(message: MessageLike): boolean {
  return extractText(message.content).trim().length > 0;
}

export function createFutureTranscriptWriteOptimizer(params: { isEnabled: () => boolean }) {
  const validationRepeatCounts = new Map<string, number>();

  function noteValidationRepeat(sessionKey: string | undefined, toolName: string | undefined, signature: string) {
    const key = `${sessionKey ?? "global"}::${toolName ?? "tool"}::${signature}`;
    const count = (validationRepeatCounts.get(key) ?? 0) + 1;
    validationRepeatCounts.set(key, count);
    return count;
  }

  return {
    clearSession(sessionKey?: string) {
      if (!sessionKey) {
        return;
      }
      const prefix = `${sessionKey}::`;
      for (const key of validationRepeatCounts.keys()) {
        if (key.startsWith(prefix)) {
          validationRepeatCounts.delete(key);
        }
      }
    },

    optimizeToolResultPersist(event: {
      toolName?: string;
      toolCallId?: string;
      message: unknown;
      isSynthetic?: boolean;
    }, ctx: { sessionKey?: string }): WriteResult {
      if (!params.isEnabled()) {
        return undefined;
      }
      const message = asMessage(event.message);
      if (!message || message.role !== "toolResult") {
        return undefined;
      }
      const text = extractText(message.content);
      const signature = normalizeErrorSignature(text);
      const validationLike =
        Boolean(signature?.startsWith("validation.")) || looksLikeValidationError(text);
      const compactBase = removeDetailsField(message);
      let nextMessage = compactBase.message;
      let changed = compactBase.changed;
      if (validationLike) {
        const repeatCount = noteValidationRepeat(ctx.sessionKey, event.toolName, signature ?? "validation.unknown");
        nextMessage = replaceMessageText(
          nextMessage,
          buildValidationFailureText(event.toolName, repeatCount),
        );
        changed = true;
      }
      return changed ? { message: nextMessage } : undefined;
    },

    optimizeBeforeMessageWrite(event: {
      message: unknown;
      sessionKey?: string;
      agentId?: string;
    }): WriteResult {
      if (!params.isEnabled()) {
        return undefined;
      }
      const message = asMessage(event.message);
      if (!message) {
        return undefined;
      }

      if (message.role === "assistant") {
        const stripped = stripThinkingBlocks(message);
        const nextMessage = stripped.message;
        const text = extractText(nextMessage.content);
        if (!hasToolCallBlock(nextMessage.content) && looksLikeInternalStartupText(text)) {
          return { block: true };
        }
        if (stripped.changed && !hasToolCallBlock(nextMessage.content) && !hasMeaningfulText(nextMessage)) {
          return { block: true };
        }
        return stripped.changed ? { message: nextMessage } : undefined;
      }

      if (message.role === "user") {
        const text = extractText(message.content);
        if (
          text.includes("<summary") &&
          (looksLikeFailureHeavySummary(text) || looksLikeInternalArtifactLeak(text))
        ) {
          const rewritten = rewriteSummaryText(text);
          if (rewritten && rewritten !== text) {
            return { message: replaceMessageText(message, rewritten) };
          }
        }
      }

      return undefined;
    },
  };
}
