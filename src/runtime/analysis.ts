import type {
  MonitorContextFileRow,
  MonitorRunDetail,
  MonitorFindingDraft,
  MonitorFindingRow,
  MonitorFindingStats,
  MonitorHotspots,
  MonitorOverviewRecommendation,
  MonitorRunRow,
} from "../types.js";

function safeRatio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) {
    return null;
  }
  return numerator / denominator;
}

export function summarizeUnknown(value: unknown, enabled: boolean): string | undefined {
  if (!enabled || value === undefined) {
    return undefined;
  }
  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 4000 ? `${serialized.slice(0, 4000)}...` : serialized;
  } catch {
    return String(value);
  }
}

export function countHistoryChars(messages: unknown[]): number {
  let total = 0;
  for (const message of messages) {
    try {
      total += JSON.stringify(message).length;
    } catch {
      total += String(message).length;
    }
  }
  return total;
}

export function cloneContextFiles(
  files: MonitorContextFileRow[] | undefined,
): MonitorContextFileRow[] | undefined {
  if (!files || files.length === 0) {
    return undefined;
  }
  return files.map((file) => ({
    name: file.name,
    path: file.path,
    missing: file.missing,
    rawChars: file.rawChars,
    injectedChars: file.injectedChars,
    truncated: file.truncated,
  }));
}

export function cloneSkillEntries(
  entries: Array<{ name: string; blockChars: number }> | undefined,
): Array<{ name: string; blockChars: number }> | undefined {
  if (!entries || entries.length === 0) {
    return undefined;
  }
  return entries.map((entry) => ({
    name: entry.name,
    blockChars: entry.blockChars,
  }));
}

export function cloneToolEntries(
  entries:
    | Array<{
        name: string;
        summaryText?: string;
        summaryChars: number;
        schemaText?: string;
        schemaChars: number;
        propertiesCount?: number | null;
        requiredKeys?: string[];
      }>
    | undefined,
) {
  if (!entries || entries.length === 0) {
    return undefined;
  }
  return entries.map((entry) => ({
    name: entry.name,
    summaryText: entry.summaryText,
    summaryChars: entry.summaryChars,
    schemaText: entry.schemaText,
    schemaChars: entry.schemaChars,
    propertiesCount: entry.propertiesCount,
    requiredKeys: entry.requiredKeys ? [...entry.requiredKeys] : undefined,
  }));
}

