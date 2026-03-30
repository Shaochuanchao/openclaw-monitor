# OpenClaw Monitor

`openclaw-monitor` is a runtime observability plugin for OpenClaw. It records inbound traces, model runs, tool calls, findings, recent sessions, payload snapshots, and diagnostic logs, then exposes them through:

- a built-in web UI
- a `openclaw monitor ...` CLI
- local SQLite and file-backed artifacts for debugging

It is designed for debugging real gateway traffic, especially:

- slow or incomplete runs
- missing or mismatched delivered replies
- oversized prompts and replay history
- tool retry loops and validation failures
- session transcript hygiene problems

## Requirements

- OpenClaw `>= 2026.3.24`
- Node/OpenClaw runtime that supports plugins installed via `openclaw plugins install`

## Install

### From a local checkout

```bash
openclaw plugins install ./extensions/openclaw-monitor
```

### From a packaged tarball

```bash
openclaw plugins install ./openclaw-openclaw-monitor-2026.3.24.tgz
```

If your environment keeps plugin entries disabled by default, enable the plugin in your OpenClaw config:

```json
{
  "plugins": {
    "entries": {
      "openclaw-monitor": {
        "enabled": true
      }
    }
  }
}
```

## Quick Start

### Open the web UI

When plugin HTTP routes are enabled, open:

```text
/plugins/openclaw-monitor
```

Main areas:

- `Overview`: 24h summary, hotspots, retention, runtime status
- `Execution`: recent runs, traces, findings, run trends
- `Explore`: agents, models, sessions
- `Settings`: capture, cleanup, and future transcript write optimization

### Check runtime status

```bash
openclaw monitor status
```

### Inspect recent runs

```bash
openclaw monitor runs
openclaw monitor run <runId>
openclaw monitor traces
openclaw monitor trace <traceId>
openclaw monitor sessions
openclaw monitor session <sessionKey>
```

### Enable useful captures

```bash
openclaw monitor settings --capture-llm-payload-files on
openclaw monitor settings --capture-diagnostic-logs on
```

### Enable future transcript hygiene on new writes

```bash
openclaw monitor settings --optimize-future-transcript-writes on
```

This only affects future transcript writes. It does not rewrite existing history files.

## History Analysis And Rewrite

There are two separate capabilities:

### 1. Analyze and preview

For a specific run payload snapshot:

```bash
openclaw monitor history analyze <runId>
openclaw monitor history preview <runId>
```

For an existing session transcript:

```bash
openclaw monitor history analyze --session <sessionKey>
openclaw monitor history preview --session <sessionKey>
```

### 2. Rewrite an existing local transcript file

Dry run:

```bash
openclaw monitor history rewrite --session <sessionKey>
```

Apply rewrite with automatic backup:

```bash
openclaw monitor history rewrite --session <sessionKey> --apply
```

Current rewrite behavior is intentionally conservative. It targets high-noise patterns such as:

- leaked assistant thinking blocks
- repeated validation errors
- repeated failed tool retry loops
- toxic summaries that overfit internal failures

The rewrite happens on the local session transcript file and creates a `.monitor-backup-<timestamp>.jsonl` backup before writing.

## What Gets Recorded

## Core runtime data

The plugin records:

- inbound traces
- run lifecycle
- LLM usage
- tool call lifecycle
- run findings
- recent session activity
- channel health snapshots

## Optional file-backed payload snapshots

When `captureLlmPayloadFiles` is enabled, each run can save:

- `system-prompt.txt`
- `current-prompt.txt`
- `history-messages.json`
- `tool-schemas.json` when available
- `skills-section.txt` when available
- `manifest.json`

These files are stored under the OpenClaw state directory:

```text
plugins/openclaw-monitor/payloads/YYYY/MM/DD/<runId>/
```

## Optional diagnostic logs

When `captureDiagnosticLogs` is enabled, the plugin writes:

```text
plugins/openclaw-monitor/logs/diagnostics.log
```

Typical log lines include:

- `message_received`
- `reply_queued`
- `message_sending`
- `message_sent ...`

## Where The Underlying History Actually Lives

The durable conversation history used by OpenClaw is not the monitor database. It mainly comes from session transcripts:

