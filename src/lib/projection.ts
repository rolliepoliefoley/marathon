import "server-only";
import { db } from "./db";
import { addDays, buildPlanningContext, days, priorityRank, today, type PlanningContext } from "./planning";
import { listMilestones } from "./relations";
import { getVelocity, listSprints } from "./sprints";
import { listIssues, listStatuses } from "./store";
import type { Issue, Project } from "./types";

type Row = Record<string, unknown>;

export type SlotKind = "active" | "planned" | "projected";

export interface ProjSprint {
  index: number;
  id: number | null;
  name: string;
  kind: SlotKind;
  start_date: string;
  end_date: string;
  capacity: number;
  points: number;
  itemIds: number[];
}

export type TargetStatus = "done" | "on_track" | "at_risk" | "late" | "no_date" | "unschedulable";

export interface ProjTarget {
  kind: "project" | "milestone" | "epic";
  id: number | null;
  name: string;
  due_date: string | null;
  remainingPoints: number;
  remainingCount: number;
  unestimatedCount: number;
  /** Start of the first sprint holding this target's remaining work (expected scenario). */
  start: string | null;
  finish: { expected: string | null; optimistic: string | null; pessimistic: string | null };
  finishSprint: string | null;
  status: TargetStatus;
  /** Days between projected finish and due date (positive = early). */
  slackDays: number | null;
}

export interface AISequence {
  ordering: string[];
  rationale: string;
  risks: string[];
  created_at: string;
  provider: string;
}

export interface Projection {
  mode: "builtin" | "ai";
  velocity: { expected: number; optimistic: number; pessimistic: number; basis: string } | null;
  remainingPoints: number;
  assumedPointsForUnestimated: number;
  sprints: ProjSprint[];
  targets: ProjTarget[];
  /** Issues that couldn't be placed (blocked by work that never gets scheduled). */
  unscheduledIds: number[];
  ai: (AISequence & { newSince: number }) | null;
  generatedAt: string;
}

const MAX_SPRINTS = 52;

interface Sim {
  sprints: ProjSprint[];
  finishOf: Map<number, number>; // issue id -> sprint index
  unscheduled: number[];
}

/**
 * Pack work into sprints at a given per-sprint capacity:
 * active sprint (forecast carry-over moves on), then planned sprints (overflow spills), then projected sprints.
 * An item can only land in a sprint at or after the sprints of all of its open blockers.
 */
function simulate(
  ctx: PlanningContext,
  issues: Issue[],
  doneIds: Set<number>,
  order: Issue[],
  velocity: number,
  lengthDays: number,
  pts: (i: Issue) => number,
): Sim {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const finishOf = new Map<number, number>();
  const sprints: ProjSprint[] = [];
  const capFor = (start: string, end: string) => Math.max(1, Math.round(velocity * ((days(start, end) + 1) / lengthDays) * 10) / 10);
  const blockersReady = (i: Issue, k: number) =>
    i.blocked_by.every((b) => doneIds.has(b) || !byId.has(b) || byId.get(b)!.type === "epic" || (finishOf.has(b) && finishOf.get(b)! <= k));

  let queue: Issue[] = [];
  const pack = (slot: ProjSprint, candidates: Issue[]): Issue[] => {
    const left: Issue[] = [];
    for (const i of candidates) {
      const p = pts(i);
      const fits = slot.points + p <= slot.capacity + 0.01 || slot.itemIds.length === 0; // an oversized item takes a sprint on its own
      if (fits && blockersReady(i, slot.index)) {
        slot.itemIds.push(i.id);
        slot.points += p;
        finishOf.set(i.id, slot.index);
      } else left.push(i);
    }
    return left;
  };

  // Active sprint: items forecast to finish stay; likely carry-over moves to the front of the queue.
  const all = issues.filter((i) => i.type !== "epic" && i.type !== "subtask");
  if (ctx.active) {
    const a = ctx.active;
    const carry = new Set(a.likelyCarryIds);
    const slot: ProjSprint = {
      index: 0,
      id: a.sprint.id,
      name: a.sprint.name,
      kind: "active",
      start_date: a.sprint.start_date ?? today(),
      end_date: a.sprint.end_date ?? addDays(today(), lengthDays - 1),
      capacity: a.totalPoints,
      points: 0,
      itemIds: [],
    };
    for (const i of all.filter((x) => x.sprint_id === a.sprint.id && !doneIds.has(x.id))) {
      if (carry.has(i.id)) queue.push(i);
      else {
        slot.itemIds.push(i.id);
        slot.points += pts(i);
        finishOf.set(i.id, 0);
      }
    }
    sprints.push(slot);
  }

  // Planned sprints, in date order. The team's plan is respected, but anything over capacity spills forward.
  const plannedSprints = plannedFor(ctx, issues);
  for (const ps of plannedSprints) {
    const slot: ProjSprint = {
      index: sprints.length,
      id: ps.id,
      name: ps.name,
      kind: "planned",
      start_date: ps.start_date,
      end_date: ps.end_date,
      capacity: capFor(ps.start_date, ps.end_date),
      points: 0,
      itemIds: [],
    };
    const mine = all
      .filter((i) => i.sprint_id === ps.id && !doneIds.has(i.id))
      .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.position - b.position);
    queue = pack(slot, [...queue, ...mine]);
    sprints.push(slot);
  }

  // Projected sprints: carry/overflow first, then the backlog in the given order.
  queue = [...queue, ...order];
  let cursor = sprints.length ? addDays(sprints[sprints.length - 1].end_date, 1) : today();
  let guard = 0;
  while (queue.length && sprints.length < MAX_SPRINTS) {
    const end = addDays(cursor, lengthDays - 1);
    const slot: ProjSprint = {
      index: sprints.length,
      id: null,
      name: `Sprint +${sprints.filter((s) => s.kind === "projected").length + 1}`,
      kind: "projected",
      start_date: cursor,
      end_date: end,
      capacity: capFor(cursor, end),
      points: 0,
      itemIds: [],
    };
    const before = queue.length;
    queue = pack(slot, queue);
    sprints.push(slot);
    cursor = addDays(end, 1);
    // Nothing placeable (everything left waits on unscheduled work): stop.
    guard = queue.length === before ? guard + 1 : 0;
    if (guard >= 2) {
      sprints.pop();
      break;
    }
  }
  return { sprints, finishOf, unscheduled: queue.map((i) => i.id) };
}

