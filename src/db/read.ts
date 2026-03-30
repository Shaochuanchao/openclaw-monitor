import type { DatabaseSync } from "node:sqlite";
import { parseJsonObject } from "./json.js";
import type {
  MonitorFindingRow,
  MonitorLlmInteractionRow,
  MonitorRunDetail,
  MonitorPayloadSnapshotRow,
  MonitorRunRow,
  MonitorToolEntryRow,
  MonitorToolCallRow,
  MonitorTraceDetail,
  MonitorTraceRow,
  MonitorTraceStepRow,
} from "../types.js";

function dedupeToolCalls(toolCalls: MonitorToolCallRow[]): MonitorToolCallRow[] {
  const byId = new Map<string, MonitorToolCallRow>();
  for (const toolCall of toolCalls) {
    const existing = byId.get(toolCall.toolCallId);
    if (!existing) {
      byId.set(toolCall.toolCallId, toolCall);
      continue;
    }
    byId.set(toolCall.toolCallId, {
      ...existing,
      ...toolCall,
      traceId: toolCall.traceId ?? existing.traceId,
      runId: toolCall.runId ?? existing.runId,
      agentId: toolCall.agentId ?? existing.agentId,
      sessionKey: toolCall.sessionKey ?? existing.sessionKey,
      status: toolCall.status ?? existing.status,
      startAt: Math.min(existing.startAt ?? Number.POSITIVE_INFINITY, toolCall.startAt ?? Number.POSITIVE_INFINITY),
      endAt: toolCall.endAt ?? existing.endAt,
      durationMs: toolCall.durationMs ?? existing.durationMs,
      inputSize: toolCall.inputSize ?? existing.inputSize,
      outputSize: toolCall.outputSize ?? existing.outputSize,
      isEmptyResult: toolCall.isEmptyResult || existing.isEmptyResult ? 1 : 0,
      errorCode: toolCall.errorCode ?? existing.errorCode,
      errorSummary: toolCall.errorSummary ?? existing.errorSummary,
      metaJson: toolCall.metaJson ?? existing.metaJson,
    });
  }
  return [...byId.values()].sort((a, b) => (a.startAt ?? 0) - (b.startAt ?? 0));
}

function synthesizeToolCallsFromSteps(
  traceSteps: MonitorTraceStepRow[],
  run: MonitorRunRow,
  existingToolCalls: MonitorToolCallRow[],
): MonitorToolCallRow[] {
  const existingIds = new Set(existingToolCalls.map((toolCall) => toolCall.toolCallId));
  const startedById = new Map<
    string,
    { toolName: string; step: MonitorTraceStepRow; meta: Record<string, unknown> | null }
  >();
  const finishedById = new Map<
    string,
    { toolName: string; step: MonitorTraceStepRow; meta: Record<string, unknown> | null }
  >();

  for (const step of traceSteps) {
    if (step.stepName !== "tool_call_started" && step.stepName !== "tool_call_finished") {
      continue;
    }
    const meta = parseJsonObject(step.metaJson);
    const toolCallId = typeof meta?.toolCallId === "string" ? meta.toolCallId : null;
    const toolName = typeof meta?.toolName === "string" ? meta.toolName : "unknown";
    if (!toolCallId) {
      continue;
    }
    if (step.stepName === "tool_call_started") {
      startedById.set(toolCallId, { toolName, step, meta });
    } else {
      finishedById.set(toolCallId, { toolName, step, meta });
    }
  }

  const synthesized: MonitorToolCallRow[] = [];
  for (const [toolCallId, finished] of finishedById.entries()) {
    if (existingIds.has(toolCallId)) {
      continue;
    }
    const started = startedById.get(toolCallId);
    const durationMs = finished.step.durationMs ?? null;
    const endAt = finished.step.endAt ?? finished.step.startAt ?? null;
    const fallbackStartAt =
      typeof endAt === "number" && typeof durationMs === "number" && durationMs >= 0
        ? Math.max(0, endAt - durationMs)
        : finished.step.startAt;
    synthesized.push({
      toolCallId,
      traceId: run.traceId ?? null,
      runId: run.runId,
      agentId: run.agentId ?? null,
      sessionKey: run.sessionKey ?? null,
      toolName: finished.toolName || started?.toolName || "unknown",
      status: finished.step.status ?? "unknown",
      startAt: started?.step.startAt ?? fallbackStartAt ?? 0,
      endAt,
      durationMs,
      inputSize: null,
      outputSize: null,
      isEmptyResult: 0,
      errorCode: finished.step.errorCode ?? null,
      errorSummary: finished.step.errorSummary ?? null,
      metaJson: JSON.stringify({
        toolCallId,
        toolName: finished.toolName || started?.toolName || "unknown",
        synthesizedFromTraceSteps: true,
      }),
    });
  }

  return synthesized;
}

