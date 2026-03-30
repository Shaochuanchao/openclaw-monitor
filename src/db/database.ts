import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseJsonObject, toJson } from "./json.js";
import { queryRun, queryRunDetail, queryTraceDetail } from "./read.js";
import { initMonitorDatabaseSchema } from "./schema.js";
import type {
  MonitorAggregateDetail,
  MonitorAggregateRow,
  MonitorChannelHealthRow,
  MonitorPayloadSnapshotRow,
  MonitorFindingDraft,
  MonitorFindingRow,
  MonitorFindingStats,
  MonitorLlmInteractionRow,
  MonitorCleanupStats,
  MonitorRecentRun,
  MonitorRecentTrace,
  MonitorRunDetail,
  MonitorRunRow,
  MonitorSkillUsageRow,
  MonitorHotspots,
  MonitorSummary,
  MonitorSummaryGroup,
  MonitorSessionDetail,
  MonitorSessionRow,
  MonitorToolEntryRow,
  MonitorToolCallRow,
  MonitorTraceDetail,
  MonitorTraceRow,
  MonitorTraceStepRow,
} from "../types.js";

export class MonitorDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    initMonitorDatabaseSchema(this.db);
  }

  private parsePayloadParts(partsJson: string): MonitorPayloadSnapshotRow["parts"] {
    try {
      const parsed = JSON.parse(partsJson);
      return Array.isArray(parsed) ? (parsed as MonitorPayloadSnapshotRow["parts"]) : [];
    } catch {
      return [];
    }
  }

  close() {
    this.db.close();
  }

  cleanupBefore(cutoffAt: number): MonitorCleanupStats {
    const stats: MonitorCleanupStats = {
      traceSteps: 0,
      toolCalls: 0,
      findings: 0,
      runs: 0,
      traces: 0,
      sessions: 0,
      channelHealth: 0,
      payloadSnapshots: 0,
      payloadFiles: 0,
      payloadBytes: 0,
    };

    stats.traceSteps = Number(
      this.db
        .prepare(
          `
            DELETE FROM trace_steps
            WHERE trace_id IN (
              SELECT trace_id FROM traces WHERE updated_at < ?
            )
          `,
        )
        .run(cutoffAt).changes ?? 0,
    );
    stats.toolCalls = Number(
      this.db.prepare(`DELETE FROM tool_calls WHERE start_at < ?`).run(cutoffAt).changes ?? 0,
    );
    this.db.prepare(`DELETE FROM run_skills WHERE run_id IN (SELECT run_id FROM runs WHERE start_at < ?)`).run(cutoffAt);
    this.db.prepare(`DELETE FROM run_tool_entries WHERE run_id IN (SELECT run_id FROM runs WHERE start_at < ?)`).run(cutoffAt);
    stats.findings = Number(
      this.db.prepare(`DELETE FROM findings WHERE updated_at < ?`).run(cutoffAt).changes ?? 0,
    );
    stats.runs = Number(
      this.db.prepare(`DELETE FROM runs WHERE start_at < ?`).run(cutoffAt).changes ?? 0,
    );
    Number(this.db.prepare(`DELETE FROM llm_interactions WHERE start_at < ?`).run(cutoffAt).changes ?? 0);
    stats.traces = Number(
      this.db.prepare(`DELETE FROM traces WHERE updated_at < ?`).run(cutoffAt).changes ?? 0,
    );
    stats.sessions = Number(
      this.db
        .prepare(`DELETE FROM sessions WHERE updated_at < ? AND active_run_count <= 0`)
        .run(cutoffAt).changes ?? 0,
    );
    stats.channelHealth = Number(
      this.db.prepare(`DELETE FROM channel_health WHERE snapshot_at < ?`).run(cutoffAt).changes ?? 0,
    );
    stats.payloadSnapshots = Number(
      this.db.prepare(`DELETE FROM payload_snapshots WHERE created_at < ?`).run(cutoffAt).changes ?? 0,
    );

    this.db.exec(`PRAGMA wal_checkpoint(TRUNCATE);`);
    return stats;
  }

  upsertPayloadSnapshot(snapshot: MonitorPayloadSnapshotRow) {
    this.db
      .prepare(
        `
          INSERT INTO payload_snapshots (
            run_id, root_path, manifest_path, total_bytes, parts_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(run_id) DO UPDATE SET
            root_path = excluded.root_path,
            manifest_path = excluded.manifest_path,
            total_bytes = excluded.total_bytes,
            parts_json = excluded.parts_json,
            updated_at = excluded.updated_at
        `,
      )
      .run(
        snapshot.runId,
        snapshot.rootPath,
        snapshot.manifestPath,
        snapshot.totalBytes,
        toJson(snapshot.parts) ?? "[]",
        snapshot.createdAt,
        snapshot.updatedAt,
      );
  }

  listPayloadSnapshotsBefore(cutoffAt: number): MonitorPayloadSnapshotRow[] {
    return this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            root_path AS rootPath,
            manifest_path AS manifestPath,
            total_bytes AS totalBytes,
            parts_json AS partsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM payload_snapshots
          WHERE created_at < ?
          ORDER BY created_at ASC
        `,
      )
      .all(cutoffAt)
      .map((row) => {
        const raw = row as Record<string, unknown>;
        return {
          runId: String(raw.runId ?? ""),
          rootPath: String(raw.rootPath ?? ""),
          manifestPath: String(raw.manifestPath ?? ""),
          totalBytes: Number(raw.totalBytes ?? 0),
          parts: this.parsePayloadParts(String(raw.partsJson ?? "[]")),
          createdAt: Number(raw.createdAt ?? 0),
          updatedAt: Number(raw.updatedAt ?? 0),
        };
      }) as MonitorPayloadSnapshotRow[];
  }

  getPayloadSnapshot(runId: string): MonitorPayloadSnapshotRow | null {
    const row = this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            root_path AS rootPath,
            manifest_path AS manifestPath,
            total_bytes AS totalBytes,
            parts_json AS partsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM payload_snapshots
          WHERE run_id = ?
        `,
      )
      .get(runId) as
      | {
          runId: string;
          rootPath: string;
          manifestPath: string;
          totalBytes: number;
          partsJson: string;
          createdAt: number;
          updatedAt: number;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      runId: row.runId,
      rootPath: row.rootPath,
      manifestPath: row.manifestPath,
      totalBytes: row.totalBytes,
      parts: this.parsePayloadParts(row.partsJson ?? "[]"),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  upsertInboundTrace(params: {
    traceId: string;
    requestId: string;
    channel?: string;
    accountId?: string;
    conversationId?: string;
    messageId?: string;
    occurredAt: number;
  }) {
    const now = params.occurredAt;
    this.db
      .prepare(
        `
          INSERT INTO traces (
            trace_id, request_id, channel, account_id, conversation_id, message_id,
            start_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(trace_id) DO UPDATE SET
            request_id = excluded.request_id,
            channel = COALESCE(excluded.channel, traces.channel),
            account_id = COALESCE(excluded.account_id, traces.account_id),
            conversation_id = COALESCE(excluded.conversation_id, traces.conversation_id),
            message_id = COALESCE(excluded.message_id, traces.message_id),
            updated_at = excluded.updated_at
        `,
      )
      .run(
        params.traceId,
        params.requestId,
        params.channel ?? null,
        params.accountId ?? null,
        params.conversationId ?? null,
        params.messageId ?? null,
        now,
        now,
        now,
      );

    this.insertStep({
      traceId: params.traceId,
      stepName: "inbound_received",
      stepOrder: 10,
      status: "success",
      startAt: now,
      endAt: now,
    });
  }

  bindTrace(traceId: string, params: { sessionKey?: string; agentId?: string; occurredAt: number }) {
    this.db
      .prepare(
        `
          UPDATE traces
             SET session_key = COALESCE(?, session_key),
                 agent_id = COALESCE(?, agent_id),
                 updated_at = ?
           WHERE trace_id = ?
        `,
      )
      .run(params.sessionKey ?? null, params.agentId ?? null, params.occurredAt, traceId);

    this.insertStep({
      traceId,
      stepName: "route_resolved",
      stepOrder: 20,
      status: "success",
      startAt: params.occurredAt,
      endAt: params.occurredAt,
      meta: {
        sessionKey: params.sessionKey,
        agentId: params.agentId,
      },
    });
  }

  startRun(params: {
    runId: string;
    traceId: string;
    agentId?: string;
    sessionKey?: string;
    provider: string;
    model: string;
    occurredAt: number;
    systemPromptChars?: number;
    historyChars?: number;
    currentPromptChars?: number;
    promptText?: string;
  }) {
    const now = params.occurredAt;
    this.db
      .prepare(
        `
          INSERT INTO runs (
            run_id, trace_id, agent_id, session_key, provider, model, status, start_at,
            system_prompt_chars, history_chars, current_prompt_chars, prompt_text, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(run_id) DO UPDATE SET
            trace_id = COALESCE(excluded.trace_id, runs.trace_id),
            agent_id = COALESCE(excluded.agent_id, runs.agent_id),
            session_key = COALESCE(excluded.session_key, runs.session_key),
            provider = excluded.provider,
            model = excluded.model,
            system_prompt_chars = COALESCE(excluded.system_prompt_chars, runs.system_prompt_chars),
            history_chars = COALESCE(excluded.history_chars, runs.history_chars),
            current_prompt_chars = COALESCE(excluded.current_prompt_chars, runs.current_prompt_chars),
            prompt_text = COALESCE(excluded.prompt_text, runs.prompt_text),
            updated_at = excluded.updated_at
        `,
      )
      .run(
        params.runId,
        params.traceId,
        params.agentId ?? null,
        params.sessionKey ?? null,
        params.provider,
        params.model,
        now,
        params.systemPromptChars ?? null,
        params.historyChars ?? null,
        params.currentPromptChars ?? null,
        params.promptText ?? null,
        now,
        now,
      );

    this.insertStep({
      traceId: params.traceId,
      stepName: "agent_run_started",
      stepOrder: 40,
      status: "running",
      startAt: now,
      meta: {
        runId: params.runId,
        provider: params.provider,
        model: params.model,
      },
    });
  }

  updateRunUsage(params: {
    runId: string;
    occurredAt: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    totalTokens?: number;
  }) {
    this.db
      .prepare(
        `
          UPDATE runs
             SET input_tokens = COALESCE(?, input_tokens),
                 output_tokens = COALESCE(?, output_tokens),
                 cache_read_tokens = COALESCE(?, cache_read_tokens),
                 cache_write_tokens = COALESCE(?, cache_write_tokens),
                 total_tokens = COALESCE(?, total_tokens),
                 updated_at = ?
           WHERE run_id = ?
        `,
      )
      .run(
        params.inputTokens ?? null,
        params.outputTokens ?? null,
        params.cacheReadTokens ?? null,
        params.cacheWriteTokens ?? null,
        params.totalTokens ?? null,
        params.occurredAt,
        params.runId,
      );
  }

  startLlmInteraction(params: {
    traceId: string;
    runId: string;
    agentId?: string;
    sessionKey?: string;
    provider: string;
    model: string;
    occurredAt: number;
    systemPromptChars?: number;
    historyChars?: number;
    currentPromptChars?: number;
  }) {
    const row = this.db
      .prepare(
        `
          SELECT COALESCE(MAX(attempt_index), 0) AS maxAttempt
          FROM llm_interactions
          WHERE run_id = ?
        `,
      )
      .get(params.runId) as { maxAttempt: number | null } | undefined;
    const attemptIndex = (row?.maxAttempt ?? 0) + 1;

    this.db
      .prepare(
        `
          INSERT INTO llm_interactions (
            trace_id, run_id, agent_id, session_key, provider, model, attempt_index,
            start_at, status, system_prompt_chars, history_chars, current_prompt_chars
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)
        `,
      )
      .run(
        params.traceId,
        params.runId,
        params.agentId ?? null,
        params.sessionKey ?? null,
        params.provider,
        params.model,
        attemptIndex,
        params.occurredAt,
        params.systemPromptChars ?? null,
        params.historyChars ?? null,
        params.currentPromptChars ?? null,
      );
  }

  finishLatestLlmInteraction(params: {
    runId: string;
    occurredAt: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    totalTokens?: number;
  }) {
    const interaction = this.db
      .prepare(
        `
          SELECT interaction_id AS interactionId, start_at AS startAt
          FROM llm_interactions
          WHERE run_id = ?
          ORDER BY attempt_index DESC, interaction_id DESC
          LIMIT 1
        `,
      )
      .get(params.runId) as { interactionId: number; startAt: number } | undefined;
    if (!interaction) {
      return;
    }
    const durationMs =
      typeof interaction.startAt === "number" && params.occurredAt >= interaction.startAt
        ? params.occurredAt - interaction.startAt
        : null;
    this.db
      .prepare(
        `
          UPDATE llm_interactions
             SET end_at = ?,
                 duration_ms = COALESCE(?, duration_ms),
                 status = 'success',
                 input_tokens = COALESCE(?, input_tokens),
                 output_tokens = COALESCE(?, output_tokens),
                 cache_read_tokens = COALESCE(?, cache_read_tokens),
                 cache_write_tokens = COALESCE(?, cache_write_tokens),
                 total_tokens = COALESCE(?, total_tokens)
           WHERE interaction_id = ?
        `,
      )
      .run(
        params.occurredAt,
        durationMs,
        params.inputTokens ?? null,
        params.outputTokens ?? null,
        params.cacheReadTokens ?? null,
        params.cacheWriteTokens ?? null,
        params.totalTokens ?? null,
        interaction.interactionId,
      );
  }

  finishRun(params: {
    runId: string;
    traceId?: string;
    occurredAt: number;
    success: boolean;
    durationMs?: number;
    error?: string;
  }) {
    const status = params.success ? "success" : "error";
    this.db
      .prepare(
        `
          UPDATE runs
             SET status = ?,
                 end_at = ?,
                 duration_ms = COALESCE(?, duration_ms),
                 error_summary = COALESCE(?, error_summary),
                 updated_at = ?
           WHERE run_id = ?
        `,
      )
      .run(
        status,
        params.occurredAt,
        params.durationMs ?? null,
        params.error ?? null,
        params.occurredAt,
        params.runId,
      );

    if (params.traceId) {
      this.insertStep({
        traceId: params.traceId,
        stepName: "agent_run_started",
        stepOrder: 40,
        status,
        startAt: params.occurredAt,
        endAt: params.occurredAt,
        durationMs: params.durationMs,
        errorSummary: params.error,
        meta: {
          runId: params.runId,
        },
      });
    }
  }

  startToolCall(params: {
    toolCallId: string;
    traceId: string;
    runId?: string;
    agentId?: string;
    sessionKey?: string;
    toolName: string;
    occurredAt: number;
    inputSize?: number;
    payloadText?: string;
  }) {
    const meta = params.payloadText ? { inputPayloadText: params.payloadText } : null;
    this.db
      .prepare(
        `
          INSERT INTO tool_calls (
            tool_call_id, trace_id, run_id, agent_id, session_key, tool_name, status,
            start_at, input_size, meta_json
          ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)
          ON CONFLICT(tool_call_id) DO UPDATE SET
            trace_id = COALESCE(excluded.trace_id, tool_calls.trace_id),
            run_id = COALESCE(excluded.run_id, tool_calls.run_id),
            agent_id = COALESCE(excluded.agent_id, tool_calls.agent_id),
            session_key = COALESCE(excluded.session_key, tool_calls.session_key),
            tool_name = excluded.tool_name,
            input_size = COALESCE(excluded.input_size, tool_calls.input_size),
            meta_json = COALESCE(excluded.meta_json, tool_calls.meta_json)
        `,
      )
      .run(
        params.toolCallId,
        params.traceId,
        params.runId ?? null,
        params.agentId ?? null,
        params.sessionKey ?? null,
        params.toolName,
        params.occurredAt,
        params.inputSize ?? null,
        toJson(meta),
      );

    this.insertStep({
      traceId: params.traceId,
      stepName: "tool_call_started",
      stepOrder: 50,
      status: "running",
      startAt: params.occurredAt,
      meta: {
        toolCallId: params.toolCallId,
        toolName: params.toolName,
      },
    });
  }

  finishToolCall(params: {
    toolCallId: string;
    traceId?: string;
    toolName: string;
    occurredAt: number;
    durationMs?: number;
    outputSize?: number;
    isEmptyResult?: boolean;
    error?: string;
    payloadText?: string;
  }) {
    const status = params.error ? "error" : "success";
    const previous = this.db
      .prepare(
        `
          SELECT meta_json AS metaJson
          FROM tool_calls
          WHERE tool_call_id = ?
        `,
      )
      .get(params.toolCallId) as { metaJson: string | null } | undefined;
    const mergedMeta = {
      ...(parseJsonObject(previous?.metaJson) ?? {}),
      ...(params.payloadText ? { outputPayloadText: params.payloadText } : {}),
      ...(params.error ? { errorText: params.error } : {}),
    };
    this.db
      .prepare(
        `
          UPDATE tool_calls
             SET status = ?,
                 end_at = ?,
                 duration_ms = COALESCE(?, duration_ms),
                 output_size = COALESCE(?, output_size),
                 is_empty_result = ?,
                 error_summary = COALESCE(?, error_summary),
                 meta_json = COALESCE(?, meta_json)
           WHERE tool_call_id = ?
        `,
      )
      .run(
        status,
        params.occurredAt,
        params.durationMs ?? null,
        params.outputSize ?? null,
        params.isEmptyResult ? 1 : 0,
        params.error ?? null,
        toJson(Object.keys(mergedMeta).length > 0 ? mergedMeta : null),
        params.toolCallId,
      );

    if (params.traceId) {
      this.insertStep({
        traceId: params.traceId,
        stepName: "tool_call_finished",
        stepOrder: 60,
        status,
        startAt: params.occurredAt,
        endAt: params.occurredAt,
        durationMs: params.durationMs,
        errorSummary: params.error,
        meta: {
          toolCallId: params.toolCallId,
          toolName: params.toolName,
        },
      });
    }
  }

  queueReply(params: {
    traceId: string;
    runId?: string;
    occurredAt: number;
    outputSize?: number;
    previewText?: string;
  }) {
    this.insertStep({
      traceId: params.traceId,
      stepName: "final_reply_queued",
      stepOrder: 90,
      status: "success",
      startAt: params.occurredAt,
      endAt: params.occurredAt,
      meta: {
        runId: params.runId,
        outputSize: params.outputSize ?? null,
        previewText: params.previewText ?? null,
      },
    });
  }

  markReplySent(params: {
    traceId: string;
    occurredAt: number;
    success: boolean;
    error?: string;
    channel?: string;
    accountId?: string;
    conversationId?: string;
    previewText?: string;
    linkedBy?: string;
  }) {
    this.insertStep({
      traceId: params.traceId,
      stepName: "reply_sent",
      stepOrder: 100,
      status: params.success ? "success" : "error",
      startAt: params.occurredAt,
      endAt: params.occurredAt,
      errorSummary: params.error,
      meta: {
        channel: params.channel,
        accountId: params.accountId,
        conversationId: params.conversationId,
        previewText: params.previewText ?? null,
        linkedBy: params.linkedBy ?? null,
      },
    });
  }

  findLatestTraceIdForConversation(params: {
    channel?: string;
    accountId?: string;
    conversationId?: string;
  }): string | null {
    if (!params.channel || !params.conversationId) {
      return null;
    }
    const row = this.db
      .prepare(
        `
          SELECT trace_id AS traceId
          FROM traces
          WHERE channel = ?
            AND conversation_id = ?
            AND (? IS NULL OR account_id = ?)
          ORDER BY updated_at DESC, start_at DESC
          LIMIT 1
        `,
      )
      .get(
        params.channel,
        params.conversationId,
        params.accountId ?? null,
        params.accountId ?? null,
      ) as { traceId: string | null } | undefined;
    return row?.traceId ?? null;
  }

  findLatestTraceIdAwaitingReplySent(params: {
    channel?: string;
    accountId?: string;
    occurredAt: number;
    maxAgeMs?: number;
  }): string | null {
    if (!params.channel) {
      return null;
    }
    const minQueuedAt = params.occurredAt - Math.max(1, params.maxAgeMs ?? 30 * 60 * 1000);
    const row = this.db
      .prepare(
        `
          SELECT queued.trace_id AS traceId
          FROM trace_steps queued
          INNER JOIN traces t
            ON t.trace_id = queued.trace_id
          WHERE queued.step_name = 'final_reply_queued'
            AND queued.start_at BETWEEN ? AND ?
            AND t.channel = ?
            AND (? IS NULL OR t.account_id = ?)
            AND NOT EXISTS (
              SELECT 1
              FROM trace_steps sent
              WHERE sent.trace_id = queued.trace_id
                AND sent.step_name = 'reply_sent'
            )
          ORDER BY queued.start_at DESC
          LIMIT 1
        `,
      )
      .get(
        minQueuedAt,
        params.occurredAt,
        params.channel,
        params.accountId ?? null,
        params.accountId ?? null,
      ) as { traceId: string | null } | undefined;
    return row?.traceId ?? null;
  }

  finishTrace(params: {
    traceId: string;
    occurredAt: number;
    status: string;
    error?: string;
  }) {
    this.db
      .prepare(
        `
          UPDATE traces
             SET end_at = ?,
                 final_status = ?,
                 error_summary = COALESCE(?, error_summary),
                 updated_at = ?
           WHERE trace_id = ?
        `,
      )
      .run(params.occurredAt, params.status, params.error ?? null, params.occurredAt, params.traceId);
  }

  upsertSession(params: {
    sessionKey: string;
    agentId?: string;
    channel?: string;
    accountId?: string;
    lastTraceId?: string;
    lastRunId?: string;
    occurredAt: number;
    historySize?: number;
    contextSize?: number;
    activeRunDelta?: number;
  }) {
    this.db
      .prepare(
        `
          INSERT INTO sessions (
            session_key, agent_id, channel, account_id, last_trace_id, last_run_id,
            last_active_at, active_run_count, history_size, context_size, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(session_key) DO UPDATE SET
            agent_id = COALESCE(excluded.agent_id, sessions.agent_id),
            channel = COALESCE(excluded.channel, sessions.channel),
            account_id = COALESCE(excluded.account_id, sessions.account_id),
            last_trace_id = COALESCE(excluded.last_trace_id, sessions.last_trace_id),
            last_run_id = COALESCE(excluded.last_run_id, sessions.last_run_id),
            last_active_at = excluded.last_active_at,
            active_run_count = MAX(0, sessions.active_run_count + excluded.active_run_count),
            history_size = COALESCE(excluded.history_size, sessions.history_size),
            context_size = COALESCE(excluded.context_size, sessions.context_size),
            updated_at = excluded.updated_at
        `,
      )
      .run(
        params.sessionKey,
        params.agentId ?? null,
        params.channel ?? null,
        params.accountId ?? null,
        params.lastTraceId ?? null,
        params.lastRunId ?? null,
        params.occurredAt,
        params.activeRunDelta ?? 0,
        params.historySize ?? null,
        params.contextSize ?? null,
        params.occurredAt,
      );
  }

  updateChannelInbound(params: { channel: string; accountId?: string; occurredAt: number }) {
    this.db
      .prepare(
        `
          INSERT INTO channel_health (
            channel, account_id, health_status, inbound_count, last_inbound_at, snapshot_at
          ) VALUES (?, ?, 'running', 1, ?, ?)
          ON CONFLICT(channel, account_id) DO UPDATE SET
            health_status = 'running',
            inbound_count = channel_health.inbound_count + 1,
            last_inbound_at = excluded.last_inbound_at,
            snapshot_at = excluded.snapshot_at
        `,
      )
      .run(params.channel, params.accountId ?? null, params.occurredAt, params.occurredAt);
  }

  updateChannelOutbound(params: {
    channel: string;
    accountId?: string;
    occurredAt: number;
    success: boolean;
  }) {
    this.db
      .prepare(
        `
          INSERT INTO channel_health (
            channel, account_id, health_status, outbound_count, success_count, failure_count,
            last_outbound_at, snapshot_at
          ) VALUES (?, ?, 'running', 1, ?, ?, ?, ?)
          ON CONFLICT(channel, account_id) DO UPDATE SET
            health_status = 'running',
            outbound_count = channel_health.outbound_count + 1,
            success_count = channel_health.success_count + excluded.success_count,
            failure_count = channel_health.failure_count + excluded.failure_count,
            last_outbound_at = excluded.last_outbound_at,
            snapshot_at = excluded.snapshot_at
        `,
      )
      .run(
        params.channel,
        params.accountId ?? null,
        params.success ? 1 : 0,
        params.success ? 0 : 1,
        params.occurredAt,
        params.occurredAt,
      );
  }

  setChannelHealth(params: {
    channel: string;
    accountId?: string;
    healthStatus: string;
    occurredAt: number;
  }) {
    this.db
      .prepare(
        `
          INSERT INTO channel_health (channel, account_id, health_status, snapshot_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(channel, account_id) DO UPDATE SET
            health_status = excluded.health_status,
            snapshot_at = excluded.snapshot_at
        `,
      )
      .run(params.channel, params.accountId ?? null, params.healthStatus, params.occurredAt);
  }

  private insertStep(params: {
    traceId: string;
    stepName: string;
    stepOrder: number;
    status: string;
    startAt: number;
    endAt?: number;
    durationMs?: number;
    errorCode?: string;
    errorSummary?: string;
    meta?: unknown;
  }) {
    this.db
      .prepare(
        `
          INSERT INTO trace_steps (
            trace_id, step_name, step_order, status, start_at, end_at, duration_ms,
            error_code, error_summary, meta_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
      )
      .run(
        params.traceId,
        params.stepName,
        params.stepOrder,
        params.status,
        params.startAt,
        params.endAt ?? null,
        params.durationMs ?? null,
        params.errorCode ?? null,
        params.errorSummary ?? null,
        toJson(params.meta),
      );
  }

  getRecentTraces(limit: number): MonitorRecentTrace[] {
    return this.db
      .prepare(
        `
          SELECT
            trace_id AS traceId,
            channel,
            account_id AS accountId,
            session_key AS sessionKey,
            agent_id AS agentId,
            start_at AS startAt,
            end_at AS endAt,
            final_status AS finalStatus,
            CASE
              WHEN end_at IS NOT NULL THEN end_at - start_at
              ELSE NULL
            END AS durationMs
          FROM traces
          ORDER BY start_at DESC
          LIMIT ?
        `,
      )
      .all(limit) as MonitorRecentTrace[];
  }

  getTraceDetail(traceId: string): MonitorTraceDetail | null {
    return queryTraceDetail(this.db, traceId);
  }

  getRecentSessions(limit: number): MonitorSessionRow[] {
    return this.db
      .prepare(
        `
          SELECT
            session_key AS sessionKey,
            agent_id AS agentId,
            channel,
            account_id AS accountId,
            last_trace_id AS lastTraceId,
            last_run_id AS lastRunId,
            last_active_at AS lastActiveAt,
            active_run_count AS activeRunCount,
            queue_depth AS queueDepth,
            history_size AS historySize,
            context_size AS contextSize,
            compaction_count AS compactionCount,
            dedupe_count AS dedupeCount,
            drop_count AS dropCount,
            updated_at AS updatedAt
          FROM sessions
          ORDER BY last_active_at DESC, updated_at DESC
          LIMIT ?
        `,
      )
      .all(limit) as MonitorSessionRow[];
  }

  getRecentRuns(limit: number): MonitorRecentRun[] {
    return this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            trace_id AS traceId,
            agent_id AS agentId,
            session_key AS sessionKey,
            provider,
            model,
            status,
            retry_count AS retryCount,
            start_at AS startAt,
            end_at AS endAt,
            duration_ms AS durationMs,
            input_tokens AS inputTokens,
            output_tokens AS outputTokens,
            cache_read_tokens AS cacheReadTokens,
            cache_write_tokens AS cacheWriteTokens,
            total_tokens AS totalTokens,
            estimated_cost AS estimatedCost,
            system_prompt_chars AS systemPromptChars,
            history_chars AS historyChars,
            current_prompt_chars AS currentPromptChars,
            tool_schema_chars AS toolSchemaChars,
            workspace_chars AS workspaceChars,
            error_code AS errorCode,
            error_summary AS errorSummary
          FROM runs
          ORDER BY start_at DESC, created_at DESC
          LIMIT ?
        `,
      )
      .all(limit) as MonitorRecentRun[];
  }

  getSessionDetail(sessionKey: string): MonitorSessionRow | null {
    return (
      (this.db
        .prepare(
          `
            SELECT
              session_key AS sessionKey,
              agent_id AS agentId,
              channel,
              account_id AS accountId,
              last_trace_id AS lastTraceId,
              last_run_id AS lastRunId,
              last_active_at AS lastActiveAt,
              active_run_count AS activeRunCount,
              queue_depth AS queueDepth,
              history_size AS historySize,
              context_size AS contextSize,
              compaction_count AS compactionCount,
              dedupe_count AS dedupeCount,
              drop_count AS dropCount,
              updated_at AS updatedAt
            FROM sessions
            WHERE session_key = ?
          `,
        )
        .get(sessionKey) as MonitorSessionRow | undefined) ?? null
    );
  }

  getSessionAggregateDetail(sessionKey: string): MonitorSessionDetail | null {
    const session = this.getSessionDetail(sessionKey);
    if (!session) {
      return null;
    }

    const runs = this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            trace_id AS traceId,
            agent_id AS agentId,
            session_key AS sessionKey,
            provider,
            model,
            status,
            retry_count AS retryCount,
            start_at AS startAt,
            end_at AS endAt,
            duration_ms AS durationMs,
            input_tokens AS inputTokens,
            output_tokens AS outputTokens,
            cache_read_tokens AS cacheReadTokens,
            cache_write_tokens AS cacheWriteTokens,
            total_tokens AS totalTokens,
            estimated_cost AS estimatedCost,
            system_prompt_chars AS systemPromptChars,
            history_chars AS historyChars,
            current_prompt_chars AS currentPromptChars,
            tool_schema_chars AS toolSchemaChars,
            workspace_chars AS workspaceChars,
            error_code AS errorCode,
            error_summary AS errorSummary
          FROM runs
          WHERE session_key = ?
          ORDER BY start_at DESC
          LIMIT 20
        `,
      )
      .all(sessionKey) as MonitorRunRow[];

    const findings = this.db
      .prepare(
        `
          SELECT
            finding_id AS findingId,
            trace_id AS traceId,
            run_id AS runId,
            session_key AS sessionKey,
            agent_id AS agentId,
            category,
            severity,
            code,
            title,
            summary,
            stats_json AS statsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM findings
          WHERE session_key = ?
          ORDER BY updated_at DESC, finding_id DESC
          LIMIT 20
        `,
      )
      .all(sessionKey) as MonitorFindingRow[];

    return {
      session,
      runs,
      findings,
    };
  }

  getChannelHealth(): MonitorChannelHealthRow[] {
    return this.db
      .prepare(
        `
          SELECT
            channel,
            account_id AS accountId,
            health_status AS healthStatus,
            inbound_count AS inboundCount,
            outbound_count AS outboundCount,
            success_count AS successCount,
            failure_count AS failureCount,
            last_inbound_at AS lastInboundAt,
            last_outbound_at AS lastOutboundAt,
            snapshot_at AS snapshotAt
          FROM channel_health
          ORDER BY snapshot_at DESC, channel ASC, account_id ASC
        `,
      )
      .all() as MonitorChannelHealthRow[];
  }

  getRecentFindings(limit: number): MonitorFindingRow[] {
    return this.db
      .prepare(
        `
          SELECT
            finding_id AS findingId,
            trace_id AS traceId,
            run_id AS runId,
            session_key AS sessionKey,
            agent_id AS agentId,
            category,
            severity,
            code,
            title,
            summary,
            stats_json AS statsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM findings
          ORDER BY updated_at DESC, finding_id DESC
          LIMIT ?
        `,
      )
      .all(limit) as MonitorFindingRow[];
  }

  getSummary(now: number): MonitorSummary {
    const since = now - 24 * 60 * 60 * 1000;

    const traceRow = this.db
      .prepare(
        `
          SELECT COUNT(*) AS count
          FROM traces
          WHERE start_at >= ?
        `,
      )
      .get(since) as { count: number } | undefined;

    const runRow = this.db
      .prepare(
        `
          SELECT
            COUNT(*) AS runs24h,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errorRuns24h,
            COALESCE(SUM(input_tokens), 0) AS inputTokens24h,
            COALESCE(SUM(output_tokens), 0) AS outputTokens24h,
            COALESCE(SUM(total_tokens), 0) AS totalTokens24h,
            AVG(duration_ms) AS avgRunDurationMs24h
          FROM runs
          WHERE start_at >= ?
        `,
      )
      .get(since) as
      | {
          runs24h: number;
          errorRuns24h: number;
          inputTokens24h: number;
          outputTokens24h: number;
          totalTokens24h: number;
          avgRunDurationMs24h: number | null;
        }
      | undefined;

    const sessionRow = this.db
      .prepare(
        `
          SELECT COUNT(*) AS activeSessions
          FROM sessions
          WHERE active_run_count > 0
        `,
      )
      .get() as { activeSessions: number } | undefined;

    const channelRow = this.db
      .prepare(
        `
          SELECT COUNT(*) AS channelsOnline
          FROM channel_health
          WHERE health_status = 'running'
        `,
      )
      .get() as { channelsOnline: number } | undefined;

    const findingRow = this.db
      .prepare(
        `
          SELECT
            COUNT(*) AS findings24h,
            COALESCE(SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END), 0) AS criticalFindings24h,
            COALESCE(SUM(CASE WHEN severity = 'warning' THEN 1 ELSE 0 END), 0) AS warningFindings24h
          FROM findings
          WHERE updated_at >= ?
        `,
      )
      .get(since) as
      | {
          findings24h: number;
          criticalFindings24h: number;
          warningFindings24h: number;
        }
      | undefined;

    return {
      traces24h: traceRow?.count ?? 0,
      runs24h: runRow?.runs24h ?? 0,
      errorRuns24h: runRow?.errorRuns24h ?? 0,
      activeSessions: sessionRow?.activeSessions ?? 0,
      channelsOnline: channelRow?.channelsOnline ?? 0,
      findings24h: findingRow?.findings24h ?? 0,
      criticalFindings24h: findingRow?.criticalFindings24h ?? 0,
      warningFindings24h: findingRow?.warningFindings24h ?? 0,
      inputTokens24h: runRow?.inputTokens24h ?? 0,
      outputTokens24h: runRow?.outputTokens24h ?? 0,
      totalTokens24h: runRow?.totalTokens24h ?? 0,
      avgRunDurationMs24h: runRow?.avgRunDurationMs24h ?? null,
    };
  }

  getHotspots(now: number): MonitorHotspots {
    const since = now - 24 * 60 * 60 * 1000;

    const slowAgents = this.db
      .prepare(
        `
          SELECT
            COALESCE(agent_id, '(unknown)') AS key,
            COUNT(*) AS runs,
            COALESCE(AVG(duration_ms), 0) AS avgDurationMs,
            COALESCE(SUM(total_tokens), 0) AS totalTokens,
            (
              SELECT COUNT(*)
              FROM findings f
              WHERE f.agent_id = runs.agent_id
                AND f.updated_at >= ?
            ) AS findings
          FROM runs
          WHERE start_at >= ?
          GROUP BY agent_id
          ORDER BY avgDurationMs DESC, runs DESC
          LIMIT 5
        `,
      )
      .all(since, since) as MonitorSummaryGroup[];

    const heavyModels = this.db
      .prepare(
        `
          SELECT
            COALESCE(model, '(unknown)') AS key,
            COUNT(*) AS runs,
            COALESCE(
              (
                SELECT COUNT(*)
                FROM findings f
                JOIN runs r2 ON r2.run_id = f.run_id
                WHERE r2.model = runs.model
                  AND f.updated_at >= ?
              ),
              0
            ) AS findings,
            COALESCE(SUM(total_tokens), 0) AS totalTokens,
            COALESCE(AVG(duration_ms), 0) AS avgDurationMs
          FROM runs
          WHERE start_at >= ?
          GROUP BY model
          ORDER BY totalTokens DESC, avgDurationMs DESC
          LIMIT 5
        `,
      )
      .all(since, since) as MonitorSummaryGroup[];

    const noisySessions = this.db
      .prepare(
        `
          SELECT
            COALESCE(session_key, '(unknown)') AS key,
            COUNT(*) AS runs,
            COALESCE(
              (
                SELECT COUNT(*)
                FROM findings f
                WHERE f.session_key = runs.session_key
                  AND f.updated_at >= ?
              ),
              0
            ) AS findings,
            COALESCE(SUM(total_tokens), 0) AS totalTokens,
            COALESCE(AVG(duration_ms), 0) AS avgDurationMs
          FROM runs
          WHERE start_at >= ?
          GROUP BY session_key
          ORDER BY findings DESC, totalTokens DESC, avgDurationMs DESC
          LIMIT 5
        `,
      )
      .all(since, since) as MonitorSummaryGroup[];

    return {
      slowAgents,
      heavyModels,
      noisySessions,
    };
  }

  getAgentAggregates(now: number, limit: number): MonitorAggregateRow[] {
    const since = now - 24 * 60 * 60 * 1000;
    return this.db
      .prepare(
        `
          SELECT
            COALESCE(r.agent_id, '(unknown)') AS key,
            COUNT(*) AS runs,
            COALESCE(SUM(CASE WHEN r.status = 'error' THEN 1 ELSE 0 END), 0) AS errorRuns,
            COALESCE(
              (
                SELECT COUNT(*)
                FROM findings f
                WHERE COALESCE(f.agent_id, '(unknown)') = COALESCE(r.agent_id, '(unknown)')
                  AND f.updated_at >= ?
              ),
              0
            ) AS findings,
            COALESCE(
              (
                SELECT SUM(CASE WHEN f.severity = 'critical' THEN 1 ELSE 0 END)
                FROM findings f
                WHERE COALESCE(f.agent_id, '(unknown)') = COALESCE(r.agent_id, '(unknown)')
                  AND f.updated_at >= ?
              ),
              0
          ) AS criticalFindings,
          COALESCE(SUM(r.total_tokens), 0) AS totalTokens,
          COALESCE(AVG(r.duration_ms), 0) AS avgDurationMs,
          COALESCE(AVG(r.system_prompt_chars), 0) AS avgSystemPromptChars,
          COALESCE(AVG(r.history_chars), 0) AS avgHistoryChars,
          COALESCE(AVG(r.current_prompt_chars), 0) AS avgCurrentPromptChars,
          MAX(r.start_at) AS lastRunAt
          FROM runs r
          WHERE r.start_at >= ?
          GROUP BY COALESCE(r.agent_id, '(unknown)')
          ORDER BY totalTokens DESC, avgDurationMs DESC, runs DESC
          LIMIT ?
        `,
      )
      .all(since, since, since, limit) as MonitorAggregateRow[];
  }

  getModelAggregates(now: number, limit: number): MonitorAggregateRow[] {
    const since = now - 24 * 60 * 60 * 1000;
    return this.db
      .prepare(
        `
          SELECT
            COALESCE(r.model, '(unknown)') AS key,
            COUNT(*) AS runs,
            COALESCE(SUM(CASE WHEN r.status = 'error' THEN 1 ELSE 0 END), 0) AS errorRuns,
            COALESCE(
              (
                SELECT COUNT(*)
                FROM findings f
                JOIN runs r2 ON r2.run_id = f.run_id
                WHERE COALESCE(r2.model, '(unknown)') = COALESCE(r.model, '(unknown)')
                  AND f.updated_at >= ?
              ),
              0
            ) AS findings,
            COALESCE(
              (
                SELECT SUM(CASE WHEN f.severity = 'critical' THEN 1 ELSE 0 END)
                FROM findings f
                JOIN runs r2 ON r2.run_id = f.run_id
                WHERE COALESCE(r2.model, '(unknown)') = COALESCE(r.model, '(unknown)')
                  AND f.updated_at >= ?
              ),
              0
          ) AS criticalFindings,
          COALESCE(SUM(r.total_tokens), 0) AS totalTokens,
          COALESCE(AVG(r.duration_ms), 0) AS avgDurationMs,
          COALESCE(AVG(r.system_prompt_chars), 0) AS avgSystemPromptChars,
          COALESCE(AVG(r.history_chars), 0) AS avgHistoryChars,
          COALESCE(AVG(r.current_prompt_chars), 0) AS avgCurrentPromptChars,
          MAX(r.start_at) AS lastRunAt
          FROM runs r
          WHERE r.start_at >= ?
          GROUP BY COALESCE(r.model, '(unknown)')
          ORDER BY totalTokens DESC, avgDurationMs DESC, runs DESC
          LIMIT ?
        `,
      )
      .all(since, since, since, limit) as MonitorAggregateRow[];
  }

  getAgentAggregateDetail(agentId: string, now: number): MonitorAggregateDetail | null {
    const aggregates = this.getAgentAggregates(now, 200);
    const aggregate = aggregates.find((row) => row.key === agentId);
    if (!aggregate) {
      return null;
    }
    const runs = this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            trace_id AS traceId,
            agent_id AS agentId,
            session_key AS sessionKey,
            provider,
            model,
            status,
            retry_count AS retryCount,
            start_at AS startAt,
            end_at AS endAt,
            duration_ms AS durationMs,
            input_tokens AS inputTokens,
            output_tokens AS outputTokens,
            cache_read_tokens AS cacheReadTokens,
            cache_write_tokens AS cacheWriteTokens,
            total_tokens AS totalTokens,
            estimated_cost AS estimatedCost,
            system_prompt_chars AS systemPromptChars,
            history_chars AS historyChars,
            current_prompt_chars AS currentPromptChars,
            tool_schema_chars AS toolSchemaChars,
            workspace_chars AS workspaceChars,
            error_code AS errorCode,
            error_summary AS errorSummary
          FROM runs
          WHERE COALESCE(agent_id, '(unknown)') = ?
          ORDER BY start_at DESC
          LIMIT 20
        `,
      )
      .all(agentId) as MonitorRunRow[];
    const findings = this.db
      .prepare(
        `
          SELECT
            finding_id AS findingId,
            trace_id AS traceId,
            run_id AS runId,
            session_key AS sessionKey,
            agent_id AS agentId,
            category,
            severity,
            code,
            title,
            summary,
            stats_json AS statsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM findings
          WHERE COALESCE(agent_id, '(unknown)') = ?
          ORDER BY updated_at DESC
          LIMIT 20
        `,
      )
      .all(agentId) as MonitorFindingRow[];
    const since = now - 24 * 60 * 60 * 1000;
    const topSkills = this.db
      .prepare(
        `
          SELECT
            rs.skill_name AS name,
            SUM(rs.block_chars) AS blockChars
          FROM run_skills rs
          JOIN runs r ON r.run_id = rs.run_id
          WHERE COALESCE(r.agent_id, '(unknown)') = ?
            AND r.start_at >= ?
          GROUP BY rs.skill_name
          ORDER BY blockChars DESC, name ASC
          LIMIT 10
        `,
      )
      .all(agentId, since) as MonitorSkillUsageRow[];
    return { aggregate, runs, findings, topSkills };
  }

  getModelAggregateDetail(model: string, now: number): MonitorAggregateDetail | null {
    const aggregates = this.getModelAggregates(now, 200);
    const aggregate = aggregates.find((row) => row.key === model);
    if (!aggregate) {
      return null;
    }
    const runs = this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            trace_id AS traceId,
            agent_id AS agentId,
            session_key AS sessionKey,
            provider,
            model,
            status,
            retry_count AS retryCount,
            start_at AS startAt,
            end_at AS endAt,
            duration_ms AS durationMs,
            input_tokens AS inputTokens,
            output_tokens AS outputTokens,
            cache_read_tokens AS cacheReadTokens,
            cache_write_tokens AS cacheWriteTokens,
            total_tokens AS totalTokens,
            estimated_cost AS estimatedCost,
            system_prompt_chars AS systemPromptChars,
            history_chars AS historyChars,
            current_prompt_chars AS currentPromptChars,
            tool_schema_chars AS toolSchemaChars,
            workspace_chars AS workspaceChars,
            error_code AS errorCode,
            error_summary AS errorSummary
          FROM runs
          WHERE COALESCE(model, '(unknown)') = ?
          ORDER BY start_at DESC
          LIMIT 20
        `,
      )
      .all(model) as MonitorRunRow[];
    const findings = this.db
      .prepare(
        `
          SELECT
            finding_id AS findingId,
            trace_id AS traceId,
            run_id AS runId,
            session_key AS sessionKey,
            agent_id AS agentId,
            category,
            severity,
            code,
            title,
            summary,
            stats_json AS statsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM findings
          WHERE run_id IN (
            SELECT run_id
            FROM runs
            WHERE COALESCE(model, '(unknown)') = ?
          )
          ORDER BY updated_at DESC
          LIMIT 20
        `,
      )
      .all(model) as MonitorFindingRow[];
    const since = now - 24 * 60 * 60 * 1000;
    const topSkills = this.db
      .prepare(
        `
          SELECT
            rs.skill_name AS name,
            SUM(rs.block_chars) AS blockChars
          FROM run_skills rs
          JOIN runs r ON r.run_id = rs.run_id
          WHERE COALESCE(r.model, '(unknown)') = ?
            AND r.start_at >= ?
          GROUP BY rs.skill_name
          ORDER BY blockChars DESC, name ASC
          LIMIT 10
        `,
      )
      .all(model, since) as MonitorSkillUsageRow[];
    return { aggregate, runs, findings, topSkills };
  }

  getFindingsForRun(runId: string): MonitorFindingRow[] {
    return this.db
      .prepare(
        `
          SELECT
            finding_id AS findingId,
            trace_id AS traceId,
            run_id AS runId,
            session_key AS sessionKey,
            agent_id AS agentId,
            category,
            severity,
            code,
            title,
            summary,
            stats_json AS statsJson,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM findings
          WHERE run_id = ?
          ORDER BY updated_at DESC, finding_id DESC
        `,
      )
      .all(runId) as MonitorFindingRow[];
  }

  getRun(runId: string): MonitorRunRow | null {
    return queryRun(this.db, runId);
  }

  getRunDetail(runId: string): MonitorRunDetail | null {
    return queryRunDetail(
      this.db,
      runId,
      this.getFindingsForRun(runId),
      this.getPayloadSnapshot(runId),
      this.getRunToolEntries(runId),
    );
  }

  getToolStatsForRun(runId: string): MonitorFindingStats {
    const row = this.db
      .prepare(
        `
          SELECT
            COUNT(*) AS toolCallCount,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errorToolCallCount,
            COALESCE(SUM(CASE WHEN is_empty_result = 1 THEN 1 ELSE 0 END), 0) AS emptyToolCallCount,
            COALESCE(SUM(duration_ms), 0) AS totalToolDurationMs,
            AVG(duration_ms) AS averageToolDurationMs
          FROM tool_calls
          WHERE run_id = ?
        `,
      )
      .get(runId) as MonitorFindingStats | undefined;

    return (
      row ?? {
        toolCallCount: 0,
        errorToolCallCount: 0,
        emptyToolCallCount: 0,
        totalToolDurationMs: 0,
        averageToolDurationMs: null,
      }
    );
  }

  replaceFindingsForRun(runId: string, findings: MonitorFindingDraft[], occurredAt: number) {
    this.db.prepare(`DELETE FROM findings WHERE run_id = ?`).run(runId);
    if (findings.length === 0) {
      return;
    }

    const insert = this.db.prepare(
      `
        INSERT INTO findings (
          finding_id,
          trace_id,
          run_id,
          session_key,
          agent_id,
          category,
          severity,
          code,
          title,
          summary,
          stats_json,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );

    for (const finding of findings) {
      insert.run(
        `${runId}:${finding.code}`,
        finding.traceId ?? null,
        finding.runId,
        finding.sessionKey ?? null,
        finding.agentId ?? null,
        finding.category,
        finding.severity,
        finding.code,
        finding.title,
        finding.summary,
        toJson(finding.stats),
        occurredAt,
        occurredAt,
      );
    }
  }

  replaceRunSkills(runId: string, entries: MonitorSkillUsageRow[] | undefined) {
    this.db.prepare(`DELETE FROM run_skills WHERE run_id = ?`).run(runId);
    if (!entries || entries.length === 0) {
      return;
    }
    const insert = this.db.prepare(
      `
        INSERT INTO run_skills (run_id, skill_name, block_chars)
        VALUES (?, ?, ?)
      `,
    );
    for (const entry of entries) {
      if (!entry?.name || !Number.isFinite(entry.blockChars) || entry.blockChars <= 0) {
        continue;
      }
      insert.run(runId, entry.name, entry.blockChars);
    }
  }

  getRunToolEntries(runId: string): MonitorToolEntryRow[] | undefined {
    const rows = this.db
      .prepare(
        `
          SELECT
            run_id AS runId,
            tool_name AS name,
            summary_text AS summaryText,
            summary_chars AS summaryChars,
            schema_text AS schemaText,
            schema_chars AS schemaChars,
            properties_count AS propertiesCount,
            required_keys_json AS requiredKeysJson
          FROM run_tool_entries
          WHERE run_id = ?
          ORDER BY schema_chars DESC, summary_chars DESC, tool_name ASC
        `,
      )
      .all(runId) as Array<
      MonitorToolEntryRow & {
        requiredKeysJson?: string | null;
      }
    >;
    if (rows.length === 0) {
      return undefined;
    }
    return rows.map((row) => {
      let requiredKeys: string[] | undefined;
      if (row.requiredKeysJson) {
        try {
          const parsed = JSON.parse(row.requiredKeysJson);
          requiredKeys = Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : undefined;
        } catch {
          requiredKeys = undefined;
        }
      }
      return {
        runId: row.runId,
        name: row.name,
        summaryText: row.summaryText,
        summaryChars: row.summaryChars,
        schemaText: row.schemaText,
        schemaChars: row.schemaChars,
        propertiesCount: row.propertiesCount,
        requiredKeys,
      };
    });
  }

  replaceRunToolEntries(runId: string, entries: MonitorToolEntryRow[] | undefined) {
    this.db.prepare(`DELETE FROM run_tool_entries WHERE run_id = ?`).run(runId);
    if (!entries || entries.length === 0) {
      return;
    }
    const insert = this.db.prepare(
      `
        INSERT INTO run_tool_entries (
          run_id,
          tool_name,
          summary_text,
          summary_chars,
          schema_text,
          schema_chars,
          properties_count,
          required_keys_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    );
    for (const entry of entries) {
      if (!entry?.name) {
        continue;
      }
      insert.run(
        runId,
        entry.name,
        entry.summaryText ?? null,
        entry.summaryChars,
        entry.schemaText ?? null,
        entry.schemaChars,
        entry.propertiesCount ?? null,
        toJson(entry.requiredKeys) ?? null,
      );
    }
  }
}
