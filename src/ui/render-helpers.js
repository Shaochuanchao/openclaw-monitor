export function createMonitorRenderHelpers({ t }) {
function detailSectionTitleKey(title) {
  const map = {
    "Summary": "detail.section.summary",
    "Top Skills": "detail.section.topSkills",
    "Recommendations": "detail.section.recommendations",
    "Recent Runs": "detail.section.recentRuns",
    "Recent Findings": "detail.section.recentFindings",
    "Recommendation": "detail.section.recommendation",
    "Actions": "detail.section.actions",
    "Findings": "detail.section.findings",
    "Error": "detail.section.error",
    "Token Summary": "detail.section.tokenSummary",
    "Current Input": "detail.section.currentInput",
    "Reply Summary": "detail.section.replySummary",
    "Queued Transcript Message": "detail.section.queuedReply",
    "Delivered Reply Text": "detail.section.deliveredReply",
    "LLM Interactions": "detail.section.llmInteractions",
    "Execution Timeline": "detail.section.executionTimeline",
    "LLM Payload Snapshot": "detail.section.llmPayloadSnapshot",
    "Payload Summary": "detail.section.payloadSummary",
    "History Hygiene": "detail.section.historyHygiene",
    "Optimization Preview": "detail.section.optimizationPreview",
    "Payload Parts": "detail.section.payloadParts",
    "Input Prompt Budget": "detail.section.inputPromptBudget",
    "Estimated History Breakdown": "detail.section.estimatedHistoryBreakdown",
    "System Prompt Layers": "detail.section.systemPromptLayers",
    "Tools In System Prompt": "detail.section.toolsInSystemPrompt",
    "Project Context Files": "detail.section.projectContextFiles",
    "Skills Prompt": "detail.section.skillsPrompt",
    "Tool Result Replay Estimate": "detail.section.toolResultReplayEstimate",
    "Repeated Tool Waste": "detail.section.repeatedToolWaste",
    "Performance Summary": "detail.section.performanceSummary",
    "Stage Share": "detail.section.stageShare",
    "Latency Breakdown": "detail.section.latencyBreakdown",
  };
  return map[title] ?? null;
}

function localizedDetailSectionTitle(title) {
  const key = detailSectionTitleKey(title);
  return key ? t(key) : title;
}
function formatNumber(value) {
  if (value == null || value === "") return "not reported";
  return new Intl.NumberFormat().format(value);
}

function escapeInlineHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatCompactNumber(value) {
  if (value == null || value === "") return "not reported";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return String(value);
  }
  const abs = Math.abs(numeric);
  if (abs < 1000) return String(numeric);
  const units = [
    { limit: 1_000_000_000, suffix: "B", divisor: 1_000_000_000 },
    { limit: 1_000_000, suffix: "M", divisor: 1_000_000 },
    { limit: 1_000, suffix: "K", divisor: 1_000 }
  ];
  for (const unit of units) {
    if (abs >= unit.limit) {
      const compact = numeric / unit.divisor;
      const digits = Math.abs(compact) >= 100 ? 0 : Math.abs(compact) >= 10 ? 1 : 2;
      return compact.toFixed(digits).replace(/\.0+$|(\.\d*[1-9])0+$/, "$1") + unit.suffix;
    }
  }
  return String(numeric);
}

function resolveDurationMs(value, startAt, endAt) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof startAt === "number" && typeof endAt === "number" && endAt >= startAt) {
    return endAt - startAt;
  }
  return null;
}

function formatDuration(value, startAt, endAt) {
  const durationMs = resolveDurationMs(value, startAt, endAt);
  if (durationMs == null) return "incomplete";
  if (durationMs < 1000) return Math.round(durationMs) + " ms";
  if (durationMs < 60_000) return (durationMs / 1000).toFixed(durationMs < 10_000 ? 1 : 0) + " s";
  return (durationMs / 60_000).toFixed(durationMs < 600_000 ? 1 : 0) + " min";
}

function formatStepDuration(step) {
  const durationMs = resolveDurationMs(step.durationMs, step.startAt, step.endAt);
  if (durationMs != null) {
    return formatDuration(durationMs);
  }
  if (step.status === "running") {
    return "still running";
  }
  return "end not recorded";
}

function formatTime(value) {
  if (value == null) return "not reported";
  return new Date(value).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function severityClass(value) {
  if (value === "critical") return "critical";
  if (value === "warning") return "warning";
  return "info";
}

function statusClass(value) {
  if (value === "success" || value === "ok") return "success";
  if (value === "error" || value === "failed" || value === "timeout") return "error";
  if (value === "warning") return "warning";
  return "muted";
}

function makePill(label, kind) {
  return '<span class="pill ' + kind + '">' + label + '</span>';
}

function formatTokenLine(run) {
  const total = run.totalTokens;
  const input = run.inputTokens;
  const output = run.outputTokens;
  const cacheRead = run.cacheReadTokens;
  const cacheWrite = run.cacheWriteTokens;
  if (total == null && input == null && output == null && cacheRead == null && cacheWrite == null) {
    return "tokens not reported by runtime";
  }
  const parts = [];
  if (total != null) {
    parts.push("total=" + formatCompactNumber(total) + " (" + formatNumber(total) + ")");
  }
  if (input != null) {
    parts.push("in=" + formatCompactNumber(input));
  }
  if (output != null) {
    parts.push("out=" + formatCompactNumber(output));
  }
  if (cacheRead != null) {
    parts.push("cache read=" + formatCompactNumber(cacheRead));
  }
  if (cacheWrite != null) {
    parts.push("cache write=" + formatCompactNumber(cacheWrite));
  }
  return parts.join("  ");
}

function formatPromptPart(label, value) {
  if (value == null) return label + "=not reported";
  return label + "=" + formatCompactNumber(value) + " (" + formatNumber(value) + ")";
}

function formatMetricValue(value, expanded) {
  if (value == null || value === "") {
    return "not reported";
  }
  return formatCompactNumber(value) + (expanded ? " (" + formatNumber(value) + ")" : "");
}

function formatPercent(value) {
  if (value == null || !Number.isFinite(value)) {
    return "not reported";
  }
  return (value * 100).toFixed(2).replace(/\.?0+$/, "") + "%";
}

function safeRatio(numerator, denominator) {
  if (
    typeof numerator !== "number" ||
    !Number.isFinite(numerator) ||
    typeof denominator !== "number" ||
    !Number.isFinite(denominator) ||
    denominator <= 0
  ) {
    return null;
  }
  return numerator / denominator;
}

function computeThroughput(totalTokens, durationMs) {
  if (
    typeof totalTokens !== "number" ||
    !Number.isFinite(totalTokens) ||
    totalTokens <= 0 ||
    typeof durationMs !== "number" ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return null;
  }
  return totalTokens / (durationMs / 1000);
}

function formatThroughput(totalTokens, durationMs) {
  const throughput = computeThroughput(totalTokens, durationMs);
  if (throughput == null) {
    return "not reported";
  }
  if (throughput >= 100) {
    return throughput.toFixed(0) + " tok/s";
  }
  if (throughput >= 10) {
    return throughput.toFixed(1) + " tok/s";
  }
  return throughput.toFixed(2) + " tok/s";
}

function explainFindings(items) {
  if (items && items.length > 0) {
    return null;
  }
  return "Findings are rule-based optimization signals. This run has no stored findings yet, which can mean it stayed below thresholds or the run ended before a finding snapshot was written.";
}

function summarizeStepName(stepName) {
  const labels = {
    inbound_received: "inbound",
    route_resolved: "route",
    agent_run_started: "agent run",
    tool_call_started: "tool start",
    tool_call_finished: "tool end",
    final_reply_queued: "reply queued",
    reply_sent: "reply sent"
  };
  return labels[stepName] ?? stepName;
}

function findSlowestEntry(items) {
  return (items || [])
    .filter((item) => typeof item.durationMs === "number" && Number.isFinite(item.durationMs))
    .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))[0] ?? null;
}