export function queryRun(db: DatabaseSync, runId: string): MonitorRunRow | null {
  return (
    (db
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
            prompt_text AS promptText,
            tool_schema_chars AS toolSchemaChars,
            workspace_chars AS workspaceChars,
            error_code AS errorCode,
            error_summary AS errorSummary
          FROM runs
          WHERE run_id = ?
        `,
      )
      .get(runId) as MonitorRunRow | undefined) ?? null
  );
}

export function queryTraceDetail(db: DatabaseSync, traceId: string): MonitorTraceDetail | null {
  const trace = db
    .prepare(
      `
        SELECT
          trace_id AS traceId,
          request_id AS requestId,
          channel,
          account_id AS accountId,
          conversation_id AS conversationId,
          session_key AS sessionKey,
          agent_id AS agentId,
          message_id AS messageId,
          start_at AS startAt,
          end_at AS endAt,
          final_status AS finalStatus,
          error_code AS errorCode,
          error_summary AS errorSummary,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM traces
        WHERE trace_id = ?
      `,
    )
    .get(traceId) as MonitorTraceRow | undefined;

  if (!trace) {
    return null;
  }

  const steps = db
    .prepare(
      `
        SELECT
          step_name AS stepName,
          step_order AS stepOrder,
          status,
          start_at AS startAt,
          end_at AS endAt,
          duration_ms AS durationMs,
          error_code AS errorCode,
          error_summary AS errorSummary,
          meta_json AS metaJson
        FROM trace_steps
        WHERE trace_id = ?
        ORDER BY step_order ASC, start_at ASC
      `,
    )
    .all(traceId) as MonitorTraceStepRow[];

  const runs = db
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
        WHERE trace_id = ?
        ORDER BY start_at ASC
      `,
    )
    .all(traceId) as MonitorRunRow[];

  const toolCalls = db
    .prepare(
      `
        SELECT
          tool_call_id AS toolCallId,
          trace_id AS traceId,
          run_id AS runId,
          agent_id AS agentId,
          session_key AS sessionKey,
          tool_name AS toolName,
          status,
          start_at AS startAt,
          end_at AS endAt,
          duration_ms AS durationMs,
          input_size AS inputSize,
          output_size AS outputSize,
          is_empty_result AS isEmptyResult,
          error_code AS errorCode,
          error_summary AS errorSummary,
          meta_json AS metaJson
        FROM tool_calls
        WHERE trace_id = ?
        ORDER BY start_at ASC
      `,
    )
    .all(traceId) as MonitorToolCallRow[];

  const findings = db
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
        WHERE trace_id = ?
        ORDER BY updated_at DESC, finding_id DESC
      `,
    )
    .all(traceId) as MonitorFindingRow[];

  return { trace, steps, runs, toolCalls, findings };
}

export function queryRunDetail(
  db: DatabaseSync,
  runId: string,
  findings: MonitorFindingRow[],
  payloadSnapshot: MonitorPayloadSnapshotRow | null,
  toolEntries: MonitorToolEntryRow[] | undefined,
): MonitorRunDetail | null {
  const run = queryRun(db, runId);
  if (!run) {
    return null;
  }

  const traceSteps = run.traceId
    ? ((db
        .prepare(
          `
            SELECT
              step_name AS stepName,
              step_order AS stepOrder,
              status,
              start_at AS startAt,
              end_at AS endAt,
              duration_ms AS durationMs,
              error_code AS errorCode,
              error_summary AS errorSummary,
              meta_json AS metaJson
            FROM trace_steps
            WHERE trace_id = ?
            ORDER BY step_order ASC, start_at ASC
          `,
        )
        .all(run.traceId) as MonitorTraceStepRow[]) ?? [])
    : [];
  const runStepWindowEnd = run.endAt ?? Number.MAX_SAFE_INTEGER;
  const ingressSteps = ["inbound_received", "route_resolved"]
    .map((stepName) =>
      traceSteps
        .filter((step) => step.stepName === stepName && (step.startAt ?? 0) <= (run.startAt ?? 0))
        .sort((a, b) => (b.startAt ?? 0) - (a.startAt ?? 0))[0] ?? null,
    )
    .filter((step): step is MonitorTraceStepRow => step != null);
  const runScopedSteps = traceSteps.filter((step) => {
    if ((step.stepOrder ?? 0) < 40) {
      return false;
    }
    const stepStart = step.startAt ?? 0;
    if (stepStart < (run.startAt ?? 0) || stepStart > runStepWindowEnd) {
      return false;
    }
    if (step.stepName === "agent_run_started") {
      const meta = parseJsonObject(step.metaJson);
      const metaRunId = typeof meta?.runId === "string" ? meta.runId : null;
      if (metaRunId && metaRunId !== run.runId) {
        return false;
      }
    }
    return true;
  });
  const filteredTraceSteps = [...ingressSteps, ...runScopedSteps].sort(
    (a, b) => (a.stepOrder - b.stepOrder) || ((a.startAt ?? 0) - (b.startAt ?? 0)),
  );

  const toolCalls = db
    .prepare(
      `
        SELECT
          tool_call_id AS toolCallId,
          trace_id AS traceId,
          run_id AS runId,
          agent_id AS agentId,
          session_key AS sessionKey,
          tool_name AS toolName,
          status,
          start_at AS startAt,
          end_at AS endAt,
          duration_ms AS durationMs,
          input_size AS inputSize,
          output_size AS outputSize,
          is_empty_result AS isEmptyResult,
          error_code AS errorCode,
          error_summary AS errorSummary,
          meta_json AS metaJson
        FROM tool_calls
        WHERE run_id = ?
        ORDER BY start_at ASC
      `,
    )
    .all(runId) as MonitorToolCallRow[];
  const traceWindowToolCalls =
    run.traceId == null
      ? []
      : (db
          .prepare(
            `
              SELECT
                tool_call_id AS toolCallId,
                trace_id AS traceId,
                run_id AS runId,
                agent_id AS agentId,
                session_key AS sessionKey,
                tool_name AS toolName,
                status,
                start_at AS startAt,
                end_at AS endAt,
                duration_ms AS durationMs,
                input_size AS inputSize,
                output_size AS outputSize,
                is_empty_result AS isEmptyResult,
                error_code AS errorCode,
                error_summary AS errorSummary,
                meta_json AS metaJson
              FROM tool_calls
              WHERE trace_id = ?
                AND start_at >= ?
                AND start_at <= ?
              ORDER BY start_at ASC
            `,
          )
          .all(run.traceId, run.startAt ?? 0, runStepWindowEnd) as MonitorToolCallRow[]);
  const synthesizedToolCalls = synthesizeToolCallsFromSteps(filteredTraceSteps, run, [
    ...toolCalls,
    ...traceWindowToolCalls,
  ]);
  const mergedToolCalls = dedupeToolCalls([
    ...toolCalls,
    ...traceWindowToolCalls,
    ...synthesizedToolCalls,
  ]);

  const llmInteractions = db
    .prepare(
      `
        SELECT
          interaction_id AS interactionId,
          trace_id AS traceId,
          run_id AS runId,
          agent_id AS agentId,
          session_key AS sessionKey,
          provider,
          model,
          attempt_index AS attemptIndex,
          start_at AS startAt,
          end_at AS endAt,
          duration_ms AS durationMs,
          status,
          system_prompt_chars AS systemPromptChars,
          history_chars AS historyChars,
          current_prompt_chars AS currentPromptChars,
          input_tokens AS inputTokens,
          output_tokens AS outputTokens,
          cache_read_tokens AS cacheReadTokens,
          cache_write_tokens AS cacheWriteTokens,
          total_tokens AS totalTokens
        FROM llm_interactions
        WHERE run_id = ?
        ORDER BY attempt_index ASC, interaction_id ASC
      `,
    )
    .all(runId) as MonitorLlmInteractionRow[];

  return {
    run,
    traceSteps: filteredTraceSteps,
    toolCalls: mergedToolCalls,
    findings,
    llmInteractions,
    payloadSnapshot,
    toolEntries,
  };
}
