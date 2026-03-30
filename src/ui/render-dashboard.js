export function createMonitorDashboardRenderers({ t, heroEl, settingsFormEl, settingsFeedbackEl, helpers }) {
  const {
    formatMetricValue,
    formatDuration,
    formatCompactNumber,
    formatTime,
    formatNumber,
    escapeInlineHtml,
    computeThroughput,
    formatThroughput,
    severityClass,
    renderFindingCard,
  } = helpers;

function renderStats(summary) {
  const target = document.getElementById("summary-stats");
  target.innerHTML = "";
  const entries = [
    {
      label: "Runs",
      value: formatMetricValue(summary.runs24h),
      hint: "Completed model executions in the last 24 hours.",
      kind: "info emphasis"
    },
    {
      label: "Avg Latency",
      value: formatDuration(summary.avgRunDurationMs24h),
      hint: "Average end-to-end run duration across recent traffic.",
      kind: summary.avgRunDurationMs24h != null && summary.avgRunDurationMs24h >= 120_000 ? "warning emphasis" : "info emphasis"
    },
    {
      label: "Tokens",
      value: formatMetricValue(summary.totalTokens24h, true),
      hint: "Combined input and output token volume.",
      kind: "metric"
    },
    {
      label: "Findings",
      value: formatMetricValue(summary.findings24h),
      hint: "Rule-based optimization signals generated from recent runs.",
      kind: summary.criticalFindings24h > 0 ? "warning metric" : "metric"
    },
    {
      label: "Errors",
      value: formatMetricValue(summary.errorRuns24h),
      hint: "Runs that ended in error or timeout.",
      kind: summary.errorRuns24h > 0 ? "critical metric" : "metric"
    },
    {
      label: "Critical",
      value: formatMetricValue(summary.criticalFindings24h),
      hint: "High-priority findings worth checking first.",
      kind: summary.criticalFindings24h > 0 ? "critical metric" : "metric"
    }
  ];
  for (const entry of entries) {
    const card = document.createElement("div");
    card.className = "stat metric " + (entry.kind || "");
    card.innerHTML = '<span class="label"></span><span class="value"></span><span class="hint"></span>';
    card.querySelector(".label").textContent = entry.label;
    card.querySelector(".value").textContent = entry.value;
    card.querySelector(".hint").textContent = entry.hint;
    target.appendChild(card);
  }
}

function renderHeroStrip(params) {
  const target = document.getElementById("hero-strip");
  if (!target) {
    return;
  }
  const summary = params?.summary || {};
  const status = params?.status || {};
  const hotspots = params?.hotspots || {};
  const entries = [
    {
      label: "Runs 24h",
      value: formatMetricValue(summary.runs24h),
      meta: (summary.errorRuns24h ?? 0) > 0
        ? formatCompactNumber(summary.errorRuns24h) + " errored runs"
        : "No run failures recorded",
    },
    {
      label: "Latency",
      value: formatDuration(summary.avgRunDurationMs24h),
      meta: hotspots?.slowAgents?.[0]
        ? "slowest: " + hotspots.slowAgents[0].key
        : "No dominant latency hotspot",
    },
    {
      label: "Tokens",
      value: formatMetricValue(summary.totalTokens24h, true),
      meta: hotspots?.heavyModels?.[0]
        ? "heaviest model: " + hotspots.heavyModels[0].key
        : "Token volume looks balanced",
    },
    {
      label: "Health",
      value: status.started ? "Gateway live" : "Gateway down",
      meta:
        "critical findings: " + formatCompactNumber(summary.criticalFindings24h ?? 0) +
        "  •  channels online: " + formatCompactNumber(summary.channelsOnline ?? 0),
    },
  ];
  target.innerHTML = entries
    .map(
      (entry) =>
        '<div class="hero-signal">' +
          '<div class="hero-signal-label">' + entry.label + '</div>' +
          '<div class="hero-signal-value">' + entry.value + '</div>' +
          '<div class="hero-signal-meta">' + entry.meta + '</div>' +
        '</div>',
    )
    .join("");

  const heroLive = document.getElementById("hero-live");
  if (heroLive) {
    heroLive.textContent =
      (status.started ? "Gateway live" : "Gateway offline") +
      "  •  " +
      "updated " +
      new Date().toLocaleTimeString();
  }
}

function renderFeatureBanners(status) {
  const target = document.getElementById("feature-banners");
  if (!target) {
    return;
  }
  const items = [];
  if (status.optimizeFutureTranscriptWrites) {
    items.push({
      label: t("settings.optimizeFutureTranscriptWrites.label"),
      text: t("settings.optimizeFutureTranscriptWrites.enabledBanner"),
    });
  }
  target.innerHTML = items
    .map(
      (item) =>
        '<div class="feature-banner on">' +
          '<span class="feature-banner-label">' + escapeInlineHtml(item.label) + '</span>' +
          '<span class="feature-banner-text">' + escapeInlineHtml(item.text) + '</span>' +
        '</div>',
    )
    .join("");
}

function renderStatus(status) {
  renderFeatureBanners(status);
  const target = document.getElementById("status-stats");
  target.innerHTML = "";
  const entries = [
    ["Started", status.started ? "yes" : "no"],
    ["Retention", formatCompactNumber(status.retentionDays) + " days"],
    ["Cleanup Interval", formatDuration(status.cleanupIntervalMs)],
    ["Trace Window", formatDuration(status.recentTraceWindowMs)],
    ["Last Cleanup", formatTime(status.lastCleanupAt)],
    ["Capture Prompt", status.capturePromptText ? "on" : "off"],
    ["Capture LLM Payload Files", status.captureLlmPayloadFiles ? "on" : "off"],
    ["Capture Diagnostic Logs", status.captureDiagnosticLogs ? "on" : "off"],
    ["Diagnostic Log", status.diagnosticLogPath ?? "not available"],
    ["Future Transcript Hygiene", status.optimizeFutureTranscriptWrites ? "on" : "off"]
  ];
  for (const [label, value] of entries) {
    const card = document.createElement("div");
    card.className = "stat";
    card.innerHTML = '<span class="label"></span><span class="value"></span>';
    card.querySelector(".label").textContent = label;
    card.querySelector(".value").textContent = value;
    target.appendChild(card);
  }

  const cleanupTarget = document.getElementById("cleanup-stats");
  cleanupTarget.innerHTML = "";
  const cleanup = status.lastCleanupStats;
  if (!cleanup) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No cleanup has been recorded yet.";
    cleanupTarget.appendChild(empty);
    return;
  }
  const item = document.createElement("div");
  item.className = "item";
  item.innerHTML =
    '<div class="item-title">Last Cleanup Result</div>' +
    '<div class="item-meta">traceSteps=' + formatNumber(cleanup.traceSteps) +
    '  toolCalls=' + formatNumber(cleanup.toolCalls) +
    '  findings=' + formatNumber(cleanup.findings) +
    '  runs=' + formatNumber(cleanup.runs) +
    '  traces=' + formatNumber(cleanup.traces) +
    '  sessions=' + formatNumber(cleanup.sessions) +
    '  channelHealth=' + formatNumber(cleanup.channelHealth) +
    '  payloadSnapshots=' + formatNumber(cleanup.payloadSnapshots) +
    '  payloadFiles=' + formatNumber(cleanup.payloadFiles) +
    '  payloadBytes=' + formatCompactNumber(cleanup.payloadBytes) + '</div>' +
    '<div class="item-meta" style="margin-top:8px">db=' + escapeInlineHtml(status.dbPath ?? "n/a") + '</div>';
  cleanupTarget.appendChild(item);
}