function buildVisibleLatencySteps(traceSteps) {
  return (traceSteps || []).filter((item) => {
    const durationMs = resolveDurationMs(item.durationMs, item.startAt, item.endAt);
    if (durationMs == null) {
      return true;
    }
    if (durationMs > 0) {
      return true;
    }
    return item.status !== "success";
  });
}

function buildStageBreakdown(traceSteps, runDurationMs) {
  const buckets = new Map();
  const bucketLabels = {
    inbound_received: "inbound",
    route_resolved: "route",
    agent_run_started: "agent run",
    tool_call_started: "tool orchestration",
    tool_call_finished: "tool execution",
    final_reply_queued: "reply queued",
    reply_sent: "reply delivery"
  };

  for (const step of traceSteps || []) {
    const bucketName = bucketLabels[step.stepName] ?? "other";
    const current = buckets.get(bucketName) ?? 0;
    buckets.set(bucketName, current + (step.durationMs ?? 0));
  }

  return [...buckets.entries()]
    .map(([label, durationMs]) => ({
      label,
      durationMs,
      ratio:
        runDurationMs != null && runDurationMs > 0
          ? durationMs / runDurationMs
          : null
    }))
    .sort((a, b) => b.durationMs - a.durationMs);
}

function buildPromptBreakdown(run, skillsPromptChars) {
  const parts = [
    { label: "system", value: run.systemPromptChars ?? 0 },
    { label: "skills", value: skillsPromptChars ?? 0 },
    { label: "history", value: run.historyChars ?? 0 },
    { label: "current", value: run.currentPromptChars ?? 0 },
  ].filter((item) => item.value > 0);
  const total = parts.reduce((sum, item) => sum + item.value, 0);
  return parts
    .map((item) => ({
      ...item,
      ratio: total > 0 ? item.value / total : null
    }))
    .sort((a, b) => b.value - a.value);
}

function buildSystemPromptSplit(run) {
  const parts = [
    { label: "project context", value: run.projectContextChars ?? 0 },
    { label: "non-project", value: run.nonProjectContextChars ?? 0 },
  ].filter((item) => item.value > 0);
  const total = parts.reduce((sum, item) => sum + item.value, 0);
  return parts
    .map((item) => ({
      ...item,
      ratio: total > 0 ? item.value / total : null,
    }))
    .sort((a, b) => b.value - a.value);
}

function buildToolPromptSplit(run) {
  const parts = [
    { label: "tool list", value: run.toolListChars ?? 0 },
    { label: "tool schema", value: run.toolSchemaChars ?? 0 },
  ].filter((item) => item.value > 0);
  const total = parts.reduce((sum, item) => sum + item.value, 0);
  return parts
    .map((item) => ({
      ...item,
      ratio: total > 0 ? item.value / total : null,
    }))
    .sort((a, b) => b.value - a.value);
}

function buildContextFileBreakdown(contextFiles) {
  const total = (contextFiles || []).reduce((sum, item) => sum + (item.injectedChars ?? 0), 0);
  return (contextFiles || [])
    .filter((item) => (item.injectedChars ?? 0) > 0 || item.missing)
    .map((item) => ({
      ...item,
      ratio: total > 0 ? (item.injectedChars ?? 0) / total : null
    }))
    .sort((a, b) => (b.injectedChars ?? 0) - (a.injectedChars ?? 0));
}

function buildSkillBreakdown(skillEntries, skillsPromptChars) {
  const total =
    typeof skillsPromptChars === "number" && skillsPromptChars > 0
      ? skillsPromptChars
      : (skillEntries || []).reduce((sum, item) => sum + (item.blockChars ?? 0), 0);
  return (skillEntries || [])
    .filter((item) => (item.blockChars ?? 0) > 0)
    .map((item) => ({
      ...item,
      ratio: total > 0 ? (item.blockChars ?? 0) / total : null,
    }))
    .sort((a, b) => (b.blockChars ?? 0) - (a.blockChars ?? 0));
}

function buildPromptBudgetTip(promptBreakdown) {
  const top = promptBreakdown?.[0];
  if (!top) {
    return null;
  }
  if (top.label === "history") {
    return t("detail.tip.historyDominates");
  }
  if (top.label === "system") {
    return t("detail.tip.systemDominates");
  }
  if (top.label === "skills") {
    return t("detail.tip.skillsDominates");
  }
  if (top.label === "current") {
    return t("detail.tip.currentDominates");
  }
  return null;
}

function buildSystemLayersTip(systemPromptSplit) {
  const top = systemPromptSplit?.[0];
  if (!top) {
    return null;
  }
  if (top.label === "project context") {
    return t("detail.tip.projectDominates");
  }
  return t("detail.tip.nonProjectDominates");
}

function buildToolPromptTip(toolPromptSplit) {
  const top = toolPromptSplit?.[0];
  if (!top) {
    return null;
  }
  if (top.label === "tool schema") {
    return t("detail.tip.toolSchemaDominates");
  }
  return t("detail.tip.toolListDominates");
}

function buildContextFilesTip(contextFileBreakdown) {
  const top = contextFileBreakdown?.[0];
  if (!top) {
    return null;
  }
  return top.name + " " + t("detail.tip.historyDominantFile");
}

function buildSkillsTip(skillBreakdown) {
  const top = skillBreakdown?.[0];
  if (!top) {
    return null;
  }
  return top.name + " " + t("detail.tip.skillsDominantSkill");
}

function buildReplayTip(toolReplayEstimates) {
  const top = toolReplayEstimates?.[0];
  if (!top || !top.estimatedReplayChars) {
    return null;
  }
  return t("detail.tip.toolReplay");
}

function buildEstimatedHistoryBreakdown(detail, toolReplayEstimates) {
  const totalHistory = detail?.run?.historyChars ?? 0;
  if (totalHistory <= 0) {
    return [];
  }

  const replayEstimate = Math.max(
    0,
    Math.min(
      totalHistory,
      (toolReplayEstimates || []).reduce(
        (sum, item) => sum + Math.max(0, item?.estimatedReplayChars ?? 0),
        0,
      ),
    ),
  );

  const repeatedErrorEstimate = Math.max(
    0,
    Math.min(
      replayEstimate,
      buildToolClusters(detail?.toolCalls || [])
        .filter(
          (cluster) =>
            (cluster.items || []).length > 1 &&
            (cluster.items || []).every((item) => (item.status ?? "") === "error"),
        )
        .reduce(
          (sum, cluster) =>
            sum +
            (cluster.items || []).reduce(
              (clusterSum, item) => clusterSum + Math.max(0, item?.outputSize ?? 0),
              0,
            ),
          0,
        ),
    ),
  );

  const compactionCount = detail?.historyCompactionCount ?? 0;
  const remainingAfterReplay = Math.max(0, totalHistory - replayEstimate);
  const summaryEstimate =
    compactionCount > 0
      ? Math.min(
          remainingAfterReplay,
          Math.round(remainingAfterReplay * Math.min(0.35, 0.12 * compactionCount)),
        )
      : 0;

  const rawHistoryEstimate = Math.max(0, totalHistory - replayEstimate - summaryEstimate);
  const unattributed = Math.max(
    0,
    totalHistory - rawHistoryEstimate - summaryEstimate - replayEstimate,
  );

  return [
    {
      label: "raw history",
      value: rawHistoryEstimate,
      ratio: safeRatio(rawHistoryEstimate, totalHistory),
    },
    {
      label: "summary estimate",
      value: summaryEstimate,
      ratio: safeRatio(summaryEstimate, totalHistory),
    },
    {
      label: "tool result replay",
      value: replayEstimate,
      ratio: safeRatio(replayEstimate, totalHistory),
    },
    {
      label: "repeated errors",
      value: repeatedErrorEstimate,
      ratio: safeRatio(repeatedErrorEstimate, totalHistory),
    },
    {
      label: "unattributed",
      value: unattributed,
      ratio: safeRatio(unattributed, totalHistory),
    },
  ].filter((item) => item.value > 0);
}

