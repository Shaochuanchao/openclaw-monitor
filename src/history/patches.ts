import type { HistoryOptimizationPatch } from "./types.js";

const PATCH_PRIORITY: Record<HistoryOptimizationPatch["type"], number> = {
  drop_message: 0,
  collapse_span: 1,
  replace_message_text: 2,
};

export function mergeHistoryOptimizationPatches(
  patches: HistoryOptimizationPatch[],
): HistoryOptimizationPatch[] {
  const sorted = [...patches].sort((a, b) => {
    if (PATCH_PRIORITY[a.type] !== PATCH_PRIORITY[b.type]) {
      return PATCH_PRIORITY[a.type] - PATCH_PRIORITY[b.type];
    }
    return a.index - b.index;
  });
  const accepted: HistoryOptimizationPatch[] = [];
  const dropped = new Set<number>();
  const collapsed = new Set<number>();
  for (const patch of sorted) {
    if (patch.type === "drop_message") {
      dropped.add(patch.index);
      accepted.push(patch);
      continue;
    }
    if (patch.type === "collapse_span") {
      let overlaps = false;
      for (let index = patch.start; index <= patch.end; index += 1) {
        if (dropped.has(index) || collapsed.has(index)) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) {
        continue;
      }
      for (let index = patch.start; index <= patch.end; index += 1) {
        collapsed.add(index);
      }
      accepted.push(patch);
      continue;
    }
    if (dropped.has(patch.index)) {
      continue;
    }
    if (collapsed.has(patch.index)) {
      continue;
    }
    const existing = accepted.find(
      (entry) => entry.type === "replace_message_text" && entry.index === patch.index,
    );
    if (existing) {
      continue;
    }
    accepted.push(patch);
  }
  return accepted;
}
