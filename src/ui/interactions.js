import { createMonitorDataClient } from "./data.js";
import { createMonitorRenderers } from "./render.js";

export function initMonitorInteractions({
  base,
  initialDetailRoute,
  t,
  heroEl,
  statusEl,
  refreshButton,
  layoutEl,
  detailRouteEl,
  detailMetaEl,
  detailContentEl,
  detailHeadingEl,
  settingsFormEl,
  settingsSaveEl,
  settingsFeedbackEl,
}) {
  const { fetchJson, postJson, fetchText } = createMonitorDataClient(base);
  const renderers = createMonitorRenderers({
    t,
    heroEl,
    layoutEl,
    detailRouteEl,
    detailMetaEl,
    detailContentEl,
    detailHeadingEl,
    settingsFormEl,
    settingsFeedbackEl,
  });
  const {
    resolveDurationMs, formatDuration, formatCompactNumber, formatNumber, formatPercent, formatTokenLine, formatThroughput, formatStepDuration, formatTime, statusClass, severityClass, makePill, summarizeStepName, escapeInlineHtml,
    findSlowestEntry, buildStageBreakdown, buildPromptBreakdown, buildContextFileBreakdown, buildSkillBreakdown, buildSystemPromptSplit, buildToolPromptSplit, buildEstimatedHistoryBreakdown,
    buildExecutionFlow, buildToolReplayEstimates, buildRepeatedFailureWaste, buildVisibleLatencySteps, buildPromptBudgetTip, buildSystemLayersTip, buildToolPromptTip, buildContextFilesTip, buildSkillsTip, buildReplayTip, buildEstimatedHistoryTip, buildPerformanceTip, buildStageTip,
    renderDonutBreakdown, renderShowMore, formatContextFileItem, filePriority, renderPreviewDisclosure, getReplyPreviewFromStep, getReplyLinkReasonFromStep, renderToolSchemaProfile, renderRunCard, renderExecutionFlow, explainFindings, renderDetail, closeDetailRoute, resolveInlineHost, openInlineDetail, showInlineLoading, showInlineError, renderStats, renderHeroStrip, renderStatus, renderSettings, collectSettingsPayload, renderHotspotSpotlights, renderRunTrends, summarizeLatencySignals, renderList, renderInteractiveList, renderInteractiveFindingGroups,
  } = renderers;

  let currentDetail = null;
  let activeTab = "overview";
  const activeSubtabs = {
    explore: "agents",
    execution: "runs",
  };

  function buildDetailPath(kind, id) {
    return base + "/detail/" + encodeURIComponent(kind) + "/" + encodeURIComponent(String(id));
  }

  function detailMetaForKind(kind) {
    const map = {
      agent: "detail.meta.agent",
      model: "detail.meta.model",
      run: "detail.meta.run",
      session: "detail.meta.session",
      finding: "detail.meta.finding",
    };
    return t(map[kind] ?? "detail.meta");
  }

  function openDetailTab(kind, id) {
    window.open(buildDetailPath(kind, id), "_blank", "noopener");
  }

  function buildVisibleToolSchemaProfiles(toolEntries) {
    const rankedEntries = [...(toolEntries || [])]
      .filter((entry) => (entry?.schemaChars ?? 0) > 0 || (entry?.summaryChars ?? 0) > 0)
      .sort((a, b) => (b?.schemaChars ?? 0) - (a?.schemaChars ?? 0));
    return {
      visible: rankedEntries.slice(0, 3),
      hidden: rankedEntries.slice(3),
    };
  }

  function payloadPartLabel(key) {
    const map = {
      systemPrompt: "detail.payload.systemPrompt",
      currentPrompt: "detail.payload.currentPrompt",
      historyMessages: "detail.payload.historyMessages",
      toolingSection: "detail.payload.toolingSection",
      toolSchemas: "detail.payload.toolSchemas",
      skillsSection: "detail.payload.skillsSection",
    };
    return t(map[key] ?? "detail.section.llmPayloadSnapshot");
  }

  function buildFallbackToolSchemaSnapshot(toolEntries) {
    const entries = Array.isArray(toolEntries)
      ? toolEntries.filter(
          (entry) =>
            entry &&
            typeof entry.name === "string" &&
            ((typeof entry.schemaText === "string" && entry.schemaText.trim().length > 0) ||
              (Array.isArray(entry.requiredKeys) && entry.requiredKeys.length > 0)),
        )
      : [];
    if (entries.length === 0) {
      return null;
    }
    const normalizedEntries = entries.map((entry) => ({
      name: entry.name,
      summaryText: entry.summaryText,
      summaryChars: entry.summaryChars,
      schemaText: entry.schemaText,
      schemaChars: entry.schemaChars,
      propertiesCount: entry.propertiesCount,
      requiredKeys: entry.requiredKeys,
      source: "detail.toolEntries",
    }));
    const text = JSON.stringify(normalizedEntries, null, 2);
    return {
      key: "toolSchemas",
      path: "(fallback from run tool entries)",
      bytes: new TextEncoder().encode(text).length,
      chars: text.length,
      previewText: text.length > 240 ? text.slice(0, 240) + "..." : text,
      fallbackText: text,
    };
  }

  function renderPayloadSnapshotSection(runId, snapshot, toolEntries) {
    const parts = [...(snapshot?.parts || [])];
    const hasToolSchemasPart = parts.some((part) => part?.key === "toolSchemas");
    if (!hasToolSchemasPart) {
      const fallbackToolSchemas = buildFallbackToolSchemaSnapshot(toolEntries);
      if (fallbackToolSchemas) {
        parts.push(fallbackToolSchemas);
      }
    }
    if (parts.length === 0) {
      return [t("detail.preview.payloadSnapshotUnavailable")];
    }
    return parts.map((part) => {
      const inlineContent = typeof part.fallbackText === "string" ? part.fallbackText : null;
      const preview = part.previewText
        ? '<div class="payload-preview">' + escapeInlineHtml(part.previewText) + "</div>"
        : '<div class="preview-note">' + t("detail.preview.payloadPartUnavailable") + "</div>";
      const content = inlineContent
        ? '<div class="payload-preview" data-payload-part-content="' + escapeInlineHtml(part.key) + '" data-run-id="' + escapeInlineHtml(runId) + '">' +
            escapeInlineHtml(inlineContent) +
          "</div>"
        : '<div style="margin-top:8px">' +
            '<button type="button" class="secondary" data-payload-part-trigger="' + escapeInlineHtml(part.key) + '" data-run-id="' + escapeInlineHtml(runId) + '">' +
              escapeInlineHtml(t("detail.action.loadPayloadPart")) +
            "</button>" +
          "</div>" +
          '<div class="payload-preview" data-payload-part-content="' + escapeInlineHtml(part.key) + '" data-run-id="' + escapeInlineHtml(runId) + '" hidden></div>';
      return (
        '<details>' +
          '<summary>' +
            escapeInlineHtml(payloadPartLabel(part.key)) +
            "  " +
            escapeInlineHtml(
              formatCompactNumber(part.chars) + " chars  •  " + formatCompactNumber(part.bytes) + " bytes",
            ) +
          "</summary>" +
          '<div><div class="timeline-meta">' + escapeInlineHtml(part.path) + "</div>" +
          preview +
          content +
          "</div>" +
        "</details>"
      );
    });
  }

  function renderHistoryHygieneSection(report) {
    if (!report || !Array.isArray(report.findings) || report.findings.length === 0) {
      return [t("detail.history.noIssues")];
    }
    const findingsMarkup = report.findings.map((finding) =>
      "<details><summary>" +
        escapeInlineHtml(finding.title) +
        "  " +
        escapeInlineHtml(
          "[" + finding.severity + "]  " +
            formatCompactNumber(finding.estimatedCharsImpact) +
            " chars  action=" + finding.recommendedAction,
        ) +
      "</summary>" +
      '<div class="item-meta">' +
        escapeInlineHtml(finding.summary) +
      "</div>" +
      '<div class="timeline-meta">' +
        escapeInlineHtml(
          "messages=" + finding.messageIndexes.join(", ") +
          "  signals=" + (finding.matchedSignals || []).join(", "),
        ) +
      "</div>" +
      (finding.evidencePreview
        ? '<div class="payload-preview">' + escapeInlineHtml(finding.evidencePreview) + "</div>"
        : "") +
      (finding.optimizedPreview
        ? '<div class="payload-preview">' + escapeInlineHtml(finding.optimizedPreview) + "</div>"
        : "") +
      "</details>"
    ).join("");
    return [
      '<details class="compact-section-details">' +
        '<summary class="compact-section-summary">' +
          escapeInlineHtml(
            "risk=" + report.riskLevel +
              "  findings=" + formatCompactNumber(report.findingCount) +
              "  original=" + formatCompactNumber(report.originalChars) +
              " chars  optimized estimate=" + formatCompactNumber(report.optimizedCharsEstimate) +
              " chars  savings=" + formatCompactNumber(report.estimatedSavingsChars) + " chars",
          ) +
        "</summary>" +
        '<div class="compact-section-body">' +
          findingsMarkup +
        "</div>" +
      "</details>",
    ];
  }

  function renderHistoryPreviewSection(preview) {
    if (!preview) {
      return [t("detail.history.previewUnavailable")];
    }
    const changedSegments = Array.isArray(preview.changedSegments) ? preview.changedSegments : [];
    const changedSegmentsMarkup = changedSegments.length > 0
      ? changedSegments.map((segment) =>
          "<details><summary>" +
            escapeInlineHtml(
              segment.ruleId +
                "  index=" + segment.startIndex +
                "  saved=" + formatCompactNumber(segment.charsDelta) + " chars",
            ) +
          "</summary>" +
          '<div class="payload-preview">' + escapeInlineHtml(segment.beforePreview || "") + "</div>" +
          '<div class="payload-preview">' + escapeInlineHtml(segment.afterPreview || "") + "</div>" +
          "</details>"
        ).join("")
      : '<div class="preview-note">' + escapeInlineHtml(t("detail.history.previewUnavailable")) + "</div>";
    return [
      '<details class="compact-section-details">' +
        '<summary class="compact-section-summary">' +
          escapeInlineHtml(
            "original=" + formatCompactNumber(preview.originalChars) +
              " chars  optimized=" + formatCompactNumber(preview.optimizedChars) +
              " chars  savings=" + formatCompactNumber(preview.savingsChars) + " chars" +
              "  messages=" + formatCompactNumber(preview.originalMessageCount) +
              " -> " + formatCompactNumber(preview.optimizedMessageCount),
          ) +
        "</summary>" +
        '<div class="compact-section-body">' +
          '<div class="timeline-meta">' +
            escapeInlineHtml(
              "rules=" + ((preview.appliedRules || []).join(", ") || "none") +
                "  changed segments=" + formatCompactNumber(changedSegments.length),
            ) +
          "</div>" +
          changedSegmentsMarkup +
        "</div>" +
      "</details>",
    ];
  }

  function setActiveTab(nextTab) {
    activeTab = nextTab;
    document.querySelectorAll("[data-tab-panel]").forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-tab-panel") === nextTab);
    });
    document.querySelectorAll("[data-tab-target]").forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-tab-target") === nextTab);
    });
  }

  function setActiveSubtab(owner, nextPanel) {
    activeSubtabs[owner] = nextPanel;
    document.querySelectorAll(`[data-subtab-owner="${owner}"]`).forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-subtab-name") === nextPanel);
    });
    document.querySelectorAll(`[data-subtab-target="${owner}"]`).forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-subtab-panel") === nextPanel);
    });
  }

  document.querySelectorAll("[data-tab-target]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.preventDefault();
      setActiveTab(node.getAttribute("data-tab-target"));
    });
  });

  document.querySelectorAll("[data-subtab-target]").forEach((node) => {
    node.addEventListener("click", (event) => {
      event.preventDefault();
      setActiveSubtab(
        node.getAttribute("data-subtab-target"),
        node.getAttribute("data-subtab-panel")
      );
    });
  });

  document.addEventListener("click", (event) => {
    const subtabTarget = event.target instanceof Element ? event.target.closest("[data-subtab-target]") : null;
    if (subtabTarget) {
      event.preventDefault();
      const owner = subtabTarget.getAttribute("data-subtab-target");
      const panel = subtabTarget.getAttribute("data-subtab-panel");
      if (owner && panel) {
        setActiveSubtab(owner, panel);
      }
      return;
    }
    const target = event.target instanceof Element ? event.target.closest("[data-detail-subtab-target]") : null;
    if (!target) {
      const payloadTarget = event.target instanceof Element
        ? event.target.closest("[data-payload-part-trigger]")
        : null;
      if (!payloadTarget) {
        return;
      }
      event.preventDefault();
      const runId = payloadTarget.getAttribute("data-run-id");
      const partKey = payloadTarget.getAttribute("data-payload-part-trigger");
      if (!runId || !partKey) {
        return;
      }
      const contentEl = document.querySelector(
        '[data-payload-part-content="' +
          CSS.escape(partKey) +
          '"][data-run-id="' +
          CSS.escape(runId) +
          '"]',
      );
      if (!(contentEl instanceof HTMLElement)) {
        return;
      }
      if (contentEl.dataset.loaded === "true") {
        contentEl.hidden = !contentEl.hidden;
        return;
      }
      contentEl.hidden = false;
      contentEl.textContent = t("common.loadingInline");
      void fetchText("/runs/" + encodeURIComponent(runId) + "/payload/" + encodeURIComponent(partKey))
        .then((text) => {
          contentEl.textContent = text;
          contentEl.dataset.loaded = "true";
        })
        .catch((error) => {
          contentEl.textContent = error instanceof Error ? error.message : String(error);
        });
      return;
    }
    event.preventDefault();
    const owner = target.getAttribute("data-detail-subtab-target");
    const panel = target.getAttribute("data-detail-subtab-panel");
    if (!owner || !panel) {
      return;
    }
    document.querySelectorAll(`[data-detail-subtab-owner="${owner}"]`).forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-detail-subtab-name") === panel);
    });
    document.querySelectorAll(`[data-detail-subtab-target="${owner}"]`).forEach((node) => {
      node.classList.toggle("active", node.getAttribute("data-detail-subtab-panel") === panel);
    });
  });