function buildEstimatedHistoryTip(items) {
  const top = items?.[0];
  if (!top) {
    return null;
  }
  if (top.label === "tool result replay") {
    return t("detail.tip.historyToolReplay");
  }
  if (top.label === "repeated errors") {
    return t("detail.tip.historyRepeatedErrors");
  }
  if (top.label === "summary estimate") {
    return t("detail.tip.historySummaryLikely");
  }
  if (top.label === "raw history") {
    return t("detail.tip.historyDominates");
  }
  return "A large share of history is still unattributed. Treat this as a heuristic and inspect transcript structure before trimming aggressively.";
}

function buildPerformanceTip(toolRatio, repeatedFailureWaste, runThroughput, llmOnlyThroughput) {
  const topWaste = repeatedFailureWaste?.[0];
  if (topWaste && (topWaste.ratio ?? 0) >= 0.15) {
    return t("detail.tip.repeatedToolWaste");
  }
  if (toolRatio != null && toolRatio >= 0.5) {
    return t("detail.tip.toolBound");
  }
  if (runThroughput !== "not reported" && llmOnlyThroughput !== "not reported" && runThroughput !== llmOnlyThroughput) {
    return t("detail.tip.nonLlmTime");
  }
  return null;
}

function buildStageTip(stageBreakdown) {
  const top = stageBreakdown?.[0];
  if (!top) {
    return null;
  }
  return t("detail.tip.stageStart") + top.label + t("detail.tip.stageEnd");
}

function filePriority(name) {
  const normalized = String(name || "").toUpperCase();
  if (normalized === "AGENTS.MD") return 0;
  if (normalized === "SOUL.MD") return 1;
  if (normalized === "USER.MD") return 2;
  if (normalized === "MEMORY.MD") return 3;
  if (normalized === "TOOLS.MD") return 4;
  return 10;
}

function formatContextFileItem(item, index) {
  const labels = [];
  if (index === 0) {
    labels.push(makePill("top", "critical"));
  }
  if (filePriority(item.name) < 5) {
    labels.push(makePill("key file", "info"));
  }
  if (item.truncated) {
    labels.push(makePill("truncated", "warning"));
  }
  if (item.missing) {
    labels.push(makePill("missing", "muted"));
  }
  const ratio = item.ratio ?? 0;
  return formatRankRow({
    title: item.name,
    metrics:
      "injected=" + formatCompactNumber(item.injectedChars) + " (" + formatNumber(item.injectedChars) + ")" +
      "  share=" + formatPercent(item.ratio),
    ratio,
    labels,
  });
}

function formatRankRow({ title, metrics, ratio, labels = [] }) {
  const width = Math.max(6, Math.min(100, Math.round((ratio ?? 0) * 100)));
  return (
    '<div class="rank-row">' +
      '<div class="rank-head">' +
        '<span class="rank-title">' + title + '</span>' +
        '<span class="rank-metrics">' + metrics + '</span>' +
      '</div>' +
      (labels.length > 0 ? '<div class="rank-tags">' + labels.join(" ") + '</div>' : "") +
      '<div class="rank-bar"><div class="rank-bar-fill" style="width:' + width + '%"></div></div>' +
    '</div>'
  );
}

function resolveDonutColor(title, label, index) {
  const normalizedTitle = String(title || "").toLowerCase();
  const normalizedLabel = String(label || "").toLowerCase();
  const fallback = ["#c85f34", "#366480", "#1f7a46", "#b56a00", "#8d4f8c", "#6c5b4b"];

  if (normalizedTitle === "input prompt budget") {
    if (normalizedLabel === "system") return "#e16d35";
    if (normalizedLabel === "skills") return "#8b5cf6";
    if (normalizedLabel === "history") return "#22c55e";
    if (normalizedLabel === "current") return "#f59e0b";
  }

  if (normalizedTitle === "system prompt") {
    if (normalizedLabel === "project context") return "#4ea7d8";
    if (normalizedLabel === "non-project") return "#e16d35";
  }

  if (normalizedTitle === "tool prompt") {
    if (normalizedLabel === "tool list") return "#d97706";
    if (normalizedLabel === "tool schema") return "#7c3aed";
  }

  if (normalizedTitle === "project context") {
    const projectPalette = ["#4ea7d8", "#22c55e", "#f59e0b", "#ec4899", "#a78bfa", "#f97316", "#14b8a6"];
    return projectPalette[index % projectPalette.length];
  }

  if (normalizedTitle === "skills prompt") {
    const skillsPalette = ["#8b5cf6", "#ec4899", "#06b6d4", "#f59e0b", "#22c55e", "#fb7185", "#38bdf8"];
    return skillsPalette[index % skillsPalette.length];
  }

  return fallback[index % fallback.length];
}

function buildDonutSegments(title, items) {
  const sorted = [...items].sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0));
  let start = 0;
  return sorted.map((item, index) => {
    const ratio = Math.max(0, Math.min(1, item.ratio ?? 0));
    const end = start + ratio * 360;
    const segment = {
      ...item,
      color: resolveDonutColor(title, item.label, index),
      start,
      end
    };
    start = end;
    return segment;
  });
}

function renderDonutBreakdown(title, centerLabel, items) {
  const segments = buildDonutSegments(title, items);
  const gradient = segments.length > 0
    ? segments.map((item) => item.color + " " + item.start + "deg " + item.end + "deg").join(", ")
    : "rgba(54,42,33,0.08) 0deg 360deg";
  const legends = segments.length > 0
    ? segments.map((item) =>
        '<div class="legend-row">' +
          '<div class="legend-topline">' +
            '<div class="legend-title"><span class="legend-swatch" style="background:' + item.color + '"></span>' + item.label + '</div>' +
            '<div class="legend-metrics">' + formatPercent(item.ratio) + '</div>' +
          '</div>' +
          '<div class="legend-metrics">' + item.metrics + '</div>' +
          ((item.labels || []).length > 0 ? '<div class="rank-tags">' + item.labels.join(" ") + '</div>' : "") +
        '</div>'
      ).join("")
    : '<div class="empty">No data.</div>';
  return (
    '<div class="donut-layout">' +
      '<div class="donut-wrap">' +
        '<div class="donut" style="background:conic-gradient(' + gradient + ')">' +
          '<div class="donut-label"><div><strong>' + centerLabel + '</strong>' + title + '</div></div>' +
        '</div>' +
      '</div>' +
      '<div class="legend-list">' + legends + '</div>' +
    '</div>'
  );
}

