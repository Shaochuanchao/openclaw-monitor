import path from "node:path";

export type MonitorPluginConfig = {
  enabled: boolean;
  capturePromptText: boolean;
  captureToolPayloadText: boolean;
  captureLlmPayloadFiles: boolean;
  captureDiagnosticLogs: boolean;
  optimizeFutureTranscriptWrites: boolean;
  httpEnabled: boolean;
  recentTraceWindowMs: number;
  retentionDays: number;
  cleanupIntervalMs: number;
  dbPath?: string;
};

const DEFAULT_CONFIG: MonitorPluginConfig = {
  enabled: true,
  capturePromptText: false,
  captureToolPayloadText: true,
  captureLlmPayloadFiles: false,
  captureDiagnosticLogs: true,
  optimizeFutureTranscriptWrites: false,
  httpEnabled: true,
  recentTraceWindowMs: 120_000,
  retentionDays: 14,
  cleanupIntervalMs: 3_600_000,
};

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readPositiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

export function parseMonitorPluginConfig(raw: unknown): MonitorPluginConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const dbPath =
    typeof cfg.dbPath === "string" && cfg.dbPath.trim() ? path.normalize(cfg.dbPath.trim()) : undefined;

  return {
    enabled: readBoolean(cfg.enabled, DEFAULT_CONFIG.enabled),
    capturePromptText: readBoolean(cfg.capturePromptText, DEFAULT_CONFIG.capturePromptText),
    captureToolPayloadText: readBoolean(
      cfg.captureToolPayloadText,
      DEFAULT_CONFIG.captureToolPayloadText,
    ),
    captureLlmPayloadFiles: readBoolean(
      cfg.captureLlmPayloadFiles,
      DEFAULT_CONFIG.captureLlmPayloadFiles,
    ),
    captureDiagnosticLogs: readBoolean(
      cfg.captureDiagnosticLogs,
      DEFAULT_CONFIG.captureDiagnosticLogs,
    ),
    optimizeFutureTranscriptWrites: readBoolean(
      cfg.optimizeFutureTranscriptWrites,
      DEFAULT_CONFIG.optimizeFutureTranscriptWrites,
    ),
    httpEnabled: readBoolean(cfg.httpEnabled, DEFAULT_CONFIG.httpEnabled),
    recentTraceWindowMs: readPositiveInt(
      cfg.recentTraceWindowMs,
      DEFAULT_CONFIG.recentTraceWindowMs,
    ),
    retentionDays: readPositiveInt(cfg.retentionDays, DEFAULT_CONFIG.retentionDays),
    cleanupIntervalMs: readPositiveInt(cfg.cleanupIntervalMs, DEFAULT_CONFIG.cleanupIntervalMs),
    ...(dbPath ? { dbPath } : {}),
  };
}