function renderRunTrends(runs) {
  const target = document.getElementById("run-trends");
  if (!target) {
    return;
  }
  target.innerHTML = "";
  if (!runs || runs.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No recent runs recorded.";
    target.appendChild(empty);
    return;
  }
  const completedRuns = runs.filter(
    (run) => typeof run.durationMs === "number" || typeof run.totalTokens === "number",
  );
  const avgDurationMs =
    completedRuns.length > 0
      ? completedRuns.reduce((sum, run) => sum + (run.durationMs || 0), 0) / completedRuns.length
      : null;
  const avgTotalTokens =
    completedRuns.length > 0
      ? completedRuns.reduce((sum, run) => sum + (run.totalTokens || 0), 0) / completedRuns.length
      : null;
  const maxDurationMs = Math.max(1, ...runs.map((run) => run.durationMs || 0));
  const maxTotalTokens = Math.max(1, ...runs.map((run) => run.totalTokens || 0));

  const summary = document.createElement("div");
  summary.className = "trend-summary-grid";
  summary.innerHTML =
    '<div class="trend-summary-card"><span class="label">Avg latency</span><strong>' +
    escapeInlineHtml(formatDuration(avgDurationMs)) +
    '</strong></div>' +
    '<div class="trend-summary-card"><span class="label">Avg tokens</span><strong>' +
    escapeInlineHtml(avgTotalTokens != null ? formatCompactNumber(Math.round(avgTotalTokens)) : "n/a") +
    '</strong></div>' +
    '<div class="trend-summary-card"><span class="label">Avg throughput</span><strong>' +
    escapeInlineHtml(
      completedRuns.length > 0
        ? formatThroughput(
            completedRuns.reduce((sum, run) => sum + (run.totalTokens || 0), 0) / completedRuns.length,
            avgDurationMs,
          )
        : "n/a",
    ) +
    '</strong></div>';
  target.appendChild(summary);

  const width = 760;
  const height = 240;
  const padX = 18;
  const padTop = 16;
  const padBottom = 34;
  const usableWidth = width - padX * 2;
  const usableHeight = height - padTop - padBottom;
  const denominator = Math.max(1, runs.length - 1);
  const projectX = (index) => padX + (usableWidth * index) / denominator;
  const projectY = (ratio) => padTop + usableHeight * (1 - ratio);
  const toPoint = (run, index, fieldMax, field) => {
    const rawValue = typeof run[field] === "number" ? run[field] : 0;
    const ratio = Math.max(0, Math.min(1, rawValue / fieldMax));
    return {
      x: projectX(index),
      y: projectY(ratio),
      value: rawValue,
      run,
    };
  };
  const latencyPoints = runs.map((run, index) => toPoint(run, index, maxDurationMs, "durationMs"));
  const tokenPoints = runs.map((run, index) => toPoint(run, index, maxTotalTokens, "totalTokens"));
  const pointsToPolyline = (points) => points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const axisLabels = runs
    .map((run, index) => {
      if (runs.length > 8 && index !== 0 && index !== runs.length - 1 && index % Math.ceil(runs.length / 5) !== 0) {
        return "";
      }
      return (
        '<span class="trend-axis-label" style="left:' +
        (((projectX(index) - padX) / usableWidth) * 100).toFixed(1) +
        '%">' +
        escapeInlineHtml(formatTime(run.startAt)) +
        "</span>"
      );
    })
    .join("");

  const chart = document.createElement("div");
  chart.className = "trend-chart";
  chart.innerHTML =
    '<div class="trend-legend">' +
      '<span class="trend-legend-item"><i class="trend-legend-swatch latency"></i>Latency</span>' +
      '<span class="trend-legend-item"><i class="trend-legend-swatch tokens"></i>Tokens</span>' +
    "</div>" +
    '<div class="trend-plot-card">' +
      '<div class="trend-plot-meta">' +
        '<span>recent runs: ' + escapeInlineHtml(formatCompactNumber(runs.length)) + '</span>' +
        '<span>latency max: ' + escapeInlineHtml(formatDuration(maxDurationMs)) + '</span>' +
        '<span>tokens max: ' + escapeInlineHtml(formatCompactNumber(maxTotalTokens)) + '</span>' +
      "</div>" +
      '<div class="trend-plot">' +
        '<svg class="trend-svg" viewBox="0 0 ' + width + " " + height + '" preserveAspectRatio="none" aria-hidden="true">' +
          '<line class="trend-grid-line" x1="' + padX + '" y1="' + projectY(1).toFixed(1) + '" x2="' + (width - padX) + '" y2="' + projectY(1).toFixed(1) + '"></line>' +
          '<line class="trend-grid-line" x1="' + padX + '" y1="' + projectY(0.5).toFixed(1) + '" x2="' + (width - padX) + '" y2="' + projectY(0.5).toFixed(1) + '"></line>' +
          '<line class="trend-grid-line" x1="' + padX + '" y1="' + projectY(0).toFixed(1) + '" x2="' + (width - padX) + '" y2="' + projectY(0).toFixed(1) + '"></line>' +
          '<polyline class="trend-line latency" points="' + pointsToPolyline(latencyPoints) + '"></polyline>' +
          '<polyline class="trend-line tokens" points="' + pointsToPolyline(tokenPoints) + '"></polyline>' +
          latencyPoints.map((point) =>
            '<circle class="trend-point latency" cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="3.5"><title>' +
            escapeInlineHtml(point.run.runId.slice(0, 8) + "  " + formatTime(point.run.startAt) + "  latency " + formatDuration(point.run.durationMs, point.run.startAt, point.run.endAt)) +
            "</title></circle>"
          ).join("") +
          tokenPoints.map((point) =>
            '<circle class="trend-point tokens" cx="' + point.x.toFixed(1) + '" cy="' + point.y.toFixed(1) + '" r="3.5"><title>' +
            escapeInlineHtml(point.run.runId.slice(0, 8) + "  " + formatTime(point.run.startAt) + "  tokens " + (point.run.totalTokens != null ? formatCompactNumber(point.run.totalTokens) : "n/a")) +
            "</title></circle>"
          ).join("") +
        "</svg>" +
        '<div class="trend-axis-labels">' + axisLabels + "</div>" +
      "</div>" +
    "</div>";
  target.appendChild(chart);
}