- session store index: `~/.openclaw/agents/<agentId>/sessions/sessions.json`
- transcript file: `~/.openclaw/agents/<agentId>/sessions/<sessionId>.jsonl`

The plugin may also read:

- `history-messages.json` from a saved run payload snapshot

These are different layers:

- session transcript `.jsonl`: durable source history
- run payload `history-messages.json`: one request-time snapshot after prompt assembly
- monitor SQLite: observability metadata, not the canonical transcript

## How It Works

The plugin stays on the plugin side and does not patch OpenClaw core.

It observes existing plugin hooks such as:

- `message_received`
- `before_message_write`
- `tool_result_persist`
- `message_sending`
- `message_sent`
- `llm_input`
- `llm_output`
- `agent_end`

From these hooks it builds a local monitor model:

- traces are created from inbound traffic
- runs are attached to traces
- tool calls and findings are attached to runs
- optional payload files are written to disk
- optional diagnostics are written to a local log file

For future transcript optimization, it uses plugin-side persistence hooks to compact noisy messages before they are written to the session transcript.

## Delivered Reply vs Transcript Message

The plugin distinguishes two different things:

- `Queued Transcript Message`
  - the raw message object about to be written into the session transcript
- `Observed Delivered Reply Text`
  - the reply text observed from channel send hooks

These are not always identical.

OpenClaw can transform raw assistant output into a user-facing channel payload before delivery. That transformation is local code, not a second LLM pass.

## Current Limitations

## 1. Delivered reply coverage is partial

The plugin can only observe delivered replies when the channel path emits plugin-visible send hooks.

This means:

- some channels or plugin-owned delivery paths may send successfully but still not produce `Observed Delivered Reply Text`
- a run can be `success` even when the plugin did not observe a delivered reply hook

In practice, this is a channel integration limitation, not always a monitor bug.

## 2. Tool schema capture is best-effort

`tool-schemas.json` is only saved when schema text is exposed to the plugin for that run.

Important distinction:

- the final provider request may include tool definitions outside the text prompt
- plugin-visible schema snapshots are not guaranteed to be the exact final provider-normalized payload

So the plugin can often capture declared tool schemas, but not always the exact final provider-specific request object.

## 3. UI history analysis is not the same as rewrite

The web UI can show history hygiene analysis and preview behavior, but direct file rewrite is currently a CLI workflow.

## 4. Future transcript optimization is not retroactive

`Optimize future transcript writes` only affects new messages written after the setting is enabled.

It does not:

- rewrite old session transcripts
- rewrite existing payload snapshots
- alter already-built run history

## Implemented Features

- web UI for monitor overview, runs, traces, sessions, findings, and settings
- run detail pages with cost, latency, tool, and payload views
- SQLite-backed runtime observability store
- file-backed LLM payload snapshots
- file-backed diagnostic logs
- run-level and session-level history hygiene analysis
- run-level and session-level optimization preview
- session transcript rewrite with automatic backup
- future transcript write optimization hooks
- retention cleanup for database rows and payload files
- CLI for status, cleanup, overview, hotspots, traces, runs, sessions, channels, findings, and history workflows

## Default Behavior

Current defaults:

- plugin enabled: `true`
- HTTP UI enabled: `true`
- payload file capture: `false`
- diagnostic logs: `true`
- future transcript write optimization: `false`
- retention days: `14`
- cleanup interval: `3600` seconds
- recent trace window: `120` seconds

## Recommended Operating Modes

### Lightweight daily monitoring

- leave payload snapshots off
- leave diagnostic logs on
- use UI and CLI summaries

### Debugging a bad run

- enable payload snapshots
- inspect run detail and payload files
- inspect diagnostic log
- run history analyze/preview for the run

### Cleaning up a noisy session

- analyze the session transcript first
- preview the rewrite
- run `history rewrite --session <sessionKey> --apply`

## Development Notes

This plugin currently lives under:

```text
extensions/openclaw-monitor
```

Main source areas:

- `index.ts`: plugin registration, HTTP routes, hook wiring
- `src/runtime.ts`: in-memory event processing and persistence bridge
- `src/db/`: SQLite schema and queries
- `src/history/`: analyze, preview, rewrite, future-write optimization
- `src/payload/`: file-backed payload snapshot storage
- `src/ui/`: built-in monitor web UI