export function evaluateRunFindings(params: {
  run: MonitorRunRow;
  toolStats: MonitorFindingStats;
}): MonitorFindingDraft[] {
  const findings: MonitorFindingDraft[] = [];
  const { run, toolStats } = params;
  const systemPromptChars = run.systemPromptChars ?? 0;
  const historyChars = run.historyChars ?? 0;
  const currentPromptChars = run.currentPromptChars ?? 0;
  const totalPromptChars = systemPromptChars + historyChars + currentPromptChars;
  const systemPromptRatio = safeRatio(systemPromptChars, totalPromptChars);
  const historyRatio = safeRatio(historyChars, totalPromptChars);
  const inputTokens = run.inputTokens ?? 0;
  const outputTokens = run.outputTokens ?? 0;
  const totalTokens = run.totalTokens ?? 0;

  if (totalPromptChars >= 32000 || totalTokens >= 20000) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "token",
      severity: totalPromptChars >= 48000 || totalTokens >= 30000 ? "critical" : "warning",
      code: "prompt_budget_high",
      title: "Prompt budget is high",
      summary: `This run used ${totalPromptChars} prompt chars and ${totalTokens || inputTokens} total tokens. Consider trimming context before model selection becomes the bottleneck.`,
      stats: {
        totalPromptChars,
        inputTokens,
        outputTokens,
        totalTokens,
      },
    });
  }

  if (systemPromptChars >= 12000 || (systemPromptRatio != null && systemPromptRatio >= 0.55)) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "token",
      severity: systemPromptChars >= 20000 ? "critical" : "warning",
      code: "system_prompt_heavy",
      title: "System prompt too large",
      summary: `System prompt is ${systemPromptChars} chars and dominates the prompt budget. Reduce static instructions, tools text, or injected workspace context.`,
      stats: {
        systemPromptChars,
        totalPromptChars,
        systemPromptRatio,
      },
    });
  }

  if (historyChars >= 16000 || (historyRatio != null && historyRatio >= 0.6)) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "token",
      severity: historyChars >= 24000 ? "critical" : "warning",
      code: "history_heavy",
      title: "History dominates input",
      summary: `Conversation history is ${historyChars} chars. Consider compaction, shorter session retention, or more aggressive context trimming.`,
      stats: {
        historyChars,
        totalPromptChars,
        historyRatio,
      },
    });
  }

  if (
    toolStats.toolCallCount >= 5 ||
    (toolStats.totalToolDurationMs >= 10000 && toolStats.toolCallCount >= 3)
  ) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "tool",
      severity: toolStats.toolCallCount >= 8 ? "critical" : "warning",
      code: "tool_fanout_high",
      title: "Too many tool calls in one run",
      summary: `This run made ${toolStats.toolCallCount} tool calls. That often increases latency and token churn from tool follow-ups.`,
      stats: toolStats,
    });
  }

  if (toolStats.emptyToolCallCount >= 2) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "tool",
      severity: "warning",
      code: "tool_empty_results",
      title: "Tool calls returned little value",
      summary: `${toolStats.emptyToolCallCount} tool calls returned empty results. Tightening tool selection or early validation may reduce wasted steps.`,
      stats: toolStats,
    });
  }

  if ((run.durationMs ?? 0) >= 15000) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "latency",
      severity: (run.durationMs ?? 0) >= 30000 ? "critical" : "warning",
      code: "run_slow",
      title: "Run latency is high",
      summary: `This run took ${run.durationMs} ms end-to-end. Check prompt size, model choice, and whether tools are serializing the workflow.`,
      stats: {
        durationMs: run.durationMs,
        toolCallCount: toolStats.toolCallCount,
        totalTokens: run.totalTokens,
      },
    });
  }

  if (inputTokens >= 14000 && outputTokens > 0 && outputTokens <= Math.max(200, Math.floor(inputTokens * 0.08))) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "efficiency",
      severity: "warning",
      code: "input_output_imbalance",
      title: "Large input produced a very small response",
      summary: `This run consumed ${inputTokens} input tokens but only produced ${outputTokens} output tokens. The context may be larger than the task requires.`,
      stats: {
        inputTokens,
        outputTokens,
        totalPromptChars,
      },
    });
  }

  if (outputTokens >= 6000) {
    findings.push({
      traceId: run.traceId ?? undefined,
      runId: run.runId,
      sessionKey: run.sessionKey ?? undefined,
      agentId: run.agentId ?? undefined,
      category: "token",
      severity: outputTokens >= 10000 ? "critical" : "warning",
      code: "output_heavy",
      title: "Response output is large",
      summary: `The model produced ${outputTokens} output tokens. If this is a recurring pattern, tighter output instructions may reduce cost noticeably.`,
      stats: {
        outputTokens,
        totalTokens,
      },
    });
  }

  return findings;
}

export function buildProvisionalFindingRows(params: {
  run: MonitorRunRow;
  toolStats: MonitorFindingStats;
  occurredAt: number;
}): MonitorFindingRow[] {
  return evaluateRunFindings({
    run: params.run,
    toolStats: params.toolStats,
  }).map((finding) => ({
    findingId: `${params.run.runId}:${finding.code}:provisional`,
    traceId: finding.traceId ?? null,
    runId: finding.runId ?? null,
    sessionKey: finding.sessionKey ?? null,
    agentId: finding.agentId ?? null,
    category: finding.category,
    severity: finding.severity,
    code: finding.code,
    title: finding.title,
    summary: finding.summary,
    statsJson: JSON.stringify(finding.stats ?? {}),
    createdAt: params.occurredAt,
    updatedAt: params.occurredAt,
    provisional: true,
  }));
}

