import "server-only";
import { db } from "./db";
import { listMilestones } from "./relations";
import { getVelocity, listSprints } from "./sprints";
import { listIssues, listStatuses } from "./store";
import { PRIORITIES, type Issue, type Project, type Sprint } from "./types";

type Row = Record<string, unknown>;
const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
export const addDays = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const priorityRank = (p: string) => {
  const i = (PRIORITIES as readonly string[]).indexOf(p);
  return i < 0 ? 2 : i;
};

export interface SprintForecast {
  sprint: Sprint;
  totalPoints: number;
  donePoints: number;
  inProgressPoints: number;
  elapsedDays: number;
  totalDays: number;
  projectedDone: number;
  projectedCarry: number;
  onTrack: boolean;
  /** Unfinished issues expected to roll into the next sprint. */
  likelyCarryIds: number[];
  basis: string;
}

export interface PersonStats {
  name: string;
  /** Average completed points per closed sprint (last 3), null with no history. */
  velocity: number | null;
  openPoints: number;
  openCount: number;
  likelyCarryPoints: number;
  backlogPoints: number;
  backlogCount: number;
}

export interface Deadline {
  kind: "milestone" | "epic" | "project";
  id: number | null;
  name: string;
  due_date: string;
  remainingPoints: number;
  remainingCount: number;
  /** Full sprints between the next sprint's start and the due date (at least 1 if not past due). */
  sprintsLeft: number;
  /** Points per sprint needed to finish in time. */
  neededPerSprint: number;
  atRisk: boolean;
  issueIds: number[];
}

export interface NextSprintWindow {
  id: number | null;
  name: string;
  start_date: string;
  end_date: string;
  lengthDays: number;
  /** Issues already scheduled into this planned sprint. */
  existingIds: number[];
  existingPoints: number;
}

export interface PlanningContext {
  active: SprintForecast | null;
  next: NextSprintWindow;
  teamVelocity: number | null;
  completionRate: number | null;
  /** Points the team can likely take on next sprint, before subtracting carry-over. */
  capacity: number | null;
  capacityBasis: string;
  people: PersonStats[];
  /** Open, unscheduled work ranked by priority then backlog order. */
  backlog: Issue[];
  deadlines: Deadline[];
}

/** Per-person completed points per sprint, over the team's last 3 closed sprints. */
function individualVelocity(projectId: number): Map<string, number> {
  const recent = (
    db().prepare("SELECT id FROM sprints WHERE project_id = ? AND state = 'closed' ORDER BY completed_at DESC, id DESC LIMIT 3").all(projectId) as Row[]
  ).map((r) => Number(r.id));
  const out = new Map<string, number>();
  if (!recent.length) return out;
  const rows = db()
    .prepare(
      `SELECT i.assignee, SUM(COALESCE(o.points, 0)) AS pts FROM sprint_outcomes o JOIN issues i ON i.id = o.issue_id
       WHERE o.outcome = 'completed' AND i.assignee IS NOT NULL AND o.sprint_id IN (${recent.map(() => "?").join(",")})
       GROUP BY i.assignee`,
    )
    .all(...recent) as Row[];
  for (const r of rows) out.set(String(r.assignee), Math.round((Number(r.pts) / recent.length) * 10) / 10);
  return out;
}