function renderSettings(settings) {
  if (!settingsFormEl) {
    return;
  }
  const capturePromptInput = settingsFormEl.querySelector('[name="capturePromptText"]');
  const captureLlmPayloadFilesInput = settingsFormEl.querySelector('[name="captureLlmPayloadFiles"]');
  const captureDiagnosticLogsInput = settingsFormEl.querySelector('[name="captureDiagnosticLogs"]');
  const optimizeFutureTranscriptWritesInput = settingsFormEl.querySelector(
    '[name="optimizeFutureTranscriptWrites"]',
  );
  const traceWindowInput = settingsFormEl.querySelector('[name="recentTraceWindowMs"]');
  const retentionInput = settingsFormEl.querySelector('[name="retentionDays"]');
  const cleanupInput = settingsFormEl.querySelector('[name="cleanupIntervalMs"]');
  if (capturePromptInput) {
    capturePromptInput.checked = Boolean(settings.capturePromptText);
  }
  if (captureLlmPayloadFilesInput) {
    captureLlmPayloadFilesInput.checked = Boolean(settings.captureLlmPayloadFiles);
  }
  if (captureDiagnosticLogsInput) {
    captureDiagnosticLogsInput.checked = Boolean(settings.captureDiagnosticLogs);
  }
  if (optimizeFutureTranscriptWritesInput) {
    optimizeFutureTranscriptWritesInput.checked = Boolean(settings.optimizeFutureTranscriptWrites);
  }
  if (traceWindowInput) {
    traceWindowInput.value = String(
      typeof settings.recentTraceWindowMs === "number"
        ? Math.max(1, Math.round(settings.recentTraceWindowMs / 1000))
        : "",
    );
  }
  if (retentionInput) {
    retentionInput.value = String(settings.retentionDays ?? "");
  }
  if (cleanupInput) {
    cleanupInput.value = String(
      typeof settings.cleanupIntervalMs === "number"
        ? Math.max(1, Math.round(settings.cleanupIntervalMs / 1000))
        : "",
    );
  }
  if (settingsFeedbackEl) {
    settingsFeedbackEl.className = "settings-feedback";
    settingsFeedbackEl.textContent = t("settings.idle");
  }
}

