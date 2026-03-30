import type { DatabaseSync } from "node:sqlite";

function ensureColumn(db: DatabaseSync, tableName: string, columnName: string, columnType: string) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
  if (columns.some((column) => column.name === columnName)) {
    return;
  }
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnType};`);
}

export function initMonitorDatabaseSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS traces (
      trace_id TEXT PRIMARY KEY,
      request_id TEXT,
      channel TEXT,
      account_id TEXT,
      conversation_id TEXT,
      session_key TEXT,
      agent_id TEXT,
      message_id TEXT,
      start_at INTEGER NOT NULL,
      end_at INTEGER,
      final_status TEXT,
      error_code TEXT,
      error_summary TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_traces_session_key ON traces(session_key);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_traces_agent_id ON traces(agent_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_traces_channel ON traces(channel);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_traces_start_at ON traces(start_at DESC);

    CREATE TABLE IF NOT EXISTS trace_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trace_id TEXT NOT NULL,
      step_name TEXT NOT NULL,
      step_order INTEGER NOT NULL,
      status TEXT NOT NULL,
      start_at INTEGER NOT NULL,
      end_at INTEGER,
      duration_ms INTEGER,
      error_code TEXT,
      error_summary TEXT,
      meta_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_trace_steps_trace ON trace_steps(trace_id, step_order);

    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY,
      trace_id TEXT,
      agent_id TEXT,
      session_key TEXT,
      provider TEXT,
      model TEXT,
      status TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      start_at INTEGER NOT NULL,
      end_at INTEGER,
      duration_ms INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_write_tokens INTEGER,
      total_tokens INTEGER,
      estimated_cost REAL,
      system_prompt_chars INTEGER,
      history_chars INTEGER,
      current_prompt_chars INTEGER,
      prompt_text TEXT,
      tool_schema_chars INTEGER,
      workspace_chars INTEGER,
      error_code TEXT,
      error_summary TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_runs_trace ON runs(trace_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_runs_session_key ON runs(session_key);

    CREATE TABLE IF NOT EXISTS llm_interactions (
      interaction_id INTEGER PRIMARY KEY AUTOINCREMENT,
      trace_id TEXT,
      run_id TEXT NOT NULL,
      agent_id TEXT,
      session_key TEXT,
      provider TEXT,
      model TEXT,
      attempt_index INTEGER NOT NULL,
      start_at INTEGER NOT NULL,
      end_at INTEGER,
      duration_ms INTEGER,
      status TEXT,
      system_prompt_chars INTEGER,
      history_chars INTEGER,
      current_prompt_chars INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_write_tokens INTEGER,
      total_tokens INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_llm_interactions_run ON llm_interactions(run_id, attempt_index);

    CREATE TABLE IF NOT EXISTS tool_calls (
      tool_call_id TEXT PRIMARY KEY,
      trace_id TEXT,
      run_id TEXT,
      agent_id TEXT,
      session_key TEXT,
      tool_name TEXT NOT NULL,
      status TEXT,
      start_at INTEGER NOT NULL,
      end_at INTEGER,
      duration_ms INTEGER,
      input_size INTEGER,
      output_size INTEGER,
      is_empty_result INTEGER NOT NULL DEFAULT 0,
      error_code TEXT,
      error_summary TEXT,
      meta_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_tool_calls_trace ON tool_calls(trace_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_tool_calls_run ON tool_calls(run_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_tool_calls_name ON tool_calls(tool_name);

    CREATE TABLE IF NOT EXISTS run_skills (
      run_id TEXT NOT NULL,
      skill_name TEXT NOT NULL,
      block_chars INTEGER NOT NULL,
      PRIMARY KEY (run_id, skill_name)
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_run_skills_run ON run_skills(run_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_run_skills_name ON run_skills(skill_name);

    CREATE TABLE IF NOT EXISTS run_tool_entries (
      run_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      summary_text TEXT,
      summary_chars INTEGER NOT NULL,
      schema_text TEXT,
      schema_chars INTEGER NOT NULL,
      properties_count INTEGER,
      required_keys_json TEXT,
      PRIMARY KEY (run_id, tool_name)
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_run_tool_entries_run ON run_tool_entries(run_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_run_tool_entries_name ON run_tool_entries(tool_name);

    CREATE TABLE IF NOT EXISTS payload_snapshots (
      run_id TEXT PRIMARY KEY,
      root_path TEXT NOT NULL,
      manifest_path TEXT NOT NULL,
      total_bytes INTEGER NOT NULL DEFAULT 0,
      parts_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_payload_snapshots_created_at ON payload_snapshots(created_at DESC);

    CREATE TABLE IF NOT EXISTS sessions (
      session_key TEXT PRIMARY KEY,
      agent_id TEXT,
      channel TEXT,
      account_id TEXT,
      last_trace_id TEXT,
      last_run_id TEXT,
      last_active_at INTEGER,
      active_run_count INTEGER NOT NULL DEFAULT 0,
      queue_depth INTEGER NOT NULL DEFAULT 0,
      history_size INTEGER,
      context_size INTEGER,
      compaction_count INTEGER NOT NULL DEFAULT 0,
      dedupe_count INTEGER NOT NULL DEFAULT 0,
      drop_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_sessions_agent_id ON sessions(agent_id);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_sessions_channel ON sessions(channel);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_sessions_last_active ON sessions(last_active_at DESC);

    CREATE TABLE IF NOT EXISTS channel_health (
      channel TEXT NOT NULL,
      account_id TEXT,
      health_status TEXT NOT NULL DEFAULT 'unknown',
      inbound_count INTEGER NOT NULL DEFAULT 0,
      outbound_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      last_inbound_at INTEGER,
      last_outbound_at INTEGER,
      snapshot_at INTEGER NOT NULL,
      PRIMARY KEY (channel, account_id)
    );

    CREATE TABLE IF NOT EXISTS findings (
      finding_id TEXT PRIMARY KEY,
      trace_id TEXT,
      run_id TEXT,
      session_key TEXT,
      agent_id TEXT,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      stats_json TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_findings_run ON findings(run_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_findings_trace ON findings(trace_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_openclaw_monitor_findings_severity ON findings(severity, updated_at DESC);
  `);
  ensureColumn(db, "runs", "cache_read_tokens", "INTEGER");
  ensureColumn(db, "runs", "cache_write_tokens", "INTEGER");
  ensureColumn(db, "runs", "prompt_text", "TEXT");
  ensureColumn(db, "llm_interactions", "cache_read_tokens", "INTEGER");
  ensureColumn(db, "llm_interactions", "cache_write_tokens", "INTEGER");
}
