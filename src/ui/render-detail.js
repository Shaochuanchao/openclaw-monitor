export function createMonitorDetailRenderers({
  t,
  heroEl,
  layoutEl,
  detailRouteEl,
  detailMetaEl,
  detailContentEl,
  detailHeadingEl,
  helpers,
}) {
  const {
    escapeInlineHtml,
    localizedDetailSectionTitle,
    getReplyPreviewFromStep,
  } = helpers;

  let currentDetail = null;

  function renderDetail(title, meta, sections) {
    if (!detailMetaEl || !detailContentEl || !detailRouteEl || !layoutEl) {
      return;
    }
    if (heroEl) {
      heroEl.style.display = "none";
    }
    layoutEl.style.display = "none";
    detailRouteEl.classList.add("visible");
    if (detailHeadingEl) {
      detailHeadingEl.textContent = title;
    }
    detailMetaEl.textContent = meta;
    if (!sections || sections.length === 0) {
      detailContentEl.className = "empty";
      detailContentEl.textContent = t("detail.noDetail");
      return;
    }
    detailContentEl.className = "";
    detailContentEl.innerHTML = renderDetailMarkup(sections);
  }

  function closeDetailRoute() {
    if (detailRouteEl) {
      detailRouteEl.classList.remove("visible");
    }
    if (heroEl) {
      heroEl.style.display = "";
    }
    if (layoutEl) {
      layoutEl.style.display = "";
    }
    currentDetail = null;
  }

  function renderDetailMarkup(sections) {
    const normalizedSections = sections || [];
    const payloadTitles = new Set([
      "Payload Parts",
      "History Hygiene",
      "Optimization Preview",
    ]);
    const payloadSections = normalizedSections.filter((section) => payloadTitles.has(section.title));
    const overviewSections = normalizedSections.filter((section) => !payloadTitles.has(section.title));
    const summarySections = overviewSections.slice(0, 2);
    const remainingSections = overviewSections.slice(2);
    const sectionMeta = {
      "Input Prompt Budget": "detail.meta.inputPromptBudget",
      "Estimated History Breakdown": "detail.meta.estimatedHistoryBreakdown",
      "System Prompt Layers": "detail.meta.systemPromptLayers",
      "Tools In System Prompt": "detail.meta.toolsInSystemPrompt",
      "History Hygiene": "detail.meta.historyHygiene",
      "Optimization Preview": "detail.meta.optimizationPreview",
      "Payload Parts": "detail.meta.payloadParts",
      "Project Context Files": "detail.meta.projectContextFiles",
      "Skills Prompt": "detail.meta.skillsPrompt",
      "Tool Result Replay Estimate": "detail.meta.toolResultReplayEstimate",
    };
    const costTitles = new Set([
      "Token Summary",
      "Input Prompt Budget",
      "Estimated History Breakdown",
      "System Prompt Layers",
      "Tools In System Prompt",
      "Project Context Files",
      "Skills Prompt",
      "Tool Result Replay Estimate",
    ]);
    const latencyTitles = new Set([
      "Execution Timeline",
      "Repeated Tool Waste",
      "Performance Summary",
      "Stage Share",
      "Latency Breakdown",
      "LLM Interactions",
    ]);
    const payloadPanelTitles = new Set([
      "Payload Parts",
      "History Hygiene",
      "Optimization Preview",
    ]);
    const renderSection = (section) => {
      const list = (section.items || []).length === 0
        ? '<div class="empty">' + t("common.noData") + "</div>"
        : '<div class="list">' +
            section.items
              .map((item) =>
                section.raw
                  ? "<div>" + item + "</div>"
                  : '<div class="item"><div class="item-meta">' + item + "</div></div>",
              )
              .join("") +
          "</div>";
      const meta = sectionMeta[section.title]
        ? '<div class="detail-section-meta">' + t(sectionMeta[section.title]) + "</div>"
        : "";
      const tip = section.tip
        ? '<div class="detail-tip"><strong>' + t("detail.tip.label") + "</strong><span>" + section.tip + "</span></div>"
        : "";
      return '<section class="detail-section"><h3 class="detail-section-title">' +
        localizedDetailSectionTitle(section.title) +
        "</h3>" +
        meta +
        tip +
        list +
        "</section>";
    };
    const costSections = remainingSections.filter((section) => costTitles.has(section.title));
    const latencySections = remainingSections.filter((section) => latencyTitles.has(section.title));
    const otherSections = remainingSections.filter(
      (section) =>
        !costTitles.has(section.title) &&
        !latencyTitles.has(section.title) &&
        !payloadPanelTitles.has(section.title),
    );
    const renderCluster = (title, meta, sectionsInCluster) => {
      if (sectionsInCluster.length === 0) {
        return "";
      }
      return '<div class="detail-cluster">' +
        '<div class="detail-cluster-header">' +
          '<h3 class="detail-cluster-title">' + title + "</h3>" +
          '<div class="detail-cluster-meta">' + meta + "</div>" +
        "</div>" +
        sectionsInCluster.map(renderSection).join("") +
      "</div>";
    };
    const renderTabbedContent = () =>
      '<div class="detail-block">' +
        (summarySections.length > 0
          ? '<div class="detail-summary-grid">' + summarySections.map(renderSection).join("") + "</div>"
          : "") +
        ((costSections.length > 0 || latencySections.length > 0 || payloadSections.length > 0)
          ? '<div class="detail-subtabs">' +
              '<button type="button" class="secondary subtab-button active" data-detail-subtab-target="detail" data-detail-subtab-panel="cost">' +
                t("detail.cluster.cost.title") +
              "</button>" +
              '<button type="button" class="secondary subtab-button" data-detail-subtab-target="detail" data-detail-subtab-panel="latency">' +
                t("detail.cluster.latency.title") +
              "</button>" +
              (payloadSections.length > 0
                ? '<button type="button" class="secondary subtab-button" data-detail-subtab-target="detail" data-detail-subtab-panel="payload">' +
                    t("detail.section.llmPayloadSnapshot") +
                  "</button>"
                : "") +
            "</div>" +
            '<div class="detail-subtab-panel active" data-detail-subtab-owner="detail" data-detail-subtab-name="cost">' +
              renderCluster(
                t("detail.cluster.cost.title"),
                t("detail.cluster.cost.meta"),
                costSections,
              ) +
            "</div>" +
            '<div class="detail-subtab-panel" data-detail-subtab-owner="detail" data-detail-subtab-name="latency">' +
              renderCluster(
                t("detail.cluster.latency.title"),
                t("detail.cluster.latency.meta"),
                latencySections,
              ) +
            "</div>" +
            (payloadSections.length > 0
              ? '<div class="detail-subtab-panel" data-detail-subtab-owner="detail" data-detail-subtab-name="payload">' +
                  renderCluster(
                    t("detail.section.llmPayloadSnapshot"),
                    t("detail.meta.llmPayloadSnapshot"),
                    payloadSections,
                  ) +
                "</div>"
              : "")
          : "") +
        otherSections.map(renderSection).join("") +
      "</div>";
    return renderTabbedContent();
  }

  function resolveInlineHost(detailId, detailListId) {
    if (!detailId || !detailListId) {
      return null;
    }
    return document.querySelector(
      '[data-detail-list="' +
        detailListId +
        '"][data-detail-id="' +
        CSS.escape(String(detailId)) +
        '"] .inline-detail',
    );
  }

  function openInlineDetail(detailHost, title, meta, sections) {
    renderDetail(title, meta, sections);
  }

  function showInlineLoading(detailHost, label) {
    if (!detailHost) {
      return;
    }
    detailHost.classList.add("visible");
    detailHost.innerHTML =
      '<div class="meta">' +
      label +
      '</div><div class="empty">' +
      t("common.loadingInline") +
      "</div>";
  }

  function showInlineError(detailHost, error) {
    if (!detailHost) {
      return;
    }
    detailHost.classList.add("visible");
    detailHost.innerHTML =
      '<div class="error">' +
      escapeInlineHtml(error instanceof Error ? error.message : String(error)) +
      "</div>";
  }

  return {
    renderDetail,
    closeDetailRoute,
    renderDetailMarkup,
    resolveInlineHost,
    openInlineDetail,
    showInlineLoading,
    showInlineError,
  };
}