function collectSettingsPayload() {
  if (!settingsFormEl) {
    return null;
  }
  const capturePromptInput = settingsFormEl.querySelector('[name="capturePromptText"]');
  const captureLlmPayloadFilesInput = settingsFormEl.querySelector('[name="captureLlmPayloadFiles"]');
  const captureDiagnosticLogsInput = settingsFormEl.querySelector('[name="captureDiagnosticLogs"]');
  const optimizeFutureTranscriptWritesInput = settingsFormEl.querySelector(
    '[name="optimizeFutureTranscriptWrites"]',
  );
  const traceWindowInput = settingsFormEl.querySelector('[name="recentTraceWindowMs"]');
  const retentionInput = settingsFormEl.querySelector('[name="retentionDays"]');
  const cleanupInput = settingsFormEl.querySelector('[name="cleanupIntervalMs"]');
  const traceWindowSeconds = Number.parseInt(traceWindowInput?.value ?? "", 10);
  const cleanupIntervalSeconds = Number.parseInt(cleanupInput?.value ?? "", 10);
  return {
    capturePromptText: Boolean(capturePromptInput?.checked),
    captureLlmPayloadFiles: Boolean(captureLlmPayloadFilesInput?.checked),
    captureDiagnosticLogs: Boolean(captureDiagnosticLogsInput?.checked),
    optimizeFutureTranscriptWrites: Boolean(optimizeFutureTranscriptWritesInput?.checked),
    recentTraceWindowMs: Number.isFinite(traceWindowSeconds) ? traceWindowSeconds * 1000 : NaN,
    retentionDays: Number.parseInt(retentionInput?.value ?? "", 10),
    cleanupIntervalMs: Number.isFinite(cleanupIntervalSeconds) ? cleanupIntervalSeconds * 1000 : NaN,
  };
}

