import { analyzeHistoryHygiene } from "./analyzer.js";
import { normalizeHistoryMessages } from "./normalize.js";
import { mergeHistoryOptimizationPatches } from "./patches.js";
import { rewriteSummaryText } from "./summary-cleanup.js";
import type {
  HistoryOptimizationPatch,
  HistoryOptimizationPreview,
} from "./types.js";

function previewText(value: unknown, maxChars = 220): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) {
    return "";
  }
  return text.length > maxChars ? `${text.slice(0, maxChars)}...` : text;
}

function serializeMessage(raw: unknown, fallbackText: string) {
  if (!raw || typeof raw !== "object") {
    return { role: "other", content: fallbackText };
  }
  const clone = { ...(raw as Record<string, unknown>) };
  clone.content = fallbackText;
  return clone;
}

function serializeReplacementMessage(message: unknown) {
  return message;
}

export function buildHistoryOptimizationPreview(params: {
  runId: string;
  historyMessages: unknown[];
}): HistoryOptimizationPreview {
  const normalized = normalizeHistoryMessages(params.historyMessages);
  const report = analyzeHistoryHygiene(params);
  const patches: HistoryOptimizationPatch[] = [];
  for (const finding of report.findings) {
    if (finding.ruleId === "thinking_leakage") {
      for (const index of finding.messageIndexes) {
        patches.push({
          type: "drop_message",
          index,
          ruleId: finding.ruleId,
          reason: finding.summary,
        });
      }
      continue;
    }
    if (finding.ruleId === "duplicate_validation_error") {
      for (const index of finding.messageIndexes.slice(1)) {
        patches.push({
          type: "replace_message_text",
          index,
          ruleId: finding.ruleId,
          reason: finding.summary,
          newText: "[Repeated validation error]",
        });
      }
      continue;
    }
    if (finding.ruleId === "repeated_failed_tool_loop") {
      const toolNameSignal = finding.matchedSignals.find((signal) => signal.startsWith("tool:"));
      const errorCountSignal = finding.matchedSignals.find((signal) => signal.startsWith("errors:"));
      const toolName = toolNameSignal ? toolNameSignal.slice("tool:".length) : "tool";
      const errorCount = errorCountSignal ? errorCountSignal.slice("errors:".length) : "many";
      const [startIndex, endIndex] = finding.messageIndexes.length > 0
        ? [finding.messageIndexes[0], finding.messageIndexes[finding.messageIndexes.length - 1]]
        : [0, 0];
      patches.push({
        type: "collapse_span",
        start: startIndex,
        end: endIndex,
        ruleId: finding.ruleId,
        reason: finding.summary,
        replacementMessage: {
          role: "assistant",
          content: `Repeated failed tool retry loop for ${toolName} (${errorCount} failures collapsed).`,
        },
      });
      continue;
    }
    if (finding.ruleId === "toxic_summary") {
      const index = finding.messageIndexes[0];
      const original = normalized.find((message) => message.index === index);
      if (!original) {
        continue;
      }
      patches.push({
        type: "replace_message_text",
        index,
        ruleId: finding.ruleId,
        reason: finding.summary,
        newText: rewriteSummaryText(original.text),
      });
    }
  }
  const merged = mergeHistoryOptimizationPatches(patches);
  const patchByIndex = new Map<number, HistoryOptimizationPatch>();
  const dropped = new Set<number>();
  const collapsedSpans = merged.filter((patch) => patch.type === "collapse_span");
  for (const patch of merged) {
    if (patch.type === "drop_message" || patch.type === "replace_message_text") {
      patchByIndex.set(patch.index, patch);
    }
    if (patch.type === "drop_message") {
      dropped.add(patch.index);
    }
  }
  const previewMessages: unknown[] = [];
  const changedSegments: HistoryOptimizationPreview["changedSegments"] = [];
  let index = 0;
  while (index < normalized.length) {
    const spanPatch = collapsedSpans.find((patch) => patch.start === index);
    if (spanPatch) {
      const spanMessages = normalized.filter(
        (message) => message.index >= spanPatch.start && message.index <= spanPatch.end,
      );
      previewMessages.push(serializeReplacementMessage(spanPatch.replacementMessage));
      changedSegments.push({
        ruleId: spanPatch.ruleId,
        startIndex: spanPatch.start,
        endIndex: spanPatch.end,
        beforePreview: previewText(spanMessages.map((message) => message.text).join(" | ")),
        afterPreview: previewText(
          JSON.stringify((spanPatch.replacementMessage as { content?: unknown }).content ?? spanPatch.replacementMessage),
        ),
        charsDelta: Math.max(
          0,
          spanMessages.reduce((sum, message) => sum + message.textChars, 0) -
            previewText(
              JSON.stringify((spanPatch.replacementMessage as { content?: unknown }).content ?? spanPatch.replacementMessage),
              10_000,
            ).length,
        ),
      });
      index = spanPatch.end + 1;
      continue;
    }
    const message = normalized[index];
    const patch = patchByIndex.get(message.index);
    if (!patch) {
      previewMessages.push(message.raw);
      index += 1;
      continue;
    }
    if (patch.type === "drop_message") {
      changedSegments.push({
        ruleId: patch.ruleId,
        startIndex: message.index,
        endIndex: message.index,
        beforePreview: previewText(message.text),
        afterPreview: "[removed]",
        charsDelta: message.textChars,
      });
      index += 1;
      continue;
    }
    const nextRaw = serializeMessage(message.raw, patch.newText);
    previewMessages.push(nextRaw);
    changedSegments.push({
      ruleId: patch.ruleId,
      startIndex: message.index,
      endIndex: message.index,
      beforePreview: previewText(message.text),
      afterPreview: previewText(patch.newText),
      charsDelta: Math.max(0, message.textChars - patch.newText.length),
    });
    index += 1;
  }
  const originalChars = report.originalChars;
  const optimizedChars = normalizeHistoryMessages(previewMessages).reduce(
    (sum, message) => sum + message.textChars,
    0,
  );
  return {
    runId: params.runId,
    originalChars,
    optimizedChars,
    savingsChars: Math.max(0, originalChars - optimizedChars),
    originalMessageCount: normalized.length,
    optimizedMessageCount: previewMessages.length,
    appliedRules: [...new Set(merged.map((patch) => patch.ruleId))],
    previewMessages,
    changedSegments,
  };
}