function renderShowMore(label, items) {
  if (!items || items.length === 0) {
    return "";
  }
  return (
    '<details class="show-more">' +
      '<summary>' + escapeInlineHtml(label) + '</summary>' +
      '<div class="legend-list" style="margin-top:10px">' + items.join("") + '</div>' +
    '</details>'
  );
}

function parseJsonSafe(value) {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function getStepMeta(step) {
  return parseJsonSafe(step?.metaJson) || {};
}

function getReplyPreviewFromStep(step) {
  const meta = getStepMeta(step);
  return typeof meta.previewText === "string" && meta.previewText.trim()
    ? meta.previewText.trim()
    : null;
}

function getReplyLinkReasonFromStep(step) {
  const meta = getStepMeta(step);
  return typeof meta.linkedBy === "string" && meta.linkedBy.trim()
    ? meta.linkedBy.trim()
    : null;
}

function getToolMeta(item) {
  return parseJsonSafe(item.metaJson) || {};
}

function getToolPayloadPreview(item) {
  const meta = getToolMeta(item);
  return meta.outputPayloadText ?? meta.payloadText ?? meta.inputPayloadText ?? null;
}

function getToolInputPreview(item) {
  const meta = getToolMeta(item);
  if (meta.inputPayloadText != null) {
    return meta.inputPayloadText;
  }
  if (meta.outputPayloadText == null && meta.payloadText != null) {
    return meta.payloadText;
  }
  return null;
}

function getToolOutputPreview(item) {
  const meta = getToolMeta(item);
  return meta.outputPayloadText ?? meta.payloadText ?? null;
}

function getToolErrorPreview(item) {
  return item.errorSummary ?? getToolMeta(item).errorText ?? null;
}

function getToolSchemaEntry(toolName, toolEntries) {
  if (!toolName || !Array.isArray(toolEntries)) {
    return null;
  }
  return toolEntries.find((entry) => entry?.name === toolName) ?? null;
}

function parseObjectPreview(previewText) {
  if (typeof previewText !== "string") {
    return null;
  }
  try {
    const parsed = JSON.parse(previewText);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function looksLikeValidationFailure(item, errorPreview) {
  const text = [item?.errorCode, item?.errorSummary, errorPreview]
    .filter((value) => typeof value === "string" && value.trim().length > 0)
    .join(" ");
  return /validation failed|must have required property|must be object|invalid params|required parameter/i.test(text);
}

function renderPreviewDisclosure(summaryLabel, title, previewText, emptyKey) {
  const content = previewText
    ? '<div><div class="timeline-meta"><strong>' + escapeInlineHtml(title) + '</strong></div><div class="payload-preview">' +
        escapeInlineHtml(previewText) +
      '</div></div>'
    : '<div><div class="preview-note">' + t(emptyKey) + '</div></div>';
  return '<details><summary>' + escapeInlineHtml(summaryLabel) + '</summary>' + content + '</details>';
}

function renderToolSchemaProfile(toolName, toolEntries) {
  const entry = getToolSchemaEntry(toolName, toolEntries);
  if (!entry) {
    return renderPreviewDisclosure(
      t("detail.action.viewToolSchemaProfile"),
      "Tool schema",
      null,
      "detail.preview.toolSchemaUnavailable",
    );
  }
  const sections = [];
  if (entry.summaryText) {
    sections.push(
      '<div><div class="timeline-meta"><strong>' +
        escapeInlineHtml(t("detail.schema.description")) +
        '</strong></div><div class="payload-preview">' +
        escapeInlineHtml(entry.summaryText) +
        "</div></div>",
    );
  }
  if (Array.isArray(entry.requiredKeys) && entry.requiredKeys.length > 0) {
    sections.push(
      '<div><div class="timeline-meta"><strong>' +
        escapeInlineHtml(t("detail.schema.required")) +
        '</strong></div><div class="payload-preview">' +
        escapeInlineHtml(entry.requiredKeys.join(", ")) +
        "</div></div>",
    );
  }
  if (entry.schemaText) {
    sections.push(
      '<div><div class="timeline-meta"><strong>' +
        escapeInlineHtml(t("detail.schema.schema")) +
        '</strong></div><div class="payload-preview">' +
        escapeInlineHtml(entry.schemaText) +
        "</div></div>",
    );
  }
  const metrics = [
    "tool=" + toolName,
    "summary chars=" + formatCompactNumber(entry.summaryChars),
    "schema chars=" + formatCompactNumber(entry.schemaChars),
    entry.propertiesCount != null ? "properties=" + formatCompactNumber(entry.propertiesCount) : null,
  ].filter(Boolean);
  sections.push(
    '<div><div class="timeline-meta"><strong>' +
      escapeInlineHtml(t("detail.schema.metrics")) +
      '</strong></div><div class="payload-preview">' +
      escapeInlineHtml(metrics.join("  •  ")) +
      "</div></div>",
  );
  return (
    '<details><summary>' +
    escapeInlineHtml(t("detail.action.viewToolSchemaProfile")) +
    "</summary>" +
    sections.join("") +
    "</details>"
  );
}

function renderToolInputSchemaCheck(item, toolEntries) {
  const entry = getToolSchemaEntry(item.toolName, toolEntries);
  if (!entry || !Array.isArray(entry.requiredKeys) || entry.requiredKeys.length === 0) {
    return "";
  }
  const inputPreview = getToolInputPreview(item);
  const inputObject = parseObjectPreview(inputPreview);
  const inputKeys = inputObject ? Object.keys(inputObject) : [];
  const missing = entry.requiredKeys.filter((key) => !inputKeys.includes(key));
  const rows = [
    '<div><div class="timeline-meta"><strong>' +
      escapeInlineHtml(t("detail.schema.inputKeys")) +
      '</strong></div><div class="payload-preview">' +
      escapeInlineHtml(inputKeys.length > 0 ? inputKeys.join(", ") : "{}") +
      '</div></div>',
  ];
  if (missing.length > 0) {
    rows.push(
      '<div><div class="timeline-meta"><strong>' +
        escapeInlineHtml(t("detail.schema.missingRequired")) +
        '</strong></div><div class="payload-preview">' +
        escapeInlineHtml(missing.join(", ")) +
        "</div></div>",
    );
  } else {
    rows.push(
      '<div><div class="preview-note">' +
        escapeInlineHtml(t("detail.schema.allRequiredPresent")) +
      "</div>",
    );
  }
  return (
    '<div><div class="timeline-meta"><strong>' +
      escapeInlineHtml(t("detail.schema.inputCheck")) +
      "</strong></div>" +
      rows.join("") +
    "</div>"
  );
}

function metricChip(label, value) {
  return '<span class="metric-chip"><span>' + label + '</span><strong>' + value + '</strong></span>';
}

function buildToolTimeLabel(tool) {
  const startLabel = tool.startAt != null ? formatTime(tool.startAt) : "start not recorded";
  const durationLabel = formatDuration(tool.durationMs, tool.startAt, tool.endAt);
  if (durationLabel === "incomplete") {
    return "started " + startLabel;
  }
  return "started " + startLabel + "  •  " + durationLabel;
}

function formatElapsedSinceRunStart(runStartAt, eventStartAt) {
  if (
    typeof runStartAt !== "number" ||
    !Number.isFinite(runStartAt) ||
    typeof eventStartAt !== "number" ||
    !Number.isFinite(eventStartAt) ||
    eventStartAt < runStartAt
  ) {
    return null;
  }
  return formatDuration(eventStartAt - runStartAt);
}

function summarizeClusterReason(cluster) {
  const first = cluster?.items?.[0];
  if (!first) {
    return "Repeated calls share the same fingerprint.";
  }
  const sameError = normalizeToolClusterText(getToolErrorPreview(first));
  const sameOutput = normalizeToolClusterText(getToolOutputPreview(first));
  if (sameError) {
    return "Same error repeated: " + sameError;
  }
  if (sameOutput) {
    return "Same output repeated: " + sameOutput;
  }
  return "Repeated calls share the same input fingerprint.";
}

function buildClusterActions(cluster) {
  const first = cluster?.items?.[0];
  if (!first) {
    return [];
  }
  const actions = [];
  const sameError = normalizeToolClusterText(getToolErrorPreview(first)) || "";
  const sameInput = normalizeToolClusterText(getToolInputPreview(first)) || "";
  const allErrors = (cluster.items || []).every((item) => (item.status ?? "") === "error");

  if (allErrors) {
    actions.push("retry loop likely");
  }
  if (sameInput) {
    actions.push("check tool input");
  }
  if (sameError) {
    actions.push("inspect error payload");
  }
  if (/path|file|directory|enoent|not found/i.test(sameError + " " + sameInput)) {
    actions.push("verify path or file");
  }
  if (/permission|denied|forbidden|sandbox/i.test(sameError)) {
    actions.push("check permissions");
  }
  if (/timeout|timed out|deadline/i.test(sameError)) {
    actions.push("check timeout");
  }
  return [...new Set(actions)].slice(0, 4);
}

function renderToolInspectionDetails(item, summaryLabel = "View call detail", toolEntries = []) {
  const inputPreview = getToolInputPreview(item);
  const outputPreview = getToolOutputPreview(item);
  const errorPreview = getToolErrorPreview(item);
  const meta = getToolMeta(item);
  const synthesizedFromTraceSteps = Boolean(meta.synthesizedFromTraceSteps);
  const sections = [];
  if (looksLikeValidationFailure(item, errorPreview)) {
    sections.push(
      '<div class="preview-note">' +
        escapeInlineHtml(t("detail.preview.toolValidationFailed")) +
      '</div>'
    );
  }
  if (inputPreview) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Input</strong></div><div class="payload-preview">' +
        escapeInlineHtml(inputPreview) +
      '</div></div>'
    );
  } else if (item.inputSize != null) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Input</strong></div><div class="preview-note">Input preview was not captured for this run.</div></div>'
    );
  } else if (synthesizedFromTraceSteps) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Input</strong></div><div class="preview-note">' +
        escapeInlineHtml(t("detail.preview.toolInputUnavailableFromTrace")) +
      '</div></div>'
    );
  }
  if (outputPreview) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Output</strong></div><div class="payload-preview">' +
        escapeInlineHtml(outputPreview) +
      '</div></div>'
    );
  } else if (item.outputSize != null && item.outputSize > 0) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Output</strong></div><div class="preview-note">Output preview was not captured for this run.</div></div>'
    );
  } else if (synthesizedFromTraceSteps) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Output</strong></div><div class="preview-note">' +
        escapeInlineHtml(t("detail.preview.toolOutputUnavailableFromTrace")) +
      '</div></div>'
    );
  }
  if (errorPreview) {
    sections.push(
      '<div><div class="timeline-meta"><strong>Error</strong></div><div class="payload-preview">' +
        escapeInlineHtml(errorPreview) +
      '</div></div>'
    );
  }
  const schemaCheck = renderToolInputSchemaCheck(item, toolEntries);
  if (schemaCheck) {
    sections.push(schemaCheck);
  }
  sections.push(renderToolSchemaProfile(item.toolName, toolEntries));
  if (sections.length === 0) {
    return "";
  }
  return '<details><summary>' + summaryLabel + '</summary>' + sections.join("") + '</details>';
}