function renderHotspotSpotlights(hotspots) {
  const target = document.getElementById("hotspot-spotlights");
  target.innerHTML = "";
  const cards = [
    hotspots?.slowAgents?.[0]
      ? {
          eyebrow: "Slowest agent",
          headline: hotspots.slowAgents[0].key,
          support:
            formatDuration(hotspots.slowAgents[0].avgDurationMs) +
            " average across " + formatCompactNumber(hotspots.slowAgents[0].runs) + " runs"
        }
      : {
          eyebrow: "Slowest agent",
          headline: "No standout hotspot",
          support: "Recent agent latency looks relatively balanced."
        },
    hotspots?.heavyModels?.[0]
      ? {
          eyebrow: "Heaviest model",
          headline: hotspots.heavyModels[0].key,
          support:
            formatMetricValue(hotspots.heavyModels[0].totalTokens, true) +
            " tokens across " + formatCompactNumber(hotspots.heavyModels[0].runs) + " runs"
        }
      : {
          eyebrow: "Heaviest model",
          headline: "No standout hotspot",
          support: "Recent token volume is spread across models."
        },
    hotspots?.noisySessions?.[0]
      ? {
          eyebrow: "Noisiest session",
          headline: hotspots.noisySessions[0].key,
          support:
            formatCompactNumber(hotspots.noisySessions[0].findings) +
            " findings over " + formatCompactNumber(hotspots.noisySessions[0].runs) + " runs"
        }
      : {
          eyebrow: "Noisiest session",
          headline: "No standout hotspot",
          support: "No session is producing a suspicious finding cluster."
        }
  ];

  for (const item of cards) {
    const node = document.createElement("div");
    node.className = "spotlight";
    node.innerHTML =
      '<span class="eyebrow">' + item.eyebrow + '</span>' +
      '<span class="headline">' + item.headline + '</span>' +
      '<span class="support">' + item.support + '</span>';
    target.appendChild(node);
  }
}

function summarizeLatencySignals(params) {
  const runs = params?.runs || [];
  const findings = params?.findings || [];
  const hotspots = params?.hotspots || {};
  const completedRuns = runs.filter((item) => typeof item.durationMs === "number" && item.durationMs > 0);
  const throughputs = completedRuns
    .map((item) => computeThroughput(item.totalTokens, item.durationMs))
    .filter((value) => value != null)
    .sort((a, b) => a - b);
  const avgThroughput =
    throughputs.length > 0 ? throughputs.reduce((sum, value) => sum + value, 0) / throughputs.length : null;
  const medianThroughput =
    throughputs.length > 0
      ? throughputs[Math.floor(throughputs.length / 2)]
      : null;
  const toolFindingCount = findings.filter((item) => item.category === "tool").length;
  const latencyFindingCount = findings.filter((item) => item.category === "latency").length;
  const errorRunCount = runs.filter((item) => ["error", "failed", "timeout"].includes(item.status ?? "")).length;
  const topSlowAgent = hotspots?.slowAgents?.[0] ?? null;
  const topHeavyModel = hotspots?.heavyModels?.[0] ?? null;

  const signals = [];
  signals.push({
    title: "Recent throughput",
    summary:
      avgThroughput != null
        ? "Recent runs average " + formatThroughput(avgThroughput, 1000) +
          " with a median of " + formatThroughput(medianThroughput, 1000) + "."
        : "Not enough completed runs were captured to estimate throughput yet.",
    severity: "info",
  });

  if (toolFindingCount > 0 && toolFindingCount >= latencyFindingCount) {
    signals.push({
      title: "Likely tool-bound latency",
      summary:
        "Recent findings skew toward tool behavior (" + formatCompactNumber(toolFindingCount) +
        " tool findings). Check repeated tool waste and tool-result replay before changing models.",
      severity: toolFindingCount >= 3 ? "warning" : "info",
    });
  } else if (topSlowAgent && topHeavyModel) {
    signals.push({
      title: "Likely model or prompt bound",
      summary:
        "Agent " + topSlowAgent.key + " is the slowest recent hotspot, while model " + topHeavyModel.key +
        " carries the highest token volume. Compare llm-only throughput before assuming tool issues.",
      severity: topSlowAgent.avgDurationMs >= 120000 ? "warning" : "info",
    });
  } else if (errorRunCount > 0) {
    signals.push({
      title: "Errors may be stretching latency",
      summary:
        formatCompactNumber(errorRunCount) + " recent runs ended in error or timeout. Inspect failed runs first because retries often make the slowest paths look worse than the successful ones.",
      severity: errorRunCount >= 2 ? "warning" : "info",
    });
  } else {
    signals.push({
      title: "No single latency driver dominates",
      summary: "Recent runs do not show a single obvious bottleneck. Compare run throughput and llm-only throughput on the slowest run for a clearer split.",
      severity: "info",
    });
  }

  return signals.slice(0, 3);
}

