import fs from "node:fs/promises";
import path from "node:path";
import type { MonitorPayloadSnapshotRow } from "../types.js";

function isPathInside(parentDir: string, candidatePath: string) {
  const relativePath = path.relative(parentDir, candidatePath);
  return (
    relativePath !== "" &&
    relativePath !== ".." &&
    !relativePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativePath)
  );
}

export async function readPayloadSnapshotPart(params: {
  snapshot: MonitorPayloadSnapshotRow;
  partPath: string;
}): Promise<string> {
  const normalizedBasePath = path.resolve(params.snapshot.rootPath);
  const normalizedManifestPath = path.resolve(params.snapshot.manifestPath);
  const normalizedPartPath = path.resolve(params.partPath);
  if (!isPathInside(normalizedBasePath, normalizedManifestPath)) {
    throw new Error("payload snapshot manifest path is invalid");
  }
  if (!isPathInside(normalizedBasePath, normalizedPartPath)) {
    throw new Error("payload part path is outside snapshot root");
  }
  return await fs.readFile(normalizedPartPath, "utf8");
}
