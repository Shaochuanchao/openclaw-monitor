export type MonitorTraceRow = {
  traceId: string;
  requestId: string | null;
  channel: string | null;
  accountId: string | null;
  conversationId: string | null;
  sessionKey: string | null;
  agentId: string | null;
  messageId: string | null;
  startAt: number;
  endAt: number | null;
  finalStatus: string | null;
  errorCode: string | null;
  errorSummary: string | null;
  createdAt: number;
  updatedAt: number;
};

export type MonitorRecentTrace = Pick<
  MonitorTraceRow,
  "traceId" | "channel" | "accountId" | "sessionKey" | "agentId" | "startAt" | "endAt" | "finalStatus"
> & {
  durationMs: number | null;
};

export type MonitorTraceStepRow = {
  stepName: string;
  stepOrder: number;
  status: string;
  startAt: number;
  endAt: number | null;
  durationMs: number | null;
  errorCode: string | null;
  errorSummary: string | null;
  metaJson: string | null;
};

export type MonitorRunRow = {
  runId: string;
  traceId: string | null;
  agentId: string | null;
  sessionKey: string | null;
  provider: string | null;
  model: string | null;
  status: string | null;
  retryCount: number;
  startAt: number;
  endAt: number | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
  systemPromptChars: number | null;
  projectContextChars: number | null;
  nonProjectContextChars: number | null;
  historyChars: number | null;
  currentPromptChars: number | null;
  promptText?: string | null;
  toolListChars: number | null;
  toolSchemaChars: number | null;
  workspaceChars: number | null;
  errorCode: string | null;
  errorSummary: string | null;
  statusHint?: string | null;
  statusHintCode?: string | null;
  statusHintSeverity?: "info" | "warning" | "critical" | null;
};

export type MonitorRecentRun = MonitorRunRow;

export type MonitorToolCallRow = {
  toolCallId: string;
  traceId: string | null;
  runId: string | null;
  agentId: string | null;
  sessionKey: string | null;
  toolName: string;
  status: string | null;
  startAt: number;
  endAt: number | null;
  durationMs: number | null;
  inputSize: number | null;
  outputSize: number | null;
  isEmptyResult: number;
  errorCode: string | null;
  errorSummary: string | null;
  metaJson: string | null;
};

export type MonitorFindingRow = {
  findingId: string;
  traceId: string | null;
  runId: string | null;
  sessionKey: string | null;
  agentId: string | null;
  category: string;
  severity: "info" | "warning" | "critical";
  code: string;
  title: string;
  summary: string;
  statsJson: string | null;
  createdAt: number;
  updatedAt: number;
  provisional?: boolean;
};

export type MonitorLlmInteractionRow = {
  interactionId: number;
  traceId: string | null;
  runId: string;
  agentId: string | null;
  sessionKey: string | null;
  provider: string | null;
  model: string | null;
  attemptIndex: number;
  startAt: number;
  endAt: number | null;
  durationMs: number | null;
  status: string | null;
  systemPromptChars: number | null;
  projectContextChars: number | null;
  nonProjectContextChars: number | null;
  historyChars: number | null;
  currentPromptChars: number | null;
  toolListChars: number | null;
  toolSchemaChars: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  totalTokens: number | null;
};

export type MonitorTraceDetail = {
  trace: MonitorTraceRow;
  steps: MonitorTraceStepRow[];
  runs: MonitorRunRow[];
  toolCalls: MonitorToolCallRow[];
  findings: MonitorFindingRow[];
};

export type MonitorRunDetail = {
  run: MonitorRunRow;
  traceSteps: MonitorTraceStepRow[];
  toolCalls: MonitorToolCallRow[];
  findings: MonitorFindingRow[];
  llmInteractions: MonitorLlmInteractionRow[];
  payloadSnapshot?: MonitorPayloadSnapshotRow | null;
  contextFiles?: MonitorContextFileRow[];
  skillEntries?: MonitorSkillUsageRow[];
  skillsPromptChars?: number | null;
  toolEntries?: Array<{
    name: string;
    summaryText?: string;
    summaryChars: number;
    schemaText?: string;
    schemaChars: number;
    propertiesCount?: number | null;
    requiredKeys?: string[];
  }>;
  historyCompactionCount?: number | null;
};

export type MonitorToolEntryRow = {
  runId: string;
  name: string;
  summaryText?: string;
  summaryChars: number;
  schemaText?: string;
  schemaChars: number;
  propertiesCount?: number | null;
  requiredKeys?: string[];
};

export type MonitorSessionRow = {
  sessionKey: string;
  agentId: string | null;
  channel: string | null;
  accountId: string | null;
  lastTraceId: string | null;
  lastRunId: string | null;
  lastActiveAt: number | null;
  activeRunCount: number;
  queueDepth: number;
  historySize: number | null;
  contextSize: number | null;
  compactionCount: number;
  dedupeCount: number;
  dropCount: number;
  updatedAt: number;
};

