import "server-only";
import { z } from "zod";
import type { AIProvider } from "./provider";
import { priorityRank, type Deadline, type PlanningContext } from "../planning";
import type { Issue, PersonPlan, SprintSuggestion, SuggestedPick } from "../types";

const PlanSchema = z.object({
  summary: z.string().describe("2-4 sentences: the sprint's focus and the main tradeoffs"),
  picks: z
    .array(
      z.object({
        key: z.string().describe("Issue key from the candidate list, e.g. CHK-12"),
        assignee: z.string().nullable().describe("Exact team member name, or null to leave unassigned"),
        reason: z.string().describe("One sentence: why this item, why now, why this person"),
      }),
    )
    .describe("Items to pull into the next sprint, most important first"),
  warnings: z.array(z.string()).describe("Risks: deadlines that will slip, overloaded people, dependency chains, unestimated work"),
  left_out: z
    .array(z.object({ key: z.string(), reason: z.string() }))
    .describe("Notable high-priority candidates deliberately left out, and why (blocked, too big, no capacity)"),
});

const SYSTEM = `You are an experienced scrum master planning a team's next sprint. You fill the sprint in the most logical, efficient order given hard data about the team. Rules, in order of importance:

1. Dependencies: never pick an item whose blocker is unfinished, unless the blocker is also picked (earlier in your list) or is in the current sprint and projected to finish. Picking a blocked chain inside one sprint is allowed but call it out as a risk.
2. Capacity: the total of picked points plus the carry-over coming in plus work already scheduled must stay within the sprint capacity. Going up to 10% over is acceptable only with a stated reason. Don't plan less than ~85% of capacity if suitable work exists.
3. Per-person load: each person's carry-in plus already-scheduled work plus new picks should fit their individual velocity (scaled to the sprint length). People without history get a fair share of what remains. Don't overload one person while another is idle.
4. Deadlines: work due before the sprint ends comes first. Then work counting toward a milestone, epic due date or project target that is at risk (needed pace > capacity) comes first, even ahead of slightly higher priority work that has no date.
5. Priority, then backlog order.
6. Assignment: keep an item's existing assignee when they have room. Otherwise prefer the suggested assignee (based on who did similar work and touched the same code), then whoever has the most spare capacity. Use only names from the team list, or null.
7. Unestimated items (no points) are risky; include them only if critical and say so.

Refer to items only by key. Keep reasons short and specific (cite the deadline, blocker, or person's velocity when relevant).`;

function fmtDeadline(d: Deadline) {
  return `${d.kind} "${d.name}" due ${d.due_date}: ${d.remainingPoints} pts / ${d.remainingCount} items left, ${d.sprintsLeft} sprint(s) left, needs ${d.neededPerSprint} pts/sprint${d.atRisk ? " (AT RISK)" : ""}`;
}

interface Prepared {
  capacity: number;
  candidates: Issue[];
  byId: Map<number, Issue>;
  keyToIssue: Map<string, Issue>;
  personCap: Map<string, number>;
  carryIn: Map<string, number>;
  existing: Map<string, number>;
  urgency: Map<number, number>;
  deadlineOf: Map<number, Deadline>;
  projectedDone: Set<number>;
  team: string[];
}

