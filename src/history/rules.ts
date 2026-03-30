import {
  looksLikeFailureHeavySummary,
  looksLikeInternalArtifactLeak,
  looksLikeInternalStartupText,
  looksLikeRetrySelfTalk,
} from "./text-signals.js";
import type {
  HistoryHygieneFinding,
  HistoryHygieneReport,
  NormalizedHistoryMessage,
} from "./types.js";

function buildPreview(text: string, maxChars = 220): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}...` : trimmed;
}

export function findThinkingLeakage(messages: NormalizedHistoryMessage[]): HistoryHygieneFinding[] {
  return messages
    .filter(
      (message) =>
        message.role === "assistant" &&
        (message.hasThinkingBlock || looksLikeInternalStartupText(message.text)),
    )
    .map((message) => ({
      id: `thinking_leakage:${message.index}`,
      ruleId: "thinking_leakage",
      severity: "warning",
      title: "Assistant thinking leaked into history",
      summary: "Internal reasoning or startup text should not stay in replayed history.",
      messageIndexes: [message.index],
      estimatedCharsImpact: message.textChars,
      recommendedAction: "drop",
      matchedSignals: [
        ...(message.hasThinkingBlock ? ["has_thinking_block"] : []),
        ...(looksLikeInternalStartupText(message.text) ? ["startup_protocol_text"] : []),
      ],
      evidencePreview: buildPreview(message.text),
      optimizedPreview: "Remove internal thinking content from replay history.",
    }));
}

export function findDuplicateValidationErrors(messages: NormalizedHistoryMessage[]): HistoryHygieneFinding[] {
  const grouped = new Map<string, NormalizedHistoryMessage[]>();
  for (const message of messages) {
    if (message.role !== "toolResult" || !message.errorSignature?.startsWith("validation.")) {
      continue;
    }
    const key = `${message.errorSignature}::${message.toolName ?? "unknown"}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(message);
    grouped.set(key, bucket);
  }
  const findings: HistoryHygieneFinding[] = [];
  for (const [key, bucket] of grouped.entries()) {
    if (bucket.length < 2) {
      continue;
    }
    const estimatedCharsImpact = bucket.slice(1).reduce((sum, message) => sum + message.textChars, 0);
    findings.push({
      id: `duplicate_validation_error:${key}`,
      ruleId: "duplicate_validation_error",
      severity: bucket.length >= 5 ? "critical" : "warning",
      title: "Repeated validation errors are inflating history",
      summary:
        `${bucket.length} similar validation errors were replayed for ` +
        `${bucket[0]?.toolName ?? "a tool"}.`,
      messageIndexes: bucket.map((message) => message.index),
      estimatedCharsImpact,
      recommendedAction: "dedupe",
      matchedSignals: [
        `error_signature:${bucket[0]?.errorSignature ?? "validation.unknown"}`,
        `tool:${bucket[0]?.toolName ?? "unknown"}`,
        `count:${bucket.length}`,
      ],
      evidencePreview: buildPreview(bucket[0]?.text ?? ""),
      optimizedPreview: `Keep the first validation error and collapse ${bucket.length - 1} repeats.`,
    });
  }
  return findings;
}

export function findRepeatedFailedToolLoops(messages: NormalizedHistoryMessage[]): HistoryHygieneFinding[] {
  const findings: HistoryHygieneFinding[] = [];
  let index = 0;
  while (index < messages.length) {
    const start = messages[index];
    if (start.role !== "toolResult" || !start.isToolError) {
      index += 1;
      continue;
    }
    const toolName = start.toolName ?? "unknown";
    const errorSignature = start.errorSignature ?? "error.other";
    let end = index;
    let errorCount = 1;
    let chars = start.textChars;
    let assistantRetryCount = 0;
    for (let cursor = index + 1; cursor < messages.length; cursor += 1) {
      const current = messages[cursor];
      if (
        current.role === "assistant" &&
        looksLikeRetrySelfTalk(current.text)
      ) {
        end = cursor;
        chars += current.textChars;
        assistantRetryCount += 1;
        continue;
      }
      if (
        current.role === "toolResult" &&
        current.isToolError &&
        (current.toolName ?? "unknown") === toolName &&
        (current.errorSignature ?? "error.other") === errorSignature
      ) {
        end = cursor;
        chars += current.textChars;
        errorCount += 1;
        continue;
      }
      break;
    }
    if (errorCount >= 3 && assistantRetryCount >= 1) {
      const span = messages.slice(index, end + 1);
      findings.push({
        id: `repeated_failed_tool_loop:${toolName}:${index}:${end}`,
        ruleId: "repeated_failed_tool_loop",
        severity: errorCount >= 5 ? "critical" : "warning",
        title: "Repeated failed tool retry loop detected",
        summary:
          `${toolName} repeated the same failing path ${errorCount} times ` +
          `with retry/self-talk messages mixed into history.`,
        messageIndexes: span.map((message) => message.index),
        estimatedCharsImpact: Math.max(
          0,
          chars - `Repeated failed tool retry loop for ${toolName}.`.length,
        ),
        recommendedAction: "compact",
        matchedSignals: [
          `tool:${toolName}`,
          `error_signature:${errorSignature}`,
          `errors:${errorCount}`,
          `assistant_retry_messages:${assistantRetryCount}`,
        ],
        evidencePreview: buildPreview(span.map((message) => message.text).join(" | ")),
        optimizedPreview: `Repeated failed tool retry loop for ${toolName} (${errorCount} failures collapsed).`,
      });
      index = end + 1;
      continue;
    }
    index += 1;
  }
  return findings;
}

export function findToxicSummaries(messages: NormalizedHistoryMessage[]): HistoryHygieneFinding[] {
  return messages
    .filter((message) => message.role === "user" && message.hasSummaryTag)
    .flatMap((message) => {
      let score = 0;
      const matchedSignals: string[] = [];
      if (looksLikeFailureHeavySummary(message.text)) {
        score += 1;
        matchedSignals.push("failure_heavy_summary");
      }
      if (looksLikeInternalArtifactLeak(message.text)) {
        score += 2;
        matchedSignals.push("internal_artifact_leak");
      }
      if (message.text.includes("Expand for details about")) {
        score += 1;
        matchedSignals.push("expand_for_details_tail");
      }
      if (score < 3) {
        return [];
      }
      return [{
        id: `toxic_summary:${message.index}`,
        ruleId: "toxic_summary",
        severity: score >= 4 ? "critical" : "warning",
        title: "Summary is carrying failure-heavy or internal debug noise",
        summary:
          "This summary appears to amplify repeated failures or internal artifacts " +
          "instead of preserving only task-relevant state.",
        messageIndexes: [message.index],
        estimatedCharsImpact: Math.max(0, message.textChars - Math.floor(message.textChars * 0.35)),
        recommendedAction: "rewrite_summary",
        matchedSignals,
        evidencePreview: buildPreview(message.text),
        optimizedPreview: "Rewrite the summary to keep task state while removing failure-heavy debug detail.",
      }];
    });
}

export function buildHistoryRiskLevel(findings: HistoryHygieneFinding[]): HistoryHygieneReport["riskLevel"] {
  if (findings.some((finding) => finding.severity === "critical")) {
    return "high";
  }
  if (findings.length > 0) {
    return "medium";
  }
  return "low";
}
