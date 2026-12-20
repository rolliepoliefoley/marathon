import "server-only";
import { db } from "./db";
import type { Milestone } from "./types";

type Row = Record<string, unknown>;

// ---------- Dependencies ----------

/** True if `from` can reach `to` by following "blocks" edges. */
function reaches(from: number, to: number): boolean {
  const seen = new Set<number>();
  const stack = [from];
  const next = db().prepare("SELECT blocked_id FROM issue_links WHERE blocker_id = ?");
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === to) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const r of next.all(cur) as Row[]) stack.push(Number(r.blocked_id));
  }
  return false;
}

/** Record that `blocker` must be done before `blocked`. Rejects cycles and cross-project links. */
export function addLink(blocker: number, blocked: number) {
  if (blocker === blocked) throw new Error("An issue can't block itself");
  const rows = db().prepare("SELECT id, project_id, type FROM issues WHERE id IN (?, ?)").all(blocker, blocked) as Row[];
  if (rows.length !== 2) throw new Error("Issue not found");
  if (rows[0].project_id !== rows[1].project_id) throw new Error("Both issues must be in the same project");
  if (reaches(blocked, blocker)) throw new Error("That would create a circular dependency");
  db().prepare("INSERT OR IGNORE INTO issue_links (blocker_id, blocked_id) VALUES (?, ?)").run(blocker, blocked);
}

export function removeLink(blocker: number, blocked: number) {
  db().prepare("DELETE FROM issue_links WHERE blocker_id = ? AND blocked_id = ?").run(blocker, blocked);
}

// ---------- Milestones ----------

export function listMilestones(projectId: number): Milestone[] {
  return db()
    .prepare("SELECT id, project_id, name, due_date, description FROM milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date, id")
    .all(projectId) as unknown as Milestone[];
}

export function createMilestone(projectId: number, input: { name: string; due_date?: string | null; description?: string }): Milestone {
  if (!input.name?.trim()) throw new Error("Milestone name is required");
  const r = db()
    .prepare("INSERT INTO milestones (project_id, name, due_date, description) VALUES (?, ?, ?, ?)")
    .run(projectId, input.name.trim(), input.due_date || null, input.description ?? "");
  return db().prepare("SELECT id, project_id, name, due_date, description FROM milestones WHERE id = ?").get(Number(r.lastInsertRowid)) as unknown as Milestone;
}

export function updateMilestone(id: number, patch: Partial<Pick<Milestone, "name" | "due_date" | "description">>) {
  const m = db().prepare("SELECT * FROM milestones WHERE id = ?").get(id) as Row | undefined;
  if (!m) throw new Error("Milestone not found");
  db()
    .prepare("UPDATE milestones SET name = ?, due_date = ?, description = ? WHERE id = ?")
    .run(patch.name ?? String(m.name), patch.due_date !== undefined ? patch.due_date || null : (m.due_date as string | null), patch.description ?? String(m.description), id);
}

export function deleteMilestone(id: number) {
  db().prepare("DELETE FROM milestones WHERE id = ?").run(id);
}