function prepare(ctx: PlanningContext, issues: Issue[], doneIds: Set<number>, capacityOverride?: number): Prepared {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const capacity = capacityOverride ?? ctx.capacity ?? 0;
  if (!capacity) throw new Error("No velocity yet: enter a capacity for the next sprint");

  const team = ctx.people.map((p) => p.name);
  const lenScale = ctx.next.lengthDays / Math.max(1, ctx.active?.totalDays ?? ctx.next.lengthDays);
  const known = ctx.people.filter((p) => p.velocity != null && p.velocity > 0);
  const unknown = ctx.people.filter((p) => !(p.velocity != null && p.velocity > 0));
  const personCap = new Map<string, number>();
  const raw = new Map<string, number>();
  const avgKnown = known.length ? known.reduce((a, p) => a + p.velocity!, 0) / known.length : 0;
  for (const p of known) raw.set(p.name, p.velocity! * lenScale);
  // No measured output yet (new, or had nothing assigned): give them half an average person's share.
  for (const p of unknown) raw.set(p.name, known.length ? (avgKnown * lenScale) / 2 : capacity / unknown.length);
  const rawTotal = [...raw.values()].reduce((a, b) => a + b, 0) || 1;
  // Scale so individual capacities add up to the team capacity.
  for (const [n, v] of raw) personCap.set(n, Math.round(((v * capacity) / rawTotal) * 10) / 10);
  const carryIn = new Map(ctx.people.map((p) => [p.name, p.likelyCarryPoints]));
  const existing = new Map<string, number>();
  for (const id of ctx.next.existingIds) {
    const i = byId.get(id);
    if (i?.assignee) existing.set(i.assignee, (existing.get(i.assignee) ?? 0) + (i.story_points ?? 0));
  }

  const deadlineOf = new Map<number, Deadline>();
  const urgency = new Map<number, number>();
  for (const d of ctx.deadlines) {
    // The project target covers everything, so it can't reorder work much; nearer dates can.
    const u =
      d.kind === "project" ? (d.atRisk ? 1 : 0) : d.due_date <= ctx.next.end_date ? 4 : d.atRisk ? 3 : d.sprintsLeft <= 2 ? 2 : 1;
    for (const id of d.issueIds) {
      if (u > (urgency.get(id) ?? -1)) urgency.set(id, u);
      const cur = deadlineOf.get(id);
      if (!cur || (cur.kind === "project" && d.kind !== "project") || (d.kind !== "project" && d.due_date < cur.due_date)) deadlineOf.set(id, d);
    }
  }

  const activeIds = new Set(ctx.active ? issues.filter((i) => i.sprint_id === ctx.active!.sprint.id).map((i) => i.id) : []);
  const carry = new Set(ctx.active?.likelyCarryIds ?? []);
  const projectedDone = new Set([...doneIds, ...[...activeIds].filter((id) => !carry.has(id))]);

  // Candidate pool: the top of the ranked backlog, plus anything an at-risk deadline needs.
  const pool = new Map<number, Issue>();
  for (const i of ctx.backlog.slice(0, 40)) pool.set(i.id, i);
  for (const d of ctx.deadlines.filter((x) => x.atRisk)) for (const id of d.issueIds) {
    const i = byId.get(id);
    if (i && ctx.backlog.includes(i)) pool.set(id, i);
  }
  const candidates = [...pool.values()];
  return {
    capacity,
    candidates,
    byId,
    keyToIssue: new Map(candidates.map((i) => [i.key, i])),
    personCap,
    carryIn,
    existing,
    urgency,
    deadlineOf,
    projectedDone,
    team,
  };
}

/** Fill the sprint without an LLM: deadlines at risk, then priority, respecting dependencies and per-person capacity. */
function heuristicPlan(ctx: PlanningContext, p: Prepared) {
  const urgency = (i: Issue) => p.urgency.get(i.id) ?? 0;
  const ranked = [...p.candidates].sort(
    (a, b) => urgency(b) - urgency(a) || priorityRank(a.priority) - priorityRank(b.priority) || ctx.backlog.indexOf(a) - ctx.backlog.indexOf(b),
  );
  const room = new Map(p.team.map((n) => [n, (p.personCap.get(n) ?? 0) - (p.carryIn.get(n) ?? 0) - (p.existing.get(n) ?? 0)]));
  let left = p.capacity - (ctx.active?.projectedCarry ?? 0) - ctx.next.existingPoints;
  const picked = new Set<number>();
  const picks: { key: string; assignee: string | null; reason: string }[] = [];
  const leftOut: { key: string; reason: string }[] = [];

  // Multiple passes so an item blocked by something picked later in the ranking still gets a chance.
  for (let pass = 0; pass < 3; pass++) {
    for (const i of ranked) {
      if (picked.has(i.id) || picks.length >= 30) continue;
      const pts = i.story_points ?? 0;
      const openBlockers = i.blocked_by.filter((b) => !p.projectedDone.has(b) && !picked.has(b));
      if (openBlockers.length) continue;
      if (pts > left + 0.01) continue;
      const cands = [i.assignee, i.ai_assignee, ...(i.ai_assignee_candidates ?? []).map((c) => c.name)].filter(
        (n): n is string => !!n && room.has(n),
      );
      let who = cands.find((n) => room.get(n)! >= pts) ?? null;
      if (!who) who = [...room.entries()].sort((a, b) => b[1] - a[1]).find(([, r]) => r >= pts)?.[0] ?? null;
      if (!who && p.team.length) continue;
      picked.add(i.id);
      left -= pts;
      if (who) room.set(who, room.get(who)! - pts);
      const d = p.deadlineOf.get(i.id);
      const why = [
        d && d.kind !== "project"
          ? `${d.due_date <= ctx.next.end_date ? "Due this sprint: " : d.atRisk ? "At-risk " : ""}${d.kind} "${d.name}" due ${d.due_date}`
          : `${i.priority} priority`,
        i.blocked_by.length ? `unblocked (${i.blocked_by.map((b) => p.byId.get(b)?.key).join(", ")} done or planned first)` : "",
        who ? (who === i.assignee ? `already ${who}'s` : who === i.ai_assignee ? `${who} knows this area` : `${who} has the most room`) : "",
      ].filter(Boolean);
      picks.push({ key: i.key, assignee: who, reason: why.join("; ") + "." });
    }
  }
  for (const i of ranked.slice(0, 15)) {
    if (picked.has(i.id)) continue;
    const openBlockers = i.blocked_by.filter((b) => !p.projectedDone.has(b) && !picked.has(b));
    leftOut.push({
      key: i.key,
      reason: openBlockers.length
        ? `Blocked by ${openBlockers.map((b) => p.byId.get(b)?.key).join(", ")}`
        : (i.story_points ?? 0) > left
          ? `Doesn't fit the remaining ${Math.max(0, Math.round(left))} pts`
          : "Nobody has room for it",
    });
  }
  const top = ranked.filter((i) => picked.has(i.id));
  const atRisk = ctx.deadlines.filter((d) => d.atRisk);
  return {
    summary:
      `Planned ${picks.length} new items (${Math.round(p.capacity - left - (ctx.active?.projectedCarry ?? 0) - ctx.next.existingPoints)} pts) into ${p.capacity} pts of capacity` +
      (ctx.active?.projectedCarry ? `, after ${ctx.active.projectedCarry} pts expected to carry over from ${ctx.active.sprint.name}` : "") +
      (ctx.next.existingPoints ? ` and ${ctx.next.existingPoints} pts already scheduled` : "") +
      `. Ordered by deadline risk, then priority${top.some((i) => i.blocked_by.length) ? ", with blockers scheduled ahead of the work they unblock" : ""}.`,
    picks,
    warnings: atRisk.map((d) => `${d.name} is at risk: needs ${d.neededPerSprint} pts/sprint against ~${p.capacity} capacity.`),
    left_out: leftOut,
  };
}

