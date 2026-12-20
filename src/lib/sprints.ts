import "server-only";
import { db, tx } from "./db";
import type { Issue, Sprint, Velocity } from "./types";

type Row = Record<string, unknown>;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => isoDay(new Date(new Date(s + "T00:00:00Z").getTime() + n * 86_400_000));

export function listSprints(projectId: number): Sprint[] {
  // Active first, then planned in order of creation, then closed newest first.
  return db()
    .prepare(
      `SELECT * FROM sprints WHERE project_id = ?
       ORDER BY CASE state WHEN 'active' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END,
                CASE WHEN state = 'closed' THEN -id ELSE id END`,
    )
    .all(projectId) as unknown as Sprint[];
}

export function getSprint(id: number): Sprint | null {
  return (db().prepare("SELECT * FROM sprints WHERE id = ?").get(id) as unknown as Sprint) ?? null;
}

export function createSprint(projectId: number, input: { name?: string; goal?: string; start_date?: string | null; end_date?: string | null }, lengthDays = 14): Sprint {
  const p = db().prepare("SELECT key FROM projects WHERE id = ?").get(projectId) as Row;
  const n = Number((db().prepare("SELECT COUNT(*) AS c FROM sprints WHERE project_id = ?").get(projectId) as Row).c) + 1;
  // Default dates follow the latest sprint so a series of sprints lines up back to back.
  const last = db().prepare("SELECT end_date FROM sprints WHERE project_id = ? AND end_date IS NOT NULL ORDER BY end_date DESC LIMIT 1").get(projectId) as Row | undefined;
  const start = input.start_date ?? (last?.end_date ? addDays(String(last.end_date), 1) : isoDay(new Date()));
  const end = input.end_date ?? addDays(start, lengthDays - 1);
  const r = db()
    .prepare("INSERT INTO sprints (project_id, name, goal, start_date, end_date) VALUES (?, ?, ?, ?, ?)")
    .run(projectId, input.name?.trim() || `${p.key} Sprint ${n}`, input.goal ?? "", start, end);
  return getSprint(Number(r.lastInsertRowid))!;
}

export function updateSprint(id: number, patch: Partial<Pick<Sprint, "name" | "goal" | "start_date" | "end_date">>): Sprint {
  const s = getSprint(id);
  if (!s) throw new Error("Sprint not found");
  db()
    .prepare("UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ? WHERE id = ?")
    .run(patch.name ?? s.name, patch.goal ?? s.goal, patch.start_date !== undefined ? patch.start_date : s.start_date, patch.end_date !== undefined ? patch.end_date : s.end_date, id);
  return getSprint(id)!;
}

export function deleteSprint(id: number) {
  const s = getSprint(id);
  if (!s) return;
  if (s.state === "closed") throw new Error("Closed sprints are kept for velocity history");
  tx(() => {
    db().prepare("UPDATE issues SET sprint_id = NULL WHERE sprint_id = ?").run(id);
    db().prepare("DELETE FROM sprints WHERE id = ?").run(id);
  });
}

const sprintPoints = (sprintId: number) =>
  Number((db().prepare("SELECT COALESCE(SUM(story_points), 0) AS p FROM issues WHERE sprint_id = ? AND type != 'epic'").get(sprintId) as Row).p);

export function startSprint(id: number): Sprint {
  const s = getSprint(id);
  if (!s) throw new Error("Sprint not found");
  if (s.state !== "planned") throw new Error("Only a planned sprint can be started");
  const active = db().prepare("SELECT name FROM sprints WHERE project_id = ? AND state = 'active'").get(s.project_id) as Row | undefined;
  if (active) throw new Error(`Complete "${active.name}" before starting another sprint`);
  const today = isoDay(new Date());
  const start = s.start_date && s.start_date <= today ? s.start_date : today;
  const len = s.start_date && s.end_date ? Math.round((Date.parse(s.end_date) - Date.parse(s.start_date)) / 86_400_000) : 13;
  db()
    .prepare("UPDATE sprints SET state = 'active', started_at = datetime('now'), committed_points = ?, start_date = ?, end_date = ? WHERE id = ?")
    // Starting early or late keeps the planned length rather than the planned end date.
    .run(sprintPoints(id), start, start === s.start_date && s.end_date ? s.end_date : addDays(start, len), id);
  return getSprint(id)!;
}

/**
 * Close the sprint: record each issue's outcome (completed / carried) for velocity
 * and estimate calibration, then move unfinished issues to `moveTo` (a sprint id) or the backlog.
 */
