import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const DB_PATH = process.env.MARATHON_DB ?? path.join(process.cwd(), "data", "marathon.db");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  repo_owner TEXT,
  repo_name TEXT,
  board_config TEXT NOT NULL DEFAULT '{}',
  next_num INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS statuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('todo','in_progress','done')),
  color TEXT NOT NULL DEFAULT '#94a3b8',
  position INTEGER NOT NULL DEFAULT 0,
  wip_limit INTEGER
);
CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  num INTEGER NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status_id INTEGER REFERENCES statuses(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium',
  assignee TEXT,
  labels TEXT NOT NULL DEFAULT '[]',
  parent_id INTEGER REFERENCES issues(id) ON DELETE SET NULL,
  story_points REAL,
  ai_points REAL,
  ai_confidence REAL,
  ai_rationale TEXT,
  ai_votes TEXT,
  ai_refs TEXT,
  ai_assignee TEXT,
  ai_assignee_reason TEXT,
  ai_assignee_candidates TEXT,
  start_date TEXT,
  due_date TEXT,
  position REAL NOT NULL DEFAULT 0,
  source_doc_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  UNIQUE (project_id, num)
);
CREATE INDEX IF NOT EXISTS idx_issues_project ON issues(project_id);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  doc_id INTEGER,
  status TEXT NOT NULL DEFAULT 'queued',
  stage TEXT NOT NULL DEFAULT '',
  progress INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  log TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS repo_snapshots (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  synced_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sprints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','active','closed')),
  start_date TEXT,
  end_date TEXT,
  committed_points REAL,
  completed_points REAL,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sprints_project ON sprints(project_id);
-- One row per issue per closed sprint: did it finish, or carry over?
CREATE TABLE IF NOT EXISTS sprint_outcomes (
  sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  points REAL,
  outcome TEXT NOT NULL CHECK (outcome IN ('completed','carried')),
  PRIMARY KEY (sprint_id, issue_id)
);
-- blocker must be finished before blocked can start
CREATE TABLE IF NOT EXISTS issue_links (
  blocker_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id != blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_links_blocked ON issue_links(blocked_id);
CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  due_date TEXT,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/** Additive column migrations for databases created before a column existed. */
const COLUMNS: [table: string, column: string, ddl: string][] = [
  ["issues", "sprint_id", "INTEGER REFERENCES sprints(id) ON DELETE SET NULL"],
  ["issues", "milestone_id", "INTEGER REFERENCES milestones(id) ON DELETE SET NULL"],
];

const g = globalThis as unknown as { __marathonDb?: DatabaseSync; __marathonSchema?: string };

function migrate(d: DatabaseSync) {
  d.exec(SCHEMA);
  for (const [table, column, ddl] of COLUMNS) {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

export function db(): DatabaseSync {
  if (!g.__marathonDb) {
    if (DB_PATH !== ":memory:") fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const d = new DatabaseSync(DB_PATH);
    d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    g.__marathonDb = d;
  }
  // Re-apply when the schema text changes (e.g. after a dev hot reload); all statements are idempotent.
  const version = SCHEMA + JSON.stringify(COLUMNS);
  if (g.__marathonSchema !== version) {
    migrate(g.__marathonDb);
    g.__marathonSchema = version;
  }
  return g.__marathonDb;
}

/** Run fn inside a transaction. Nested calls join the outer transaction. */
export function tx<T>(fn: () => T): T {
  const d = db();
  if (d.isTransaction) return fn();
  d.exec("BEGIN");
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}
