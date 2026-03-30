import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { MonitorPluginConfig } from "./config.js";
import { MonitorDatabase } from "./db/database.js";
import { removePayloadSnapshot, savePayloadSnapshot } from "./payload/store.js";
import {
  buildAggregateRecommendations,
  summarizeIncompleteRun,
  buildOverviewRecommendations,
  cloneToolEntries,
  countHistoryChars,
  evaluateRunFindings,
  summarizeUnknown,
} from "./runtime/analysis.js";
import { buildRunDetailView } from "./runtime/detail.js";
import { expandConversationAliases, stableKey, trimText } from "./runtime/helpers.js";
import { loadSessionEntry, loadSessionPromptReport } from "./runtime/session-store.js";
import type {
  AgentContext,
  AgentEndEvent,
  GatewayStartEvent,
  GatewayStopEvent,
  InboundEvent,
  LlmInputEvent,
  LlmOutputEvent,
  MessageContext,
  MessageReceivedEvent,
  MessageSendingEvent,
  MessageSentEvent,
  MessageWriteEvent,
  MonitorEvent,
  MonitorCleanupStats,
  MonitorOverview,
  MonitorStatus,
  PendingInboundTrace,
  RuntimeDeps,
  SessionEndEvent,
  SessionStartEvent,
  ToolContext,
  ToolEndEvent,
  ToolStartEvent,
} from "./types.js";