export function completeSprint(id: number, moveTo: number | null): Sprint {
  const s = getSprint(id);
  if (!s) throw new Error("Sprint not found");
  if (s.state !== "active") throw new Error("Only the active sprint can be completed");
  if (moveTo != null) {
    const target = getSprint(moveTo);
    if (!target || target.project_id !== s.project_id || target.state === "closed") throw new Error("Pick an open sprint to move unfinished work to");
  }
  tx(() => {
    const rows = db()
      .prepare(
        `SELECT i.id, i.story_points, COALESCE(st.category, 'todo') AS category
         FROM issues i LEFT JOIN statuses st ON st.id = i.status_id
         WHERE i.sprint_id = ? AND i.type != 'epic'`,
      )
      .all(id) as Row[];
    const ins = db().prepare("INSERT OR REPLACE INTO sprint_outcomes (sprint_id, issue_id, points, outcome) VALUES (?, ?, ?, ?)");
    let completed = 0;
    for (const r of rows) {
      const done = r.category === "done";
      if (done) completed += Number(r.story_points ?? 0);
      ins.run(id, Number(r.id), r.story_points == null ? null : Number(r.story_points), done ? "completed" : "carried");
      if (!done) db().prepare("UPDATE issues SET sprint_id = ? WHERE id = ?").run(moveTo, Number(r.id));
    }
    db()
      // A sprint closed early ends on the day it was completed, so it doesn't overlap the next one.
      .prepare(
        "UPDATE sprints SET state = 'closed', completed_at = datetime('now'), completed_points = ?, end_date = CASE WHEN end_date IS NULL OR end_date > date('now') THEN date('now') ELSE end_date END WHERE id = ?",
      )
      .run(completed, id);
  });
  return getSprint(id)!;
}

export function getVelocity(projectId: number): Velocity {
  const rows = db()
    .prepare("SELECT id, name, committed_points, completed_points FROM sprints WHERE project_id = ? AND state = 'closed' ORDER BY completed_at DESC, id DESC LIMIT 6")
    .all(projectId) as Row[];
  const sprints = rows
    .map((r) => ({ id: Number(r.id), name: String(r.name), committed: Number(r.committed_points ?? 0), completed: Number(r.completed_points ?? 0) }))
    .reverse();
  const recent = sprints.slice(-3);
  return { average: recent.length ? Math.round((recent.reduce((a, s) => a + s.completed, 0) / recent.length) * 10) / 10 : null, sprints };
}

export interface SprintCalibration {
  velocity: number | null;
  sprintCount: number;
  /** Share of committed points actually completed, across closed sprints. */
  completionRate: number | null;
  /** Points value -> how often items of that size carried over. */
  carryRateByPoints: Record<string, { items: number; carried: number }>;
  /** Items that carried over at least once, with the points they had. */
  spilled: { key: string; title: string; points: number | null; times: number }[];
}

/** History used to calibrate AI estimates against how this team actually delivers. */
export function getCalibration(projectId: number, projectKey: string): SprintCalibration {
  const v = getVelocity(projectId);
  const outcomes = db()
    .prepare(
      `SELECT o.points, o.outcome FROM sprint_outcomes o JOIN sprints s ON s.id = o.sprint_id WHERE s.project_id = ?`,
    )
    .all(projectId) as Row[];
  const byPts: SprintCalibration["carryRateByPoints"] = {};
  for (const o of outcomes) {
    const k = o.points == null ? "unestimated" : String(o.points);
    byPts[k] ??= { items: 0, carried: 0 };
    byPts[k].items++;
    if (o.outcome === "carried") byPts[k].carried++;
  }
  const spilled = db()
    .prepare(
      `SELECT i.num, i.title, MAX(o.points) AS points, COUNT(*) AS times
       FROM sprint_outcomes o JOIN issues i ON i.id = o.issue_id
       WHERE i.project_id = ? AND o.outcome = 'carried'
       GROUP BY i.id ORDER BY times DESC, i.num DESC LIMIT 25`,
    )
    .all(projectId) as Row[];
  const committed = v.sprints.reduce((a, s) => a + s.committed, 0);
  return {
    velocity: v.average,
    sprintCount: v.sprints.length,
    completionRate: committed > 0 ? Math.round((v.sprints.reduce((a, s) => a + s.completed, 0) / committed) * 100) / 100 : null,
    carryRateByPoints: byPts,
    spilled: spilled.map((r) => ({ key: `${projectKey}-${r.num}`, title: String(r.title), points: r.points == null ? null : Number(r.points), times: Number(r.times) })),
  };
}

/**
 * Fill a sprint from the backlog up to the team's velocity: highest priority first,
 * then backlog order, skipping items too big to fit. Returns the chosen issue ids.
 */
export function suggestScope(sprint: Sprint, issues: Issue[], doneStatusIds: Set<number>, capacity: number): number[] {
  const rank: Record<string, number> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };
  const openSprintIds = new Set(
    (db().prepare("SELECT id FROM sprints WHERE project_id = ? AND state != 'closed'").all(sprint.project_id) as Row[]).map((r) => Number(r.id)),
  );
  let used = issues.filter((i) => i.sprint_id === sprint.id && i.type !== "epic").reduce((a, i) => a + (i.story_points ?? 0), 0);
  const candidates = issues
    .filter((i) => i.type !== "epic" && i.type !== "subtask")
    .filter((i) => !(i.sprint_id != null && openSprintIds.has(i.sprint_id)))
    .filter((i) => !(i.status_id != null && doneStatusIds.has(i.status_id)))
    .filter((i) => i.story_points != null)
    .sort((a, b) => (rank[a.priority] ?? 2) - (rank[b.priority] ?? 2) || a.position - b.position);
  const chosen: number[] = [];
  for (const c of candidates) {
    if (used + (c.story_points ?? 0) > capacity) continue;
    used += c.story_points ?? 0;
    chosen.push(c.id);
  }
  return chosen;
}