function prompt(ctx: PlanningContext, p: Prepared) {
  const name = (id: number) => p.byId.get(id)?.key ?? `#${id}`;
  const lines: string[] = [];
  lines.push(`## Next sprint\n${ctx.next.name}: ${ctx.next.start_date} to ${ctx.next.end_date} (${ctx.next.lengthDays} days). Capacity: ${p.capacity} pts (${ctx.capacityBasis}).`);
  if (ctx.next.existingIds.length)
    lines.push(
      `Already scheduled in this sprint (counted against capacity, do not pick): ${ctx.next.existingIds.map((id) => { const i = p.byId.get(id)!; return `${i.key} (${i.story_points ?? "?"} pts, ${i.assignee ?? "unassigned"})`; }).join(", ")}`,
    );
  if (ctx.completionRate != null) lines.push(`Historically the team completes ${Math.round(ctx.completionRate * 100)}% of committed points.`);
  if (ctx.active) {
    const a = ctx.active;
    lines.push(
      `\n## Current sprint (${a.sprint.name})\nDay ${a.elapsedDays} of ${a.totalDays}. ${a.donePoints}/${a.totalPoints} pts done, ${a.inProgressPoints} in progress. Projected to finish ${a.projectedDone} pts (${a.basis}); ${a.onTrack ? "on track to complete everything" : `${a.projectedCarry} pts likely carry over into the next sprint`}.`,
    );
    if (a.likelyCarryIds.length)
      lines.push(
        `Likely carry-over (already counted against next sprint, do not pick): ${a.likelyCarryIds.map((id) => { const i = p.byId.get(id)!; return `${i.key} (${i.story_points ?? "?"} pts, ${i.assignee ?? "unassigned"})`; }).join(", ")}`,
      );
  }
  lines.push(`\n## Team (velocity = avg completed pts per sprint over the last 3; capacity scaled to next sprint)`);
  for (const person of ctx.people)
    lines.push(
      `- ${person.name}: velocity ${person.velocity ?? "unknown"}, next-sprint capacity ~${p.personCap.get(person.name) ?? 0}, carry-in ${person.likelyCarryPoints} pts, already scheduled ${p.existing.get(person.name) ?? 0} pts, open in current sprint ${person.openPoints} pts, already assigned in backlog ${person.backlogPoints} pts (${person.backlogCount} items)`,
    );
  if (!ctx.people.length) lines.push("- No team members known: leave assignee null.");
  if (ctx.deadlines.length) {
    lines.push(`\n## Deadlines`);
    for (const d of ctx.deadlines) lines.push(`- ${fmtDeadline(d)}`);
  }
  lines.push(`\n## Candidates (ranked by priority, then due date, then backlog order)`);
  for (const i of p.candidates) {
    const epic = i.parent_id ? p.byId.get(i.parent_id) : null;
    const d = p.deadlineOf.get(i.id);
    const blockers = i.blocked_by.map((b) => `${name(b)}${p.projectedDone.has(b) ? " (done/finishing)" : " (OPEN)"}`);
    lines.push(
      `- ${i.key} [${i.type}, ${i.priority}, ${i.story_points ?? "unestimated"} pts] ${i.title}` +
        (epic ? ` | epic ${epic.key} ${epic.title}` : "") +
        (d ? ` | counts toward ${d.kind} "${d.name}" due ${d.due_date}` : "") +
        (blockers.length ? ` | blocked by ${blockers.join(", ")}` : "") +
        (i.blocks.length ? ` | blocks ${i.blocks.map(name).join(", ")}` : "") +
        (i.assignee ? ` | assigned ${i.assignee}` : i.ai_assignee ? ` | suggested ${i.ai_assignee}` : "") +
        (i.carryovers ? ` | carried over ${i.carryovers}x before` : ""),
    );
  }
  return lines.join("\n");
}