export function buildPlanningContext(project: Project): PlanningContext {
  const statuses = listStatuses(project.id);
  const cat = new Map(statuses.map((s) => [s.id, s.category]));
  const issues = listIssues(project);
  const byId = new Map(issues.map((i) => [i.id, i]));
  const isDone = (i: Issue) => i.status_id != null && cat.get(i.status_id) === "done";
  const work = issues.filter((i) => i.type !== "epic");
  const sprints = listSprints(project.id);
  const vel = getVelocity(project.id);
  const len = project.board_config.sprintLengthDays;

  // ---- Current sprint forecast ----
  const activeSprint = sprints.find((s) => s.state === "active") ?? null;
  let active: SprintForecast | null = null;
  if (activeSprint) {
    const items = work.filter((i) => i.sprint_id === activeSprint.id);
    const pts = (xs: Issue[]) => xs.reduce((a, i) => a + (i.story_points ?? 0), 0);
    const done = items.filter(isDone);
    const open = items.filter((i) => !isDone(i));
    const inProg = open.filter((i) => i.status_id != null && cat.get(i.status_id) === "in_progress");
    const total = pts(items);
    const donePts = pts(done);
    const totalDays = activeSprint.start_date && activeSprint.end_date ? days(activeSprint.start_date, activeSprint.end_date) + 1 : len;
    const elapsed = activeSprint.start_date ? Math.min(totalDays, Math.max(0, days(activeSprint.start_date, today()))) : 0;
    const frac = elapsed / totalDays;

    const estimates: number[] = [];
    const basis: string[] = [];
    if (frac >= 0.2) {
      estimates.push(donePts / frac);
      basis.push(`current pace (${donePts} pts in ${elapsed} of ${totalDays} days)`);
    }
    if (vel.average != null) {
      estimates.push(vel.average * (totalDays / len));
      basis.push(`team velocity ${vel.average}`);
    }
    let projected = estimates.length ? estimates.reduce((a, b) => a + b, 0) / estimates.length : total;
    if (!estimates.length) basis.push("no velocity or pace yet, assuming the commitment holds");
    // Work already in progress late in the sprint usually lands.
    if (frac >= 0.5) projected = Math.max(projected, donePts + pts(inProg) * 0.8);
    projected = Math.round(Math.min(total, Math.max(donePts, projected)));

    // Which open items will finish: in-progress first, then by priority and backlog order.
    const ordered = [...open].sort(
      (a, b) =>
        Number(!inProg.includes(a)) - Number(!inProg.includes(b)) || priorityRank(a.priority) - priorityRank(b.priority) || a.position - b.position,
    );
    let budget = projected - donePts;
    const carry: number[] = [];
    for (const i of ordered) {
      const p = i.story_points ?? 0;
      if (budget >= p) budget -= p;
      else carry.push(i.id);
    }
    const carryPts = pts(carry.map((id) => byId.get(id)!));
    active = {
      sprint: activeSprint,
      totalPoints: total,
      donePoints: donePts,
      inProgressPoints: pts(inProg),
      elapsedDays: elapsed,
      totalDays,
      projectedDone: total - carryPts,
      projectedCarry: carryPts,
      onTrack: carryPts === 0,
      likelyCarryIds: carry,
      basis: basis.join(" and "),
    };
  }

  // ---- Next sprint window ----
  const planned = sprints.find((s) => s.state === "planned");
  const nextStart = planned?.start_date ?? (activeSprint?.end_date ? addDays(activeSprint.end_date, 1) : today());
  const nextEnd = planned?.end_date ?? addDays(nextStart, len - 1);
  const nextLen = days(nextStart, nextEnd) + 1;
  const existing = planned ? work.filter((i) => i.sprint_id === planned.id && !isDone(i)) : [];
  const next: NextSprintWindow = {
    existingIds: existing.map((i) => i.id),
    existingPoints: existing.reduce((a, i) => a + (i.story_points ?? 0), 0),
    id: planned?.id ?? null,
    name: planned?.name ?? `${project.key} Sprint ${sprints.length + 1}`,
    start_date: nextStart,
    end_date: nextEnd,
    lengthDays: nextLen,
  };

  // ---- People ----
  const indiv = individualVelocity(project.id);
  const names = new Set<string>(project.board_config.team.map((m) => m.name));
  for (const i of work) if (i.assignee) names.add(i.assignee);
  for (const n of indiv.keys()) names.add(n);
  const openSprintIds = new Set(sprints.filter((s) => s.state !== "closed").map((s) => s.id));
  const unscheduled = work.filter((i) => !isDone(i) && !(i.sprint_id != null && openSprintIds.has(i.sprint_id)));
  const carrySet = new Set(active?.likelyCarryIds ?? []);
  const people: PersonStats[] = [...names].sort().map((name) => {
    const open = active ? work.filter((i) => i.sprint_id === active.sprint.id && !isDone(i) && i.assignee === name) : [];
    const back = unscheduled.filter((i) => i.assignee === name);
    return {
      name,
      velocity: indiv.get(name) ?? (indiv.size ? 0 : null),
      openPoints: open.reduce((a, i) => a + (i.story_points ?? 0), 0),
      openCount: open.length,
      likelyCarryPoints: open.filter((i) => carrySet.has(i.id)).reduce((a, i) => a + (i.story_points ?? 0), 0),
      backlogPoints: back.reduce((a, i) => a + (i.story_points ?? 0), 0),
      backlogCount: back.length,
    };
  });

  // ---- Capacity ----
  let capacity: number | null = null;
  let capacityBasis = "";
  if (vel.average != null) {
    capacity = Math.round(vel.average * (nextLen / len) * 10) / 10;
    capacityBasis = `team velocity ${vel.average} pts per ${len}-day sprint` + (nextLen !== len ? `, scaled to ${nextLen} days` : "");
  } else if (active && active.totalPoints > 0) {
    capacity = Math.round(active.projectedDone || active.totalPoints);
    capacityBasis = "no closed sprints yet, using the current sprint's projected output";
  } else {
    capacityBasis = "no velocity yet: complete a sprint, or enter a capacity";
  }

  // ---- Backlog ranking ----
  const milestoneById = new Map(listMilestones(project.id).map((m) => [m.id, m]));
  const dueOf = (i: Issue): string | null => {
    const parent = i.parent_id ? byId.get(i.parent_id) : null;
    const dates = [
      i.due_date,
      i.milestone_id != null ? milestoneById.get(i.milestone_id)?.due_date : null,
      parent?.due_date,
      parent?.milestone_id != null ? milestoneById.get(parent.milestone_id)?.due_date : null,
    ].filter((d): d is string => !!d);
    return dates.sort()[0] ?? null;
  };
  const backlog = unscheduled
    .filter((i) => i.type !== "subtask")
    .sort((a, b) => {
      const pa = priorityRank(a.priority);
      const pb = priorityRank(b.priority);
      if (pa !== pb) return pa - pb;
      const da = dueOf(a) ?? "9999";
      const dbb = dueOf(b) ?? "9999";
      return da.localeCompare(dbb) || a.position - b.position;
    });

  // ---- Deadlines ----
  const deadlines: Deadline[] = [];
  const perSprint = capacity;
  const makeDeadline = (kind: Deadline["kind"], id: number | null, name: string, due: string, members: Issue[]) => {
    const remaining = members.filter((i) => !isDone(i));
    const remainingPoints = remaining.reduce((a, i) => a + (i.story_points ?? 0), 0);
    if (!remaining.length) return;
    const sprintsLeft = Math.max(1, Math.ceil((days(nextStart, due) + 1) / len));
    const pastDue = due < today();
    const needed = Math.round((remainingPoints / sprintsLeft) * 10) / 10;
    deadlines.push({
      kind,
      id,
      name,
      due_date: due,
      remainingPoints,
      remainingCount: remaining.length,
      sprintsLeft: pastDue ? 0 : sprintsLeft,
      neededPerSprint: needed,
      atRisk: pastDue || (perSprint != null && needed > perSprint * 0.8),
      issueIds: remaining.map((i) => i.id),
    });
  };
  for (const m of milestoneById.values()) {
    if (!m.due_date) continue;
    const epicIds = new Set(issues.filter((i) => i.type === "epic" && i.milestone_id === m.id).map((i) => i.id));
    makeDeadline("milestone", m.id, m.name, m.due_date, work.filter((i) => i.milestone_id === m.id || (i.parent_id != null && epicIds.has(i.parent_id))));
  }
  for (const e of issues.filter((i) => i.type === "epic" && i.due_date)) {
    makeDeadline("epic", e.id, `${e.key} ${e.title}`, e.due_date!, work.filter((i) => i.parent_id === e.id));
  }
  if (project.board_config.targetDate) makeDeadline("project", null, `${project.name} (project target)`, project.board_config.targetDate, work);
  deadlines.sort((a, b) => a.due_date.localeCompare(b.due_date));

  return {
    active,
    next,
    teamVelocity: vel.average,
    completionRate: (() => {
      const c = vel.sprints.reduce((a, s) => a + s.committed, 0);
      return c ? Math.round((vel.sprints.reduce((a, s) => a + s.completed, 0) / c) * 100) / 100 : null;
    })(),
    capacity,
    capacityBasis,
    people,
    backlog,
    deadlines,
  };
}

export { DAY, days, today };
