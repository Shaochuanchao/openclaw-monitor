import {
  buildIncompleteRunFindingRows,
  buildProvisionalFindingRows,
  cloneContextFiles,
  cloneSkillEntries,
  cloneToolEntries,
} from "./analysis.js";
import type {
  MonitorFindingStats,
  MonitorRunDetail,
  RuntimeSessionEntryLike,
  RuntimeSessionPromptReportLike,
} from "../types.js";

export function buildRunDetailView(params: {
  detail: MonitorRunDetail;
  promptReport?: RuntimeSessionPromptReportLike;
  sessionEntry?: RuntimeSessionEntryLike;
  occurredAt: number;
  runId: string;
  getToolStatsForRun: (runId: string) => MonitorFindingStats;
}): MonitorRunDetail {
  const { detail, promptReport, sessionEntry } = params;
  const contextFiles = cloneContextFiles(promptReport?.injectedWorkspaceFiles);
  const skillEntries = cloneSkillEntries(promptReport?.skills?.entries);
  const toolEntries = detail.toolEntries ?? cloneToolEntries(promptReport?.tools?.entries);

  if (promptReport?.systemPrompt?.chars != null && detail.run.systemPromptChars == null) {
    detail.run.systemPromptChars = promptReport.systemPrompt.chars;
  }
  if (promptReport?.systemPrompt?.projectContextChars != null) {
    detail.run.projectContextChars = promptReport.systemPrompt.projectContextChars;
  }
  if (promptReport?.systemPrompt?.nonProjectContextChars != null) {
    detail.run.nonProjectContextChars = promptReport.systemPrompt.nonProjectContextChars;
  }
  if (promptReport?.skills?.promptChars != null) {
    detail.skillsPromptChars = promptReport.skills.promptChars;
  }
  if (promptReport?.tools?.listChars != null) {
    detail.run.toolListChars = promptReport.tools.listChars;
  }
  if (promptReport?.tools?.schemaChars != null && detail.run.toolSchemaChars == null) {
    detail.run.toolSchemaChars = promptReport.tools.schemaChars;
  }
  if (contextFiles && detail.run.workspaceChars == null) {
    detail.run.workspaceChars = contextFiles.reduce((sum, file) => sum + file.injectedChars, 0);
  }
  if (
    promptReport?.systemPrompt?.projectContextChars != null ||
    promptReport?.systemPrompt?.nonProjectContextChars != null
  ) {
    detail.llmInteractions = (detail.llmInteractions || []).map((interaction) => ({
      ...interaction,
      projectContextChars:
        interaction.projectContextChars ?? promptReport?.systemPrompt?.projectContextChars ?? null,
      nonProjectContextChars:
        interaction.nonProjectContextChars ?? promptReport?.systemPrompt?.nonProjectContextChars ?? null,
    }));
  }
  if (promptReport?.tools?.listChars != null || promptReport?.tools?.schemaChars != null) {
    detail.llmInteractions = (detail.llmInteractions || []).map((interaction) => ({
      ...interaction,
      toolListChars: interaction.toolListChars ?? promptReport?.tools?.listChars ?? null,
      toolSchemaChars: interaction.toolSchemaChars ?? promptReport?.tools?.schemaChars ?? null,
    }));
  }

  const enriched: MonitorRunDetail = {
    ...detail,
    contextFiles,
    skillEntries,
    toolEntries,
    historyCompactionCount: sessionEntry?.compactionCount ?? null,
  };
  const runIncomplete = detail.run.endAt == null || !detail.run.status;
  if (!runIncomplete || detail.findings.length > 0) {
    return enriched;
  }
  const incompleteFindings = buildIncompleteRunFindingRows({
    detail: enriched,
    occurredAt: params.occurredAt,
  });
  if (incompleteFindings.length > 0) {
    return {
      ...enriched,
      findings: incompleteFindings,
    };
  }
  return {
    ...enriched,
    findings: buildProvisionalFindingRows({
      run: detail.run,
      toolStats: params.getToolStatsForRun(params.runId),
      occurredAt: params.occurredAt,
    }),
  };
}