function plannedFor(ctx: PlanningContext, issues: Issue[]) {
  const projectId = issues[0]?.project_id;
  if (projectId == null) return [];
  return listSprints(projectId)
    .filter((s) => s.state === "planned")
    .sort((a, b) => (a.start_date ?? "").localeCompare(b.start_date ?? "") || a.id - b.id)
    .map((s) => {
      const start = s.start_date ?? (ctx.active?.sprint.end_date ? addDays(ctx.active.sprint.end_date, 1) : today());
      return { id: s.id, name: s.name, start_date: start, end_date: s.end_date ?? addDays(start, 13) };
    });
}

/** Optimistic/expected/pessimistic points per sprint from recent closed sprints (or the planning capacity). */
function velocityRange(project: Project, ctx: PlanningContext, override?: number) {
  if (override && override > 0)
    return { expected: override, optimistic: Math.round(override * 1.2 * 10) / 10, pessimistic: Math.round(override * 0.8 * 10) / 10, basis: "your capacity override (±20%)" };
  const v = getVelocity(project.id).sprints.slice(-3).map((s) => s.completed);
  if (v.length >= 2) {
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    return {
      expected: Math.round(avg * 10) / 10,
      optimistic: Math.max(...v),
      pessimistic: Math.max(1, Math.min(...v)),
      basis: `average of the last ${v.length} sprints; range is your slowest to fastest sprint`,
    };
  }
  const base = v[0] ?? ctx.capacity;
  if (!base) return null;
  return {
    expected: base,
    optimistic: Math.round(base * 1.2 * 10) / 10,
    pessimistic: Math.round(base * 0.8 * 10) / 10,
    basis: v.length ? "the one closed sprint so far (±20% until there's more history)" : "the current sprint's projected output (±20%)",
  };
}

const AI_KEY = (projectId: number) => `projection_ai:${projectId}`;

export function getSavedSequence(projectId: number): AISequence | null {
  const r = db().prepare("SELECT value FROM settings WHERE key = ?").get(AI_KEY(projectId)) as Row | undefined;
  if (!r) return null;
  try {
    return JSON.parse(String(r.value)) as AISequence;
  } catch {
    return null;
  }
}

export function saveSequence(projectId: number, seq: AISequence) {
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(AI_KEY(projectId), JSON.stringify(seq));
}

export function projectionInputs(project: Project) {
  const statuses = listStatuses(project.id);
  const doneStatus = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const issues = listIssues(project);
  const doneIds = new Set(issues.filter((i) => i.status_id != null && doneStatus.has(i.status_id)).map((i) => i.id));
  const ctx = buildPlanningContext(project);
  return { issues, doneIds, ctx };
}