export type MonitorChannelHealthRow = {
  channel: string;
  accountId: string | null;
  healthStatus: string;
  inboundCount: number;
  outboundCount: number;
  successCount: number;
  failureCount: number;
  lastInboundAt: number | null;
  lastOutboundAt: number | null;
  snapshotAt: number;
};

export type MonitorSessionDetail = {
  session: MonitorSessionRow;
  runs: MonitorRunRow[];
  findings: MonitorFindingRow[];
};

export type MonitorSummary = {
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
};

export type MonitorSummaryGroup = {
  key: string;
  runs: number;
  findings: number;
  totalTokens: number;
  avgDurationMs: number | null;
};

export type MonitorHotspots = {
  slowAgents: MonitorSummaryGroup[];
  heavyModels: MonitorSummaryGroup[];
  noisySessions: MonitorSummaryGroup[];
};

export type MonitorOverviewRecommendation = {
  severity: "info" | "warning" | "critical";
  code: string;
  title: string;
  summary: string;
};

export type MonitorOverview = {
  summary: MonitorSummary;
  hotspots: MonitorHotspots;
  recommendations: MonitorOverviewRecommendation[];
};

export type MonitorAggregateRow = {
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
};

export type MonitorAggregateDetail = {
  aggregate: MonitorAggregateRow;
  runs: MonitorRunRow[];
  findings: MonitorFindingRow[];
  recommendations?: MonitorOverviewRecommendation[];
  topSkills?: MonitorSkillUsageRow[];
};

export type MonitorFindingStats = {
  toolCallCount: number;
  errorToolCallCount: number;
  emptyToolCallCount: number;
  totalToolDurationMs: number;
  averageToolDurationMs: number | null;
};

export type MonitorCleanupStats = {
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
};

export type MonitorContextFileRow = {
  name: string;
  path: string;
  missing: boolean;
  rawChars: number;
  injectedChars: number;
  truncated: boolean;
};

export type MonitorSkillUsageRow = {
  name: string;
  blockChars: number;
};

export type MonitorPayloadPartRow = {
  key:
    | "systemPrompt"
    | "currentPrompt"
    | "historyMessages"
    | "toolingSection"
    | "toolSchemas"
    | "skillsSection";
  path: string;
  bytes: number;
  chars: number;
  sha256: string;
  contentType: string;
  previewText?: string;
};

export type MonitorPayloadSnapshotRow = {
  runId: string;
  rootPath: string;
  manifestPath: string;
  totalBytes: number;
  parts: MonitorPayloadPartRow[];
  createdAt: number;
  updatedAt: number;
};

export type MonitorStatus = {
  started: boolean;
  dbPath: string | null;
  payloadBasePath: string | null;
  diagnosticLogPath: string | null;
  retentionDays: number;
  cleanupIntervalMs: number;
  recentTraceWindowMs: number;
  capturePromptText: boolean;
  captureToolPayloadText: boolean;
  captureLlmPayloadFiles: boolean;
  captureDiagnosticLogs: boolean;
  optimizeFutureTranscriptWrites: boolean;
  httpEnabled: boolean;
  lastCleanupAt: number | null;
  lastCleanupStats: MonitorCleanupStats | null;
};

export type MonitorEvent =
  | {
      kind: "trace_inbound";
      traceId: string;
      requestId: string;
      channel?: string;
      accountId?: string;
      conversationId?: string;
      messageId?: string;
      occurredAt: number;
      summary?: string;
    }
  | {
      kind: "trace_bind";
      traceId: string;
      sessionKey?: string;
      agentId?: string;
      occurredAt: number;
    }
  | {
      kind: "run_start";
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
      promptText?: string;
      systemPromptText?: string;
    }
  | {
      kind: "run_usage";
      runId: string;
      occurredAt: number;
      inputTokens?: number;
      outputTokens?: number;
      cacheReadTokens?: number;
      cacheWriteTokens?: number;
      totalTokens?: number;
    }
  | {
      kind: "llm_interaction_start";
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
    }
  | {
      kind: "llm_interaction_output";
      runId: string;
      occurredAt: number;
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
    }
  | {
      kind: "run_end";
      runId: string;
      traceId?: string;
      sessionKey?: string;
      agentId?: string;
      occurredAt: number;
      success: boolean;
      durationMs?: number;
      error?: string;
    }
  | {
      kind: "tool_start";
      traceId: string;
      runId?: string;
      toolCallId: string;
      toolName: string;
      agentId?: string;
      sessionKey?: string;
      occurredAt: number;
      inputSize?: number;
      payloadText?: string;
    }
  | {
      kind: "tool_end";
      toolCallId: string;
      runId?: string;
      traceId?: string;
      toolName: string;
      occurredAt: number;
      durationMs?: number;
      outputSize?: number;
      isEmptyResult?: boolean;
      error?: string;
      payloadText?: string;
    }
  | {
      kind: "reply_queued";
      traceId: string;
      runId?: string;
      sessionKey?: string;
      agentId?: string;
      occurredAt: number;
      outputSize?: number;
      previewText?: string;
    }
  | {
      kind: "reply_sent";
      traceId: string;
      occurredAt: number;
      success: boolean;
      error?: string;
      conversationId?: string;
      channel?: string;
      accountId?: string;
      previewText?: string;
      linkedBy?: "conversation" | "baseConversation" | "awaitingReplyFallback";
    }
  | {
      kind: "session_seen";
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
    }
  | {
      kind: "session_end";
      sessionKey: string;
      occurredAt: number;
      historySize?: number;
      activeRunDelta?: number;
    }
  | {
      kind: "channel_inbound";
      channel: string;
      accountId?: string;
      occurredAt: number;
    }
  | {
      kind: "channel_outbound";
      channel: string;
      accountId?: string;
      occurredAt: number;
      success: boolean;
    }
  | {
      kind: "channel_gateway";
      channel: string;
      accountId?: string;
      occurredAt: number;
      healthStatus: "starting" | "running" | "stopped";
    };

