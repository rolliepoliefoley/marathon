import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, tx } from "./db";
import { getVelocity, listSprints } from "./sprints";
import { listMilestones } from "./relations";
import {
  DEFAULT_BOARD_CONFIG,
  type AIProviderName,
  type AppSettings,
  type BoardConfig,
  type Issue,
  type IssueType,
  type Job,
  type Project,
  type ProjectBundle,
  type RepoSnapshot,
  type Status,
  type StatusCategory,
  type SourceDoc,
} from "./types";

type Row = Record<string, unknown>;

const json = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== "string" || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

function toProject(r: Row): Project {
  return {
    ...(r as unknown as Project),
    board_config: { ...DEFAULT_BOARD_CONFIG, ...json<Partial<BoardConfig>>(r.board_config, {}) },
  };
}

function toIssue(r: Row, projectKey: string): Issue {
  return {
    ...(r as unknown as Issue),
    key: `${projectKey}-${r.num}`,
    labels: json<string[]>(r.labels, []),
    carryovers: Number(r.carryovers ?? 0),
    blocked_by: [],
    blocks: [],
    ai_votes: json(r.ai_votes, null),
    ai_refs: json(r.ai_refs, null),
    ai_assignee_candidates: json(r.ai_assignee_candidates, null),
  };
}

// ---------- Projects ----------

const DEFAULT_STATUSES: { name: string; category: StatusCategory; color: string }[] = [
  { name: "Backlog", category: "todo", color: "#94a3b8" },
  { name: "To Do", category: "todo", color: "#64748b" },
  { name: "In Progress", category: "in_progress", color: "#3b82f6" },
  { name: "In Review", category: "in_progress", color: "#a855f7" },
  { name: "Done", category: "done", color: "#22c55e" },
];