export function buildProjection(project: Project, opts: { mode?: "builtin" | "ai"; capacity?: number } = {}): Projection {
  const { issues, doneIds, ctx } = projectionInputs(project);
  const byId = new Map(issues.map((i) => [i.id, i]));
  const len = project.board_config.sprintLengthDays;
  const work = issues.filter((i) => i.type !== "epic" && i.type !== "subtask");
  const open = work.filter((i) => !doneIds.has(i.id));

  // Unestimated work is assumed to be the median estimate, and flagged.
  const est = work.map((i) => i.story_points).filter((p): p is number => p != null && p > 0).sort((a, b) => a - b);
  const assumed = est.length ? est[Math.floor(est.length / 2)] : 3;
  const pts = (i: Issue) => (i.story_points == null ? assumed : i.story_points);

  // Backlog order: the built-in ranking, or the saved AI sequence with any newer items appended.
  const saved = getSavedSequence(project.id);
  const mode = opts.mode === "ai" && saved ? "ai" : "builtin";
  let order = ctx.backlog;
  let newSince = 0;
  if (saved) {
    const keyed = new Map(ctx.backlog.map((i) => [i.key, i]));
    const seq = saved.ordering.map((k) => keyed.get(k)).filter((i): i is Issue => !!i);
    const inSeq = new Set(seq.map((i) => i.id));
    const rest = ctx.backlog.filter((i) => !inSeq.has(i.id));
    newSince = rest.length;
    if (mode === "ai") order = [...seq, ...rest];
  }

  const vel = velocityRange(project, ctx, opts.capacity);
  const base = {
    mode,
    remainingPoints: open.reduce((a, i) => a + pts(i), 0),
    assumedPointsForUnestimated: assumed,
    ai: saved ? { ...saved, newSince } : null,
    generatedAt: new Date().toISOString(),
  } as const;
  if (!vel) return { ...base, velocity: null, sprints: [], targets: [], unscheduledIds: [] };

  const sims = {
    expected: simulate(ctx, issues, doneIds, order, vel.expected, len, pts),
    optimistic: simulate(ctx, issues, doneIds, order, vel.optimistic, len, pts),
    pessimistic: simulate(ctx, issues, doneIds, order, vel.pessimistic, len, pts),
  };
  const finishDate = (sim: Sim, ids: number[]): string | null => {
    let last = -1;
    for (const id of ids) {
      const k = sim.finishOf.get(id);
      if (k == null) return null; // never scheduled
      last = Math.max(last, k);
    }
    return last < 0 ? null : sim.sprints[last].end_date;
  };

  const targets: ProjTarget[] = [];
  const addTarget = (kind: ProjTarget["kind"], id: number | null, name: string, due: string | null, members: Issue[]) => {
    const remaining = members.filter((i) => !doneIds.has(i.id));
    const ids = remaining.map((i) => i.id);
    const exp = sims.expected;
    const firstK = Math.min(...ids.map((x) => exp.finishOf.get(x) ?? Infinity));
    const lastK = Math.max(-1, ...ids.map((x) => exp.finishOf.get(x) ?? -1));
    const finish = {
      expected: finishDate(sims.expected, ids),
      optimistic: finishDate(sims.optimistic, ids),
      pessimistic: finishDate(sims.pessimistic, ids),
    };
    let status: TargetStatus;
    if (!remaining.length) status = "done";
    else if (!finish.expected) status = "unschedulable";
    else if (!due) status = "no_date";
    else if (finish.expected > due) status = "late";
    else if (!finish.pessimistic || finish.pessimistic > due) status = "at_risk";
    else status = "on_track";
    targets.push({
      kind,
      id,
      name,
      due_date: due,
      remainingPoints: remaining.reduce((a, i) => a + pts(i), 0),
      remainingCount: remaining.length,
      unestimatedCount: remaining.filter((i) => i.story_points == null).length,
      start: Number.isFinite(firstK) ? exp.sprints[firstK].start_date : null,
      finish,
      finishSprint: lastK >= 0 && finish.expected ? exp.sprints[lastK].name : null,
      status,
      slackDays: due && finish.expected ? days(finish.expected, due) : null,
    });
  };

  addTarget("project", null, project.name, project.board_config.targetDate, work);
  const milestones = listMilestones(project.id);
  for (const m of milestones) {
    const epicIds = new Set(issues.filter((i) => i.type === "epic" && i.milestone_id === m.id).map((i) => i.id));
    addTarget("milestone", m.id, m.name, m.due_date, work.filter((i) => i.milestone_id === m.id || (i.parent_id != null && epicIds.has(i.parent_id))));
  }
  for (const e of issues.filter((i) => i.type === "epic")) {
    const kids = work.filter((i) => i.parent_id === e.id);
    if (!kids.length) continue;
    const ms = e.milestone_id != null ? milestones.find((m) => m.id === e.milestone_id) : null;
    // An epic without its own due date inherits its milestone's.
    addTarget("epic", e.id, `${e.key} ${e.title}`, e.due_date ?? ms?.due_date ?? null, kids);
  }
  const noEpic = work.filter((i) => !i.parent_id || byId.get(i.parent_id)?.type !== "epic");
  if (noEpic.some((i) => !doneIds.has(i.id))) addTarget("epic", 0, "No epic", null, noEpic);

  return {
    ...base,
    velocity: vel,
    sprints: sims.expected.sprints,
    targets,
    unscheduledIds: sims.expected.unscheduled,
  };
}