export type PendingInboundTrace = {
  traceId: string;
  requestId: string;
  channel?: string;
  accountId?: string;
  conversationId?: string;
  messageId?: string;
  occurredAt: number;
};

export type MonitorFindingDraft = {
  traceId?: string;
  runId: string;
  sessionKey?: string;
  agentId?: string;
  category: string;
  severity: "info" | "warning" | "critical";
  code: string;
  title: string;
  summary: string;
  stats?: Record<string, unknown>;
};

export type MonitorLogger = {
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
  debug?: (msg: string, ...args: unknown[]) => void;
};

export type RuntimeDeps = {
  logger: MonitorLogger;
  resolveStateDir: () => string;
  loadConfig: () => RuntimeConfigLike;
  resolveStorePath: (store?: string, opts?: { agentId?: string }) => string;
  loadSessionStore: (storePath: string) => Record<string, RuntimeSessionEntryLike>;
};

export type RuntimeConfigLike = {
  session?: {
    store?: string;
  };
};

export type RuntimeSessionPromptReportLike = {
  systemPrompt?: {
    chars?: number;
    projectContextChars?: number;
    nonProjectContextChars?: number;
  };
  injectedWorkspaceFiles?: MonitorContextFileRow[];
  skills?: {
    promptChars?: number;
    entries?: MonitorSkillUsageRow[];
  };
  tools?: {
    listChars?: number;
    schemaChars?: number;
    entries?: Array<{
      name: string;
      summaryText?: string;
      summaryChars: number;
      schemaText?: string;
      schemaChars: number;
      propertiesCount?: number | null;
      requiredKeys?: string[];
    }>;
  };
};

export type RuntimeSessionEntryLike = {
  systemPromptReport?: RuntimeSessionPromptReportLike;
};

export type InboundEvent = {
  content: string;
  body?: string;
  bodyForAgent?: string;
  timestamp?: number;
  channel: string;
  accountId?: string;
  conversationId?: string;
  threadId?: string | number;
  messageId?: string;
};

export type AgentContext = {
  agentId?: string;
  sessionKey?: string;
  sessionId?: string;
  workspaceDir?: string;
  messageProvider?: string;
  trigger?: string;
  channelId?: string;
};

export type LlmInputEvent = {
  runId: string;
  sessionId: string;
  provider: string;
  model: string;
  systemPrompt?: string;
  prompt: string;
  historyMessages: unknown[];
  imagesCount: number;
  systemPromptReport?: RuntimeSessionPromptReportLike;
};

export type LlmOutputEvent = {
  runId: string;
  sessionId: string;
  provider: string;
  model: string;
  assistantTexts: string[];
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    total?: number;
  };
};

export type ToolStartEvent = {
  toolName: string;
  params: Record<string, unknown>;
  runId?: string;
  toolCallId?: string;
};

export type ToolEndEvent = {
  toolName: string;
  params: Record<string, unknown>;
  runId?: string;
  toolCallId?: string;
  result?: unknown;
  error?: string;
  durationMs?: number;
};

export type ToolContext = {
  agentId?: string;
  sessionKey?: string;
  sessionId?: string;
  runId?: string;
  toolName: string;
  toolCallId?: string;
};

export type MessageWriteEvent = {
  message: unknown;
};

export type AgentEndEvent = {
  messages: unknown[];
  success: boolean;
  error?: string;
  durationMs?: number;
};

export type SessionStartEvent = {
  sessionId: string;
  sessionKey?: string;
  resumedFrom?: string;
};

export type SessionEndEvent = {
  sessionId: string;
  sessionKey?: string;
  messageCount: number;
  durationMs?: number;
};

export type MessageContext = {
  channelId: string;
  accountId?: string;
  conversationId?: string;
};

export type MessageReceivedEvent = {
  from: string;
  content: string;
  timestamp?: number;
  metadata?: Record<string, unknown>;
};

export type MessageSendingEvent = {
  to: string;
  content: string;
  metadata?: Record<string, unknown>;
};

export type MessageSentEvent = {
  to: string;
  content: string;
  success: boolean;
  error?: string;
};

export type GatewayStartEvent = {
  port: number;
};

export type GatewayStopEvent = {
  reason?: string;
};