async function showAgentDetail(agentId, detailListId) {
  currentDetail = { kind: "agent", id: agentId, detailListId };
  const detailHost = resolveInlineHost(agentId, detailListId);
  showInlineLoading(detailHost, t("detail.loading.agent"));
  try {
    const payload = await fetchJson("/agents/" + encodeURIComponent(agentId));
    const detail = payload;
    const sections = [
      {
        title: "Top Skills",
        raw: true,
        items: (detail.topSkills || []).length > 0
          ? [
              renderDonutBreakdown(
                "Top Skills",
                formatCompactNumber((detail.topSkills || []).reduce((sum, item) => sum + (item.blockChars ?? 0), 0)),
                (detail.topSkills || []).map((item, index, arr) => {
                  const total = arr.reduce((sum, entry) => sum + (entry.blockChars ?? 0), 0);
                  return {
                    label: item.name,
                    ratio: total > 0 ? item.blockChars / total : null,
                    metrics:
                      "chars=" + formatCompactNumber(item.blockChars) + " (" + formatNumber(item.blockChars) + ")" +
                      "  share=" + formatPercent(total > 0 ? item.blockChars / total : null),
                    labels: index === 0 ? [makePill("top", "critical")] : [],
                  };
                }),
              )
            ]
          : ["No skill usage has been aggregated for this agent yet."]
      },
      {
        title: "Recommendations",
        items: (detail.recommendations || []).map((item) => '[' + item.severity + '] ' + item.title + ': ' + item.summary)
      },
      {
        title: "Recent Runs",
        items: (detail.runs || []).map((item) => item.runId + "  model=" + (item.model ?? "not reported") + "  " + formatTokenLine(item) + "  duration=" + formatDuration(item.durationMs, item.startAt, item.endAt))
      },
      {
        title: "Recent Findings",
        items: (detail.findings || []).map((item) => makePill(item.severity, severityClass(item.severity)) + " <code>" + item.code + "</code>  " + item.summary)
      }
    ];
    openInlineDetail(detailHost, detail.aggregate.key, detailMetaForKind("agent"), sections);
    renderDetail(detail.aggregate.key, detailMetaForKind("agent"), sections);
  } catch (error) {
    console.error("[openclaw-monitor] agent detail failed", error);
    showInlineError(detailHost, error);
    renderDetail(t("detail.title"), t("detail.meta"), [
      {
        title: "Error",
        items: [error instanceof Error ? error.message : String(error)]
      }
    ]);
  }
}
 async function showModelDetail(modelId, detailListId) {
  currentDetail = { kind: "model", id: modelId, detailListId };
  const detailHost = resolveInlineHost(modelId, detailListId);
  showInlineLoading(detailHost, t("detail.loading.model"));
  try {
    const payload = await fetchJson("/models/" + encodeURIComponent(modelId));
    const detail = payload;
    const sections = [
      {
        title: "Top Skills",
        raw: true,
        items: (detail.topSkills || []).length > 0
          ? [
              renderDonutBreakdown(
                "Top Skills",
                formatCompactNumber((detail.topSkills || []).reduce((sum, item) => sum + (item.blockChars ?? 0), 0)),
                (detail.topSkills || []).map((item, index, arr) => {
                  const total = arr.reduce((sum, entry) => sum + (entry.blockChars ?? 0), 0);
                  return {
                    label: item.name,
                    ratio: total > 0 ? item.blockChars / total : null,
                    metrics:
                      "chars=" + formatCompactNumber(item.blockChars) + " (" + formatNumber(item.blockChars) + ")" +
                      "  share=" + formatPercent(total > 0 ? item.blockChars / total : null),
                    labels: index === 0 ? [makePill("top", "critical")] : [],
                  };
                }),
              )
            ]
          : ["No skill usage has been aggregated for this model yet."]
      },
      {
        title: "Recommendations",
        items: (detail.recommendations || []).map((item) => '[' + item.severity + '] ' + item.title + ': ' + item.summary)
      },
      {
        title: "Recent Runs",
        items: (detail.runs || []).map((item) => item.runId + "  agent=" + (item.agentId ?? "not reported") + "  " + formatTokenLine(item) + "  duration=" + formatDuration(item.durationMs, item.startAt, item.endAt))
      },
      {
        title: "Recent Findings",
        items: (detail.findings || []).map((item) => makePill(item.severity, severityClass(item.severity)) + " <code>" + item.code + "</code>  " + item.summary)
      }
    ];
    openInlineDetail(detailHost, detail.aggregate.key, detailMetaForKind("model"), sections);
    renderDetail(detail.aggregate.key, detailMetaForKind("model"), sections);
  } catch (error) {
    console.error("[openclaw-monitor] model detail failed", error);
    showInlineError(detailHost, error);
    renderDetail(t("detail.title"), t("detail.meta"), [
      {
        title: "Error",
        items: [error instanceof Error ? error.message : String(error)]
      }
    ]);
  }
}
 async function showRunDetail(runId, detailListId) {
  currentDetail = { kind: "run", id: runId, detailListId };
  const detailHost = resolveInlineHost(runId, detailListId);
  showInlineLoading(detailHost, t("detail.loading.run"));
  try {
    const detail = await fetchJson("/runs/" + encodeURIComponent(runId));
    const [historyReport, historyPreview] = detail.payloadSnapshot
      ? await Promise.all([
          fetchJson("/runs/" + encodeURIComponent(runId) + "/history-hygiene").catch(() => null),
          fetchJson("/runs/" + encodeURIComponent(runId) + "/history-preview").catch(() => null),
        ])
      : [null, null];
    const toolDurationMs = (detail.toolCalls || []).reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
    const runDurationMs = resolveDurationMs(
      detail.run.durationMs,
      detail.run.startAt,
      detail.run.endAt
    );
    const nonToolDurationMs =
      runDurationMs != null ? Math.max(0, runDurationMs - toolDurationMs) : null;
    const slowestTool = findSlowestEntry(detail.toolCalls || []);
    const slowestStep = findSlowestEntry(
      (detail.traceSteps || []).filter((item) => item.stepName !== "tool_call_started")
    );
    const toolRatio =
      runDurationMs != null && runDurationMs > 0 ? toolDurationMs / runDurationMs : null;
    const nonToolRatio =
      runDurationMs != null && nonToolDurationMs != null && runDurationMs > 0
        ? nonToolDurationMs / runDurationMs
        : null;
    const stageBreakdown = buildStageBreakdown(detail.traceSteps || [], runDurationMs);
    const promptBreakdown = buildPromptBreakdown(detail.run);
    const contextFileBreakdown = buildContextFileBreakdown(detail.contextFiles || []);
    const llmInteractions = [...(detail.llmInteractions || [])].sort(
      (a, b) => (a.attemptIndex ?? 0) - (b.attemptIndex ?? 0)
    );
    const llmDurationMs = llmInteractions.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
    const llmTokens = llmInteractions.reduce((sum, item) => sum + (item.totalTokens ?? 0), 0);
    const executionFlow = buildExecutionFlow(detail);
    const toolReplayEstimates = buildToolReplayEstimates(executionFlow);
    const repeatedFailureWaste = buildRepeatedFailureWaste(detail);
    const visibleLatencySteps = buildVisibleLatencySteps(detail.traceSteps || []);
    const visibleContextFiles = contextFileBreakdown.slice(0, 5);
    const hiddenContextFiles = contextFileBreakdown.slice(5);
    const skillBreakdown = buildSkillBreakdown(detail.skillEntries || [], detail.skillsPromptChars);
    const systemPromptSplit = buildSystemPromptSplit(detail.run);
    const toolPromptSplit = buildToolPromptSplit(detail.run);
    const toolSchemaProfiles = buildVisibleToolSchemaProfiles(detail.toolEntries || []);
    const estimatedHistoryBreakdown = buildEstimatedHistoryBreakdown(detail, toolReplayEstimates);
    const reconstructedTokenTotal =
      (detail.run.inputTokens ?? 0) +
      (detail.run.outputTokens ?? 0) +
      (detail.run.cacheReadTokens ?? 0) +
      (detail.run.cacheWriteTokens ?? 0);
    const reportedTokenTotal = detail.run.totalTokens ?? null;
    const tokenShareBase =
      Math.max(reportedTokenTotal ?? 0, reconstructedTokenTotal ?? 0);
    const outputRatio =
      tokenShareBase > 0 && detail.run.outputTokens != null
        ? detail.run.outputTokens / tokenShareBase
        : null;
    const inputRatio =
      tokenShareBase > 0 && detail.run.inputTokens != null
        ? detail.run.inputTokens / tokenShareBase
        : null;
    const cacheReadRatio =
      tokenShareBase > 0 && detail.run.cacheReadTokens != null
        ? detail.run.cacheReadTokens / tokenShareBase
        : null;
    const cacheWriteRatio =
      tokenShareBase > 0 && detail.run.cacheWriteTokens != null
        ? detail.run.cacheWriteTokens / tokenShareBase
        : null;
    const runThroughput = formatThroughput(detail.run.totalTokens, detail.run.durationMs);
    const llmOnlyThroughput = formatThroughput(llmTokens > 0 ? llmTokens : null, llmDurationMs > 0 ? llmDurationMs : null);
    const replyQueuedStep = [...(detail.traceSteps || [])].reverse().find((step) => step.stepName === "final_reply_queued") || null;
    const replySentStep = [...(detail.traceSteps || [])].reverse().find((step) => step.stepName === "reply_sent") || null;
    const queuedReplyPreview = getReplyPreviewFromStep(replyQueuedStep);
    const deliveredReplyPreview = getReplyPreviewFromStep(replySentStep);
    const deliveredReplyLinkedBy = getReplyLinkReasonFromStep(replySentStep);
    const estimatedHistoryTip =
      typeof buildEstimatedHistoryTip === "function"
        ? buildEstimatedHistoryTip(estimatedHistoryBreakdown)
        : null;
    const sections = [
      {
        title: "Summary",
        items: [
          "agent=" + (detail.run.agentId ?? "not reported") + "  model=" + (detail.run.model ?? "not reported") + "  " + makePill(detail.run.status ?? "unknown", statusClass(detail.run.status)),
          formatTokenLine(detail.run) + "  duration=" + formatDuration(detail.run.durationMs, detail.run.startAt, detail.run.endAt),
          "tool time=" + formatDuration(toolDurationMs) + "  non-tool time=" + formatDuration(nonToolDurationMs),
          "run throughput=" + runThroughput + "  llm-only throughput=" + llmOnlyThroughput
        ]
      },
      {
        title: "Token Summary",
        items: [
          "input=" + (detail.run.inputTokens != null ? formatCompactNumber(detail.run.inputTokens) + " (" + formatNumber(detail.run.inputTokens) + ")" : "not reported") +
            "  output=" + (detail.run.outputTokens != null ? formatCompactNumber(detail.run.outputTokens) + " (" + formatNumber(detail.run.outputTokens) + ")" : "not reported") +
            "  cache read=" + (detail.run.cacheReadTokens != null ? formatCompactNumber(detail.run.cacheReadTokens) + " (" + formatNumber(detail.run.cacheReadTokens) + ")" : "n/a") +
            "  cache write=" + (detail.run.cacheWriteTokens != null ? formatCompactNumber(detail.run.cacheWriteTokens) + " (" + formatNumber(detail.run.cacheWriteTokens) + ")" : "n/a") +
            "  total=" + (detail.run.totalTokens != null ? formatCompactNumber(detail.run.totalTokens) + " (" + formatNumber(detail.run.totalTokens) + ")" : "n/a"),
          "parts total=" + (tokenShareBase > 0 ? formatCompactNumber(tokenShareBase) + " (" + formatNumber(tokenShareBase) + ")" : "n/a") +
            (reportedTokenTotal != null &&
            reconstructedTokenTotal > 0 &&
            reportedTokenTotal !== reconstructedTokenTotal
              ? "  provider total differs from reconstructed parts"
              : ""),
          "input share=" + formatPercent(inputRatio) +
            "  output share=" + formatPercent(outputRatio) +
            "  cache read share=" + formatPercent(cacheReadRatio) +
            "  cache write share=" + formatPercent(cacheWriteRatio)
        ]
      },
      {
        title: "Current Input",
        raw: true,
        items: [
          renderPreviewDisclosure(
            t("detail.action.viewCurrentInput"),
            "Current input",
            detail.run.promptText ?? null,
            "detail.preview.currentUnavailable",
          ),
        ],
      },
      {
        title: "Queued Transcript Message",
        raw: true,
        items: [
          renderPreviewDisclosure(
            t("detail.action.viewQueuedReply"),
            "Queued transcript message",
            queuedReplyPreview,
            "detail.preview.queuedReplyUnavailable",
          ),
        ],
      },
      {
        title: "Delivered Reply Text",
        raw: true,
        items: [
          deliveredReplyLinkedBy
            ? '<div class="timeline-meta">linked by: <code>' + escapeInlineHtml(deliveredReplyLinkedBy) + "</code></div>"
            : "",
          renderPreviewDisclosure(
            t("detail.action.viewDeliveredReply"),
            "Delivered reply text",
            deliveredReplyPreview,
            "detail.preview.deliveredReplyUnavailable",
          ),
        ],
      },
      {
        title: "Payload Parts",
        raw: true,
        items: renderPayloadSnapshotSection(runId, detail.payloadSnapshot, detail.toolEntries),
      },
      {
        title: "History Hygiene",
        raw: true,
        items: renderHistoryHygieneSection(historyReport),
      },
      {
        title: "Optimization Preview",
        raw: true,
        items: renderHistoryPreviewSection(historyPreview),
      },
      {
        title: "LLM Interactions",
        raw: true,
        items: llmInteractions.length > 0
          ? llmInteractions.map((item) =>
              renderRunCard({
                runId: "attempt " + item.attemptIndex,
                status: item.status ?? "unknown",
                durationMs: item.durationMs,
                startAt: item.startAt,
                endAt: item.endAt,
                agentId: item.provider ?? "not reported",
                model: item.model ?? "not reported",
                totalTokens: item.totalTokens,
                inputTokens: item.inputTokens,
                outputTokens: item.outputTokens,
                cacheReadTokens: item.cacheReadTokens,
                cacheWriteTokens: item.cacheWriteTokens,
                projectContextChars: item.projectContextChars,
                nonProjectContextChars: item.nonProjectContextChars,
              })
            )
          : ["No per-interaction LLM records captured for this run yet."]
      },
      {
        title: "Execution Timeline",
        raw: true,
        items: [renderExecutionFlow(executionFlow, detail.toolEntries || [])]
      },
      {
        title: "Input Prompt Budget",
        tip: buildPromptBudgetTip(promptBreakdown),
        raw: true,
        items: promptBreakdown.length > 0
          ? [
              renderDonutBreakdown(
                "Input Prompt Budget",
                formatCompactNumber(
                  promptBreakdown.reduce((sum, item) => sum + (item.value ?? 0), 0),
                ),
                promptBreakdown.map((item, index) => ({
                  label: item.label,
                  ratio: item.ratio,
                  metrics:
                    formatCompactNumber(item.value) + " (" + formatNumber(item.value) + ")" +
                    "  share=" + formatPercent(item.ratio),
                  labels: index === 0 ? [makePill("top", "critical")] : []
                }))
              )
            ]
          : ["No input prompt budget breakdown recorded for this run yet."]
      },
      {
        title: "Estimated History Breakdown",
        tip: estimatedHistoryTip,
        raw: true,
        items: estimatedHistoryBreakdown.length > 0
          ? [
              renderDonutBreakdown(
                "Estimated History",
                detail.run.historyChars != null ? formatCompactNumber(detail.run.historyChars) : "history",
                estimatedHistoryBreakdown.map((item) => ({
                  label: item.label,
                  ratio: item.ratio,
                  metrics:
                    formatCompactNumber(item.value) + " (" + formatNumber(item.value) + ")" +
                    "  share=" + formatPercent(item.ratio),
                })),
              ),
            ]
          : ["No history estimate is available for this run yet."]
      },
      {
        title: "System Prompt Layers",
        tip: buildSystemLayersTip(systemPromptSplit),
        raw: true,
        items: systemPromptSplit.length > 0
          ? [
              renderDonutBreakdown(
                "System Prompt",
                detail.run.systemPromptChars != null ? formatCompactNumber(detail.run.systemPromptChars) : "system",
                systemPromptSplit.map((item) => ({
                  label: item.label,
                  ratio: item.ratio,
                  metrics:
                    formatCompactNumber(item.value) + " (" + formatNumber(item.value) + ")" +
                    "  share=" + formatPercent(item.ratio),
                }))
              )
            ]
          : ["No system prompt layer breakdown is available for this run yet."]
      },
      {
        title: "Tools In System Prompt",
        tip: buildToolPromptTip(toolPromptSplit),
        raw: true,
        items: [
          ...(toolPromptSplit.length > 0
            ? [
                renderDonutBreakdown(
                  "Tool Prompt",
                  formatCompactNumber(
                    (detail.run.toolListChars ?? 0) + (detail.run.toolSchemaChars ?? 0)
                  ),
                  toolPromptSplit.map((item) => ({
                    label: item.label,
                    ratio: item.ratio,
                    metrics:
                      formatCompactNumber(item.value) + " (" + formatNumber(item.value) + ")" +
                      "  share=" + formatPercent(item.ratio),
                  }))
                )
              ]
            : ["No tool prompt split is available for this run yet."]),
          ...toolSchemaProfiles.visible.map((entry) => renderToolSchemaProfile(entry.name, detail.toolEntries || [])),
          ...(toolSchemaProfiles.hidden.length > 0
            ? [
                renderShowMore(
                  "Show " + toolSchemaProfiles.hidden.length + " more tool schemas",
                  toolSchemaProfiles.hidden.map((entry) => renderToolSchemaProfile(entry.name, detail.toolEntries || []))
                )
              ]
            : []),
        ]
      },
      {
        title: "Project Context Files",
        tip: buildContextFilesTip(contextFileBreakdown),
        raw: true,
        items: contextFileBreakdown.length > 0
          ? [
              renderDonutBreakdown(
                "Project Context",
                formatCompactNumber(
                  visibleContextFiles.reduce((sum, item) => sum + (item.injectedChars ?? 0), 0)
                ),
                visibleContextFiles.map((item, index) => ({
                  label: item.name,
                  ratio: item.ratio,
                  metrics:
                    "injected=" + formatCompactNumber(item.injectedChars) + " (" + formatNumber(item.injectedChars) + ")" +
                    "  share=" + formatPercent(item.ratio),
                  labels: [
                    ...(index === 0 ? [makePill("top", "critical")] : []),
                    ...(filePriority(item.name) < 5 ? [makePill("key file", "info")] : []),
                    ...(item.truncated ? [makePill("truncated", "warning")] : []),
                    ...(item.missing ? [makePill("missing", "muted")] : []),
                  ]
                }))
              ),
              ...(hiddenContextFiles.length > 0
                ? [
                    renderShowMore(
                      "Show " + hiddenContextFiles.length + " more files",
                      hiddenContextFiles.map((item, index) =>
                        formatContextFileItem(item, visibleContextFiles.length + index)
                      )
                    )
                  ]
                : []),
            ]
          : ["No project context file-level report is available for this run yet."]
      },
      {
        title: "Skills Prompt",
        tip: buildSkillsTip(skillBreakdown),
        raw: true,
        items: skillBreakdown.length > 0
          ? [
              renderDonutBreakdown(
                "Skills Prompt",
                formatCompactNumber(detail.skillsPromptChars ?? skillBreakdown.reduce((sum, item) => sum + (item.blockChars ?? 0), 0)),
                skillBreakdown.map((item, index) => ({
                  label: item.name,
                  ratio: item.ratio,
                  metrics:
                    "chars=" + formatCompactNumber(item.blockChars) + " (" + formatNumber(item.blockChars) + ")" +
                    "  share=" + formatPercent(item.ratio),
                  labels: index === 0 ? [makePill("top", "critical")] : [],
                }))
              )
            ]
          : ["No skills prompt usage was recorded for this run."]
      },
      {
        title: "Tool Result Replay Estimate",
        tip: buildReplayTip(toolReplayEstimates),
        items: toolReplayEstimates.length > 0
          ? toolReplayEstimates.map((item) =>
              "attempt=" + item.attemptIndex +
              "  tools=" + formatCompactNumber(item.toolCount) +
              "  tool output=" + formatCompactNumber(item.totalToolOutputChars) +
              (item.nextAttemptIndex != null ? "  next attempt=" + item.nextAttemptIndex : "  next attempt=not recorded") +
              (item.historyDelta != null ? "  next history delta=" + formatCompactNumber(item.historyDelta) : "") +
              (item.estimatedReplayChars != null ? "  replay estimate=" + formatCompactNumber(item.estimatedReplayChars) : "") +
              "  " + makePill("estimate", "warning")
            )
          : ["No tool-to-next-attempt replay estimate is available for this run."]
      },
      {
        title: "Repeated Tool Waste",
        items: repeatedFailureWaste.length > 0
          ? repeatedFailureWaste.map((item) =>
              item.toolName +
              "  repeated=" + formatCompactNumber(item.count) +
              "  waste=" + formatDuration(item.durationMs) +
              "  share=" + formatPercent(item.ratio) +
              "  " + makePill(item.status, statusClass(item.status)) +
              "  " + escapeInlineHtml(item.reason)
            )
          : ["No repeated tool-call clusters were detected for this run."]
      },
      {
        title: "Performance Summary",
        tip: buildPerformanceTip(toolRatio, repeatedFailureWaste, runThroughput, llmOnlyThroughput),
        items: [
          "tool share=" + formatPercent(toolRatio) + "  non-tool share=" + formatPercent(nonToolRatio),
          "run throughput=" + runThroughput + "  llm-only throughput=" + llmOnlyThroughput,
          "llm time=" + formatDuration(llmDurationMs > 0 ? llmDurationMs : null) + "  llm tokens=" + (llmTokens > 0 ? formatCompactNumber(llmTokens) : "not reported"),
          slowestTool
            ? "slowest tool=" + slowestTool.toolName + "  duration=" + formatDuration(slowestTool.durationMs, slowestTool.startAt, slowestTool.endAt) + "  " + makePill(slowestTool.status ?? "unknown", statusClass(slowestTool.status))
            : "slowest tool=not reported",
          slowestStep
            ? "slowest step=" + summarizeStepName(slowestStep.stepName) + "  duration=" + formatDuration(slowestStep.durationMs, slowestStep.startAt, slowestStep.endAt) + "  " + makePill(slowestStep.status ?? "unknown", statusClass(slowestStep.status))
            : "slowest step=not reported"
        ]
      },
      {
        title: "Stage Share",
        tip: buildStageTip(stageBreakdown),
        raw: true,
        items: stageBreakdown.length > 0
          ? [
              renderDonutBreakdown(
                "Stage Share",
                formatDuration(runDurationMs),
                stageBreakdown.map((item, index) => ({
                  label: item.label,
                  ratio: item.ratio,
                  metrics:
                    "duration=" + formatDuration(item.durationMs) +
                    "  share=" + formatPercent(item.ratio),
                  labels: index === 0 ? [makePill("top", "critical")] : [],
                }))
              )
            ]
          : ["No stage-share timing recorded for this run yet."]
      },
      {
        title: "Latency Breakdown",
        items: visibleLatencySteps.length > 0
          ? visibleLatencySteps.map((item) =>
              summarizeStepName(item.stepName) +
              "  " + makePill(item.status ?? "unknown", statusClass(item.status)) +
              "  duration=" + formatStepDuration(item)
            )
          : ["No long-running or incomplete trace steps were recorded for this run."]
      },
      {
        title: "Findings",
        items: (detail.findings || []).length > 0
          ? (detail.findings || []).map((item) => makePill(item.severity, severityClass(item.severity)) + " <code>" + item.code + "</code>  " + item.summary)
          : [explainFindings(detail.findings)]
      }
    ];
    openInlineDetail(detailHost, detail.run.runId, detailMetaForKind("run"), sections);
    renderDetail(detail.run.runId, detailMetaForKind("run"), sections);
  } catch (error) {
    console.error("[openclaw-monitor] run detail failed", error);
    showInlineError(detailHost, error);
    renderDetail(t("detail.title"), t("detail.meta"), [
      {
        title: "Error",
        items: [error instanceof Error ? error.message : String(error)]
      }
    ]);
  }
}
 async function showSessionDetail(sessionKey, detailListId) {
  currentDetail = { kind: "session", id: sessionKey, detailListId };
  const detailHost = resolveInlineHost(sessionKey, detailListId);
  showInlineLoading(detailHost, t("detail.loading.session"));
  try {
    const detail = await fetchJson("/sessions/" + encodeURIComponent(sessionKey));
    const sections = [
      {
        title: "Summary",
        items: [
          "agent=" + (detail.session.agentId ?? "not reported") + "  channel=" + (detail.session.channel ?? "not reported"),
          "lastRun=" + (detail.session.lastRunId ?? "not reported") + "  activeRuns=" + formatCompactNumber(detail.session.activeRunCount),
          "history=" + formatCompactNumber(detail.session.historySize) + " (" + formatNumber(detail.session.historySize) + ")" + "  context=" + formatCompactNumber(detail.session.contextSize) + " (" + formatNumber(detail.session.contextSize) + ")"
        ]
      },
      {
        title: "Recent Runs",
        items: (detail.runs || []).map((item) => item.runId + "  model=" + (item.model ?? "not reported") + "  " + formatTokenLine(item) + "  duration=" + formatDuration(item.durationMs, item.startAt, item.endAt))
      },
      {
        title: "Recent Findings",
        items: (detail.findings || []).map((item) => makePill(item.severity, severityClass(item.severity)) + " <code>" + item.code + "</code>  " + item.summary)
      }
    ];
    openInlineDetail(detailHost, detail.session.sessionKey, detailMetaForKind("session"), sections);
    renderDetail(detail.session.sessionKey, detailMetaForKind("session"), sections);
  } catch (error) {
    console.error("[openclaw-monitor] session detail failed", error);
    showInlineError(detailHost, error);
    renderDetail(t("detail.title"), t("detail.meta"), [
      {
        title: "Error",
        items: [error instanceof Error ? error.message : String(error)]
      }
    ]);
  }
}
 function showFindingDetail(finding, detailListId) {
  currentDetail = { kind: "finding", id: finding.findingId ?? finding.id, detailListId, finding };
  const sections = [
    {
      title: "Summary",
      items: [
        "severity=" + finding.severity + "  code=" + finding.code,
        "run=" + (finding.runId ?? "not reported") + "  session=" + (finding.sessionKey ?? "not reported"),
        "updated=" + formatTime(finding.updatedAt)
      ]
    },
    {
      title: "Recommendation",
      items: [
        "Findings are heuristic alerts generated from run size, latency, and tool behavior.",
        finding.summary
      ]
    },
    ...(finding.runId
      ? [
          {
            title: "Actions",
            raw: true,
            items: [
              '<button type="button" class="detail-action" data-open-related-run="' + finding.runId + '">' + t("detail.action.openRelatedRun") + '</button>'
            ]
          }
        ]
      : [])
  ];
  renderDetail(finding.title, "finding detail", sections);
  const routedOpenRunButton = detailContentEl?.querySelector("[data-open-related-run]");
  if (routedOpenRunButton) {
    routedOpenRunButton.addEventListener("click", () => {
      window.open(buildDetailPath("run", finding.runId), "_blank", "noopener");
    });
  }
}
 async function loadDetailRoute(route = initialDetailRoute) {
  if (!route) {
    closeDetailRoute();
    return;
  }
  if (heroEl) {
    heroEl.style.display = "none";
  }
  if (layoutEl) {
    layoutEl.style.display = "none";
  }
  if (detailRouteEl) {
    detailRouteEl.classList.add("visible");
  }
  if (detailHeadingEl) {
    detailHeadingEl.textContent = t("detail.loading.route");
  }
  if (detailMetaEl) {
    detailMetaEl.textContent = route.kind + " detail";
  }
  if (detailContentEl) {
    detailContentEl.className = "";
    detailContentEl.innerHTML =
      '<div class="empty">' + t("detail.loading.route") + '</div>';
  }
  if (route.kind === "run") {
    await showRunDetail(route.id, null);
    return;
  }
  if (route.kind === "agent") {
    await showAgentDetail(route.id, null);
    return;
  }
  if (route.kind === "model") {
    await showModelDetail(route.id, null);
    return;
  }
  if (route.kind === "session") {
    await showSessionDetail(route.id, null);
    return;
  }
  if (route.kind === "finding") {
    const findingsPayload = await fetchJson("/findings?limit=100");
    const finding = (findingsPayload.findings || []).find((item) => String(item.id) === String(route.id) || String(item.findingId) === String(route.id));
    if (finding) {
      showFindingDetail(finding, null);
      return;
    }
  }
  statusEl.textContent = "Detail route not found.";
}
 async function refreshCurrentDetail() {
  if (!currentDetail) {
    return;
  }
  if (currentDetail.kind === "agent") {
    await showAgentDetail(currentDetail.id, currentDetail.detailListId);
    return;
  }
  if (currentDetail.kind === "model") {
    await showModelDetail(currentDetail.id, currentDetail.detailListId);
    return;
  }
  if (currentDetail.kind === "run") {
    await showRunDetail(currentDetail.id, currentDetail.detailListId);
    return;
  }
  if (currentDetail.kind === "session") {
    await showSessionDetail(currentDetail.id, currentDetail.detailListId);
    return;
  }
  if (currentDetail.kind === "finding") {
    showFindingDetail(currentDetail.finding, currentDetail.detailListId);
  }
}
 async function loadDashboard() {
  refreshButton.disabled = true;
  statusEl.textContent = t("common.refreshing");
  try {
    const [statusPayload, settingsPayload, overviewPayload, agentsPayload, modelsPayload, sessionsPayload, runsPayload, findingsPayload] = await Promise.all([
      fetchJson("/status"),
      fetchJson("/settings"),
      fetchJson("/overview"),
      fetchJson("/agents?limit=8"),
      fetchJson("/models?limit=8"),
      fetchJson("/sessions?limit=8"),
      fetchJson("/runs?limit=8"),
      fetchJson("/findings?limit=8")
    ]);
     renderStatus(statusPayload.status);
    renderSettings(settingsPayload.settings);
    const overview = overviewPayload.overview;
    renderHeroStrip({
      summary: overview.summary,
      hotspots: overview.hotspots,
      status: statusPayload.status,
    });
    renderStats(overview.summary);
    renderHotspotSpotlights(overview.hotspots);
    renderRunTrends(runsPayload.runs || []);
    renderList(
      "recommendations",
      overview.recommendations,
      (item) => '<div class="item-title"><span class="pill ' + severityClass(item.severity) + '">' +
        item.severity + '</span><strong>' + item.title + '</strong></div><div class="item-meta">' + item.summary + "</div>",
      "No recommendations yet."
    );
    renderList(
      "latency-signals",
      summarizeLatencySignals({
        runs: runsPayload.runs || [],
        findings: findingsPayload.findings || [],
        hotspots: overview.hotspots,
      }),
      (item) => '<div class="item-title"><span class="pill ' + severityClass(item.severity) + '">' +
        item.severity + '</span><strong>' + item.title + '</strong></div><div class="item-meta">' + item.summary + "</div>",
      "No latency signals yet."
    );
    renderList(
      "hotspot-agents",
      overview.hotspots.slowAgents,
      (item) => '<div class="item-title">' + item.key + '</div><div class="item-meta">runs=' +
        formatCompactNumber(item.runs) + "  findings=" + formatCompactNumber(item.findings) + "  avg=" +
        formatDuration(item.avgDurationMs) + "</div>",
      "No agent hotspots recorded."
    );
    renderList(
      "hotspot-models",
      overview.hotspots.heavyModels,
      (item) => '<div class="item-title">' + item.key + '</div><div class="item-meta">runs=' +
        formatCompactNumber(item.runs) + "  tokens=" + formatCompactNumber(item.totalTokens) + "  avg=" +
        formatDuration(item.avgDurationMs) + "</div>",
      "No model hotspots recorded."
    );
    renderList(
      "hotspot-sessions",
      overview.hotspots.noisySessions,
      (item) => '<div class="item-title">' + item.key + '</div><div class="item-meta">runs=' +
        formatCompactNumber(item.runs) + "  findings=" + formatCompactNumber(item.findings) + "  critical=" +
        formatCompactNumber(item.criticalFindings) + "</div>",
      "No noisy sessions recorded."
    );
    renderInteractiveList(
      "agents-list",
      agentsPayload.agents,
      (item) => '<div class="item-title">' + item.key + '</div><div class="item-meta">runs=' +
        formatCompactNumber(item.runs) + "  tokens=" + formatCompactNumber(item.totalTokens) + "  system=" +
        formatCompactNumber(Math.round(item.avgSystemPromptChars ?? 0)) + "  history=" +
        formatCompactNumber(Math.round(item.avgHistoryChars ?? 0)) + "</div>",
      "No agent aggregates recorded.",
      (item) => openDetailTab("agent", item.key),
      (item) => item.key
    );
    renderInteractiveList(
      "models-list",
      modelsPayload.models,
      (item) => '<div class="item-title">' + item.key + '</div><div class="item-meta">runs=' +
        formatCompactNumber(item.runs) + "  tokens=" + formatCompactNumber(item.totalTokens) + "  history=" +
        formatCompactNumber(Math.round(item.avgHistoryChars ?? 0)) + "  latency=" +
        formatDuration(item.avgDurationMs) + "</div>",
      "No model aggregates recorded.",
      (item) => openDetailTab("model", item.key),
      (item) => item.key
    );
    renderInteractiveList(
      "sessions-list",
      sessionsPayload.sessions,
      (item) => '<div class="item-title">' + item.sessionKey + '</div><div class="item-meta">agent=' +
        (item.agentId ?? "not reported") + "  channel=" + (item.channel ?? "not reported") + "  history=" +
        formatCompactNumber(item.historySize) + "  context=" + formatCompactNumber(item.contextSize) + "</div>",
      "No recent sessions recorded.",
      (item) => openDetailTab("session", item.sessionKey),
      (item) => item.sessionKey
    );
    renderInteractiveList(
      "runs-list",
      runsPayload.runs,
      (item) => renderRunCard(item),
      "No recent runs recorded.",
      (item) => openDetailTab("run", item.runId),
      (item) => item.runId
    );
    renderInteractiveFindingGroups(
      "findings-list",
      findingsPayload.findings || [],
      "No recent findings recorded.",
      (item) => openDetailTab("finding", item.findingId ?? item.id),
      (item) => item.findingId ?? item.id
    );
     if (initialDetailRoute) {
      await loadDetailRoute(initialDetailRoute);
    } else {
      await refreshCurrentDetail();
    }
    statusEl.textContent = t("common.lastRefreshedAt") + new Date().toLocaleTimeString();
  } catch (error) {
    console.error("[openclaw-monitor] dashboard refresh failed", error);
    const message = error instanceof Error ? error.message : String(error);
    statusEl.innerHTML = '<span class="error">' + message + '</span>';
  } finally {
    refreshButton.disabled = false;
  }
}
 refreshButton.addEventListener("click", () => {
  if (initialDetailRoute) {
    loadDetailRoute(initialDetailRoute);
    return;
  }
  loadDashboard();
});
 if (settingsFormEl) {
  settingsFormEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = collectSettingsPayload();
    if (!payload) {
      return;
    }
    if (settingsSaveEl) {
      settingsSaveEl.disabled = true;
    }
    if (settingsFeedbackEl) {
      settingsFeedbackEl.className = "settings-feedback";
      settingsFeedbackEl.textContent = t("settings.saving");
    }
    try {
      const response = await postJson("/settings", payload);
      renderStatus(response.status);
      renderSettings({
        capturePromptText: response.status.capturePromptText,
        captureLlmPayloadFiles: response.status.captureLlmPayloadFiles,
        captureDiagnosticLogs: response.status.captureDiagnosticLogs,
        optimizeFutureTranscriptWrites: response.status.optimizeFutureTranscriptWrites,
        recentTraceWindowMs: response.status.recentTraceWindowMs,
        retentionDays: response.status.retentionDays,
        cleanupIntervalMs: response.status.cleanupIntervalMs,
      });
      if (settingsFeedbackEl) {
        settingsFeedbackEl.className = "settings-feedback success";
        settingsFeedbackEl.textContent = t("settings.saved");
      }
    } catch (error) {
      console.error("[openclaw-monitor] settings save failed", error);
      if (settingsFeedbackEl) {
        settingsFeedbackEl.className = "settings-feedback error";
        settingsFeedbackEl.textContent = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (settingsSaveEl) {
        settingsSaveEl.disabled = false;
      }
    }
  });
}
 if (initialDetailRoute) {
  loadDetailRoute(initialDetailRoute);
} else {
  statusEl.textContent = t("common.loading");
  loadDashboard();
}
}