export function listProjects(): (Project & { issueCount: number; openCount: number })[] {
  const rows = db()
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id) AS issueCount,
        (SELECT COUNT(*) FROM issues i LEFT JOIN statuses s ON s.id = i.status_id
           WHERE i.project_id = p.id AND COALESCE(s.category,'todo') != 'done') AS openCount
       FROM projects p ORDER BY p.created_at DESC`,
    )
    .all() as Row[];
  return rows.map((r) => ({ ...toProject(r), issueCount: Number(r.issueCount), openCount: Number(r.openCount) }));
}

export function getProject(key: string): Project | null {
  const r = db().prepare("SELECT * FROM projects WHERE key = ?").get(key.toUpperCase()) as Row | undefined;
  return r ? toProject(r) : null;
}

export function createProject(input: { key: string; name: string; description?: string }): Project {
  const key = input.key.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  if (!key) throw new Error("Project key is required");
  if (getProject(key)) throw new Error(`Project key ${key} already exists`);
  return tx(() => {
    const res = db()
      .prepare("INSERT INTO projects (key, name, description, board_config) VALUES (?, ?, ?, ?)")
      .run(key, input.name.trim() || key, input.description ?? "", JSON.stringify(DEFAULT_BOARD_CONFIG));
    const pid = Number(res.lastInsertRowid);
    const ins = db().prepare("INSERT INTO statuses (project_id, name, category, color, position) VALUES (?, ?, ?, ?, ?)");
    DEFAULT_STATUSES.forEach((s, i) => ins.run(pid, s.name, s.category, s.color, i));
    return getProject(key)!;
  });
}

export function updateProject(
  key: string,
  patch: Partial<Pick<Project, "name" | "description" | "repo_owner" | "repo_name">> & { board_config?: Partial<BoardConfig> },
): Project {
  const p = getProject(key);
  if (!p) throw new Error("Project not found");
  const next = {
    name: patch.name ?? p.name,
    description: patch.description ?? p.description,
    repo_owner: patch.repo_owner !== undefined ? patch.repo_owner : p.repo_owner,
    repo_name: patch.repo_name !== undefined ? patch.repo_name : p.repo_name,
    board_config: { ...p.board_config, ...(patch.board_config ?? {}) },
  };
  db()
    .prepare("UPDATE projects SET name = ?, description = ?, repo_owner = ?, repo_name = ?, board_config = ? WHERE id = ?")
    .run(next.name, next.description, next.repo_owner, next.repo_name, JSON.stringify(next.board_config), p.id);
  return getProject(key)!;
}

export function deleteProject(key: string) {
  db().prepare("DELETE FROM projects WHERE key = ?").run(key.toUpperCase());
}

export function getBundle(key: string): ProjectBundle | null {
  const project = getProject(key);
  if (!project) return null;
  const snap = getRepoSnapshot(project.id);
  return {
    project,
    statuses: listStatuses(project.id),
    issues: listIssues(project),
    sprints: listSprints(project.id),
    milestones: listMilestones(project.id),
    documents: listDocuments(project.id),
    velocity: getVelocity(project.id),
    repo: snap
      ? { syncedAt: snap.syncedAt, prCount: snap.prs.length, fileCount: snap.tree.length, languages: snap.languages, demo: !!snap.demo }
      : null,
  };
}

// ---------- Statuses ----------

export function listStatuses(projectId: number): Status[] {
  return db().prepare("SELECT * FROM statuses WHERE project_id = ? ORDER BY position, id").all(projectId) as unknown as Status[];
}

export function createStatus(projectId: number, input: { name: string; category: StatusCategory; color?: string }): Status {
  const max = db().prepare("SELECT COALESCE(MAX(position), -1) AS m FROM statuses WHERE project_id = ?").get(projectId) as Row;
  const res = db()
    .prepare("INSERT INTO statuses (project_id, name, category, color, position) VALUES (?, ?, ?, ?, ?)")
    .run(projectId, input.name, input.category, input.color ?? "#94a3b8", Number(max.m) + 1);
  return db().prepare("SELECT * FROM statuses WHERE id = ?").get(res.lastInsertRowid) as unknown as Status;
}

export function updateStatus(id: number, patch: Partial<Pick<Status, "name" | "category" | "color" | "wip_limit">>) {
  const s = db().prepare("SELECT * FROM statuses WHERE id = ?").get(id) as unknown as Status | undefined;
  if (!s) throw new Error("Status not found");
  db()
    .prepare("UPDATE statuses SET name = ?, category = ?, color = ?, wip_limit = ? WHERE id = ?")
    .run(
      patch.name ?? s.name,
      patch.category ?? s.category,
      patch.color ?? s.color,
      patch.wip_limit !== undefined ? patch.wip_limit : s.wip_limit,
      id,
    );
}

export function reorderStatuses(projectId: number, orderedIds: number[]) {
  tx(() => {
    const st = db().prepare("UPDATE statuses SET position = ? WHERE id = ? AND project_id = ?");
    orderedIds.forEach((id, i) => st.run(i, id, projectId));
  });
}

export function deleteStatus(id: number, moveToId?: number) {
  const s = db().prepare("SELECT * FROM statuses WHERE id = ?").get(id) as unknown as Status | undefined;
  if (!s) return;
  const others = listStatuses(s.project_id).filter((x) => x.id !== id);
  if (others.length === 0) throw new Error("A project needs at least one status");
  const target = others.find((x) => x.id === moveToId) ?? others[0];
  tx(() => {
    db().prepare("UPDATE issues SET status_id = ? WHERE status_id = ?").run(target.id, id);
    db().prepare("DELETE FROM statuses WHERE id = ?").run(id);
  });
}

// ---------- Issues ----------

export function listIssues(project: Project): Issue[] {
  const rows = db()
    .prepare("SELECT i.*, (SELECT COUNT(*) FROM sprint_outcomes o WHERE o.issue_id = i.id AND o.outcome = 'carried') AS carryovers FROM issues i WHERE i.project_id = ? ORDER BY i.position, i.id")
    .all(project.id) as Row[];
  const links = db()
    .prepare("SELECT l.blocker_id, l.blocked_id FROM issue_links l JOIN issues i ON i.id = l.blocked_id WHERE i.project_id = ?")
    .all(project.id) as Row[];
  const issues = rows.map((r) => toIssue(r, project.key));
  const byId = new Map(issues.map((i) => [i.id, i]));
  for (const l of links) {
    byId.get(Number(l.blocked_id))?.blocked_by.push(Number(l.blocker_id));
    byId.get(Number(l.blocker_id))?.blocks.push(Number(l.blocked_id));
  }
  return issues;
}

export function getIssue(id: number): Issue | null {
  const r = db()
    .prepare("SELECT i.*, p.key AS pkey, (SELECT COUNT(*) FROM sprint_outcomes o WHERE o.issue_id = i.id AND o.outcome = 'carried') AS carryovers FROM issues i JOIN projects p ON p.id = i.project_id WHERE i.id = ?")
    .get(id) as Row | undefined;
  if (!r) return null;
  const { pkey, ...rest } = r;
  const issue = toIssue(rest, String(pkey));
  for (const l of db().prepare("SELECT blocker_id, blocked_id FROM issue_links WHERE blocker_id = ? OR blocked_id = ?").all(id, id) as Row[]) {
    if (Number(l.blocked_id) === id) issue.blocked_by.push(Number(l.blocker_id));
    else issue.blocks.push(Number(l.blocked_id));
  }
  return issue;
}

export interface IssueInput {
  type: IssueType;
  title: string;
  description?: string;
  status_id?: number | null;
  priority?: string;
  assignee?: string | null;
  labels?: string[];
  parent_id?: number | null;
  sprint_id?: number | null;
  story_points?: number | null;
  start_date?: string | null;
  due_date?: string | null;
  source_doc_id?: number | null;
}

export function createIssue(projectId: number, input: IssueInput): Issue {
  return tx(() => {
    const p = db().prepare("SELECT key, next_num FROM projects WHERE id = ?").get(projectId) as Row;
    const num = Number(p.next_num);
    db().prepare("UPDATE projects SET next_num = next_num + 1 WHERE id = ?").run(projectId);
    const statusId = input.status_id ?? listStatuses(projectId)[0]?.id ?? null;
    const maxPos = db().prepare("SELECT COALESCE(MAX(position), 0) AS m FROM issues WHERE project_id = ?").get(projectId) as Row;
    const res = db()
      .prepare(
        `INSERT INTO issues (project_id, num, type, title, description, status_id, priority, assignee, labels, parent_id,
          story_points, start_date, due_date, position, source_doc_id, sprint_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        projectId,
        num,
        input.type,
        input.title.trim() || "Untitled",
        input.description ?? "",
        statusId,
        input.priority ?? "medium",
        input.assignee ?? null,
        JSON.stringify(input.labels ?? []),
        input.parent_id ?? null,
        input.story_points ?? null,
        input.start_date ?? null,
        input.due_date ?? null,
        Number(maxPos.m) + 1000,
        input.source_doc_id ?? null,
        input.sprint_id ?? null,
      );
    return getIssue(Number(res.lastInsertRowid))!;
  });
}