export function buildIncompleteRunFindingRows(params: {
  detail: MonitorRunDetail;
  occurredAt: number;
}): MonitorFindingRow[] {
  const findings: MonitorFindingRow[] = [];
  const { detail, occurredAt } = params;
  const run = detail.run;
  const makeFinding = (
    code: string,
    title: string,
    summary: string,
    severity: "info" | "warning" | "critical" = "warning",
    stats: Record<string, unknown> = {},
  ) => {
    findings.push({
      findingId: `${run.runId}:${code}:provisional`,
      traceId: run.traceId ?? null,
      runId: run.runId,
      sessionKey: run.sessionKey ?? null,
      agentId: run.agentId ?? null,
      category: "incomplete",
      severity,
      code,
      title,
      summary,
      statsJson: JSON.stringify(stats),
      createdAt: occurredAt,
      updatedAt: occurredAt,
      provisional: true,
    });
  };

  const llmInteractions = detail.llmInteractions || [];
  const hasLlmOutput = llmInteractions.some(
    (item) => item.endAt != null || item.totalTokens != null || item.inputTokens != null,
  );
  const runningLlmInteraction = llmInteractions.find((item) => item.endAt == null);
  const traceSteps = detail.traceSteps || [];
  const hasReplyQueued = traceSteps.some((step) => step.stepName === "final_reply_queued");
  const hasReplySent = traceSteps.some((step) => step.stepName === "reply_sent");
  const runningTools = (detail.toolCalls || []).filter(
    (tool) => tool.status === "running" || (tool.startAt != null && tool.endAt == null),
  );
  const ageMs =
    typeof run.startAt === "number" && Number.isFinite(run.startAt)
      ? Math.max(0, occurredAt - run.startAt)
      : null;

  if (!hasLlmOutput) {
    makeFinding(
      "incomplete_missing_llm_output",
      "Run never reported model output",
      "The run started, but no llm_output usage snapshot was recorded. This usually means the model call never completed or the process exited before output hooks fired.",
      ageMs != null && ageMs >= 30_000 ? "critical" : "warning",
      { ageMs, llmInteractions: llmInteractions.length },
    );
  }
  if (hasLlmOutput && run.endAt == null) {
    makeFinding(
      "incomplete_missing_agent_end",
      "Run never emitted agent_end",
      "The model produced output, but the run never emitted agent_end. That points to a late-stage interruption after generation but before the agent finalized the turn.",
      ageMs != null && ageMs >= 30_000 ? "critical" : "warning",
      { ageMs, llmInteractions: llmInteractions.length },
    );
  }
  if (hasReplyQueued && !hasReplySent) {
    makeFinding(
      "reply_queued_not_sent",
      "Reply was queued but not sent",
      "OpenClaw prepared a final reply, but no message_sent event was recorded. Check downstream channel delivery and any errors after the final reply was queued.",
      "critical",
      { ageMs },
    );
  }
  if (runningTools.length > 0) {
    const toolNames = runningTools.map((tool) => tool.toolName).filter(Boolean);
    makeFinding(
      "tool_running_without_completion",
      "A tool call never finished",
      `At least ${runningTools.length} tool call(s) still look running in monitor data. The run may be blocked waiting on ${toolNames.slice(0, 3).join(", ") || "a tool call"}.`,
      "critical",
      { runningToolCount: runningTools.length, toolNames },
    );
  }
  if (findings.length === 0 && ageMs != null && ageMs >= 15_000) {
    makeFinding(
      "silent_running_timeout",
      "Run is still marked running",
      "The run has not emitted enough completion events for monitor to close it. This usually indicates an interrupted or stuck agent run rather than a successful reply.",
      ageMs >= 60_000 ? "critical" : "warning",
      { ageMs, runningLlmInteraction: runningLlmInteraction?.attemptIndex ?? null },
    );
  }
  return findings;
}

export function summarizeIncompleteRun(params: {
  detail: MonitorRunDetail;
  occurredAt: number;
}): {
  code: string;
  summary: string;
  severity: "info" | "warning" | "critical";
} | null {
  const findings = buildIncompleteRunFindingRows(params);
  if (findings.length === 0) {
    return null;
  }
  const rank = { critical: 3, warning: 2, info: 1 } as const;
  const best = [...findings].sort(
    (a, b) => (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0),
  )[0];
  if (!best) {
    return null;
  }
  return {
    code: best.code,
    summary: best.summary,
    severity: best.severity,
  };
}

