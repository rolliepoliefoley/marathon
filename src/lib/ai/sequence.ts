import "server-only";
import { z } from "zod";
import type { AIProvider } from "./provider";
import { getSavedSequence, projectionInputs, saveSequence, type AISequence } from "../projection";
import type { Issue, Project } from "../types";

const MAX_ITEMS = 150;

const SequenceSchema = z.object({
  ordering: z.array(z.string()).describe("Every candidate key exactly once, in the order the team should work them"),
  rationale: z.string().describe("3-5 sentences on the sequencing strategy and its tradeoffs"),
  risks: z.array(z.string()).describe("Dates likely to slip, bottlenecks, long dependency chains, unestimated work"),
});

const SYSTEM = `You are a delivery lead sequencing a team's remaining backlog across future sprints so that the epics, milestones and project finish as close to their due dates as possible.

Your ordering is fed to a scheduler that packs items into sprints at the team's velocity, in your order, and never places an item before its open blockers. So:
- Put blockers before the work they unblock, and start long dependency chains early.
- Work toward the earliest dates first, especially milestones: an item counts toward every dated target listed on it. Items with dates already past still come first (they are late, not cancelled). Within an epic, keep work together so epics actually finish rather than all advancing a little.
- Respect priority when dates don't force otherwise.
- Interleave across people when the same person is the suggested owner for a long run, so nobody becomes a bottleneck.
Include every candidate key exactly once. Refer to items only by key.`;

export async function sequenceWithAI(provider: AIProvider, project: Project, capacity?: number): Promise<AISequence> {
  const { issues, doneIds, ctx } = projectionInputs(project);
  const byId = new Map(issues.map((i) => [i.id, i]));
  const candidates = ctx.backlog.slice(0, MAX_ITEMS);
  if (!candidates.length) throw new Error("Nothing in the backlog to sequence");
  const name = (id: number) => byId.get(id)?.key ?? `#${id}`;
  const scheduled = new Set(issues.filter((i) => i.sprint_id != null && !doneIds.has(i.id)).map((i) => i.id));
  const len = project.board_config.sprintLengthDays;
  const vel = capacity ?? ctx.capacity;

  const lines: string[] = [];
  lines.push(`Sprint length ${len} days. Velocity ~${vel ?? "unknown"} pts/sprint (${capacity ? "capacity override" : ctx.capacityBasis}). Today ${new Date().toISOString().slice(0, 10)}.`);
  if (ctx.active)
    lines.push(`Current sprint ${ctx.active.sprint.name} ends ${ctx.active.sprint.end_date}; ${ctx.active.projectedCarry} pts likely carry over.`);
  const planned = issues.filter((i) => scheduled.has(i.id) && i.sprint_id !== ctx.active?.sprint.id);
  if (planned.length) lines.push(`Already planned into upcoming sprints (fixed, not in your list): ${planned.map((i) => i.key).join(", ")}.`);
  if (ctx.deadlines.length) {
    lines.push("\nDeadlines:");
    for (const d of ctx.deadlines) lines.push(`- ${d.kind} "${d.name}" due ${d.due_date}: ${d.remainingPoints} pts left${d.atRisk ? " (AT RISK)" : ""}`);
  }
  if (ctx.people.length) {
    lines.push("\nTeam:");
    for (const p of ctx.people) lines.push(`- ${p.name}: velocity ${p.velocity ?? "unknown"}`);
  }
  // Every dated target each item counts toward (milestones via the item or its epic, epic due dates, item due dates).
  const dated = new Map<number, string[]>();
  for (const d of ctx.deadlines) {
    if (d.kind === "project") continue;
    for (const id of d.issueIds) dated.set(id, [...(dated.get(id) ?? []), `${d.kind} "${d.name}" ${d.due_date}`]);
  }
  const epics = issues.filter((i) => i.type === "epic" && !doneIds.has(i.id));
  if (epics.length) {
    lines.push("\nEpics:");
    for (const e of epics) {
      const kids = issues.filter((i) => i.parent_id === e.id && !doneIds.has(i.id));
      if (!kids.length) continue;
      const ms = e.milestone_id != null ? ctx.deadlines.find((d) => d.kind === "milestone" && d.id === e.milestone_id) : null;
      lines.push(
        `- ${e.key} ${e.title}: ${kids.reduce((a, i) => a + (i.story_points ?? 0), 0)} pts left` +
          (e.due_date ? `, due ${e.due_date}` : "") +
          (ms ? `, part of milestone "${ms.name}" due ${ms.due_date}` : ""),
      );
    }
  }
  lines.push(`\nCandidates (${candidates.length}, current built-in order: priority, then due date, then backlog order):`);
  for (const i of candidates) {
    const epic = i.parent_id ? byId.get(i.parent_id) : null;
    const targets = dated.get(i.id) ?? [];
    const blockers = i.blocked_by.filter((b) => !doneIds.has(b));
    lines.push(
      `- ${i.key} [${i.type}, ${i.priority}, ${i.story_points ?? "unestimated"} pts] ${i.title}` +
        (epic ? ` | epic ${epic.key} ${epic.title}` : "") +
        (targets.length ? ` | counts toward ${targets.join("; ")}` : "") +
        (blockers.length ? ` | blocked by ${blockers.map((b) => `${name(b)}${scheduled.has(b) ? " (scheduled)" : ""}`).join(", ")}` : "") +
        (i.assignee ? ` | ${i.assignee}` : i.ai_assignee ? ` | suggested ${i.ai_assignee}` : ""),
    );
  }

  const raw = await provider.generateJSON({ name: "backlog_sequence", schema: SequenceSchema, system: SYSTEM, prompt: lines.join("\n"), maxTokens: 16000 });
  // Keep only real candidate keys, once each; anything the model dropped keeps its built-in position at the end.
  const valid = new Set(candidates.map((i: Issue) => i.key));
  const seen = new Set<string>();
  const ordering: string[] = [];
  for (const k of raw.ordering.map((x) => x.trim().toUpperCase())) if (valid.has(k) && !seen.has(k)) (seen.add(k), ordering.push(k));
  for (const i of candidates) if (!seen.has(i.key)) ordering.push(i.key);

  const seq: AISequence = {
    ordering,
    rationale: raw.rationale,
    risks: raw.risks,
    created_at: new Date().toISOString(),
    provider: provider.name,
  };
  saveSequence(project.id, seq);
  return seq;
}

export { getSavedSequence };