const EDITABLE = [
  "type",
  "title",
  "description",
  "status_id",
  "priority",
  "assignee",
  "labels",
  "parent_id",
  "sprint_id",
  "milestone_id",
  "story_points",
  "ai_points",
  "ai_confidence",
  "ai_rationale",
  "ai_votes",
  "ai_refs",
  "ai_assignee",
  "ai_assignee_reason",
  "ai_assignee_candidates",
  "start_date",
  "due_date",
  "position",
] as const;

export function updateIssue(id: number, patch: Partial<Record<(typeof EDITABLE)[number], unknown>>): Issue {
  const cur = getIssue(id);
  if (!cur) throw new Error("Issue not found");
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    let v = patch[k];
    if (k === "labels" || k === "ai_votes" || k === "ai_refs" || k === "ai_assignee_candidates") v = v == null ? null : JSON.stringify(v);
    if (k === "parent_id" && v === id) continue;
    sets.push(`${k} = ?`);
    vals.push(v === undefined ? null : (v as string | number | null));
  }
  if ("status_id" in patch && patch.status_id !== cur.status_id) {
    const s = db().prepare("SELECT category FROM statuses WHERE id = ?").get(patch.status_id as number) as Row | undefined;
    sets.push("resolved_at = ?");
    vals.push(s?.category === "done" ? new Date().toISOString() : null);
  }
  if (sets.length) {
    sets.push("updated_at = datetime('now')");
    db()
      .prepare(`UPDATE issues SET ${sets.join(", ")} WHERE id = ?`)
      .run(...vals, id);
  }
  return getIssue(id)!;
}

export function deleteIssue(id: number) {
  db().prepare("DELETE FROM issues WHERE id = ?").run(id);
}