function normalizeToolClusterText(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.replaceAll(/\s+/g, " ").trim();
  return normalized ? normalized : null;
}

function createToolClusterFingerprint(tool) {
  const input = normalizeToolClusterText(getToolInputPreview(tool));
  if (!input) {
    return null;
  }
  const error = normalizeToolClusterText(getToolErrorPreview(tool));
  const output = normalizeToolClusterText(getToolOutputPreview(tool));
  const result = error ?? output;
  if (!result) {
    return null;
  }
  return JSON.stringify({
    toolName: tool.toolName,
    status: tool.status ?? null,
    input,
    result,
  });
}

function buildToolClusters(tools) {
  const thresholdMs = 5_000;
  const clusters = [];
  for (const tool of tools || []) {
    const fingerprint = createToolClusterFingerprint(tool);
    const previous = clusters[clusters.length - 1];
    const previousTool = previous?.items?.[previous.items.length - 1];
    const previousStart = previousTool?.startAt ?? null;
    const currentStart = tool.startAt ?? null;
    const isConsecutive =
      previous &&
      previous.fingerprint &&
      fingerprint &&
      previous.fingerprint === fingerprint &&
      typeof previousStart === "number" &&
      typeof currentStart === "number" &&
      currentStart >= previousStart &&
      currentStart - previousStart <= thresholdMs;
    if (isConsecutive) {
      previous.items.push(tool);
      continue;
    }
    clusters.push({
      fingerprint,
      items: [tool],
    });
  }
  return clusters;
}

function getClusterDurationMs(cluster) {
  return (cluster?.items || []).reduce((sum, item) => sum + (item?.durationMs ?? 0), 0);
}

function buildRepeatedFailureWaste(detail) {
  const runDurationMs = detail?.run?.durationMs ?? null;
  const clusters = buildToolClusters(detail?.toolCalls || []);
  return clusters
    .filter((cluster) => (cluster.items || []).length > 1)
    .map((cluster) => {
      const first = cluster.items[0];
      const allErrors = cluster.items.every((item) => (item.status ?? "") === "error");
      const durationMs = getClusterDurationMs(cluster);
      return {
        toolName: first?.toolName ?? "unknown",
        count: cluster.items.length,
        status: allErrors ? "error" : first?.status ?? "unknown",
        durationMs,
        ratio:
          typeof runDurationMs === "number" && runDurationMs > 0 ? durationMs / runDurationMs : null,
        reason: summarizeClusterReason(cluster),
      };
    })
    .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0));
}

