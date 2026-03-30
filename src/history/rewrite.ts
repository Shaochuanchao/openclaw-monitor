import fs from "node:fs/promises";
import { analyzeHistoryHygiene } from "./analyzer.js";
import { normalizeHistoryMessages } from "./normalize.js";
import { mergeHistoryOptimizationPatches } from "./patches.js";
import { rewriteSummaryText } from "./summary-cleanup.js";
import type { HistoryOptimizationPatch } from "./types.js";

type TranscriptRecord = Record<string, unknown> & {
  type?: unknown;
  message?: unknown;
};

export type SessionHistoryRewritePlan = {
  sessionKey: string;
  sessionFile: string;
  originalMessageCount: number;
  rewrittenMessageCount: number;
  changedMessageCount: number;
  appliedRules: string[];
  changedIndexes: number[];
  entries: TranscriptRecord[];
  rewrittenEntries: TranscriptRecord[];
};

export type SessionHistoryRewriteResult = {
  changed: boolean;
  sessionKey: string;
  sessionFile: string;
  backupPath?: string;
  originalMessageCount: number;
  rewrittenMessageCount: number;
  changedMessageCount: number;
  appliedRules: string[];
  changedIndexes: number[];
};

async function readTranscriptEntries(sessionFile: string): Promise<TranscriptRecord[]> {
  const raw = await fs.readFile(sessionFile, "utf8");
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as TranscriptRecord);
}

function toTextContent(text: string, originalContent: unknown) {
  if (Array.isArray(originalContent)) {
    return [{ type: "text", text }];
  }
  return text;
}

function replaceMessageText(rawMessage: unknown, newText: string): unknown {
  if (!rawMessage || typeof rawMessage !== "object") {
    return { role: "assistant", content: newText };
  }
  const next = { ...(rawMessage as Record<string, unknown>) };
  next.content = toTextContent(newText, (rawMessage as Record<string, unknown>).content);
  return next;
}

function replaceMessageObject(rawMessage: unknown, replacementMessage: unknown): unknown {
  if (!rawMessage || typeof rawMessage !== "object") {
    return replacementMessage;
  }
  if (!replacementMessage || typeof replacementMessage !== "object") {
    return rawMessage;
  }
  return {
    ...(rawMessage as Record<string, unknown>),
    ...(replacementMessage as Record<string, unknown>),
  };
}

function makePlaceholderMessage(rawMessage: unknown, label: string): unknown {
  if (!rawMessage || typeof rawMessage !== "object") {
    return { role: "assistant", content: label };
  }
  const base = { ...(rawMessage as Record<string, unknown>) };
  base.content = toTextContent(label, base.content);
  return base;
}

function buildOptimizationPatches(historyMessages: unknown[]): HistoryOptimizationPatch[] {
  const normalized = normalizeHistoryMessages(historyMessages);
  const report = analyzeHistoryHygiene({
    runId: "rewrite",
    historyMessages,
  });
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
      const [startIndex, endIndex] =
        finding.messageIndexes.length > 0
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
  return mergeHistoryOptimizationPatches(patches);
}

export async function buildSessionHistoryRewritePlan(params: {
  sessionKey: string;
  sessionFile: string;
}): Promise<SessionHistoryRewritePlan> {
  const entries = await readTranscriptEntries(params.sessionFile);
  const messageEntries = entries.filter((entry) => entry.type === "message");
  const historyMessages = messageEntries
    .map((entry) => entry.message)
    .filter((message) => message !== undefined);
  const patches = buildOptimizationPatches(historyMessages);
  const patchByIndex = new Map<number, HistoryOptimizationPatch>();
  const collapsed = new Map<number, Extract<HistoryOptimizationPatch, { type: "collapse_span" }>>();
  for (const patch of patches) {
    if (patch.type === "collapse_span") {
      collapsed.set(patch.start, patch);
      continue;
    }
    patchByIndex.set(patch.index, patch);
  }

  const rewrittenMessages: unknown[] = [];
  const changedIndexes: number[] = [];
  let index = 0;
  while (index < historyMessages.length) {
    const original = historyMessages[index];
    const spanPatch = collapsed.get(index);
    if (spanPatch) {
      rewrittenMessages.push(replaceMessageObject(original, spanPatch.replacementMessage));
      changedIndexes.push(index);
      for (let nextIndex = index + 1; nextIndex <= spanPatch.end; nextIndex += 1) {
        rewrittenMessages.push(
          makePlaceholderMessage(historyMessages[nextIndex], "[Collapsed duplicate transcript noise]"),
        );
        changedIndexes.push(nextIndex);
      }
      index = spanPatch.end + 1;
      continue;
    }
    const patch = patchByIndex.get(index);
    if (!patch) {
      rewrittenMessages.push(original);
      index += 1;
      continue;
    }
    if (patch.type === "drop_message") {
      rewrittenMessages.push(
        makePlaceholderMessage(original, "[Removed low-value transcript noise]"),
      );
      changedIndexes.push(index);
      index += 1;
      continue;
    }
    rewrittenMessages.push(replaceMessageText(original, patch.newText));
    changedIndexes.push(index);
    index += 1;
  }

  let messageIndex = 0;
  const rewrittenEntries = entries.map((entry) => {
    if (entry.type !== "message") {
      return entry;
    }
    const nextMessage = rewrittenMessages[messageIndex];
    messageIndex += 1;
    return {
      ...entry,
      message: nextMessage,
    };
  });

  return {
    sessionKey: params.sessionKey,
    sessionFile: params.sessionFile,
    originalMessageCount: historyMessages.length,
    rewrittenMessageCount: rewrittenMessages.length,
    changedMessageCount: changedIndexes.length,
    appliedRules: [...new Set(patches.map((patch) => patch.ruleId))],
    changedIndexes,
    entries,
    rewrittenEntries,
  };
}

export async function applySessionHistoryRewrite(params: {
  sessionKey: string;
  sessionFile: string;
  backup: boolean;
}): Promise<SessionHistoryRewriteResult> {
  const plan = await buildSessionHistoryRewritePlan(params);
  if (plan.changedMessageCount === 0) {
    return {
      changed: false,
      sessionKey: params.sessionKey,
      sessionFile: params.sessionFile,
      originalMessageCount: plan.originalMessageCount,
      rewrittenMessageCount: plan.rewrittenMessageCount,
      changedMessageCount: 0,
      appliedRules: plan.appliedRules,
      changedIndexes: [],
    };
  }

  let backupPath: string | undefined;
  if (params.backup) {
    backupPath = `${params.sessionFile}.monitor-backup-${Date.now()}.jsonl`;
    await fs.copyFile(params.sessionFile, backupPath);
  }

  const tempPath = `${params.sessionFile}.monitor-rewrite-${process.pid}.tmp`;
  const body = `${plan.rewrittenEntries.map((entry) => JSON.stringify(entry)).join("\n")}\n`;
  await fs.writeFile(tempPath, body, "utf8");
  await fs.rename(tempPath, params.sessionFile);

  return {
    changed: true,
    sessionKey: params.sessionKey,
    sessionFile: params.sessionFile,
    backupPath,
    originalMessageCount: plan.originalMessageCount,
    rewrittenMessageCount: plan.rewrittenMessageCount,
    changedMessageCount: plan.changedMessageCount,
    appliedRules: plan.appliedRules,
    changedIndexes: plan.changedIndexes,
  };
}