// ---------- Documents & jobs ----------

export function createDocument(projectId: number, filename: string, text: string): number {
  const r = db().prepare("INSERT INTO documents (project_id, filename, text) VALUES (?, ?, ?)").run(projectId, filename, text);
  return Number(r.lastInsertRowid);
}

export function listDocuments(projectId: number): SourceDoc[] {
  return db().prepare("SELECT id, filename, created_at FROM documents WHERE project_id = ? ORDER BY id DESC").all(projectId) as unknown as SourceDoc[];
}

export function getDocument(id: number): { id: number; filename: string; text: string } | null {
  return (db().prepare("SELECT id, filename, text FROM documents WHERE id = ?").get(id) as never) ?? null;
}

export function createJob(id: string, projectId: number, docId: number) {
  db().prepare("INSERT INTO jobs (id, project_id, doc_id) VALUES (?, ?, ?)").run(id, projectId, docId);
}

export function updateJob(id: string, patch: Partial<Pick<Job, "status" | "stage" | "progress" | "total" | "error">> & { log?: string }) {
  const cur = getJob(id);
  if (!cur) return;
  const log = patch.log ? [...cur.log, `${new Date().toLocaleTimeString()}  ${patch.log}`] : cur.log;
  db()
    .prepare("UPDATE jobs SET status = ?, stage = ?, progress = ?, total = ?, error = ?, log = ?, updated_at = datetime('now') WHERE id = ?")
    .run(
      patch.status ?? cur.status,
      patch.stage ?? cur.stage,
      patch.progress ?? cur.progress,
      patch.total ?? cur.total,
      patch.error !== undefined ? patch.error : cur.error,
      JSON.stringify(log),
      id,
    );
}

export function getJob(id: string): Job | null {
  const r = db().prepare("SELECT * FROM jobs WHERE id = ?").get(id) as Row | undefined;
  return r ? ({ ...(r as unknown as Job), log: json<string[]>(r.log, []) } as Job) : null;
}

export function listJobs(projectId: number): Job[] {
  const rows = db().prepare("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 20").all(projectId) as Row[];
  return rows.map((r) => ({ ...(r as unknown as Job), log: json<string[]>(r.log, []) }));
}

// ---------- Repo snapshots ----------

export function saveRepoSnapshot(projectId: number, snap: RepoSnapshot) {
  db()
    .prepare(
      "INSERT INTO repo_snapshots (project_id, data, synced_at) VALUES (?, ?, datetime('now')) ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, synced_at = excluded.synced_at",
    )
    .run(projectId, JSON.stringify(snap));
}

export function getRepoSnapshot(projectId: number): RepoSnapshot | null {
  const r = db().prepare("SELECT data FROM repo_snapshots WHERE project_id = ?").get(projectId) as Row | undefined;
  return r ? json<RepoSnapshot | null>(r.data, null) : null;
}

// ---------- Settings ----------

function getSetting(key: string): string | null {
  const r = db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as Row | undefined;
  return r ? String(r.value) : null;
}

function setSetting(key: string, value: string) {
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

function hasAntProfile(): boolean {
  const dir = process.env.XDG_CONFIG_HOME
    ? path.join(process.env.XDG_CONFIG_HOME, "anthropic")
    : path.join(os.homedir(), ".config", "anthropic");
  try {
    return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

export function getSettings(): AppSettings {
  return {
    aiProvider: (getSetting("aiProvider") as AIProviderName) ?? "claude",
    claudeModel: getSetting("claudeModel") ?? "claude-opus-5-5",
    openaiModel: getSetting("openaiModel") ?? "gpt-5",
    configured: {
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || hasAntProfile()),
      openai: Boolean(process.env.OPENAI_API_KEY),
      github: Boolean(process.env.GITHUB_TOKEN),
    },
  };
}

export function saveSettings(patch: Partial<Pick<AppSettings, "aiProvider" | "claudeModel" | "openaiModel">>) {
  if (patch.aiProvider) setSetting("aiProvider", patch.aiProvider);
  if (patch.claudeModel) setSetting("claudeModel", patch.claudeModel.trim());
  if (patch.openaiModel) setSetting("openaiModel", patch.openaiModel.trim());
}
