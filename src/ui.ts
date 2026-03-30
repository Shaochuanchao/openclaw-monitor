import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

type DetailRoute = { kind: string; id: string } | null;

const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui");
const VERSIONED_UI_ASSETS = new Set([
  "app.js",
  "data.js",
  "interactions.js",
  "render.js",
  "render-helpers.js",
  "render-dashboard.js",
  "render-detail.js",
  "app.css",
]);

function escapeForScript(value: string): string {
  return value.replaceAll("</script", "<\\/script");
}

function readUiFile(name: string): string {
  return fs.readFileSync(path.join(UI_DIR, name), "utf8");
}

function buildUiAssetVersion(): string {
  const hash = crypto.createHash("sha1");
  for (const name of [...VERSIONED_UI_ASSETS].sort()) {
    hash.update(name);
    hash.update("\0");
    hash.update(readUiFile(name));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}

function appendVersionToImports(source: string, version: string): string {
  return source.replace(
    /from\s+("(\.\/[^"]+\.js)"|'(\.\/[^']+\.js)')/g,
    (match, quoted, doublePath, singlePath) => {
      const rawPath = doublePath ?? singlePath;
      const quote = quoted[0];
      const nextPath = rawPath.includes("?") ? rawPath : `${rawPath}?v=${version}`;
      return `from ${quote}${nextPath}${quote}`;
    },
  );
}

export function renderMonitorUi(
  basePath = "/plugins/openclaw-monitor",
  initialDetailRoute: DetailRoute = null,
): string {
  const safeBasePath = basePath.replace(/\/+$/, "");
  const assetVersion = buildUiAssetVersion();
  const html = readUiFile("index.html")
    .replaceAll("__OPENCLAW_MONITOR_BASE_PATH__", safeBasePath)
    .replaceAll("__OPENCLAW_MONITOR_ASSET_VERSION__", assetVersion);
  const bootstrap = escapeForScript(
    JSON.stringify({
      basePath: safeBasePath,
      initialDetailRoute,
      assetVersion,
    }),
  );
  return html.replace(
    "__OPENCLAW_MONITOR_BOOTSTRAP__",
    `window.__OPENCLAW_MONITOR__ = ${bootstrap};`,
  );
}

export function readMonitorUiAsset(assetPath: string): { body: string; contentType: string } | null {
  const assetMap: Record<string, { file: string; contentType: string }> = {
    "app.css": {
      file: "app.css",
      contentType: "text/css; charset=utf-8",
    },
    "app.js": {
      file: "app.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "data.js": {
      file: "data.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "interactions.js": {
      file: "interactions.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "render.js": {
      file: "render.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "render-helpers.js": {
      file: "render-helpers.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "render-dashboard.js": {
      file: "render-dashboard.js",
      contentType: "text/javascript; charset=utf-8",
    },
    "render-detail.js": {
      file: "render-detail.js",
      contentType: "text/javascript; charset=utf-8",
    },
  };
  const asset = assetMap[assetPath];
  if (asset) {
    const assetVersion = buildUiAssetVersion();
    const source = readUiFile(asset.file);
    const body =
      asset.file.endsWith(".js") && VERSIONED_UI_ASSETS.has(asset.file)
        ? appendVersionToImports(source, assetVersion)
        : source;
    return {
      body,
      contentType: asset.contentType,
    };
  }
  return null;
}
