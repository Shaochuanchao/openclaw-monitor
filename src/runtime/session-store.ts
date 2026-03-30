import type { RuntimeDeps } from "../types.js";

export function loadSessionPromptReport(
  deps: RuntimeDeps,
  sessionKey?: string,
  agentId?: string,
) {
  if (!sessionKey) {
    return undefined;
  }
  try {
    const cfg = deps.loadConfig();
    const storePath = deps.resolveStorePath(cfg.session?.store, { agentId });
    const store = deps.loadSessionStore(storePath);
    return store[sessionKey]?.systemPromptReport;
  } catch (error) {
    deps.logger.debug?.("[openclaw-monitor] failed to load session prompt report", {
      sessionKey,
      agentId,
      error: String(error),
    });
    return undefined;
  }
}

export function loadSessionEntry(
  deps: RuntimeDeps,
  sessionKey?: string,
  agentId?: string,
) {
  if (!sessionKey) {
    return undefined;
  }
  try {
    const cfg = deps.loadConfig();
    const storePath = deps.resolveStorePath(cfg.session?.store, { agentId });
    const store = deps.loadSessionStore(storePath);
    return store[sessionKey];
  } catch (error) {
    deps.logger.debug?.("[openclaw-monitor] failed to load session entry", {
      sessionKey,
      agentId,
      error: String(error),
    });
    return undefined;
  }
}