export function buildOverviewRecommendations(params: {
  summary: {
    runs24h: number;
    errorRuns24h: number;
    findings24h: number;
    criticalFindings24h: number;
    totalTokens24h: number;
    avgRunDurationMs24h: number | null;
  };
  hotspots: MonitorHotspots;
  agents: Array<{
    key: string;
    runs: number;
    totalTokens: number;
    avgDurationMs: number | null;
    avgSystemPromptChars: number | null;
    avgHistoryChars: number | null;
    avgCurrentPromptChars: number | null;
  }>;
  models: Array<{
    key: string;
    runs: number;
    totalTokens: number;
    avgDurationMs: number | null;
    avgSystemPromptChars: number | null;
    avgHistoryChars: number | null;
    avgCurrentPromptChars: number | null;
  }>;
}): MonitorOverviewRecommendation[] {
  const recommendations: MonitorOverviewRecommendation[] = [];
  const { summary, hotspots, agents, models } = params;
  const errorRate = safeRatio(summary.errorRuns24h, summary.runs24h);
  const topSlowAgent = hotspots.slowAgents[0];
  const topHeavyModel = hotspots.heavyModels[0];
  const topNoisySession = hotspots.noisySessions[0];
  const topSystemPromptAgent = [...agents]
    .filter((row) => (row.avgSystemPromptChars ?? 0) > 0)
    .sort((a, b) => (b.avgSystemPromptChars ?? 0) - (a.avgSystemPromptChars ?? 0))[0];
  const topHistoryModel = [...models]
    .filter((row) => (row.avgHistoryChars ?? 0) > 0)
    .sort((a, b) => (b.avgHistoryChars ?? 0) - (a.avgHistoryChars ?? 0))[0];

  if (summary.criticalFindings24h >= 5) {
    recommendations.push({
      severity: "critical",
      code: "critical_findings_high",
      title: "Critical findings are accumulating",
      summary: `${summary.criticalFindings24h} critical findings were recorded in the last 24 hours. Start with the runs behind the top hotspot groups before optimizing smaller issues.`,
    });
  }

  if (errorRate != null && errorRate >= 0.2) {
    recommendations.push({
      severity: errorRate >= 0.35 ? "critical" : "warning",
      code: "error_rate_high",
      title: "Run error rate is elevated",
      summary: `About ${Math.round(errorRate * 100)}% of runs ended in error during the last 24 hours. Stabilize failing agents before spending time on token tuning.`,
    });
  }

  if ((summary.avgRunDurationMs24h ?? 0) >= 12000 && topSlowAgent) {
    recommendations.push({
      severity: (summary.avgRunDurationMs24h ?? 0) >= 20000 ? "critical" : "warning",
      code: "latency_hotspot_agent",
      title: "A small set of agents is driving latency",
      summary: `Average run latency is ${summary.avgRunDurationMs24h} ms. Start with agent ${topSlowAgent.key}, which averages ${topSlowAgent.avgDurationMs ?? 0} ms across ${topSlowAgent.runs} runs.`,
    });
  }

  if (summary.totalTokens24h >= 120000 && topHeavyModel) {
    recommendations.push({
      severity: summary.totalTokens24h >= 250000 ? "critical" : "warning",
      code: "token_hotspot_model",
      title: "One model is dominating token spend",
      summary: `Total token volume reached ${summary.totalTokens24h} in 24 hours. Model ${topHeavyModel.key} alone accounts for ${topHeavyModel.totalTokens} tokens across ${topHeavyModel.runs} runs.`,
    });
  }

  if ((topSystemPromptAgent?.avgSystemPromptChars ?? 0) >= 12000) {
    recommendations.push({
      severity:
        (topSystemPromptAgent?.avgSystemPromptChars ?? 0) >= 18000 ? "critical" : "warning",
      code: "agent_system_prompt_bloated",
      title: "One agent has a consistently large system prompt",
      summary: `Agent ${topSystemPromptAgent?.key} averages ${topSystemPromptAgent?.avgSystemPromptChars} system prompt chars across ${topSystemPromptAgent?.runs} runs. That is a strong candidate for prompt trimming or workspace injection cleanup.`,
    });
  }

  if ((topHistoryModel?.avgHistoryChars ?? 0) >= 14000) {
    recommendations.push({
      severity: (topHistoryModel?.avgHistoryChars ?? 0) >= 22000 ? "critical" : "warning",
      code: "model_history_heavy",
      title: "A model is repeatedly receiving long history context",
      summary: `Model ${topHistoryModel?.key} averages ${topHistoryModel?.avgHistoryChars} history chars per run. Session compaction or shorter retention may reduce both latency and token spend.`,
    });
  }

  if (topNoisySession && topNoisySession.findings >= 3) {
    recommendations.push({
      severity: topNoisySession.findings >= 6 ? "critical" : "warning",
      code: "session_noise_high",
      title: "One session is repeatedly triggering findings",
      summary: `Session ${topNoisySession.key} produced ${topNoisySession.findings} findings in 24 hours. That usually means runaway history growth or a repeated tool loop.`,
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      severity: "info",
      code: "overview_healthy",
      title: "No dominant hotspot detected",
      summary: `Recent activity looks relatively balanced. Keep watching findings volume and token totals as the next signals to optimize.`,
    });
  }

  return recommendations;
}