function renderRunCard(item) {
  const cacheMetrics = [];
  if (item.cacheReadTokens != null) {
    cacheMetrics.push(metricChip("cache read", formatCompactNumber(item.cacheReadTokens)));
  }
  if (item.cacheWriteTokens != null) {
    cacheMetrics.push(metricChip("cache write", formatCompactNumber(item.cacheWriteTokens)));
  }
  if (cacheMetrics.length === 0) {
    cacheMetrics.push(metricChip("cache", "n/a"));
  }
  const promptSplitMetrics = [];
  if (item.projectContextChars != null) {
    promptSplitMetrics.push(metricChip("project", formatCompactNumber(item.projectContextChars)));
  }
  if (item.nonProjectContextChars != null) {
    promptSplitMetrics.push(metricChip("non-project", formatCompactNumber(item.nonProjectContextChars)));
  }
  const toolPromptMetrics = [];
  if (item.toolListChars != null) {
    toolPromptMetrics.push(metricChip("tool list", formatCompactNumber(item.toolListChars)));
  }
  if (item.toolSchemaChars != null) {
    toolPromptMetrics.push(metricChip("tool schema", formatCompactNumber(item.toolSchemaChars)));
  }
  const throughput = formatThroughput(item.totalTokens, item.durationMs);
  const statusHint =
    typeof item.statusHint === "string" && item.statusHint.trim().length > 0
      ? '<div class="entity-summary">' +
          makePill(item.statusHintSeverity ?? "warning", severityClass(item.statusHintSeverity ?? "warning")) +
          " " +
          escapeInlineHtml(item.statusHint) +
        "</div>"
      : "";
  return (
    '<div class="entity-card">' +
      '<div class="entity-topline">' +
        '<div class="entity-title"><code>' + item.runId + '</code> ' + makePill(item.status ?? "unknown", statusClass(item.status)) + '</div>' +
        '<div class="entity-summary">' + formatDuration(item.durationMs, item.startAt, item.endAt) + '</div>' +
      '</div>' +
      '<div class="entity-summary">agent=' + (item.agentId ?? "not reported") + '  model=' + (item.model ?? "not reported") + '</div>' +
      '<div class="entity-summary">started=' + formatTime(item.startAt) + '</div>' +
      statusHint +
      '<div class="metric-strip">' +
        metricChip("tokens", item.totalTokens != null ? formatCompactNumber(item.totalTokens) : "n/a") +
        metricChip("input", item.inputTokens != null ? formatCompactNumber(item.inputTokens) : "n/a") +
        metricChip("output", item.outputTokens != null ? formatCompactNumber(item.outputTokens) : "n/a") +
        metricChip("throughput", throughput) +
        cacheMetrics.join("") +
        promptSplitMetrics.join("") +
        toolPromptMetrics.join("") +
      '</div>' +
    '</div>'
  );
}

function renderFindingCard(item) {
  return (
    '<div class="entity-card">' +
      '<div class="entity-topline">' +
        '<div class="entity-title">' + makePill(item.severity, severityClass(item.severity)) + '<strong>' + item.title + '</strong></div>' +
        '<div class="entity-summary"><code>' + item.code + '</code></div>' +
      '</div>' +
      '<div class="entity-summary">' + item.summary + '</div>' +
      '<div class="metric-strip">' +
        metricChip("run", item.runId ?? "n/a") +
        metricChip("updated", formatTime(item.updatedAt)) +
      '</div>' +
    '</div>'
  );
}

function renderToolCallCard(item, toolEntries = []) {
  const tone = statusClass(item.status);
  return (
    '<div class="tool-call-card ' + tone + '">' +
      '<div class="entity-topline">' +
        '<div class="entity-title"><strong>' + item.toolName + '</strong> ' + makePill(item.status ?? "unknown", tone) + '</div>' +
        '<div class="entity-summary">' + formatDuration(item.durationMs, item.startAt, item.endAt) + '</div>' +
      '</div>' +
      '<div class="metric-strip">' +
        metricChip("input", item.inputSize != null ? formatCompactNumber(item.inputSize) : "n/a") +
        metricChip("output", item.outputSize != null ? formatCompactNumber(item.outputSize) : "n/a") +
      '</div>' +
      renderToolInspectionDetails(item, "View call detail", toolEntries) +
    '</div>'
  );
}

function renderFlowToolNode(tool, toolEntries = [], runStartAt = null) {
  const elapsedSinceRunStart = formatElapsedSinceRunStart(runStartAt, tool.startAt);
  return (
    '<div class="tool-node">' +
      '<div class="tool-node-top">' +
        '<div class="tool-node-title">' +
          '<strong>' + tool.toolName + '</strong>' +
          makePill(tool.status ?? "unknown", statusClass(tool.status)) +
        '</div>' +
        '<div class="timeline-meta">' +
          [
            buildToolTimeLabel(tool),
            elapsedSinceRunStart ? 'elapsed since run start ' + elapsedSinceRunStart : null,
          ].filter(Boolean).join('  •  ') +
        '</div>' +
      '</div>' +
      '<div class="metric-strip">' +
        metricChip("input", tool.inputSize != null ? formatCompactNumber(tool.inputSize) : "n/a") +
        metricChip("output", tool.outputSize != null ? formatCompactNumber(tool.outputSize) : "n/a") +
      '</div>' +
      renderToolInspectionDetails(tool, "View call detail", toolEntries) +
    '</div>'
  );
}

function renderFlowToolCluster(cluster, toolEntries = [], runStartAt = null) {
  if (!cluster || !cluster.items || cluster.items.length === 0) {
    return "";
  }
  if (cluster.items.length === 1) {
    return renderFlowToolNode(cluster.items[0], toolEntries, runStartAt);
  }
  const first = cluster.items[0];
  const last = cluster.items[cluster.items.length - 1];
  const tone = statusClass(first.status);
  const sameError = normalizeToolClusterText(getToolErrorPreview(first));
  const sameInput = normalizeToolClusterText(getToolInputPreview(first));
  const clusterDurationMs = getClusterDurationMs(cluster);
  const allErrors = cluster.items.every((item) => (item.status ?? "") === "error");
  const actions = buildClusterActions(cluster);
  const clusterRatio =
    typeof last?.durationMs === "number" || typeof first?.durationMs === "number"
      ? formatDuration(clusterDurationMs)
      : "not reported";
  const elapsedSinceRunStart = formatElapsedSinceRunStart(runStartAt, first.startAt);
  const anomalyTitle = allErrors
    ? first.toolName + " kept failing with the same fingerprint"
    : first.toolName + " repeated with the same fingerprint";
  return (
    '<div class="tool-node anomaly">' +
      '<div class="tool-node-top">' +
        '<div class="tool-node-title">' +
          '<strong>' + first.toolName + '</strong>' +
          makePill((first.status ?? "unknown") + " ×" + cluster.items.length, tone) +
        '</div>' +
        '<div class="timeline-meta">' +
          [
            formatTime(first.startAt) + ' → ' + formatTime(last.endAt ?? last.startAt),
            elapsedSinceRunStart ? 'elapsed since run start ' + elapsedSinceRunStart : null,
          ].filter(Boolean).join('  •  ') +
        '</div>' +
      '</div>' +
      '<div class="anomaly-summary">' +
        '<div class="anomaly-headline">' + escapeInlineHtml(anomalyTitle) + '</div>' +
        '<div class="anomaly-copy">' +
          'Repeated ' + cluster.items.length + ' consecutive calls' +
          (allErrors ? ' without escaping the same error path.' : ' with the same output or error fingerprint.') +
        '</div>' +
        '<div class="timeline-meta">' + escapeInlineHtml(summarizeClusterReason(cluster)) + '</div>' +
        (actions.length > 0
          ? '<div class="anomaly-actions">' +
              actions.map((action) => '<span class="anomaly-action">' + escapeInlineHtml(action) + '</span>').join("") +
            '</div>'
          : '') +
      '</div>' +
      '<div class="metric-strip">' +
        metricChip("waste", formatDuration(clusterDurationMs)) +
        metricChip("calls", formatCompactNumber(cluster.items.length)) +
        metricChip("window", clusterRatio) +
        metricChip("first", formatDuration(first.durationMs, first.startAt, first.endAt)) +
        metricChip("last", formatDuration(last.durationMs, last.startAt, last.endAt)) +
      '</div>' +
      '<details><summary>View ' + cluster.items.length + ' repeated calls</summary>' +
        (sameInput
          ? '<div><div class="timeline-meta"><strong>Shared input</strong></div><div class="payload-preview">' +
              escapeInlineHtml(sameInput) +
            '</div></div>'
          : '') +
        (sameError
          ? '<div><div class="timeline-meta"><strong>Shared error</strong></div><div class="payload-preview">' +
              escapeInlineHtml(sameError) +
            '</div></div>'
          : '') +
        '<div class="tool-stack" style="margin-top:10px">' +
          cluster.items.map((item) => renderFlowToolNode(item, toolEntries)).join("") +
        '</div>' +
      '</details>' +
    '</div>'
  );
}

