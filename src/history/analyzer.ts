import { normalizeHistoryMessages } from "./normalize.js";
import {
  buildHistoryRiskLevel,
  findDuplicateValidationErrors,
  findRepeatedFailedToolLoops,
  findThinkingLeakage,
  findToxicSummaries,
} from "./rules.js";
import type { HistoryHygieneReport } from "./types.js";

export function analyzeHistoryHygiene(params: {
  runId: string;
  historyMessages: unknown[];
}): HistoryHygieneReport {
  const normalized = normalizeHistoryMessages(params.historyMessages);
  const findings = [
    ...findThinkingLeakage(normalized),
    ...findDuplicateValidationErrors(normalized),
    ...findRepeatedFailedToolLoops(normalized),
    ...findToxicSummaries(normalized),
  ].sort((a, b) => b.estimatedCharsImpact - a.estimatedCharsImpact);
  const originalChars = normalized.reduce((sum, message) => sum + message.textChars, 0);
  const estimatedSavingsChars = findings.reduce((sum, finding) => sum + finding.estimatedCharsImpact, 0);
  const optimizedCharsEstimate = Math.max(0, originalChars - estimatedSavingsChars);
  return {
    runId: params.runId,
    messageCount: normalized.length,
    originalChars,
    optimizedCharsEstimate,
    estimatedSavingsChars,
    findingCount: findings.length,
    riskLevel: buildHistoryRiskLevel(findings),
    findings,
  };
}
