import fs from "node:fs/promises";
import { analyzeHistoryHygiene } from "./analyzer.js";
import { buildHistoryOptimizationPreview } from "./optimizer.js";
import type { MonitorPayloadSnapshotRow } from "../types.js";
import { readPayloadSnapshotPart } from "../payload/reader.js";

async function loadHistoryMessages(snapshot: MonitorPayloadSnapshotRow): Promise<unknown[]> {
  const historyPart = snapshot.parts.find((part) => part.key === "historyMessages");
  if (!historyPart) {
    throw new Error("history payload part not found");
  }
  const raw = await readPayloadSnapshotPart({
    snapshot,
    partPath: historyPart.path,
  });
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("history payload is not an array");
  }
  return parsed;
}

async function loadTranscriptMessages(sessionFile: string): Promise<unknown[]> {
  const raw = await fs.readFile(sessionFile, "utf8");
  const messages: unknown[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (parsed.type !== "message" || !parsed.message || typeof parsed.message !== "object") {
      continue;
    }
    messages.push(parsed.message);
  }
  return messages;
}

export async function buildRunHistoryHygiene(params: {
  runId: string;
  snapshot: MonitorPayloadSnapshotRow;
}) {
  const historyMessages = await loadHistoryMessages(params.snapshot);
  return analyzeHistoryHygiene({
    runId: params.runId,
    historyMessages,
  });
}

export async function buildRunHistoryPreview(params: {
  runId: string;
  snapshot: MonitorPayloadSnapshotRow;
}) {
  const historyMessages = await loadHistoryMessages(params.snapshot);
  return buildHistoryOptimizationPreview({
    runId: params.runId,
    historyMessages,
  });
}

export async function buildSessionHistoryHygiene(params: {
  sessionKey: string;
  sessionFile: string;
}) {
  const historyMessages = await loadTranscriptMessages(params.sessionFile);
  return analyzeHistoryHygiene({
    runId: `session:${params.sessionKey}`,
    historyMessages,
  });
}

export async function buildSessionHistoryPreview(params: {
  sessionKey: string;
  sessionFile: string;
}) {
  const historyMessages = await loadTranscriptMessages(params.sessionFile);
  return buildHistoryOptimizationPreview({
    runId: `session:${params.sessionKey}`,
    historyMessages,
  });
}