function renderList(targetId, items, mapItem, emptyText) {
  const target = document.getElementById(targetId);
  target.innerHTML = "";
  if (!items || items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = emptyText;
    target.appendChild(empty);
    return;
  }
  for (const item of items) {
    const node = document.createElement("div");
    node.className = "item";
    node.innerHTML = mapItem(item);
    target.appendChild(node);
  }
}

function renderInteractiveList(targetId, items, mapItem, emptyText, onSelect, getDetailId) {
  const target = document.getElementById(targetId);
  target.innerHTML = "";
  if (!items || items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = emptyText;
    target.appendChild(empty);
    return;
  }
  for (const item of items) {
    const shell = document.createElement("div");
    shell.className = "item-shell";
    shell.setAttribute("data-detail-list", targetId);
    shell.setAttribute("data-detail-id", getDetailId(item));

    const node = document.createElement("button");
    node.type = "button";
    node.className = "item actionable";
    node.innerHTML = mapItem(item);
    node.addEventListener("click", () => {
      onSelect(item, null);
    });
    const detail = document.createElement("div");
    detail.className = "inline-detail";
    shell.appendChild(node);
    shell.appendChild(detail);
    target.appendChild(shell);
  }
}

function renderInteractiveFindingGroups(targetId, items, emptyText, onSelect, getDetailId) {
  const target = document.getElementById(targetId);
  target.innerHTML = "";
  if (!items || items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = emptyText;
    target.appendChild(empty);
    return;
  }

  const groups = [
    { key: "critical", title: "Critical" },
    { key: "warning", title: "Warning" },
    { key: "info", title: "Info" }
  ];

  const grouped = new Map(groups.map((group) => [group.key, []]));
  for (const item of items) {
    const bucket = grouped.get(item.severity) ?? grouped.get("info");
    bucket.push(item);
  }

  const wrapper = document.createElement("div");
  wrapper.className = "finding-sections";

  for (const group of groups) {
    const bucket = grouped.get(group.key) || [];
    if (bucket.length === 0) {
      continue;
    }
    const section = document.createElement("section");
    section.className = "finding-group";
    section.innerHTML = '<h3 class="finding-group-title">' + group.title + '</h3>';

    const list = document.createElement("div");
    list.className = "list";

    for (const item of bucket) {
      const shell = document.createElement("div");
      shell.className = "item-shell";
      shell.setAttribute("data-detail-list", targetId);
      shell.setAttribute("data-detail-id", getDetailId(item));

      const node = document.createElement("button");
      node.type = "button";
      node.className = "item actionable";
      node.innerHTML = renderFindingCard(item);
      node.addEventListener("click", () => {
        onSelect(item, null);
      });

      const detail = document.createElement("div");
      detail.className = "inline-detail";
      shell.appendChild(node);
      shell.appendChild(detail);
      list.appendChild(shell);
    }

    section.appendChild(list);
    wrapper.appendChild(section);
  }

  target.appendChild(wrapper);
}

return {
  renderStats,
  renderHeroStrip,
  renderStatus,
  renderSettings,
  collectSettingsPayload,
  renderHotspotSpotlights,
  renderRunTrends,
  summarizeLatencySignals,
  renderList,
  renderInteractiveList,
  renderInteractiveFindingGroups,
};
}