export function buildAggregateRecommendations(params: {
  kind: "agent" | "model";
  aggregate: {
    key: string;
    runs: number;
    errorRuns: number;
    findings: number;
    criticalFindings: number;
    totalTokens: number;
    avgDurationMs: number | null;
    avgSystemPromptChars: number | null;
    avgHistoryChars: number | null;
    avgCurrentPromptChars: number | null;
  };
}): MonitorOverviewRecommendation[] {
  const { kind, aggregate } = params;
  const label = kind === "agent" ? "Agent" : "Model";
  const errorRate = safeRatio(aggregate.errorRuns, aggregate.runs);
  const recommendations: MonitorOverviewRecommendation[] = [];

  if ((aggregate.avgSystemPromptChars ?? 0) >= 12000) {
    recommendations.push({
      severity: (aggregate.avgSystemPromptChars ?? 0) >= 18000 ? "critical" : "warning",
      code: `${kind}_system_prompt_bloated`,
      title: `${label} system prompt is consistently large`,
      summary: `${label} ${aggregate.key} averages ${aggregate.avgSystemPromptChars} system prompt chars. Trim static instructions, tool descriptions, or injected workspace context first.`,
    });
  }

  if ((aggregate.avgHistoryChars ?? 0) >= 14000) {
    recommendations.push({
      severity: (aggregate.avgHistoryChars ?? 0) >= 22000 ? "critical" : "warning",
      code: `${kind}_history_heavy`,
      title: `${label} is carrying too much history`,
      summary: `${label} ${aggregate.key} averages ${aggregate.avgHistoryChars} history chars. Session compaction or shorter retention will likely reduce cost and latency.`,
    });
  }

  if ((aggregate.avgDurationMs ?? 0) >= 12000) {
    recommendations.push({
      severity: (aggregate.avgDurationMs ?? 0) >= 20000 ? "critical" : "warning",
      code: `${kind}_latency_high`,
      title: `${label} latency is elevated`,
      summary: `${label} ${aggregate.key} averages ${aggregate.avgDurationMs} ms across ${aggregate.runs} runs. Check whether prompt size or tool fan-out is causing the delay.`,
    });
  }

  if (aggregate.totalTokens >= 80000) {
    recommendations.push({
      severity: aggregate.totalTokens >= 150000 ? "critical" : "warning",
      code: `${kind}_token_spend_high`,
      title: `${label} dominates token spend`,
      summary: `${label} ${aggregate.key} used ${aggregate.totalTokens} tokens in the last 24 hours. This is a strong optimization target if you want to reduce cost quickly.`,
    });
  }

  if (errorRate != null && errorRate >= 0.2) {
    recommendations.push({
      severity: errorRate >= 0.35 ? "critical" : "warning",
      code: `${kind}_error_rate_high`,
      title: `${label} error rate is high`,
      summary: `${label} ${aggregate.key} failed in about ${Math.round(errorRate * 100)}% of runs. Reliability work here will usually pay off before fine-grained token tuning.`,
    });
  }

  if (aggregate.criticalFindings >= 3) {
    recommendations.push({
      severity: aggregate.criticalFindings >= 6 ? "critical" : "warning",
      code: `${kind}_critical_findings_high`,
      title: `${label} keeps triggering critical findings`,
      summary: `${label} ${aggregate.key} generated ${aggregate.criticalFindings} critical findings. Start with the most recent failing runs and look for repeated prompt or tool patterns.`,
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      severity: "info",
      code: `${kind}_healthy`,
      title: `${label} looks relatively healthy`,
      summary: `${label} ${aggregate.key} does not show a dominant optimization signal right now. Focus on higher-volume or noisier objects first.`,
    });
  }

  return recommendations;
}
