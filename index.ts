import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { registerMonitorCli } from "./src/cli.js";
import { parseMonitorPluginConfig } from "./src/config.js";
import { createFutureTranscriptWriteOptimizer } from "./src/history/future-writes.js";
import { buildRunHistoryHygiene, buildRunHistoryPreview } from "./src/history/service.js";
import { readPayloadSnapshotPart } from "./src/payload/reader.js";
import { createMonitorRuntime } from "./src/runtime.js";
import { readMonitorUiAsset, renderMonitorUi } from "./src/ui.js";

function definePluginEntry(params: {
  id: string;
  name: string;
  description: string;
  register: (api: OpenClawPluginApi) => void;
}) {
  return params;
}

function writeJson(res: ServerResponse, statusCode: number, body: unknown) {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(`${JSON.stringify(body, null, 2)}\n`);
}

function writeHtml(res: ServerResponse, statusCode: number, body: string) {
  res.statusCode = statusCode;
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

function writeText(
  res: ServerResponse,
  statusCode: number,
  contentType: string,
  body: string,
) {
  res.statusCode = statusCode;
  res.setHeader("content-type", contentType);
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? ({ ...value } as Record<string, unknown>)
    : {};
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > 128 * 1024) {
      throw new Error("request body too large");
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function extractEditableMonitorConfig(raw: unknown) {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    capturePromptText: cfg.capturePromptText,
    captureToolPayloadText: cfg.captureToolPayloadText,
    captureLlmPayloadFiles: cfg.captureLlmPayloadFiles,
    captureDiagnosticLogs: cfg.captureDiagnosticLogs,
    optimizeFutureTranscriptWrites: cfg.optimizeFutureTranscriptWrites,
    recentTraceWindowMs: cfg.recentTraceWindowMs,
    retentionDays: cfg.retentionDays,
    cleanupIntervalMs: cfg.cleanupIntervalMs,
  };
}

async function saveMonitorPluginConfig(
  api: OpenClawPluginApi,
  runtime: ReturnType<typeof createMonitorRuntime>,
  rawPatch: unknown,
) {
  const currentConfig = api.runtime.config.loadConfig();
  const nextConfig = asObject(currentConfig);
  const plugins = asObject(nextConfig.plugins);
  const entries = asObject(plugins.entries);
  const currentEntry = asObject(entries["openclaw-monitor"]);
  const mergedRawConfig = {
    ...asObject(currentEntry.config),
    ...extractEditableMonitorConfig(rawPatch),
  };
  const parsedPluginConfig = parseMonitorPluginConfig(mergedRawConfig);
  const nextPluginConfig = {
    ...asObject(currentEntry.config),
    capturePromptText: parsedPluginConfig.capturePromptText,
    captureToolPayloadText: parsedPluginConfig.captureToolPayloadText,
    captureLlmPayloadFiles: parsedPluginConfig.captureLlmPayloadFiles,
    captureDiagnosticLogs: parsedPluginConfig.captureDiagnosticLogs,
    optimizeFutureTranscriptWrites: parsedPluginConfig.optimizeFutureTranscriptWrites,
    recentTraceWindowMs: parsedPluginConfig.recentTraceWindowMs,
    retentionDays: parsedPluginConfig.retentionDays,
    cleanupIntervalMs: parsedPluginConfig.cleanupIntervalMs,
  };

  entries["openclaw-monitor"] = {
    ...currentEntry,
    config: nextPluginConfig,
  };
  plugins.entries = entries;
  nextConfig.plugins = plugins;

  await api.runtime.config.writeConfigFile(nextConfig);
  runtime.updateConfig(parseMonitorPluginConfig(nextPluginConfig));
  return runtime.queryStatus();
}

async function handleHttpRoute(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: ReturnType<typeof createMonitorRuntime>,
  api: OpenClawPluginApi,
) {
  const method = (req.method ?? "GET").toUpperCase();

  if (method === "POST") {
    const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    if (pathname === "/plugins/openclaw-monitor/settings") {
      try {
        const body = await readJsonBody(req);
        const status = await saveMonitorPluginConfig(api, runtime, body);
        writeJson(res, 200, { ok: true, status });
      } catch (error) {
        writeJson(res, 400, {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return true;
    }
    writeJson(res, 405, { error: "method not allowed" });
    return true;
  }

  if (!runtime.config.httpEnabled) {
    writeJson(res, 404, { error: "monitor HTTP routes disabled" });
    return true;
  }

  if (method !== "GET") {
    writeJson(res, 405, { error: "method not allowed" });
    return true;
  }

  const parsed = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

  const assetMatch = pathname.match(/^\/plugins\/openclaw-monitor\/assets\/([^/]+)$/);
  if (assetMatch) {
    const assetName = decodeURIComponent(assetMatch[1] ?? "").trim();
    const asset = readMonitorUiAsset(assetName);
    if (!asset) {
      writeJson(res, 404, { error: "asset not found" });
      return true;
    }
    writeText(res, 200, asset.contentType, asset.body);
    return true;
  }

  const detailMatch = pathname.match(/^\/plugins\/openclaw-monitor\/detail\/([^/]+)\/(.+)$/);
  if (detailMatch) {
    const kind = decodeURIComponent(detailMatch[1] ?? "").trim();
    const id = decodeURIComponent(detailMatch[2] ?? "").trim();
    if (!kind || !id) {
      writeJson(res, 400, { error: "detail kind and id required" });
      return true;
    }
    writeHtml(res, 200, renderMonitorUi("/plugins/openclaw-monitor", { kind, id }));
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor" || pathname === "/plugins/openclaw-monitor/ui") {
    writeHtml(res, 200, renderMonitorUi("/plugins/openclaw-monitor"));
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/traces") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const traces = runtime.queryRecentTraces(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { traces });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/summary") {
    const summary = runtime.querySummary();
    writeJson(res, 200, { summary });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/status") {
    const status = runtime.queryStatus();
    writeJson(res, 200, { status });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/settings") {
    const status = runtime.queryStatus();
    writeJson(res, 200, {
      settings: {
        capturePromptText: status.capturePromptText,
        captureToolPayloadText: status.captureToolPayloadText,
        captureLlmPayloadFiles: status.captureLlmPayloadFiles,
        captureDiagnosticLogs: status.captureDiagnosticLogs,
        optimizeFutureTranscriptWrites: status.optimizeFutureTranscriptWrites,
        recentTraceWindowMs: status.recentTraceWindowMs,
        retentionDays: status.retentionDays,
        cleanupIntervalMs: status.cleanupIntervalMs,
      },
    });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/overview") {
    const overview = runtime.queryOverview();
    writeJson(res, 200, { overview });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/hotspots") {
    const hotspots = runtime.queryHotspots();
    writeJson(res, 200, { hotspots });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/sessions") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const sessions = runtime.queryRecentSessions(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { sessions });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/agents") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const agents = runtime.queryAgents(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { agents });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/models") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const models = runtime.queryModels(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { models });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/runs") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const runs = runtime.queryRecentRuns(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { runs });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/channels") {
    const channels = runtime.queryChannelHealth();
    writeJson(res, 200, { channels });
    return true;
  }

  if (pathname === "/plugins/openclaw-monitor/findings") {
    const limit = Number.parseInt(parsed.searchParams.get("limit") ?? "50", 10);
    const findings = runtime.queryRecentFindings(Number.isFinite(limit) ? limit : 50);
    writeJson(res, 200, { findings });
    return true;
  }

  const traceMatch = pathname.match(/^\/plugins\/openclaw-monitor\/traces\/([^/]+)$/);
  if (traceMatch) {
    const traceId = decodeURIComponent(traceMatch[1] ?? "").trim();
    if (!traceId) {
      writeJson(res, 400, { error: "trace id required" });
      return true;
    }
    const trace = runtime.queryTraceDetail(traceId);
    if (!trace) {
      writeJson(res, 404, { error: "trace not found" });
      return true;
    }
    writeJson(res, 200, trace);
    return true;
  }

  const sessionMatch = pathname.match(/^\/plugins\/openclaw-monitor\/sessions\/([^/]+)$/);
  if (sessionMatch) {
    const sessionKey = decodeURIComponent(sessionMatch[1] ?? "").trim();
    if (!sessionKey) {
      writeJson(res, 400, { error: "session key required" });
      return true;
    }
    const session = runtime.querySessionDetail(sessionKey);
    if (!session) {
      writeJson(res, 404, { error: "session not found" });
      return true;
    }
    writeJson(res, 200, session);
    return true;
  }

  const runMatch = pathname.match(/^\/plugins\/openclaw-monitor\/runs\/([^/]+)$/);
  if (runMatch) {
    const runId = decodeURIComponent(runMatch[1] ?? "").trim();
    if (!runId) {
      writeJson(res, 400, { error: "run id required" });
      return true;
    }
    const run = runtime.queryRunDetail(runId);
    if (!run) {
      writeJson(res, 404, { error: "run not found" });
      return true;
    }
    writeJson(res, 200, run);
    return true;
  }

  const runPayloadMatch = pathname.match(
    /^\/plugins\/openclaw-monitor\/runs\/([^/]+)\/payload\/([^/]+)$/,
  );
  if (runPayloadMatch) {
    const runId = decodeURIComponent(runPayloadMatch[1] ?? "").trim();
    const partKey = decodeURIComponent(runPayloadMatch[2] ?? "").trim();
    if (!runId || !partKey) {
      writeJson(res, 400, { error: "run id and payload part required" });
      return true;
    }
    const run = runtime.queryRunDetail(runId);
    const snapshot = run?.payloadSnapshot;
    const part = snapshot?.parts?.find((entry) => entry.key === partKey);
    if (!snapshot || !part) {
      writeJson(res, 404, { error: "payload part not found" });
      return true;
    }
    try {
      const body = await readPayloadSnapshotPart({
        snapshot,
        partPath: part.path,
      });
      writeText(res, 200, `${part.contentType}; charset=utf-8`, body);
    } catch (error) {
      writeJson(res, 404, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  const runHistoryHygieneMatch = pathname.match(
    /^\/plugins\/openclaw-monitor\/runs\/([^/]+)\/history-hygiene$/,
  );
  if (runHistoryHygieneMatch) {
    const runId = decodeURIComponent(runHistoryHygieneMatch[1] ?? "").trim();
    if (!runId) {
      writeJson(res, 400, { error: "run id required" });
      return true;
    }
    const run = runtime.queryRunDetail(runId);
    const snapshot = run?.payloadSnapshot;
    if (!snapshot) {
      writeJson(res, 404, { error: "history payload snapshot not found" });
      return true;
    }
    try {
      const report = await buildRunHistoryHygiene({ runId, snapshot });
      writeJson(res, 200, report);
    } catch (error) {
      writeJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  const runHistoryPreviewMatch = pathname.match(
    /^\/plugins\/openclaw-monitor\/runs\/([^/]+)\/history-preview$/,
  );
  if (runHistoryPreviewMatch) {
    const runId = decodeURIComponent(runHistoryPreviewMatch[1] ?? "").trim();
    if (!runId) {
      writeJson(res, 400, { error: "run id required" });
      return true;
    }
    const run = runtime.queryRunDetail(runId);
    const snapshot = run?.payloadSnapshot;
    if (!snapshot) {
      writeJson(res, 404, { error: "history payload snapshot not found" });
      return true;
    }
    try {
      const preview = await buildRunHistoryPreview({ runId, snapshot });
      writeJson(res, 200, preview);
    } catch (error) {
      writeJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  const agentMatch = pathname.match(/^\/plugins\/openclaw-monitor\/agents\/([^/]+)$/);
  if (agentMatch) {
    const agentId = decodeURIComponent(agentMatch[1] ?? "").trim();
    if (!agentId) {
      writeJson(res, 400, { error: "agent id required" });
      return true;
    }
    const agent = runtime.queryAgent(agentId);
    if (!agent) {
      writeJson(res, 404, { error: "agent not found" });
      return true;
    }
    writeJson(res, 200, agent);
    return true;
  }

  const modelMatch = pathname.match(/^\/plugins\/openclaw-monitor\/models\/([^/]+)$/);
  if (modelMatch) {
    const model = decodeURIComponent(modelMatch[1] ?? "").trim();
    if (!model) {
      writeJson(res, 400, { error: "model id required" });
      return true;
    }
    const modelDetail = runtime.queryModel(model);
    if (!modelDetail) {
      writeJson(res, 404, { error: "model not found" });
      return true;
    }
    writeJson(res, 200, modelDetail);
    return true;
  }

  const runFindingsMatch = pathname.match(/^\/plugins\/openclaw-monitor\/runs\/([^/]+)\/findings$/);
  if (runFindingsMatch) {
    const runId = decodeURIComponent(runFindingsMatch[1] ?? "").trim();
    if (!runId) {
      writeJson(res, 400, { error: "run id required" });
      return true;
    }
    const findings = runtime.queryRunFindings(runId);
    writeJson(res, 200, { findings });
    return true;
  }

  writeJson(res, 404, { error: "not found" });
  return true;
}

function registerHooks(
  api: OpenClawPluginApi,
  runtime: ReturnType<typeof createMonitorRuntime>,
  optimizer: ReturnType<typeof createFutureTranscriptWriteOptimizer>,
) {
  api.on("gateway_start", async (event) => {
    await runtime.start();
    runtime.recordGatewayStart(event);
  });

  api.on("gateway_stop", async (event) => {
    runtime.recordGatewayStop(event);
    await runtime.stop();
  });

  api.on("inbound_claim", async (event) => {
    runtime.recordInbound(event);
  });

  api.on("message_received", async (event, ctx) => {
    runtime.recordMessageReceived(event, ctx);
  });

  api.on("llm_input", async (event, ctx) => {
    runtime.recordLlmInput(event, ctx);
  });

  api.on("llm_output", async (event, ctx) => {
    runtime.recordLlmOutput(event, ctx);
  });

  api.on("before_tool_call", async (event, ctx) => {
    runtime.recordToolStart(event, ctx);
  });

  api.on("after_tool_call", async (event, ctx) => {
    runtime.recordToolEnd(event, ctx);
  });

  api.on("tool_result_persist", (event, ctx) => {
    return optimizer.optimizeToolResultPersist(event, ctx);
  });

  api.on("before_message_write", (event, ctx) => {
    const result = optimizer.optimizeBeforeMessageWrite(event);
    if (!result?.block) {
      runtime.recordFinalReplyQueued(
        {
          ...event,
          message: result?.message ?? event.message,
        },
        ctx,
      );
    }
    return result;
  });

  api.on("agent_end", async (event, ctx) => {
    runtime.recordAgentEnd(event, ctx);
  });

  api.on("session_start", async (event, ctx) => {
    runtime.recordSessionStart(event, ctx);
  });

  api.on("session_end", async (event, ctx) => {
    optimizer.clearSession(ctx.sessionKey ?? event.sessionKey);
    runtime.recordSessionEnd(event, ctx);
  });

  api.on("message_sending", async (event, ctx) => {
    runtime.recordMessageSending(event, ctx);
  });

  api.on("message_sent", async (event, ctx) => {
    runtime.recordMessageSent(event, ctx);
  });
}

export default definePluginEntry({
  id: "openclaw-monitor",
  name: "OpenClaw Monitor",
  description: "Structured runtime monitoring for traces, runs, tools, and token usage",
  register(api) {
    const config = parseMonitorPluginConfig(api.pluginConfig);
    const runtime = createMonitorRuntime({
      config,
      logger: api.logger,
      resolveStateDir: () => api.runtime.state.resolveStateDir(),
      loadConfig: () => api.runtime.config.loadConfig(),
      resolveStorePath: (store, opts) => api.runtime.agent.session.resolveStorePath(store, opts),
      loadSessionStore: (storePath) => api.runtime.agent.session.loadSessionStore(storePath),
    });

    if (!config.enabled) {
      api.logger.info("[openclaw-monitor] disabled by plugin config");
      return;
    }

    const optimizer = createFutureTranscriptWriteOptimizer({
      isEnabled: () => config.optimizeFutureTranscriptWrites,
    });

    registerHooks(api, runtime, optimizer);

    api.registerService({
      id: "openclaw-monitor",
      start: async (ctx) => {
        await runtime.start(ctx.stateDir);
      },
      stop: async () => {
        await runtime.stop();
      },
    });

    api.registerHttpRoute({
      path: "/plugins/openclaw-monitor",
      auth: "plugin",
      match: "prefix",
      handler: async (req, res) => handleHttpRoute(req, res, runtime, api),
    });

    api.registerCli(
      ({ program }) => {
        registerMonitorCli({ program, runtime, api });
      },
      { commands: ["monitor"] },
    );
  },
});