export function createMonitorRuntime(params: RuntimeDeps & { config: MonitorPluginConfig }) {
  let db: MonitorDatabase | null = null;
  let dbPath: string | null = null;
  let payloadBasePath: string | null = null;
  let diagnosticLogPath: string | null = null;
  let started = false;
  let flushScheduled = false;
  let lastCleanupAt = 0;
  let lastCleanupStats: MonitorCleanupStats | null = null;
  const queue: MonitorEvent[] = [];
  const pendingByConversation = new Map<string, PendingInboundTrace>();
  const lastTraceByConversation = new Map<string, string>();
  const traceBySession = new Map<string, string>();
  const traceByRun = new Map<string, string>();
  const lastRunBySession = new Map<string, string>();

  const config = params.config;

  function resolveDbPath(stateDir?: string) {
    if (config.dbPath) {
      return path.isAbsolute(config.dbPath)
        ? config.dbPath
        : path.join(stateDir ?? params.resolveStateDir(), config.dbPath);
    }
    return path.join(stateDir ?? params.resolveStateDir(), "plugins", "openclaw-monitor", "monitor.sqlite");
  }

  function resolvePayloadBasePath(stateDir?: string) {
    return path.join(stateDir ?? params.resolveStateDir(), "plugins", "openclaw-monitor", "payloads");
  }

  function resolveDiagnosticLogPath(stateDir?: string) {
    return path.join(
      stateDir ?? params.resolveStateDir(),
      "plugins",
      "openclaw-monitor",
      "logs",
      "diagnostics.log",
    );
  }

  function ensureDb(stateDir?: string) {
    const nextPath = resolveDbPath(stateDir);
    if (!db || dbPath !== nextPath) {
      db?.close();
      db = new MonitorDatabase(nextPath);
      dbPath = nextPath;
    }
    payloadBasePath = resolvePayloadBasePath(stateDir);
    diagnosticLogPath = resolveDiagnosticLogPath(stateDir);
    return db;
  }

  let diagnosticLogWriteChain: Promise<void> = Promise.resolve();

  function appendDiagnosticLog(level: "debug" | "info" | "warning", message: string) {
    if (!config.captureDiagnosticLogs) {
      return;
    }
    const targetPath = diagnosticLogPath ?? resolveDiagnosticLogPath();
    const line = `${new Date().toISOString()} [${level}] ${message}\n`;
    diagnosticLogWriteChain = diagnosticLogWriteChain
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(path.dirname(targetPath), { recursive: true });
        await fs.appendFile(targetPath, line, "utf8");
      })
      .catch((error) => {
        params.logger.warn(
          `[openclaw-monitor] failed to append diagnostic log: ${String(error)}`,
        );
      });
  }

  function schedulePayloadSnapshot(paramsForSnapshot: {
    runId: string;
    occurredAt: number;
    provider: string;
    model: string;
    agentId?: string;
    sessionKey?: string;
    systemPrompt: string;
    prompt: string;
    historyMessages: unknown[];
  }) {
    if (!config.captureLlmPayloadFiles) {
      return;
    }
    const baseDir = payloadBasePath ?? resolvePayloadBasePath();
    void savePayloadSnapshot({
      baseDir,
      ...paramsForSnapshot,
    })
      .then((snapshot) => {
        ensureDb().upsertPayloadSnapshot(snapshot);
      })
      .catch((error) => {
        params.logger.warn(
          `[openclaw-monitor] failed to save payload snapshot for run ${paramsForSnapshot.runId}: ${String(error)}`,
        );
      });
  }

  function enqueue(event: MonitorEvent) {
    queue.push(event);
    if (flushScheduled) {
      return;
    }
    flushScheduled = true;
    setTimeout(() => {
      flushScheduled = false;
      flush();
    }, 0);
  }

  function resolveTraceForRun(params: {
    runId?: string;
    sessionKey?: string;
    channelId?: string;
    occurredAt: number;
  }): { traceId: string; isSynthetic: boolean } {
    if (params.runId) {
      const byRun = traceByRun.get(params.runId);
      if (byRun) {
        return { traceId: byRun, isSynthetic: false };
      }
    }
    if (params.sessionKey) {
      const bySession = traceBySession.get(params.sessionKey);
      if (bySession) {
        return { traceId: bySession, isSynthetic: false };
      }
    }

    const now = params.occurredAt;
    const candidates = [...pendingByConversation.values()]
      .filter(
        (entry) =>
          (!params.channelId || entry.channel === params.channelId) &&
          now - entry.occurredAt >= 0 &&
          now - entry.occurredAt <= config.recentTraceWindowMs,
      )
      .sort((a, b) => b.occurredAt - a.occurredAt);
    const next = candidates[0];
    if (!next) {
      const traceId = crypto.randomUUID();
      return { traceId, isSynthetic: true };
    }
    return { traceId: next.traceId, isSynthetic: false };
  }

  function consumePendingTrace(traceId: string) {
    for (const [key, pending] of pendingByConversation.entries()) {
      if (pending.traceId === traceId) {
        pendingByConversation.delete(key);
      }
    }
  }

  function ensureSyntheticTrace(params: {
    traceId: string;
    occurredAt: number;
    channelId?: string;
    sessionKey?: string;
    requestId: string;
  }) {
    enqueue({
      kind: "trace_inbound",
      traceId: params.traceId,
      requestId: params.requestId,
      channel: params.channelId,
      occurredAt: params.occurredAt,
    });
    enqueue({
      kind: "trace_bind",
      traceId: params.traceId,
      sessionKey: params.sessionKey,
      occurredAt: params.occurredAt,
    });
  }

  function bindTrace(traceId: string, sessionKey?: string, runId?: string) {
    if (sessionKey) {
      traceBySession.set(sessionKey, traceId);
    }
    if (runId) {
      traceByRun.set(runId, traceId);
      if (sessionKey) {
        lastRunBySession.set(sessionKey, runId);
      }
    }
  }

  function flush() {
    if (queue.length === 0) {
      return;
    }
    const database = ensureDb();
    const batch = queue.splice(0, queue.length);
    for (const event of batch) {
      switch (event.kind) {
        case "trace_inbound":
          database.upsertInboundTrace({
            traceId: event.traceId,
            requestId: event.requestId,
            channel: event.channel,
            accountId: event.accountId,
            conversationId: event.conversationId,
            messageId: event.messageId,
            occurredAt: event.occurredAt,
          });
          break;
        case "trace_bind":
          database.bindTrace(event.traceId, {
            sessionKey: event.sessionKey,
            agentId: event.agentId,
            occurredAt: event.occurredAt,
          });
          break;
        case "run_start":
          database.startRun({
            runId: event.runId,
            traceId: event.traceId,
            agentId: event.agentId,
            sessionKey: event.sessionKey,
            provider: event.provider,
            model: event.model,
            occurredAt: event.occurredAt,
            systemPromptChars: event.systemPromptChars,
            historyChars: event.historyChars,
            currentPromptChars: event.currentPromptChars,
            promptText: event.promptText,
          });
          database.startLlmInteraction({
            traceId: event.traceId,
            runId: event.runId,
            agentId: event.agentId,
            sessionKey: event.sessionKey,
            provider: event.provider,
            model: event.model,
            occurredAt: event.occurredAt,
            systemPromptChars: event.systemPromptChars,
            historyChars: event.historyChars,
            currentPromptChars: event.currentPromptChars,
          });
          break;
        case "run_usage":
          database.updateRunUsage({
            runId: event.runId,
            occurredAt: event.occurredAt,
            inputTokens: event.inputTokens,
            outputTokens: event.outputTokens,
            cacheReadTokens: event.cacheReadTokens,
            cacheWriteTokens: event.cacheWriteTokens,
            totalTokens: event.totalTokens,
          });
          database.finishLatestLlmInteraction({
            runId: event.runId,
            occurredAt: event.occurredAt,
            inputTokens: event.inputTokens,
            outputTokens: event.outputTokens,
            cacheReadTokens: event.cacheReadTokens,
            cacheWriteTokens: event.cacheWriteTokens,
            totalTokens: event.totalTokens,
          });
          break;
        case "run_end":
          {
            const promptReport = loadSessionPromptReport(params, event.sessionKey, event.agentId);
            database.replaceRunSkills(event.runId, promptReport?.skills?.entries);
          }
          database.finishRun({
            runId: event.runId,
            traceId: event.traceId,
            occurredAt: event.occurredAt,
            success: event.success,
            durationMs: event.durationMs,
            error: event.error,
          });
          if (event.traceId) {
            database.finishTrace({
              traceId: event.traceId,
              occurredAt: event.occurredAt,
              status: event.success ? "success" : "error",
              error: event.error,
            });
          }
          {
            const run = database.getRun(event.runId);
            if (run) {
              const toolStats = database.getToolStatsForRun(event.runId);
              const findings = evaluateRunFindings({ run, toolStats });
              database.replaceFindingsForRun(event.runId, findings, event.occurredAt);
            }
          }
          break;
        case "tool_start":
          database.startToolCall({
            toolCallId: event.toolCallId,
            traceId: event.traceId,
            runId: event.runId,
            agentId: event.agentId,
            sessionKey: event.sessionKey,
            toolName: event.toolName,
            occurredAt: event.occurredAt,
            inputSize: event.inputSize,
            payloadText: event.payloadText,
          });
          break;
        case "tool_end":
          database.finishToolCall({
            toolCallId: event.toolCallId,
            traceId: event.traceId,
            toolName: event.toolName,
            occurredAt: event.occurredAt,
            durationMs: event.durationMs,
            outputSize: event.outputSize,
            isEmptyResult: event.isEmptyResult,
            error: event.error,
            payloadText: event.payloadText,
          });
          break;
        case "reply_queued":
          database.queueReply({
            traceId: event.traceId,
            runId: event.runId,
            occurredAt: event.occurredAt,
            outputSize: event.outputSize,
            previewText: event.previewText,
          });
          break;
        case "reply_sent":
          database.markReplySent({
            traceId: event.traceId,
            occurredAt: event.occurredAt,
            success: event.success,
            error: event.error,
            conversationId: event.conversationId,
            channel: event.channel,
            accountId: event.accountId,
            previewText: event.previewText,
          });
          break;
        case "session_seen":
          database.upsertSession({
            sessionKey: event.sessionKey,
            agentId: event.agentId,
            channel: event.channel,
            accountId: event.accountId,
            lastTraceId: event.lastTraceId,
            lastRunId: event.lastRunId,
            occurredAt: event.occurredAt,
            historySize: event.historySize,
            contextSize: event.contextSize,
            activeRunDelta: event.activeRunDelta,
          });
          break;
        case "session_end":
          database.upsertSession({
            sessionKey: event.sessionKey,
            occurredAt: event.occurredAt,
            historySize: event.historySize,
            activeRunDelta: event.activeRunDelta,
          });
          break;
        case "channel_inbound":
          database.updateChannelInbound({
            channel: event.channel,
            accountId: event.accountId,
            occurredAt: event.occurredAt,
          });
          break;
        case "channel_outbound":
          database.updateChannelOutbound({
            channel: event.channel,
            accountId: event.accountId,
            occurredAt: event.occurredAt,
            success: event.success,
          });
          break;
        case "channel_gateway":
          database.setChannelHealth({
            channel: event.channel,
            accountId: event.accountId,
            healthStatus: event.healthStatus,
            occurredAt: event.occurredAt,
          });
          break;
      }
    }
    maybeCleanup(database, Date.now());
  }

  function maybeCleanup(database: MonitorDatabase, now: number) {
    if (config.retentionDays <= 0) {
      return;
    }
    if (lastCleanupAt !== 0 && now - lastCleanupAt < config.cleanupIntervalMs) {
      return;
    }
    void runCleanup(database, now);
  }

  async function runCleanup(database: MonitorDatabase, now: number): Promise<MonitorCleanupStats> {
    const cutoffAt = now - config.retentionDays * 24 * 60 * 60 * 1000;
    const snapshots = database.listPayloadSnapshotsBefore(cutoffAt);
    let payloadFiles = 0;
    let payloadBytes = 0;
    for (const snapshot of snapshots) {
      const deleted = await removePayloadSnapshot(snapshot);
      payloadFiles += deleted.filesDeleted;
      payloadBytes += deleted.bytesDeleted;
    }
    const stats = database.cleanupBefore(cutoffAt);
    stats.payloadFiles = payloadFiles;
    stats.payloadBytes = payloadBytes;
    lastCleanupAt = now;
    lastCleanupStats = stats;
    const totalDeletedRows =
      stats.traceSteps +
      stats.toolCalls +
      stats.findings +
      stats.runs +
      stats.traces +
      stats.sessions +
      stats.channelHealth +
      stats.payloadSnapshots;
    if (totalDeletedRows > 0 || stats.payloadFiles > 0 || stats.payloadBytes > 0) {
      params.logger.info(
        `[openclaw-monitor] cleanup deleted ${totalDeletedRows} rows, ` +
          `${stats.payloadFiles} payload files, ${stats.payloadBytes} bytes older than ${config.retentionDays} days`,
      );
    }
    return stats;
  }

  return {
    config,
    updateConfig(nextConfig: MonitorPluginConfig) {
      config.enabled = nextConfig.enabled;
      config.capturePromptText = nextConfig.capturePromptText;
      config.captureToolPayloadText = nextConfig.captureToolPayloadText;
      config.captureLlmPayloadFiles = nextConfig.captureLlmPayloadFiles;
      config.captureDiagnosticLogs = nextConfig.captureDiagnosticLogs;
      config.optimizeFutureTranscriptWrites = nextConfig.optimizeFutureTranscriptWrites;
      config.httpEnabled = nextConfig.httpEnabled;
      config.recentTraceWindowMs = nextConfig.recentTraceWindowMs;
      config.retentionDays = nextConfig.retentionDays;
      config.cleanupIntervalMs = nextConfig.cleanupIntervalMs;
      if (nextConfig.dbPath) {
        config.dbPath = nextConfig.dbPath;
      } else {
        delete config.dbPath;
      }
    },
    async start(stateDir?: string) {
      const database = ensureDb(stateDir);
      await runCleanup(database, Date.now());
      started = true;
      params.logger.info(`[openclaw-monitor] initialized at ${dbPath}`);
    },
    async stop() {
      flush();
      db?.close();
      db = null;
      dbPath = null;
      payloadBasePath = null;
      diagnosticLogPath = null;
      started = false;
      pendingByConversation.clear();
      lastTraceByConversation.clear();
      traceBySession.clear();
      traceByRun.clear();
      lastRunBySession.clear();
    },
    recordInbound(event: InboundEvent) {
      const occurredAt = event.timestamp ?? Date.now();
      const requestId = event.messageId?.trim() || crypto.randomUUID();
      const traceId = crypto.randomUUID();
      const inboundPreview =
        trimText(event.bodyForAgent ?? event.body ?? event.content, true) ?? "";
      const inboundPreviewSnippet =
        inboundPreview.length > 160 ? `${inboundPreview.slice(0, 160)}...` : inboundPreview;
      const pending: PendingInboundTrace = {
        traceId,
        requestId,
        channel: event.channel,
        accountId: event.accountId,
        conversationId: event.conversationId,
        messageId: event.messageId,
        occurredAt,
      };

      const conversationAliases = expandConversationAliases({
        channel: event.channel,
        conversationId: event.conversationId,
      });
      const threadId =
        typeof event.threadId === "string" || typeof event.threadId === "number"
          ? String(event.threadId)
          : undefined;
      for (const conversationAlias of conversationAliases) {
        const conversationKey = stableKey([
          event.channel,
          event.accountId,
          conversationAlias,
          threadId,
        ]);
        if (conversationKey) {
          pendingByConversation.set(conversationKey, pending);
          lastTraceByConversation.set(conversationKey, traceId);
        }
        const baseConversationKey = stableKey([
          event.channel,
          event.accountId,
          conversationAlias,
        ]);
        if (baseConversationKey) {
          pendingByConversation.set(baseConversationKey, pending);
          lastTraceByConversation.set(baseConversationKey, traceId);
        }
      }
      appendDiagnosticLog(
        "info",
        `inbound trace created trace=${traceId} request=${requestId} channel=${event.channel} account=${event.accountId ?? "-"} conversation=${event.conversationId ?? "-"} thread=${typeof event.threadId === "string" || typeof event.threadId === "number" ? String(event.threadId) : "-"} preview=${JSON.stringify(inboundPreviewSnippet)}`,
      );

      enqueue({
        kind: "trace_inbound",
        traceId,
        requestId,
        channel: event.channel,
        accountId: event.accountId,
        conversationId: event.conversationId,
        messageId: event.messageId,
        occurredAt,
        summary: trimText(event.bodyForAgent ?? event.body ?? event.content, config.capturePromptText),
      });
      enqueue({
        kind: "channel_inbound",
        channel: event.channel,
        accountId: event.accountId,
        occurredAt,
      });
    },
    recordLlmInput(event: LlmInputEvent, ctx: AgentContext) {
      const occurredAt = Date.now();
      const resolved = resolveTraceForRun({
        runId: event.runId,
        sessionKey: ctx.sessionKey,
        channelId: ctx.channelId,
        occurredAt,
      });
      const traceId = resolved.traceId;
      if (resolved.isSynthetic) {
        ensureSyntheticTrace({
          traceId,
          occurredAt,
          channelId: ctx.channelId,
          sessionKey: ctx.sessionKey,
          requestId: event.runId,
        });
      } else {
        consumePendingTrace(traceId);
      }
      bindTrace(traceId, ctx.sessionKey, event.runId);
      if (ctx.sessionKey) {
        lastRunBySession.set(ctx.sessionKey, event.runId);
      }
      enqueue({
        kind: "trace_bind",
        traceId,
        sessionKey: ctx.sessionKey,
        agentId: ctx.agentId,
        occurredAt,
      });
      enqueue({
        kind: "run_start",
        traceId,
        runId: event.runId,
        agentId: ctx.agentId,
        sessionKey: ctx.sessionKey,
        provider: event.provider,
        model: event.model,
        occurredAt,
        systemPromptChars: event.systemPrompt?.length,
        historyChars: countHistoryChars(event.historyMessages),
        currentPromptChars: event.prompt.length,
        promptText: trimText(event.prompt, config.capturePromptText),
        systemPromptText: trimText(event.systemPrompt, config.capturePromptText),
      });
      if (event.systemPromptReport?.tools?.entries) {
        ensureDb().replaceRunToolEntries(event.runId, cloneToolEntries(event.systemPromptReport.tools.entries));
      }
      if (event.systemPromptReport?.skills?.entries) {
        ensureDb().replaceRunSkills(event.runId, cloneSkillEntries(event.systemPromptReport.skills.entries));
      }
      if (event.systemPrompt) {
        schedulePayloadSnapshot({
          runId: event.runId,
          occurredAt,
          provider: event.provider,
          model: event.model,
          agentId: ctx.agentId,
          sessionKey: ctx.sessionKey,
          systemPrompt: event.systemPrompt,
          prompt: event.prompt,
          historyMessages: event.historyMessages,
          toolEntries: cloneToolEntries(event.systemPromptReport?.tools?.entries),
        });
      }
      if (ctx.sessionKey) {
        enqueue({
          kind: "session_seen",
          sessionKey: ctx.sessionKey,
          agentId: ctx.agentId,
          channel: ctx.channelId,
          lastTraceId: traceId,
          lastRunId: event.runId,
          occurredAt,
          historySize: event.historyMessages.length,
          contextSize:
            (event.systemPrompt?.length ?? 0) + countHistoryChars(event.historyMessages) + event.prompt.length,
          activeRunDelta: 1,
        });
      }
    },
    recordLlmOutput(event: LlmOutputEvent, ctx: AgentContext) {
      const occurredAt = Date.now();
      const resolved = resolveTraceForRun({
        runId: event.runId,
        sessionKey: ctx.sessionKey,
        channelId: ctx.channelId,
        occurredAt,
      });
      const traceId = resolved.traceId;
      bindTrace(traceId, ctx.sessionKey, event.runId);
      enqueue({
        kind: "run_usage",
        runId: event.runId,
        occurredAt,
        inputTokens: event.usage?.input,
        outputTokens: event.usage?.output,
        cacheReadTokens: event.usage?.cacheRead,
        cacheWriteTokens: event.usage?.cacheWrite,
        totalTokens: event.usage?.total,
      });
    },
    recordToolStart(event: ToolStartEvent, ctx: ToolContext) {
      const occurredAt = Date.now();
      const resolved = resolveTraceForRun({
        runId: event.runId,
        sessionKey: ctx.sessionKey,
        occurredAt,
      });
      const traceId = resolved.traceId;
      if (resolved.isSynthetic) {
        ensureSyntheticTrace({
          traceId,
          occurredAt,
          sessionKey: ctx.sessionKey,
          requestId: event.runId?.trim() || event.toolCallId?.trim() || crypto.randomUUID(),
        });
      }
      bindTrace(traceId, ctx.sessionKey, event.runId);
      enqueue({
        kind: "tool_start",
        traceId,
        runId: event.runId,
        toolCallId: event.toolCallId?.trim() || crypto.randomUUID(),
        toolName: event.toolName,
        agentId: ctx.agentId,
        sessionKey: ctx.sessionKey,
        occurredAt,
        inputSize: summarizeUnknown(event.params, true)?.length,
        payloadText: summarizeUnknown(event.params, config.captureToolPayloadText),
      });
    },
    recordToolEnd(event: ToolEndEvent, ctx: ToolContext) {
      const occurredAt = Date.now();
      const resolved = resolveTraceForRun({
        runId: event.runId,
        sessionKey: ctx.sessionKey,
        occurredAt,
      });
      const traceId = resolved.traceId;
      bindTrace(traceId, ctx.sessionKey, event.runId);
      enqueue({
        kind: "tool_end",
        toolCallId: event.toolCallId?.trim() || crypto.randomUUID(),
        runId: event.runId,
        traceId,
        toolName: event.toolName,
        occurredAt,
        durationMs: event.durationMs,
        outputSize: summarizeUnknown(event.result, true)?.length,
        isEmptyResult: event.result == null,
        error: event.error,
        payloadText: summarizeUnknown(event.result, config.captureToolPayloadText),
      });
    },
    recordFinalReplyQueued(event: MessageWriteEvent, ctx: { agentId?: string; sessionKey?: string }) {
      const occurredAt = Date.now();
      const resolved = resolveTraceForRun({
        sessionKey: ctx.sessionKey,
        occurredAt,
      });
      const traceId = resolved.traceId;
      if (resolved.isSynthetic) {
        ensureSyntheticTrace({
          traceId,
          occurredAt,
          sessionKey: ctx.sessionKey,
          requestId: ctx.sessionKey?.trim() || crypto.randomUUID(),
        });
      }
      bindTrace(traceId, ctx.sessionKey, undefined);
      const queuedPreview =
        trimText(summarizeUnknown(event.message, true), true) ?? "";
      const queuedPreviewSnippet =
        queuedPreview.length > 160 ? `${queuedPreview.slice(0, 160)}...` : queuedPreview;
      appendDiagnosticLog(
        "info",
        `reply_queued trace=${traceId} session=${ctx.sessionKey ?? "-"} agent=${ctx.agentId ?? "-"} synthetic=${resolved.isSynthetic ? "yes" : "no"} preview=${JSON.stringify(queuedPreviewSnippet)}`,
      );
      enqueue({
        kind: "reply_queued",
        traceId,
        sessionKey: ctx.sessionKey,
        agentId: ctx.agentId,
        occurredAt,
        outputSize: summarizeUnknown(event.message, true)?.length,
        previewText: trimText(summarizeUnknown(event.message, config.capturePromptText), config.capturePromptText),
      });
    },
    recordAgentEnd(event: AgentEndEvent, ctx: AgentContext) {
      const occurredAt = Date.now();
      const runId = ctx.sessionKey ? lastRunBySession.get(ctx.sessionKey) : undefined;
      const traceId =
        (runId ? traceByRun.get(runId) : undefined) ??
        resolveTraceForRun({
          sessionKey: ctx.sessionKey,
          occurredAt,
        }).traceId;
      bindTrace(traceId, ctx.sessionKey, runId);
      enqueue({
        kind: "run_end",
        runId: runId ?? crypto.randomUUID(),
        traceId,
        sessionKey: ctx.sessionKey,
        agentId: ctx.agentId,
        occurredAt,
        success: event.success,
        durationMs: event.durationMs,
        error: event.error,
      });
      if (ctx.sessionKey) {
        enqueue({
          kind: "session_end",
          sessionKey: ctx.sessionKey,
          occurredAt,
          historySize: event.messages.length,
          activeRunDelta: -1,
        });
      }
      if (runId) {
        traceByRun.delete(runId);
      }
      if (ctx.sessionKey) {
        lastRunBySession.delete(ctx.sessionKey);
      }
    },
    recordSessionStart(event: SessionStartEvent, ctx: { sessionKey?: string; agentId?: string }) {
      const sessionKey = event.sessionKey ?? ctx.sessionKey;
      if (!sessionKey) {
        return;
      }
      enqueue({
        kind: "session_seen",
        sessionKey,
        agentId: ctx.agentId,
        occurredAt: Date.now(),
      });
    },
    recordSessionEnd(event: SessionEndEvent, ctx: { sessionKey?: string; agentId?: string }) {
      const sessionKey = event.sessionKey ?? ctx.sessionKey;
      if (!sessionKey) {
        return;
      }
      enqueue({
        kind: "session_end",
        sessionKey,
        occurredAt: Date.now(),
        historySize: event.messageCount,
      });
    },
    recordMessageReceived(event: MessageReceivedEvent, ctx: MessageContext) {
      const preview = trimText(event.content, true) ?? "";
      const previewSnippet = preview.length > 160 ? `${preview.slice(0, 160)}...` : preview;
      const message = `message_received channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} from=${event.from} preview=${JSON.stringify(previewSnippet)}`;
      params.logger.info(`[openclaw-monitor] ${message}`);
      appendDiagnosticLog("info", message);
    },
    recordMessageSending(event: MessageSendingEvent, ctx: MessageContext) {
      const preview = trimText(event.content, true) ?? "";
      const previewSnippet = preview.length > 160 ? `${preview.slice(0, 160)}...` : preview;
      const message = `message_sending channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} to=${event.to} preview=${JSON.stringify(previewSnippet)}`;
      params.logger.info(`[openclaw-monitor] ${message}`);
      appendDiagnosticLog("info", message);
    },
    recordMessageSent(event: MessageSentEvent, ctx: MessageContext) {
      const occurredAt = Date.now();
      const conversationAliases = expandConversationAliases({
        channel: ctx.channelId,
        conversationId: ctx.conversationId,
      });
      const baseConversationId =
        typeof ctx.conversationId === "string" && ctx.conversationId.includes(":topic:")
          ? ctx.conversationId.slice(0, ctx.conversationId.indexOf(":topic:"))
          : ctx.conversationId;
      const baseConversationAliases = expandConversationAliases({
        channel: ctx.channelId,
        conversationId: baseConversationId,
      });
      const traceByConversation =
        conversationAliases
          .map((conversationAlias) => {
            const conversationKey = stableKey([ctx.channelId, ctx.accountId, conversationAlias]);
            return (
              (conversationKey ? lastTraceByConversation.get(conversationKey) : undefined) ??
              ensureDb().findLatestTraceIdForConversation({
                channel: ctx.channelId,
                accountId: ctx.accountId,
                conversationId: conversationAlias,
              })
            );
          })
          .find(Boolean) ?? null;
      const traceByBaseConversation =
        traceByConversation ||
        (baseConversationAliases
          .map((conversationAlias) => {
            const baseConversationKey = stableKey([ctx.channelId, ctx.accountId, conversationAlias]);
            return (
              (baseConversationKey ? lastTraceByConversation.get(baseConversationKey) : undefined) ??
              ensureDb().findLatestTraceIdForConversation({
                channel: ctx.channelId,
                accountId: ctx.accountId,
                conversationId: conversationAlias,
              })
            );
          })
          .find(Boolean) ?? null);
      const traceByAwaitingReply =
        traceByBaseConversation ||
        ensureDb().findLatestTraceIdAwaitingReplySent({
          channel: ctx.channelId,
          accountId: ctx.accountId,
          occurredAt,
        });
      const traceId = traceByAwaitingReply ?? null;
      const linkedBy = traceByConversation
        ? "conversation"
        : traceByBaseConversation
          ? "baseConversation"
          : traceByAwaitingReply
            ? "awaitingReplyFallback"
            : undefined;
      if (traceId) {
        const preview = trimText(event.content, true) ?? "";
        const previewSnippet = preview.length > 160 ? `${preview.slice(0, 160)}...` : preview;
        if (linkedBy === "conversation") {
          const message = `message_sent linked by conversation trace=${traceId} channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} preview=${JSON.stringify(previewSnippet)}`;
          params.logger.debug?.(`[openclaw-monitor] ${message}`);
          appendDiagnosticLog("debug", message);
        } else if (linkedBy === "baseConversation") {
          const message = `message_sent linked by baseConversation trace=${traceId} channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} baseConversation=${baseConversationId ?? "-"} preview=${JSON.stringify(previewSnippet)}`;
          params.logger.info(`[openclaw-monitor] ${message}`);
          appendDiagnosticLog("info", message);
        } else if (linkedBy === "awaitingReplyFallback") {
          const message = `message_sent linked by awaitingReplyFallback trace=${traceId} channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} preview=${JSON.stringify(previewSnippet)}`;
          params.logger.warn(`[openclaw-monitor] ${message}`);
          appendDiagnosticLog("warning", message);
        }
      } else {
        const preview = trimText(event.content, true) ?? "";
        const previewSnippet = preview.length > 160 ? `${preview.slice(0, 160)}...` : preview;
        const message = `message_sent could not be linked to a trace channel=${ctx.channelId} account=${ctx.accountId ?? "-"} conversation=${ctx.conversationId ?? "-"} baseConversation=${baseConversationId ?? "-"} preview=${JSON.stringify(previewSnippet)}`;
        params.logger.warn(`[openclaw-monitor] ${message}`);
        appendDiagnosticLog("warning", message);
      }
      if (traceId) {
        for (const conversationAlias of conversationAliases) {
          const conversationKey = stableKey([ctx.channelId, ctx.accountId, conversationAlias]);
          if (conversationKey) {
            lastTraceByConversation.set(conversationKey, traceId);
          }
        }
        for (const conversationAlias of baseConversationAliases) {
          const baseConversationKey = stableKey([ctx.channelId, ctx.accountId, conversationAlias]);
          if (baseConversationKey) {
            lastTraceByConversation.set(baseConversationKey, traceId);
          }
        }
      }
      if (traceId) {
        enqueue({
          kind: "reply_sent",
          traceId,
          occurredAt,
          success: event.success,
          error: event.error,
          conversationId: ctx.conversationId,
          channel: ctx.channelId,
          accountId: ctx.accountId,
          previewText: trimText(event.content, config.capturePromptText),
          linkedBy,
        });
      }
      enqueue({
        kind: "channel_outbound",
        channel: ctx.channelId,
        accountId: ctx.accountId,
        occurredAt,
        success: event.success,
      });
    },
    recordGatewayStart(_event: GatewayStartEvent) {
      enqueue({
        kind: "channel_gateway",
        channel: "gateway",
        occurredAt: Date.now(),
        healthStatus: "running",
      });
    },
    recordGatewayStop(_event: GatewayStopEvent) {
      enqueue({
        kind: "channel_gateway",
        channel: "gateway",
        occurredAt: Date.now(),
        healthStatus: "stopped",
      });
    },
    queryRecentTraces(limit: number) {
      const database = ensureDb();
      flush();
      return database.getRecentTraces(Math.max(1, Math.min(limit, 200)));
    },
    queryTraceDetail(traceId: string) {
      const database = ensureDb();
      flush();
      return database.getTraceDetail(traceId);
    },
    queryRecentSessions(limit: number) {
      const database = ensureDb();
      flush();
      return database.getRecentSessions(Math.max(1, Math.min(limit, 200)));
    },
    queryRecentRuns(limit: number) {
      const database = ensureDb();
      flush();
      return database.getRecentRuns(Math.max(1, Math.min(limit, 200))).map((run) => {
        if (run.endAt != null && run.status && run.status !== "running") {
          return run;
        }
        const detail = database.getRunDetail(run.runId);
        if (!detail) {
          return run;
        }
        const diagnosis = summarizeIncompleteRun({
          detail,
          occurredAt: Date.now(),
        });
        if (!diagnosis) {
          return run;
        }
        return {
          ...run,
          statusHint: diagnosis.summary,
          statusHintCode: diagnosis.code,
          statusHintSeverity: diagnosis.severity,
        };
      });
    },
    querySessionDetail(sessionKey: string) {
      const database = ensureDb();
      flush();
      return database.getSessionAggregateDetail(sessionKey);
    },
    queryRunDetail(runId: string) {
      const database = ensureDb();
      flush();
      const detail = database.getRunDetail(runId);
      if (!detail) {
        return null;
      }
      const promptReport = loadSessionPromptReport(
        params,
        detail.run.sessionKey ?? undefined,
        detail.run.agentId ?? undefined,
      );
      const sessionEntry = loadSessionEntry(
        params,
        detail.run.sessionKey ?? undefined,
        detail.run.agentId ?? undefined,
      );
      return buildRunDetailView({
        detail,
        promptReport,
        sessionEntry,
        occurredAt: Date.now(),
        runId,
        getToolStatsForRun: (targetRunId) => database.getToolStatsForRun(targetRunId),
      });
    },
    queryChannelHealth() {
      const database = ensureDb();
      flush();
      return database.getChannelHealth();
    },
    queryRecentFindings(limit: number) {
      const database = ensureDb();
      flush();
      return database.getRecentFindings(Math.max(1, Math.min(limit, 200)));
    },
    querySummary() {
      const database = ensureDb();
      flush();
      return database.getSummary(Date.now());
    },
    queryHotspots() {
      const database = ensureDb();
      flush();
      return database.getHotspots(Date.now());
    },
    queryOverview(): MonitorOverview {
      const database = ensureDb();
      flush();
      const now = Date.now();
      const summary = database.getSummary(now);
      const hotspots = database.getHotspots(now);
      const agents = database.getAgentAggregates(now, 20);
      const models = database.getModelAggregates(now, 20);
      return {
        summary,
        hotspots,
        recommendations: buildOverviewRecommendations({ summary, hotspots, agents, models }),
      };
    },
    queryAgents(limit: number) {
      const database = ensureDb();
      flush();
      return database.getAgentAggregates(Date.now(), Math.max(1, Math.min(limit, 200)));
    },
    queryAgent(agentId: string) {
      const database = ensureDb();
      flush();
      const detail = database.getAgentAggregateDetail(agentId, Date.now());
      if (!detail) {
        return null;
      }
      return {
        ...detail,
        recommendations: buildAggregateRecommendations({
          kind: "agent",
          aggregate: detail.aggregate,
        }),
      };
    },
    queryModels(limit: number) {
      const database = ensureDb();
      flush();
      return database.getModelAggregates(Date.now(), Math.max(1, Math.min(limit, 200)));
    },
    queryModel(model: string) {
      const database = ensureDb();
      flush();
      const detail = database.getModelAggregateDetail(model, Date.now());
      if (!detail) {
        return null;
      }
      return {
        ...detail,
        recommendations: buildAggregateRecommendations({
          kind: "model",
          aggregate: detail.aggregate,
        }),
      };
    },
    queryRunFindings(runId: string) {
      const database = ensureDb();
      flush();
      return database.getFindingsForRun(runId);
    },
    queryStatus(): MonitorStatus {
      return {
        started,
        dbPath,
        payloadBasePath,
        diagnosticLogPath,
        retentionDays: config.retentionDays,
        cleanupIntervalMs: config.cleanupIntervalMs,
        recentTraceWindowMs: config.recentTraceWindowMs,
        capturePromptText: config.capturePromptText,
        captureToolPayloadText: config.captureToolPayloadText,
        captureLlmPayloadFiles: config.captureLlmPayloadFiles,
        captureDiagnosticLogs: config.captureDiagnosticLogs,
        optimizeFutureTranscriptWrites: config.optimizeFutureTranscriptWrites,
        httpEnabled: config.httpEnabled,
        lastCleanupAt: lastCleanupAt || null,
        lastCleanupStats,
      };
    },
    runCleanupNow() {
      const database = ensureDb();
      flush();
      return runCleanup(database, Date.now());
    },
    get started() {
      return started;
    },
  };
}