function renderFlowLlmNode(interaction) {
  const attemptLabel =
    interaction.attemptIndex === "unassigned"
      ? "Unassigned tools"
      : "Attempt " + interaction.attemptIndex;
  const promptParts = [
    interaction.systemPromptChars != null ? "system=" + formatCompactNumber(interaction.systemPromptChars) : null,
    interaction.historyChars != null ? "history=" + formatCompactNumber(interaction.historyChars) : null,
    interaction.currentPromptChars != null ? "current=" + formatCompactNumber(interaction.currentPromptChars) : null,
  ].filter(Boolean);
  const throughput = formatThroughput(interaction.totalTokens, interaction.durationMs);
  const timingLines = [
    interaction.startAt != null ? "started " + formatTime(interaction.startAt) : null,
    interaction.endAt != null ? "ended " + formatTime(interaction.endAt) : null,
    interaction.durationMs != null || interaction.startAt != null
      ? "duration " + formatDuration(interaction.durationMs, interaction.startAt, interaction.endAt)
      : null,
  ].filter(Boolean);
  return (
    '<div class="tool-node llm">' +
      '<div class="tool-node-top">' +
        '<div class="tool-node-title">' +
          '<strong>' + attemptLabel + '</strong>' +
          makePill(interaction.status ?? "unknown", statusClass(interaction.status)) +
        '</div>' +
        '<div class="timeline-meta">' + escapeInlineHtml(timingLines.join("  •  ")) + '</div>' +
      '</div>' +
      '<div class="timeline-meta">model=' + (interaction.model ?? "not reported") + '  provider=' + (interaction.provider ?? "not reported") + '</div>' +
      '<div class="metric-strip">' +
        metricChip("tokens", interaction.totalTokens != null ? formatCompactNumber(interaction.totalTokens) : "n/a") +
        metricChip("input", interaction.inputTokens != null ? formatCompactNumber(interaction.inputTokens) : "n/a") +
        metricChip("output", interaction.outputTokens != null ? formatCompactNumber(interaction.outputTokens) : "n/a") +
        metricChip("throughput", throughput) +
      '</div>' +
      ((promptParts.length > 0 || interaction.startAt != null)
        ? '<details><summary>View prompt footprint</summary><div class="payload-preview">' +
            escapeInlineHtml(
              [
                promptParts.length > 0 ? promptParts.join("  ") : null,
                interaction.startAt != null ? "started=" + formatTime(interaction.startAt) : null,
              ].filter(Boolean).join("\\\\n")
            ) +
          '</div></details>'
        : '') +
    '</div>'
  );
}

function buildExecutionFlow(detail) {
  const interactions = [...(detail.llmInteractions || [])].sort(
    (a, b) => (a.startAt ?? 0) - (b.startAt ?? 0)
  );
  const tools = [...(detail.toolCalls || [])].sort((a, b) => (a.startAt ?? 0) - (b.startAt ?? 0));
  const traceSteps = detail.traceSteps || [];
  const firstStepByName = (name) => traceSteps.find((item) => item.stepName === name) ?? null;
  const lastStepByName = (name) => {
    for (let index = traceSteps.length - 1; index >= 0; index -= 1) {
      if (traceSteps[index]?.stepName === name) {
        return traceSteps[index];
      }
    }
    return null;
  };
  const ingressSteps = [
    firstStepByName("inbound_received"),
    firstStepByName("route_resolved"),
  ].filter(Boolean);
  const replyQueuedStep = lastStepByName("final_reply_queued");
  const replySentStep = lastStepByName("reply_sent");
  const consumedToolIds = new Set();
  const groups = interactions.map((interaction, index) => {
    const nextStart = interactions[index + 1]?.startAt ?? Number.POSITIVE_INFINITY;
    const groupedTools = tools.filter((tool) => {
      const startAt = tool.startAt ?? 0;
      const matches = startAt >= (interaction.startAt ?? 0) && startAt < nextStart;
      if (matches && tool.toolCallId) {
        consumedToolIds.add(tool.toolCallId);
      }
      return matches;
    });
    return {
      interaction,
      tools: groupedTools,
      isLast: index === interactions.length - 1,
      replyQueuedStep: index === interactions.length - 1 ? replyQueuedStep ?? null : null,
      replySentStep: index === interactions.length - 1 ? replySentStep ?? null : null,
    };
  });
  const orphanTools = tools.filter((tool) => !tool.toolCallId || !consumedToolIds.has(tool.toolCallId));
  if (orphanTools.length > 0) {
    groups.unshift({
      interaction: {
        attemptIndex: "unassigned",
        startAt: orphanTools[0]?.startAt ?? null,
        endAt: orphanTools[orphanTools.length - 1]?.endAt ?? null,
        durationMs: orphanTools.reduce((sum, tool) => sum + (tool.durationMs ?? 0), 0),
        status: "warning",
        model: null,
        provider: null,
        totalTokens: null,
        inputTokens: null,
        outputTokens: null,
        systemPromptChars: null,
        historyChars: null,
        currentPromptChars: null,
      },
      tools: orphanTools,
      isLast: groups.length === 0,
      replyQueuedStep: groups.length === 0 ? replyQueuedStep ?? null : null,
      replySentStep: groups.length === 0 ? replySentStep ?? null : null,
    });
  }
  return {
    ingressSteps,
    runStartAt: detail?.run?.startAt ?? null,
    groups,
  };
}

function buildToolReplayEstimates(flow) {
  const groups = Array.isArray(flow) ? flow : (flow?.groups || []);
  return groups
    .map((group, index) => {
      const tools = group.tools || [];
      if (tools.length === 0) {
        return null;
      }
      const interaction = group.interaction || {};
      const nextInteraction = groups[index + 1]?.interaction || null;
      const totalToolOutputChars = tools.reduce((sum, tool) => sum + (tool.outputSize ?? 0), 0);
      const historyDelta =
        nextInteraction &&
        typeof nextInteraction.historyChars === "number" &&
        typeof interaction.historyChars === "number"
          ? Math.max(0, nextInteraction.historyChars - interaction.historyChars)
          : null;
      const estimatedReplayChars =
        historyDelta != null ? Math.min(totalToolOutputChars, historyDelta) : totalToolOutputChars || null;
      return {
        attemptIndex: interaction.attemptIndex,
        toolCount: tools.length,
        totalToolOutputChars,
        nextAttemptIndex: nextInteraction?.attemptIndex ?? null,
        historyDelta,
        estimatedReplayChars,
      };
    })
    .filter(Boolean);
}