export async function suggestNextSprint(
  provider: AIProvider | null,
  ctx: PlanningContext,
  issues: Issue[],
  doneIds: Set<number>,
  capacityOverride?: number,
): Promise<SprintSuggestion> {
  const p = prepare(ctx, issues, doneIds, capacityOverride);
  let raw: z.infer<typeof PlanSchema>;
  let used: SprintSuggestion["provider"] = "heuristic";
  const warnings: string[] = [];
  if (provider && p.candidates.length) {
    try {
      raw = await provider.generateJSON({ name: "sprint_plan", schema: PlanSchema, system: SYSTEM, prompt: prompt(ctx, p), maxTokens: 16000 });
      used = provider.name === "openai" ? "openai" : "claude";
    } catch (e) {
      warnings.push(`AI planning failed (${(e as Error).message}); used the built-in planner instead.`);
      raw = heuristicPlan(ctx, p);
    }
  } else {
    raw = heuristicPlan(ctx, p);
  }

  // ---- Validate the plan against the data, whoever produced it ----
  const seen = new Set<number>();
  const picks: SuggestedPick[] = [];
  const planned = new Map(p.team.map((n) => [n, 0]));
  for (const r of raw.picks) {
    const i = p.keyToIssue.get(r.key.trim().toUpperCase());
    if (!i || seen.has(i.id)) continue;
    seen.add(i.id);
    const assignee = r.assignee && p.team.includes(r.assignee) ? r.assignee : (i.assignee ?? null);
    if (assignee) planned.set(assignee, (planned.get(assignee) ?? 0) + (i.story_points ?? 0));
    const d = p.deadlineOf.get(i.id);
    picks.push({ id: i.id, key: i.key, title: i.title, points: i.story_points, priority: i.priority, assignee, reason: r.reason, deadline: d ? `${d.name} · ${d.due_date}` : null });
  }
  for (const pick of picks) {
    const i = p.byId.get(pick.id)!;
    const open = i.blocked_by.filter((b) => !p.projectedDone.has(b) && !seen.has(b));
    if (open.length) warnings.push(`${i.key} is still blocked by ${open.map((b) => p.byId.get(b)?.key).join(", ")}, which isn't done or planned.`);
  }
  const carryIn = ctx.active?.projectedCarry ?? 0;
  const total = picks.reduce((a, x) => a + (x.points ?? 0), 0) + carryIn + ctx.next.existingPoints;
  if (total > p.capacity * 1.1)
    warnings.push(`Planned ${total} pts (including ${carryIn} carry-over and ${ctx.next.existingPoints} already scheduled) is over the ${p.capacity}-pt capacity.`);
  const people: PersonPlan[] = p.team.map((n) => ({
    name: n,
    capacity: p.personCap.get(n) ?? null,
    carryIn: p.carryIn.get(n) ?? 0,
    existing: p.existing.get(n) ?? 0,
    planned: planned.get(n) ?? 0,
  }));
  for (const person of people)
    if (person.capacity != null && person.carryIn + person.existing + person.planned > person.capacity * 1.2 + 1)
      warnings.push(`${person.name} is planned for ${person.carryIn + person.existing + person.planned} pts against ~${person.capacity} capacity.`);

  return {
    provider: used,
    target: { id: ctx.next.id, name: ctx.next.name, start_date: ctx.next.start_date, end_date: ctx.next.end_date },
    capacity: p.capacity,
    carryInPoints: carryIn,
    carryInIds: ctx.active?.likelyCarryIds ?? [],
    existingPoints: ctx.next.existingPoints,
    picks,
    people,
    summary: raw.summary,
    warnings: [...new Set([...raw.warnings, ...warnings])],
    leftOut: raw.left_out.filter((x) => p.keyToIssue.has(x.key.trim().toUpperCase())),
  };
}
