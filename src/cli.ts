import type { Command } from "commander";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import type { createMonitorRuntime } from "./runtime.js";
import { parseMonitorPluginConfig } from "./config.js";
import {
  buildRunHistoryHygiene,
  buildRunHistoryPreview,
  buildSessionHistoryHygiene,
  buildSessionHistoryPreview,
} from "./history/service.js";
import {
  applySessionHistoryRewrite,
  buildSessionHistoryRewritePlan,
} from "./history/rewrite.js";
import type {
  HistoryHygieneReport,
  HistoryOptimizationPreview,
} from "./history/types.js";

function printJson(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

function printKeyValueLines(entries: Array<[string, unknown]>) {
  for (const [key, value] of entries) {
    console.log(`${key}: ${value ?? ""}`);
  }
}

function printTraceSummary(trace: {
  traceId: string;
  channel: string | null;
  accountId: string | null;
  sessionKey: string | null;
  agentId: string | null;
  startAt: number;
  endAt: number | null;
  finalStatus: string | null;
  durationMs: number | null;
}) {
  printKeyValueLines([
    ["traceId", trace.traceId],
    ["channel", trace.channel],
    ["accountId", trace.accountId],
    ["sessionKey", trace.sessionKey],
    ["agentId", trace.agentId],
    ["startAt", trace.startAt],
    ["endAt", trace.endAt],
    ["finalStatus", trace.finalStatus],
    ["durationMs", trace.durationMs],
  ]);
}

function printSessionSummary(session: {
  sessionKey: string;
  agentId: string | null;
  channel: string | null;
  accountId: string | null;
  lastTraceId: string | null;
  lastRunId: string | null;
  lastActiveAt: number | null;
  activeRunCount: number;
  historySize: number | null;
  contextSize: number | null;
}) {
  printKeyValueLines([
    ["sessionKey", session.sessionKey],
    ["agentId", session.agentId],
    ["channel", session.channel],
    ["accountId", session.accountId],
    ["lastTraceId", session.lastTraceId],
    ["lastRunId", session.lastRunId],
    ["lastActiveAt", session.lastActiveAt],
    ["activeRunCount", session.activeRunCount],
    ["historySize", session.historySize],
    ["contextSize", session.contextSize],
  ]);
}

function printChannelSummary(channel: {
  channel: string;
  accountId: string | null;
  healthStatus: string;
  inboundCount: number;
  outboundCount: number;
  successCount: number;
  failureCount: number;
  lastInboundAt: number | null;
  lastOutboundAt: number | null;
}) {
  printKeyValueLines([
    ["channel", channel.channel],
    ["accountId", channel.accountId],
    ["healthStatus", channel.healthStatus],
    ["inboundCount", channel.inboundCount],
    ["outboundCount", channel.outboundCount],
    ["successCount", channel.successCount],
    ["failureCount", channel.failureCount],
    ["lastInboundAt", channel.lastInboundAt],
    ["lastOutboundAt", channel.lastOutboundAt],
  ]);
}

function printFindingSummary(finding: {
  findingId: string;
  severity: string;
  category: string;
  code: string;
  title: string;
  summary: string;
  runId: string | null;
  traceId: string | null;
  sessionKey: string | null;
  updatedAt: number;
}) {
  printKeyValueLines([
    ["findingId", finding.findingId],
    ["severity", finding.severity],
    ["category", finding.category],
    ["code", finding.code],
    ["title", finding.title],
    ["summary", finding.summary],
    ["runId", finding.runId],
    ["traceId", finding.traceId],
    ["sessionKey", finding.sessionKey],
    ["updatedAt", finding.updatedAt],
  ]);
}

function printRunSummary(run: {
  runId: string;
  traceId: string | null;
  sessionKey: string | null;
  agentId: string | null;
  provider: string | null;
  model: string | null;
  status: string | null;
  startAt: number;
  endAt: number | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  systemPromptChars: number | null;
  historyChars: number | null;
  currentPromptChars: number | null;
  errorSummary: string | null;
}) {
  printKeyValueLines([
    ["runId", run.runId],
    ["traceId", run.traceId],
    ["sessionKey", run.sessionKey],
    ["agentId", run.agentId],
    ["provider", run.provider],
    ["model", run.model],
    ["status", run.status],
    ["startAt", run.startAt],
    ["endAt", run.endAt],
    ["durationMs", run.durationMs],
    ["inputTokens", run.inputTokens],
    ["outputTokens", run.outputTokens],
    ["totalTokens", run.totalTokens],
    ["systemPromptChars", run.systemPromptChars],
    ["historyChars", run.historyChars],
    ["currentPromptChars", run.currentPromptChars],
    ["errorSummary", run.errorSummary],
  ]);
}

function printSummary(summary: {
  traces24h: number;
  runs24h: number;
  errorRuns24h: number;
  activeSessions: number;
  channelsOnline: number;
  findings24h: number;
  criticalFindings24h: number;
  warningFindings24h: number;
  inputTokens24h: number;
  outputTokens24h: number;
  totalTokens24h: number;
  avgRunDurationMs24h: number | null;
}) {
  printKeyValueLines([
    ["traces24h", summary.traces24h],
    ["runs24h", summary.runs24h],
    ["errorRuns24h", summary.errorRuns24h],
    ["activeSessions", summary.activeSessions],
    ["channelsOnline", summary.channelsOnline],
    ["findings24h", summary.findings24h],
    ["criticalFindings24h", summary.criticalFindings24h],
    ["warningFindings24h", summary.warningFindings24h],
    ["inputTokens24h", summary.inputTokens24h],
    ["outputTokens24h", summary.outputTokens24h],
    ["totalTokens24h", summary.totalTokens24h],
    ["avgRunDurationMs24h", summary.avgRunDurationMs24h],
  ]);
}

function printHotspotGroups(label: string, groups: Array<{
  key: string;
  runs: number;
  findings: number;
  totalTokens: number;
  avgDurationMs: number | null;
}>) {
  console.log(label);
  if (groups.length === 0) {
    console.log("- none");
    return;
  }
  for (const group of groups) {
    console.log(
      `- ${group.key} runs=${group.runs} findings=${group.findings} totalTokens=${group.totalTokens} avgDurationMs=${group.avgDurationMs ?? ""}`,
    );
  }
}

function printRecommendations(
  recommendations: Array<{
    severity: string;
    code: string;
    title: string;
    summary: string;
  }>,
) {
  console.log("recommendations:");
  for (const recommendation of recommendations) {
    console.log(
      `- [${recommendation.severity}] ${recommendation.code} ${recommendation.title}: ${recommendation.summary}`,
    );
  }
}

function printCleanupStats(stats: {
  traceSteps: number;
  toolCalls: number;
  findings: number;
  runs: number;
  traces: number;
  sessions: number;
  channelHealth: number;
  payloadSnapshots: number;
  payloadFiles: number;
  payloadBytes: number;
}) {
  printKeyValueLines([
    ["traceSteps", stats.traceSteps],
    ["toolCalls", stats.toolCalls],
    ["findings", stats.findings],
    ["runs", stats.runs],
    ["traces", stats.traces],
    ["sessions", stats.sessions],
    ["channelHealth", stats.channelHealth],
    ["payloadSnapshots", stats.payloadSnapshots],
    ["payloadFiles", stats.payloadFiles],
    ["payloadBytes", stats.payloadBytes],
  ]);
}

function printStatus(status: {
  started: boolean;
  dbPath: string | null;
  payloadBasePath: string | null;
  diagnosticLogPath: string | null;
  retentionDays: number;
  cleanupIntervalMs: number;
  recentTraceWindowMs: number;
  capturePromptText: boolean;
  captureLlmPayloadFiles: boolean;
  captureDiagnosticLogs: boolean;
  optimizeFutureTranscriptWrites: boolean;
  httpEnabled: boolean;
  lastCleanupAt: number | null;
  lastCleanupStats: {
    traceSteps: number;
    toolCalls: number;
    findings: number;
    runs: number;
    traces: number;
    sessions: number;
    channelHealth: number;
    payloadSnapshots: number;
    payloadFiles: number;
    payloadBytes: number;
  } | null;
}) {
  printKeyValueLines([
    ["started", status.started],
    ["dbPath", status.dbPath],
    ["payloadBasePath", status.payloadBasePath],
    ["diagnosticLogPath", status.diagnosticLogPath],
    ["retentionDays", status.retentionDays],
    ["cleanupIntervalMs", status.cleanupIntervalMs],
    ["recentTraceWindowMs", status.recentTraceWindowMs],
    ["capturePromptText", status.capturePromptText],
    ["captureLlmPayloadFiles", status.captureLlmPayloadFiles],
    ["captureDiagnosticLogs", status.captureDiagnosticLogs],
    ["optimizeFutureTranscriptWrites", status.optimizeFutureTranscriptWrites],
    ["httpEnabled", status.httpEnabled],
    ["lastCleanupAt", status.lastCleanupAt],
  ]);
  if (status.lastCleanupStats) {
    console.log("");
    console.log("lastCleanup:");
    printCleanupStats(status.lastCleanupStats);
  }
}

function printAggregateSummary(row: {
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
  lastRunAt: number | null;
}) {
  printKeyValueLines([
    ["key", row.key],
    ["runs", row.runs],
    ["errorRuns", row.errorRuns],
    ["findings", row.findings],
    ["criticalFindings", row.criticalFindings],
    ["totalTokens", row.totalTokens],
    ["avgDurationMs", row.avgDurationMs],
    ["avgSystemPromptChars", row.avgSystemPromptChars],
    ["avgHistoryChars", row.avgHistoryChars],
    ["avgCurrentPromptChars", row.avgCurrentPromptChars],
    ["lastRunAt", row.lastRunAt],
  ]);
}

function resolveHistoryTarget(params: {
  runIdArg?: string;
  opts: { run?: string; session?: string };
}): { kind: "run"; id: string } | { kind: "session"; id: string } {
  const runId = String(params.runIdArg ?? params.opts.run ?? "").trim();
  const sessionKey = String(params.opts.session ?? "").trim();
  if (runId && sessionKey) {
    throw new Error("Provide either a run id or --session <sessionKey>, not both");
  }
  if (sessionKey) {
    return { kind: "session", id: sessionKey };
  }
  if (runId) {
    return { kind: "run", id: runId };
  }
  throw new Error("Provide a run id as <runId> or --run <runId>, or use --session <sessionKey>");
}

function requireRunPayloadSnapshot(
  runtime: ReturnType<typeof createMonitorRuntime>,
  runId: string,
) {
  const detail = runtime.queryRunDetail(runId);
  if (!detail) {
    throw new Error(`Run not found: ${runId}`);
  }
  if (!detail.payloadSnapshot) {
    throw new Error(`Run does not have a saved payload snapshot: ${runId}`);
  }
  return detail.payloadSnapshot;
}

function requireSessionTranscriptFile(api: OpenClawPluginApi, sessionKey: string, agentId?: string | null) {
  const cfg = api.runtime.config.loadConfig();
  const storePath = api.runtime.agent.session.resolveStorePath(cfg.session?.store, {
    agentId: agentId ?? undefined,
  });
  const store = api.runtime.agent.session.loadSessionStore(storePath);
  const entry = store[sessionKey];
  if (!entry) {
    throw new Error(`Session not found in store: ${sessionKey}`);
  }
  const sessionFile = typeof entry.sessionFile === "string" ? entry.sessionFile.trim() : "";
  if (!sessionFile) {
    throw new Error(`Session transcript file is not recorded for session: ${sessionKey}`);
  }
  return sessionFile;
}

function printHistoryHygieneReport(report: HistoryHygieneReport) {
  printKeyValueLines([
    ["runId", report.runId],
    ["messageCount", report.messageCount],
    ["originalChars", report.originalChars],
    ["optimizedCharsEstimate", report.optimizedCharsEstimate],
    ["estimatedSavingsChars", report.estimatedSavingsChars],
    ["findingCount", report.findingCount],
    ["riskLevel", report.riskLevel],
  ]);
  if (report.findings.length === 0) {
    console.log("");
    console.log("No history hygiene issues detected.");
    return;
  }
  console.log("");
  console.log("findings:");
  for (const finding of report.findings) {
    console.log(
      `- [${finding.severity}] ${finding.ruleId} impact=${finding.estimatedCharsImpact} action=${finding.recommendedAction}`,
    );
    console.log(`  ${finding.title}`);
    console.log(`  ${finding.summary}`);
    if (finding.messageIndexes.length > 0) {
      console.log(`  indexes=${finding.messageIndexes.join(",")}`);
    }
    if (finding.matchedSignals.length > 0) {
      console.log(`  signals=${finding.matchedSignals.join(", ")}`);
    }
  }
}

function printHistoryPreview(preview: HistoryOptimizationPreview) {
  printKeyValueLines([
    ["runId", preview.runId],
    ["originalChars", preview.originalChars],
    ["optimizedChars", preview.optimizedChars],
    ["savingsChars", preview.savingsChars],
    ["originalMessageCount", preview.originalMessageCount],
    ["optimizedMessageCount", preview.optimizedMessageCount],
    ["appliedRules", preview.appliedRules.join(", ")],
  ]);
  if (preview.changedSegments.length === 0) {
    console.log("");
    console.log("No optimization changes were suggested.");
    return;
  }
  console.log("");
  console.log("changedSegments:");
  for (const segment of preview.changedSegments) {
    console.log(
      `- ${segment.ruleId} indexes=${segment.startIndex}-${segment.endIndex} charsDelta=${segment.charsDelta}`,
    );
    console.log(`  before=${JSON.stringify(segment.beforePreview)}`);
    console.log(`  after=${JSON.stringify(segment.afterPreview)}`);
  }
}

function printHistoryRewritePlan(plan: {
  sessionKey: string;
  sessionFile: string;
  originalMessageCount: number;
  rewrittenMessageCount: number;
  changedMessageCount: number;
  appliedRules: string[];
  changedIndexes: number[];
}) {
  printKeyValueLines([
    ["sessionKey", plan.sessionKey],
    ["sessionFile", plan.sessionFile],
    ["originalMessageCount", plan.originalMessageCount],
    ["rewrittenMessageCount", plan.rewrittenMessageCount],
    ["changedMessageCount", plan.changedMessageCount],
    ["appliedRules", plan.appliedRules.join(", ")],
  ]);
  if (plan.changedIndexes.length === 0) {
    console.log("");
    console.log("No rewrite changes were suggested.");
    return;
  }
  console.log("");
  console.log(`changedIndexes: ${plan.changedIndexes.join(",")}`);
}

function printHistoryRewriteResult(result: {
  changed: boolean;
  sessionKey: string;
  sessionFile: string;
  backupPath?: string;
  originalMessageCount: number;
  rewrittenMessageCount: number;
  changedMessageCount: number;
  appliedRules: string[];
  changedIndexes: number[];
}) {
  printKeyValueLines([
    ["changed", result.changed],
    ["sessionKey", result.sessionKey],
    ["sessionFile", result.sessionFile],
    ["backupPath", result.backupPath ?? ""],
    ["originalMessageCount", result.originalMessageCount],
    ["rewrittenMessageCount", result.rewrittenMessageCount],
    ["changedMessageCount", result.changedMessageCount],
    ["appliedRules", result.appliedRules.join(", ")],
  ]);
  if (result.changedIndexes.length > 0) {
    console.log("");
    console.log(`changedIndexes: ${result.changedIndexes.join(",")}`);
  }
}

export function registerMonitorCli(params: {
  program: Command;
  runtime: ReturnType<typeof createMonitorRuntime>;
  api: OpenClawPluginApi;
}) {
  const monitor = params.program.command("monitor").description("Inspect OpenClaw monitor plugin data");
  const history = monitor.command("history").description("Inspect history hygiene and optimization previews");

  monitor
    .command("status")
    .description("Show monitor plugin runtime status and retention settings")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const status = params.runtime.queryStatus();
      if (opts.json) {
        printJson({ status });
        return;
      }
      printStatus(status);
    });

  monitor
    .command("cleanup")
    .description("Delete monitor rows older than the configured retention window")
    .option("--json", "Output JSON", false)
    .action(async (opts) => {
      const stats = await params.runtime.runCleanupNow();
      if (opts.json) {
        printJson({ cleanup: stats });
        return;
      }
      printCleanupStats(stats);
    });

  monitor
    .command("settings")
    .description("Update monitor plugin settings")
    .option("--capture-llm-payload-files <on|off>", "Toggle file-backed LLM payload snapshots")
    .option("--capture-diagnostic-logs <on|off>", "Toggle file-backed monitor diagnostic logs")
    .option("--optimize-future-transcript-writes <on|off>", "Toggle future transcript hygiene hooks")
    .action(async (opts) => {
      const captureValue = String(opts.captureLlmPayloadFiles ?? "").trim().toLowerCase();
      const diagnosticValue = String(opts.captureDiagnosticLogs ?? "").trim().toLowerCase();
      const optimizeValue = String(opts.optimizeFutureTranscriptWrites ?? "").trim().toLowerCase();
      const hasCaptureValue = captureValue.length > 0;
      const hasDiagnosticValue = diagnosticValue.length > 0;
      const hasOptimizeValue = optimizeValue.length > 0;
      if (!hasCaptureValue && !hasDiagnosticValue && !hasOptimizeValue) {
        throw new Error(
          "Provide --capture-llm-payload-files on|off, --capture-diagnostic-logs on|off, or --optimize-future-transcript-writes on|off",
        );
      }
      if (hasCaptureValue && !["on", "off", "true", "false"].includes(captureValue)) {
        throw new Error("Provide --capture-llm-payload-files on|off");
      }
      if (hasDiagnosticValue && !["on", "off", "true", "false"].includes(diagnosticValue)) {
        throw new Error("Provide --capture-diagnostic-logs on|off");
      }
      if (hasOptimizeValue && !["on", "off", "true", "false"].includes(optimizeValue)) {
        throw new Error("Provide --optimize-future-transcript-writes on|off");
      }
      const currentConfig = params.api.runtime.config.loadConfig();
      const nextConfig = currentConfig && typeof currentConfig === "object"
        ? ({ ...currentConfig } as Record<string, unknown>)
        : {};
      const plugins =
        nextConfig.plugins && typeof nextConfig.plugins === "object"
          ? ({ ...(nextConfig.plugins as Record<string, unknown>) } as Record<string, unknown>)
          : {};
      const entries =
        plugins.entries && typeof plugins.entries === "object"
          ? ({ ...(plugins.entries as Record<string, unknown>) } as Record<string, unknown>)
          : {};
      const currentEntry =
        entries["openclaw-monitor"] && typeof entries["openclaw-monitor"] === "object"
          ? ({ ...(entries["openclaw-monitor"] as Record<string, unknown>) } as Record<string, unknown>)
          : {};
      const currentPluginConfig =
        currentEntry.config && typeof currentEntry.config === "object"
          ? ({ ...(currentEntry.config as Record<string, unknown>) } as Record<string, unknown>)
          : {};
      const parsed = parseMonitorPluginConfig({
        ...currentPluginConfig,
        ...(hasCaptureValue
          ? { captureLlmPayloadFiles: captureValue === "on" || captureValue === "true" }
          : {}),
        ...(hasDiagnosticValue
          ? { captureDiagnosticLogs: diagnosticValue === "on" || diagnosticValue === "true" }
          : {}),
        ...(hasOptimizeValue
          ? {
              optimizeFutureTranscriptWrites:
                optimizeValue === "on" || optimizeValue === "true",
            }
          : {}),
      });
      currentEntry.config = {
        ...currentPluginConfig,
        captureLlmPayloadFiles: parsed.captureLlmPayloadFiles,
        captureDiagnosticLogs: parsed.captureDiagnosticLogs,
        optimizeFutureTranscriptWrites: parsed.optimizeFutureTranscriptWrites,
      };
      entries["openclaw-monitor"] = currentEntry;
      plugins.entries = entries;
      nextConfig.plugins = plugins;
      await params.api.runtime.config.writeConfigFile(nextConfig);
      params.runtime.updateConfig(parseMonitorPluginConfig(currentEntry.config));
      printStatus(params.runtime.queryStatus());
    });

  monitor
    .command("agents")
    .description("List 24h agent aggregates")
    .option("--limit <n>", "Maximum agents to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const agents = params.runtime.queryAgents(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ agents });
        return;
      }
      for (const agent of agents) {
        printAggregateSummary(agent);
        console.log("");
      }
    });

  monitor
    .command("agent")
    .description("Show 24h aggregate detail for one agent")
    .argument("<agentId>", "Agent id")
    .option("--json", "Output JSON", false)
    .action((agentId, opts) => {
      const detail = params.runtime.queryAgent(String(agentId));
      if (!detail) {
        throw new Error(`Agent not found: ${agentId}`);
      }
      if (opts.json) {
        printJson(detail);
        return;
      }
      printAggregateSummary(detail.aggregate);
      if (detail.runs.length > 0) {
        console.log("");
        console.log("runs:");
        for (const run of detail.runs) {
          console.log(
            `- ${run.runId} ${run.status ?? ""} model=${run.model ?? ""} totalTokens=${run.totalTokens ?? ""} duration=${run.durationMs ?? ""}`,
          );
        }
      }
      if (detail.findings.length > 0) {
        console.log("");
        console.log("findings:");
        for (const finding of detail.findings) {
          console.log(`- [${finding.severity}] ${finding.code} ${finding.summary}`);
        }
      }
      console.log("");
      printRecommendations(detail.recommendations);
    });

  monitor
    .command("models")
    .description("List 24h model aggregates")
    .option("--limit <n>", "Maximum models to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const models = params.runtime.queryModels(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ models });
        return;
      }
      for (const model of models) {
        printAggregateSummary(model);
        console.log("");
      }
    });

  monitor
    .command("model")
    .description("Show 24h aggregate detail for one model")
    .argument("<model>", "Model id")
    .option("--json", "Output JSON", false)
    .action((model, opts) => {
      const detail = params.runtime.queryModel(String(model));
      if (!detail) {
        throw new Error(`Model not found: ${model}`);
      }
      if (opts.json) {
        printJson(detail);
        return;
      }
      printAggregateSummary(detail.aggregate);
      if (detail.runs.length > 0) {
        console.log("");
        console.log("runs:");
        for (const run of detail.runs) {
          console.log(
            `- ${run.runId} ${run.status ?? ""} agent=${run.agentId ?? ""} totalTokens=${run.totalTokens ?? ""} duration=${run.durationMs ?? ""}`,
          );
        }
      }
      if (detail.findings.length > 0) {
        console.log("");
        console.log("findings:");
        for (const finding of detail.findings) {
          console.log(`- [${finding.severity}] ${finding.code} ${finding.summary}`);
        }
      }
      console.log("");
      printRecommendations(detail.recommendations);
    });

  monitor
    .command("overview")
    .description("Show monitor overview with recommendations")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const overview = params.runtime.queryOverview();
      if (opts.json) {
        printJson({ overview });
        return;
      }
      printSummary(overview.summary);
      console.log("");
      printHotspotGroups("slowAgents:", overview.hotspots.slowAgents);
      console.log("");
      printHotspotGroups("heavyModels:", overview.hotspots.heavyModels);
      console.log("");
      printHotspotGroups("noisySessions:", overview.hotspots.noisySessions);
      console.log("");
      printRecommendations(overview.recommendations);
    });

  monitor
    .command("summary")
    .description("Show 24h monitor summary")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const summary = params.runtime.querySummary();
      if (opts.json) {
        printJson({ summary });
        return;
      }
      printSummary(summary);
    });

  monitor
    .command("hotspots")
    .description("Show 24h hotspot groups")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const hotspots = params.runtime.queryHotspots();
      if (opts.json) {
        printJson({ hotspots });
        return;
      }
      printHotspotGroups("slowAgents:", hotspots.slowAgents);
      console.log("");
      printHotspotGroups("heavyModels:", hotspots.heavyModels);
      console.log("");
      printHotspotGroups("noisySessions:", hotspots.noisySessions);
    });

  monitor
    .command("traces")
    .description("List recent traces")
    .option("--limit <n>", "Maximum traces to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const traces = params.runtime.queryRecentTraces(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ traces });
        return;
      }
      for (const trace of traces) {
        printTraceSummary(trace);
        console.log("");
      }
    });

  monitor
    .command("trace")
    .description("Show trace detail")
    .argument("<traceId>", "Trace id")
    .option("--json", "Output JSON", false)
    .action((traceId, opts) => {
      const detail = params.runtime.queryTraceDetail(String(traceId));
      if (!detail) {
        throw new Error(`Trace not found: ${traceId}`);
      }
      if (opts.json) {
        printJson(detail);
        return;
      }
      printTraceSummary({
        ...detail.trace,
        durationMs:
          detail.trace.endAt != null ? detail.trace.endAt - detail.trace.startAt : null,
      });
      console.log("");
      console.log("steps:");
      for (const step of detail.steps) {
        console.log(
          `- ${step.stepOrder} ${step.stepName} ${step.status} start=${step.startAt} end=${step.endAt ?? ""} duration=${step.durationMs ?? ""}`,
        );
      }
      if (detail.runs.length > 0) {
        console.log("");
        console.log("runs:");
        for (const run of detail.runs) {
          console.log(
            `- ${run.runId} ${run.status ?? ""} provider=${run.provider ?? ""} model=${run.model ?? ""} totalTokens=${run.totalTokens ?? ""}`,
          );
        }
      }
      if (detail.toolCalls.length > 0) {
        console.log("");
        console.log("toolCalls:");
        for (const toolCall of detail.toolCalls) {
          console.log(
            `- ${toolCall.toolCallId} ${toolCall.toolName} ${toolCall.status ?? ""} duration=${toolCall.durationMs ?? ""} error=${toolCall.errorSummary ?? ""}`,
          );
        }
      }
      if (detail.findings.length > 0) {
        console.log("");
        console.log("findings:");
        for (const finding of detail.findings) {
          console.log(`- [${finding.severity}] ${finding.code} ${finding.summary}`);
        }
      }
    });

  monitor
    .command("sessions")
    .description("List recent sessions")
    .option("--limit <n>", "Maximum sessions to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const sessions = params.runtime.queryRecentSessions(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ sessions });
        return;
      }
      for (const session of sessions) {
        printSessionSummary(session);
        console.log("");
      }
    });

  monitor
    .command("runs")
    .description("List recent runs")
    .option("--limit <n>", "Maximum runs to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const runs = params.runtime.queryRecentRuns(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ runs });
        return;
      }
      for (const run of runs) {
        printRunSummary(run);
        console.log("");
      }
    });

  monitor
    .command("run")
    .description("Show run detail")
    .argument("<runId>", "Run id")
    .option("--json", "Output JSON", false)
    .action((runId, opts) => {
      const detail = params.runtime.queryRunDetail(String(runId));
      if (!detail) {
        throw new Error(`Run not found: ${runId}`);
      }
      if (opts.json) {
        printJson(detail);
        return;
      }
      printRunSummary(detail.run);
      if (detail.toolCalls.length > 0) {
        console.log("");
        console.log("toolCalls:");
        for (const toolCall of detail.toolCalls) {
          console.log(
            `- ${toolCall.toolCallId} ${toolCall.toolName} ${toolCall.status ?? ""} duration=${toolCall.durationMs ?? ""} error=${toolCall.errorSummary ?? ""}`,
          );
        }
      }
      if (detail.findings.length > 0) {
        console.log("");
        console.log("findings:");
        for (const finding of detail.findings) {
          console.log(`- [${finding.severity}] ${finding.code} ${finding.summary}`);
        }
      }
    });

  monitor
    .command("session")
    .description("Show session detail")
    .argument("<sessionKey>", "Session key")
    .option("--json", "Output JSON", false)
    .action((sessionKey, opts) => {
      const detail = params.runtime.querySessionDetail(String(sessionKey));
      if (!detail) {
        throw new Error(`Session not found: ${sessionKey}`);
      }
      if (opts.json) {
        printJson(detail);
        return;
      }
      printSessionSummary(detail.session);
      if (detail.runs.length > 0) {
        console.log("");
        console.log("runs:");
        for (const run of detail.runs) {
          console.log(
            `- ${run.runId} ${run.status ?? ""} provider=${run.provider ?? ""} model=${run.model ?? ""} totalTokens=${run.totalTokens ?? ""}`,
          );
        }
      }
      if (detail.findings.length > 0) {
        console.log("");
        console.log("findings:");
        for (const finding of detail.findings) {
          console.log(`- [${finding.severity}] ${finding.code} ${finding.summary}`);
        }
      }
    });

  monitor
    .command("channels")
    .description("List channel health snapshots")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const channels = params.runtime.queryChannelHealth();
      if (opts.json) {
        printJson({ channels });
        return;
      }
      for (const channel of channels) {
        printChannelSummary(channel);
        console.log("");
      }
    });

  monitor
    .command("findings")
    .description("List recent optimization findings")
    .option("--limit <n>", "Maximum findings to return", "20")
    .option("--json", "Output JSON", false)
    .action((opts) => {
      const limit = Number.parseInt(String(opts.limit ?? "20"), 10);
      const findings = params.runtime.queryRecentFindings(Number.isFinite(limit) ? limit : 20);
      if (opts.json) {
        printJson({ findings });
        return;
      }
      for (const finding of findings) {
        printFindingSummary(finding);
        console.log("");
      }
    });

  monitor
    .command("run-findings")
    .description("Show optimization findings for a run")
    .argument("<runId>", "Run id")
    .option("--json", "Output JSON", false)
    .action((runId, opts) => {
      const findings = params.runtime.queryRunFindings(String(runId));
      if (opts.json) {
        printJson({ findings });
        return;
      }
      if (findings.length === 0) {
        console.log(`No findings for run: ${runId}`);
        return;
      }
      for (const finding of findings) {
        printFindingSummary(finding);
        console.log("");
      }
    });

  history
    .command("analyze")
    .description("Analyze history hygiene for a captured run payload or existing session transcript")
    .argument("[runId]", "Run id")
    .option("--run <runId>", "Run id")
    .option("--session <sessionKey>", "Session key")
    .option("--json", "Output JSON", false)
    .action(async (runIdArg, opts) => {
      const target = resolveHistoryTarget({ runIdArg, opts });
      const report =
        target.kind === "run"
          ? await buildRunHistoryHygiene({
              runId: target.id,
              snapshot: requireRunPayloadSnapshot(params.runtime, target.id),
            })
          : await buildSessionHistoryHygiene({
              sessionKey: target.id,
              sessionFile: requireSessionTranscriptFile(
                params.api,
                target.id,
                params.runtime.querySessionDetail(target.id)?.session.agentId ?? undefined,
              ),
            });
      if (opts.json) {
        printJson({ report });
        return;
      }
      printHistoryHygieneReport(report);
    });

  history
    .command("preview")
    .description("Preview history optimization changes for a captured run payload or existing session transcript")
    .argument("[runId]", "Run id")
    .option("--run <runId>", "Run id")
    .option("--session <sessionKey>", "Session key")
    .option("--json", "Output JSON", false)
    .action(async (runIdArg, opts) => {
      const target = resolveHistoryTarget({ runIdArg, opts });
      const preview =
        target.kind === "run"
          ? await buildRunHistoryPreview({
              runId: target.id,
              snapshot: requireRunPayloadSnapshot(params.runtime, target.id),
            })
          : await buildSessionHistoryPreview({
              sessionKey: target.id,
              sessionFile: requireSessionTranscriptFile(
                params.api,
                target.id,
                params.runtime.querySessionDetail(target.id)?.session.agentId ?? undefined,
              ),
            });
      if (opts.json) {
        printJson({ preview });
        return;
      }
      printHistoryPreview(preview);
    });

  history
    .command("rewrite")
    .description("Dry-run or apply a rewrite plan for an existing session transcript")
    .argument("[sessionKey]", "Session key")
    .option("--session <sessionKey>", "Session key")
    .option("--apply", "Write the rewritten transcript back to disk", false)
    .option("--json", "Output JSON", false)
    .action(async (sessionKeyArg, opts) => {
      const target = resolveHistoryTarget({
        runIdArg: sessionKeyArg,
        opts: {
          run: undefined,
          session: opts.session,
        },
      });
      if (target.kind !== "session") {
        throw new Error("History rewrite only supports --session <sessionKey> or <sessionKey>");
      }
      const sessionDetail = params.runtime.querySessionDetail(target.id);
      const sessionFile = requireSessionTranscriptFile(
        params.api,
        target.id,
        sessionDetail?.session.agentId ?? undefined,
      );
      if (!opts.apply) {
        const plan = await buildSessionHistoryRewritePlan({
          sessionKey: target.id,
          sessionFile,
        });
        if (opts.json) {
          printJson({ plan });
          return;
        }
        printHistoryRewritePlan(plan);
        return;
      }
      if (sessionDetail?.session.activeRunCount && sessionDetail.session.activeRunCount > 0) {
        throw new Error(
          `Session has ${sessionDetail.session.activeRunCount} active run(s); wait until it is idle before rewriting transcript history`,
        );
      }
      const result = await applySessionHistoryRewrite({
        sessionKey: target.id,
        sessionFile,
        backup: true,
      });
      if (opts.json) {
        printJson({ result });
        return;
      }
      printHistoryRewriteResult(result);
    });
}
