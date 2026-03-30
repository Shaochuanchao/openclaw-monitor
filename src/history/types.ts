export type NormalizedHistoryMessage = {
  index: number;
  role: "user" | "assistant" | "toolResult" | "other";
  raw: unknown;
  text: string;
  textChars: number;
  hasThinkingBlock: boolean;
  hasToolCallBlock: boolean;
  hasSummaryTag: boolean;
  toolName?: string;
  toolCallId?: string;
  isToolError?: boolean;
  errorSignature?: string;
  summaryKind?: "leaf" | "condensed" | "unknown";
  tags: string[];
};

export type HistoryHygieneRuleId =
  | "thinking_leakage"
  | "duplicate_validation_error"
  | "repeated_failed_tool_loop"
  | "toxic_summary";

export type HistoryHygieneFinding = {
  id: string;
  ruleId: HistoryHygieneRuleId;
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  messageIndexes: number[];
  estimatedCharsImpact: number;
  recommendedAction: "drop" | "compact" | "dedupe" | "rewrite_summary";
  matchedSignals: string[];
  evidencePreview?: string;
  optimizedPreview?: string;
};

export type HistoryHygieneReport = {
  runId: string;
  messageCount: number;
  originalChars: number;
  optimizedCharsEstimate: number;
  estimatedSavingsChars: number;
  findingCount: number;
  riskLevel: "low" | "medium" | "high";
  findings: HistoryHygieneFinding[];
};

export type HistoryOptimizationPatch =
  | {
      type: "drop_message";
      index: number;
      ruleId: HistoryHygieneRuleId;
      reason: string;
    }
  | {
      type: "collapse_span";
      start: number;
      end: number;
      ruleId: HistoryHygieneRuleId;
      reason: string;
      replacementMessage: unknown;
    }
  | {
      type: "replace_message_text";
      index: number;
      ruleId: HistoryHygieneRuleId;
      reason: string;
      newText: string;
    };

export type HistoryOptimizationPreview = {
  runId: string;
  originalChars: number;
  optimizedChars: number;
  savingsChars: number;
  originalMessageCount: number;
  optimizedMessageCount: number;
  appliedRules: HistoryHygieneRuleId[];
  previewMessages: unknown[];
  changedSegments: Array<{
    ruleId: HistoryHygieneRuleId;
    startIndex: number;
    endIndex: number;
    beforePreview: string;
    afterPreview: string;
    charsDelta: number;
  }>;
};