function renderExecutionFlow(flow, toolEntries = []) {
  const ingressSteps = flow?.ingressSteps || [];
  const groups = flow?.groups || [];
  const runStartAt = flow?.runStartAt ?? null;
  if (groups.length === 0) {
    return '<div class="empty">No execution flow recorded for this run yet.</div>';
  }
  return (
    '<div class="flow">' +
      (ingressSteps.length > 0
        ? '<div class="flow-step">' +
            '<div class="timeline-meta">Ingress and run startup</div>' +
            '<div class="tool-stack">' +
              ingressSteps.map((step) =>
                '<div class="tool-node">' +
                  '<div class="tool-node-top">' +
                    '<div class="tool-node-title"><strong>' + summarizeStepName(step.stepName) + '</strong>' + makePill(step.status ?? "unknown", statusClass(step.status)) + '</div>' +
                    '<div class="timeline-meta">' + (step.startAt != null ? formatTime(step.startAt) : "not recorded") + '</div>' +
                  '</div>' +
                '</div>'
              ).join("") +
            '</div>' +
            '<div class="flow-arrow">↓</div>' +
          '</div>'
        : '') +
      groups.map((group) => {
        const interaction = group.interaction;
        const toolClusters = buildToolClusters(group.tools);
        const toolMarkup = group.tools.length > 0
          ? '<div class="flow-tools"><div class="flow-tools-title">Triggered tools</div><div class="tool-stack">' +
              toolClusters.map((cluster) => renderFlowToolCluster(cluster, toolEntries, runStartAt)).join("") +
            '</div></div>'
          : '<div class="timeline-meta">No tool calls were recorded after this attempt.</div>';
        const replyQueuedPreview = getReplyPreviewFromStep(group.replyQueuedStep);
        const replySentPreview = getReplyPreviewFromStep(group.replySentStep);
        const replyMarkup = group.replyQueuedStep || group.replySentStep
          ? '<div class="flow-lane reply">' +
              '<div class="flow-lane-title">Reply</div>' +
              (group.replyQueuedStep
                ? '<div class="timeline-item">' +
                    '<div class="timeline-topline">' +
                      '<div class="timeline-title">' +
                        makePill("reply", "success") +
                        '<span>Reply queued</span>' +
                      '</div>' +
                      '<div class="timeline-meta">' +
                        'queued at ' + formatTime(group.replyQueuedStep.startAt) +
                      '</div>' +
                    '</div>' +
                    '<div class="timeline-meta">The final response was queued for delivery.</div>' +
                    (replyQueuedPreview
                      ? renderPreviewDisclosure(t("detail.action.viewReplySummary"), "Reply preview", replyQueuedPreview, "detail.preview.replyUnavailable")
                      : "") +
                  '</div>'
                : '') +
              (group.replySentStep
                ? '<div class="timeline-item">' +
                    '<div class="timeline-topline">' +
                      '<div class="timeline-title">' +
                        makePill("sent", statusClass(group.replySentStep.status)) +
                        '<span>Reply sent</span>' +
                      '</div>' +
                      '<div class="timeline-meta">' +
                        'sent at ' + formatTime(group.replySentStep.startAt) +
                      '</div>' +
                    '</div>' +
                    '<div class="timeline-meta">' +
                      ((group.replySentStep.status ?? "success") === "success"
                        ? "The reply reached the outbound send hook."
                        : "The outbound send hook reported a delivery failure.") +
                    '</div>' +
                    (replySentPreview
                      ? renderPreviewDisclosure(t("detail.action.viewReplySummary"), "Reply preview", replySentPreview, "detail.preview.replyUnavailable")
                      : "") +
                  '</div>'
                : '') +
            '</div>'
          : '<div class="flow-lane reply"><div class="flow-lane-title">Reply</div><div class="timeline-meta">No reply event was recorded for this step yet.</div></div>';
        const nextInteraction = groups[groups.indexOf(group) + 1]?.interaction ?? null;
        const totalToolOutputChars = (group.tools || []).reduce((sum, tool) => sum + (tool.outputSize ?? 0), 0);
        const historyDelta =
          nextInteraction &&
          typeof nextInteraction.historyChars === "number" &&
          typeof interaction.historyChars === "number"
            ? Math.max(0, nextInteraction.historyChars - interaction.historyChars)
            : null;
        const replayEstimate =
          totalToolOutputChars > 0
            ? '<div class="timeline-meta">tool output=' + formatCompactNumber(totalToolOutputChars) +
                (historyDelta != null
                  ? '  •  next history delta=' + formatCompactNumber(historyDelta) +
                    '  •  replay estimate=' + formatCompactNumber(Math.min(totalToolOutputChars, historyDelta))
                  : '  •  replay estimate=' + formatCompactNumber(totalToolOutputChars)) +
              '</div>'
            : '';
        return (
          '<div class="flow-step">' +
            '<div class="timeline-meta">' +
              (interaction.attemptIndex === "unassigned"
                ? 'Tool calls recorded without a matching LLM attempt window.'
                : 'Attempt ' + interaction.attemptIndex + ' started ' + formatTime(interaction.startAt)) +
            '</div>' +
            replayEstimate +
            '<div class="flow-lanes">' +
              '<div class="flow-lane llm">' +
                '<div class="flow-lane-title">LLM</div>' +
                renderFlowLlmNode(interaction) +
              '</div>' +
              '<div class="flow-lane tools">' +
                '<div class="flow-lane-title">Tools</div>' +
                toolMarkup +
              '</div>' +
              replyMarkup +
            '</div>' +
            (!group.isLast ? '<div class="flow-arrow">↓</div>' : '') +
          '</div>'
        );
      }).join("") +
    '</div>'
  );
}

return {
  detailSectionTitleKey,
  localizedDetailSectionTitle,
  formatNumber,
  escapeInlineHtml,
  formatCompactNumber,
  resolveDurationMs,
  formatDuration,
  formatStepDuration,
  formatTime,
  severityClass,
  statusClass,
  makePill,
  formatTokenLine,
  formatPromptPart,
  formatMetricValue,
  formatPercent,
  safeRatio,
  computeThroughput,
  formatThroughput,
  explainFindings,
  summarizeStepName,
  findSlowestEntry,
  buildVisibleLatencySteps,
  buildStageBreakdown,
  buildPromptBreakdown,
  buildSystemPromptSplit,
  buildToolPromptSplit,
  buildContextFileBreakdown,
  buildSkillBreakdown,
  buildPromptBudgetTip,
  buildSystemLayersTip,
  buildToolPromptTip,
  buildContextFilesTip,
  buildSkillsTip,
  buildReplayTip,
  buildEstimatedHistoryBreakdown,
  buildEstimatedHistoryTip,
  buildPerformanceTip,
  buildStageTip,
  filePriority,
  formatContextFileItem,
  formatRankRow,
  resolveDonutColor,
  buildDonutSegments,
  renderDonutBreakdown,
  renderShowMore,
  parseJsonSafe,
  getStepMeta,
  getReplyPreviewFromStep,
  getReplyLinkReasonFromStep,
  getToolMeta,
  getToolPayloadPreview,
  getToolInputPreview,
  getToolOutputPreview,
  getToolErrorPreview,
  getToolSchemaEntry,
  renderPreviewDisclosure,
  renderToolSchemaProfile,
  metricChip,
  buildToolTimeLabel,
  summarizeClusterReason,
  buildClusterActions,
  renderToolInspectionDetails,
  normalizeToolClusterText,
  createToolClusterFingerprint,
  buildToolClusters,
  getClusterDurationMs,
  buildRepeatedFailureWaste,
  renderRunCard,
  renderFindingCard,
  renderToolCallCard,
  renderFlowToolNode,
  renderFlowToolCluster,
  renderFlowLlmNode,
  buildExecutionFlow,
  buildToolReplayEstimates,
  renderExecutionFlow,
};
}
