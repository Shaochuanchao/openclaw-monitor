import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  MonitorPayloadPartRow,
  MonitorPayloadSnapshotRow,
  MonitorToolEntryRow,
} from "../types.js";

function formatDayPath(epochMs: number): string {
  const date = new Date(epochMs);
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return path.join(year, month, day);
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function trimPreview(text: string, maxChars = 240): string | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}...` : trimmed;
}

function extractSection(systemPrompt: string, heading: string): string | undefined {
  const marker = `## ${heading}`;
  const start = systemPrompt.indexOf(marker);
  if (start === -1) {
    return undefined;
  }
  const rest = systemPrompt.slice(start);
  const nextHeadingOffset = rest.slice(marker.length).search(/\n##\s+/);
  const section =
    nextHeadingOffset === -1
      ? rest
      : rest.slice(0, marker.length + nextHeadingOffset);
  const trimmed = section.trim();
  return trimmed || undefined;
}

async function writePart(params: {
  dir: string;
  filename: string;
  key: MonitorPayloadPartRow["key"];
  text: string;
  contentType: string;
}): Promise<MonitorPayloadPartRow> {
  const filePath = path.join(params.dir, params.filename);
  await fs.writeFile(filePath, params.text, "utf8");
  const bytes = Buffer.byteLength(params.text, "utf8");
  return {
    key: params.key,
    path: filePath,
    bytes,
    chars: params.text.length,
    sha256: sha256(params.text),
    contentType: params.contentType,
    previewText: trimPreview(params.text),
  };
}

export async function savePayloadSnapshot(params: {
  baseDir: string;
  runId: string;
  occurredAt: number;
  provider: string;
  model: string;
  sessionKey?: string;
  agentId?: string;
  systemPrompt: string;
  prompt: string;
  historyMessages: unknown[];
  toolEntries?: MonitorToolEntryRow[];
}): Promise<MonitorPayloadSnapshotRow> {
  const runDir = path.join(params.baseDir, formatDayPath(params.occurredAt), params.runId);
  await fs.mkdir(runDir, { recursive: true });

  const historyJson = JSON.stringify(params.historyMessages, null, 2);
  const skillsSection = extractSection(params.systemPrompt, "Skills (mandatory)");
  const toolSchemasJson =
    Array.isArray(params.toolEntries) && params.toolEntries.length > 0
      ? JSON.stringify(params.toolEntries, null, 2)
      : undefined;

  const parts: MonitorPayloadPartRow[] = [];
  parts.push(
    await writePart({
      dir: runDir,
      filename: "system-prompt.txt",
      key: "systemPrompt",
      text: params.systemPrompt,
      contentType: "text/plain",
    }),
  );
  parts.push(
    await writePart({
      dir: runDir,
      filename: "current-prompt.txt",
      key: "currentPrompt",
      text: params.prompt,
      contentType: "text/plain",
    }),
  );
  parts.push(
    await writePart({
      dir: runDir,
      filename: "history-messages.json",
      key: "historyMessages",
      text: historyJson,
      contentType: "application/json",
    }),
  );
  if (toolSchemasJson) {
    parts.push(
      await writePart({
        dir: runDir,
        filename: "tool-schemas.json",
        key: "toolSchemas",
        text: toolSchemasJson,
        contentType: "application/json",
      }),
    );
  }
  if (skillsSection) {
    parts.push(
      await writePart({
        dir: runDir,
        filename: "skills-section.txt",
        key: "skillsSection",
        text: skillsSection,
        contentType: "text/plain",
      }),
    );
  }

  const manifestPath = path.join(runDir, "manifest.json");
  const totalBytes = parts.reduce((sum, part) => sum + part.bytes, 0);
  const manifest = {
    runId: params.runId,
    occurredAt: params.occurredAt,
    provider: params.provider,
    model: params.model,
    sessionKey: params.sessionKey ?? null,
    agentId: params.agentId ?? null,
    totalBytes,
    parts,
  };
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  return {
    runId: params.runId,
    rootPath: runDir,
    manifestPath,
    totalBytes,
    parts,
    createdAt: params.occurredAt,
    updatedAt: params.occurredAt,
  };
}

export async function removePayloadSnapshot(snapshot: {
  rootPath: string;
  parts?: Array<{ path: string }>;
  manifestPath?: string;
}): Promise<{ filesDeleted: number; bytesDeleted: number }> {
  let filesDeleted = 0;
  let bytesDeleted = 0;
  const seen = new Set<string>();
  const filePaths = [
    ...(snapshot.parts ?? []).map((part) => part.path),
    snapshot.manifestPath,
  ].filter((value): value is string => typeof value === "string" && value.length > 0);

  for (const filePath of filePaths) {
    if (seen.has(filePath)) {
      continue;
    }
    seen.add(filePath);
    try {
      const stat = await fs.stat(filePath);
      bytesDeleted += stat.size;
      await fs.rm(filePath, { force: true });
      filesDeleted += 1;
    } catch {
      // Ignore missing files during cleanup.
    }
  }

  try {
    await fs.rm(snapshot.rootPath, { recursive: true, force: true });
  } catch {
    // Ignore missing directories during cleanup.
  }

  return { filesDeleted, bytesDeleted };
}
