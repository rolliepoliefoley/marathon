import "server-only";
import { z } from "zod";
import type { AIProvider } from "./provider";
import { likelyPaths, prStats, similarDoneIssues, similarPRs, similarity, tokenize } from "./context";
import type { SprintCalibration } from "../sprints";
import type { Issue, PokerVote, RepoSnapshot } from "../types";

export interface EstimateItem {
  id: number;
  key: string;
  type: string;
  title: string;
  description: string;
  areas: string[];
  epic: string | null;
}

export interface EstimateResult {
  id: number;
  points: number;
  confidence: number;
  rationale: string;
  votes: PokerVote[];
  refs: string[];
}

const EstimateSchema = z.object({
  estimates: z.array(
    z.object({
      id: z.number(),
      votes: z.array(z.object({ persona: z.string(), points: z.number(), reason: z.string() })),
      points: z.number(),
      confidence: z.number(),
      rationale: z.string(),
      refs: z.array(z.string()),
    }),
  ),
});

const SYSTEM = (scale: number[]) => `You run planning poker for an engineering team. For each backlog item, three estimators vote independently, then the team converges on a consensus:
- "Frontend dev": UI, state, client integration, design polish.
- "Backend dev": data model, APIs, migrations, integrations, performance.
- "QA engineer": test surface, edge cases, regression risk, environments.

Allowed point values: ${scale.join(", ")}. Points measure relative complexity, effort and uncertainty, not hours.

Calibrate against the evidence given for each item, in this order of weight:
1. Completed items from this team's own backlog with their final points: the strongest anchor for relative sizing.
2. Similar merged PRs: their size (lines, files) and time-to-merge show how big comparable work really was in this codebase. Compare each PR to the repo's median PR.
3. Likely code paths: many distinct areas or core/shared modules mean more integration risk.
4. Sprint history, when given: sizes this team often fails to finish within a sprint are being underestimated. When an item resembles an item that carried over, or lands on a size with a high carry-over rate, prefer the next size up and say why. An item at or above half the team's velocity is too big for one sprint: keep the honest estimate but recommend splitting it in the rationale.
When evidence is thin, say so and lower confidence; widen votes for unclear items.

Each vote's reason is one sentence. The consensus "points" must be one of the allowed values; when votes diverge by more than one step, settle on the higher middle and explain the risk. "confidence" is 0-1. "rationale" is 1-3 sentences a team lead would accept, naming the evidence used. "refs" lists evidence identifiers you relied on, like "PR #123" or "ABC-42". Always refer to backlog items by their key (e.g. "ABC-42"), never by the numeric id, which is only for matching your output. Return exactly one estimate per item id.`;

function snap(points: number, scale: number[]): number {
  return scale.reduce((best, v) => (Math.abs(v - points) < Math.abs(best - points) ? v : best), scale[0]);
}

function evidenceFor(item: EstimateItem, repo: RepoSnapshot | null, done: Issue[], cal?: SprintCalibration | null) {
  const text = `${item.title} ${item.description} ${item.areas.join(" ")}`;
  const q = tokenize(text);
  return {
    spilled: (cal?.spilled ?? [])
      .filter((x) => x.key !== item.key)
      .map((x) => ({ ...x, sim: similarity(q, tokenize(x.title)) }))
      .filter((x) => x.sim > 0.2)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 3),
    prs: repo ? similarPRs(text, repo.prs, 5) : [],
    paths: repo ? likelyPaths(text, repo.tree, 6) : [],
    done: similarDoneIssues(text, done, 5),
  };
}

export async function estimateItems(
  provider: AIProvider | null,
  items: EstimateItem[],
  repo: RepoSnapshot | null,
  done: Issue[],
  scale: number[],
  calibration?: SprintCalibration | null,
): Promise<EstimateResult[]> {
  const evidence = new Map(items.map((i) => [i.id, evidenceFor(i, repo, done, calibration)]));
  if (!provider) return items.map((i) => heuristicEstimate(i, evidence.get(i.id)!, repo, scale, calibration));

  const st = repo ? prStats(repo.prs) : null;
  const blocks = items.map((i) => {
    const ev = evidence.get(i.id)!;
    return [
      `<item id="${i.id}" key="${i.key}" type="${i.type}"${i.epic ? ` epic="${i.epic}"` : ""}>`,
      `Title: ${i.title}`,
      `Description: ${i.description}`,
      i.areas.length ? `Areas named in breakdown: ${i.areas.join(", ")}` : "",
      ev.done.length
        ? `Similar completed items:\n${ev.done.map((d) => `  ${d.key} (${d.story_points} pts): ${d.title}`).join("\n")}`
        : "Similar completed items: none",
      ev.prs.length
        ? `Similar merged PRs:\n${ev.prs
            .map(
              (p) =>
                `  PR #${p.number}: ${p.title} | ${p.additions != null ? `${(p.additions ?? 0) + (p.deletions ?? 0)} lines, ${p.changedFiles} files, ` : ""}${p.hoursToMerge}h to merge`,
            )
            .join("\n")}`
        : "Similar merged PRs: none",
      ev.paths.length ? `Likely code paths: ${ev.paths.join(", ")}` : "",
      ev.spilled.length
        ? `Similar items that carried over unfinished:\n${ev.spilled.map((x) => `  ${x.key} (${x.points ?? "?"} pts, carried ${x.times}x): ${x.title}`).join("\n")}`
        : "",
      `</item>`,
    ]
      .filter(Boolean)
      .join("\n");
  });

  const out = await provider.generateJSON({
    name: "planning_poker",
    schema: EstimateSchema,
    system: SYSTEM(scale),
    prompt: [
      st
        ? `Repo baseline: ${st.count} merged PRs, median ${st.medianLines ?? "?"} lines / ${st.medianFiles ?? "?"} files, median ${st.medianHoursToMerge ?? "?"}h to merge.`
        : "No codebase connected; rely on the item text and any completed items.",
      sprintSummary(calibration),
      ...blocks,
      "Run planning poker for every item above.",
    ].join("\n\n"),
    maxTokens: 24000,
  });

  const byId = new Map(out.estimates.map((e) => [e.id, e]));
  return items.map((i) => {
    const e = byId.get(i.id);
    if (!e) return heuristicEstimate(i, evidence.get(i.id)!, repo, scale);
    return {
      id: i.id,
      points: snap(e.points, scale),
      confidence: Math.max(0, Math.min(1, e.confidence)),
      rationale: e.rationale,
      votes: e.votes.map((v) => ({ ...v, points: snap(v.points, scale) })),
      refs: e.refs,
    };
  });
}

/** Deterministic fallback used by the demo provider (and for any item the model skipped). */
function heuristicEstimate(
  item: EstimateItem,
  ev: ReturnType<typeof evidenceFor>,
  repo: RepoSnapshot | null,
  scale: number[],
  cal?: SprintCalibration | null,
): EstimateResult {
  const refs: string[] = [];
  let base: number;
  let why: string;
  if (ev.done.length) {
    base = ev.done.reduce((a, d) => a + (d.story_points ?? 0) * d.sim, 0) / ev.done.reduce((a, d) => a + d.sim, 0);
    refs.push(...ev.done.map((d) => d.key));
    why = `Anchored on ${ev.done.length} similar completed item(s).`;
  } else {
    const words = `${item.title} ${item.description}`.split(/\s+/).length;
    base = item.type === "task" ? 2 : item.type === "bug" ? 2 : 3;
    if (words > 60) base += 2;
    why = "No close history; sized from item scope.";
  }
  const st = repo ? prStats(repo.prs) : null;
  if (ev.prs.length && st?.medianLines) {
    const sized = ev.prs.filter((p) => p.additions != null);
    if (sized.length) {
      const avg = sized.reduce((a, p) => a + (p.additions ?? 0) + (p.deletions ?? 0), 0) / sized.length;
      const ratio = avg / st.medianLines;
      base *= Math.min(2, Math.max(0.6, Math.sqrt(ratio)));
      why += ` Similar PRs average ${Math.round(avg)} lines vs repo median ${st.medianLines}.`;
    }
    refs.push(...ev.prs.map((p) => `PR #${p.number}`));
  }
  if (ev.paths.length > 4) base += 1;
  let points = snap(base, scale.filter((v) => v > 0));
  const rate = cal?.carryRateByPoints[String(points)];
  if (ev.spilled.length || (rate && rate.items >= 3 && rate.carried / rate.items >= 0.4)) {
    // This team tends not to finish work of this kind/size in one sprint: size up a step.
    const up = scale[Math.min(scale.length - 1, scale.indexOf(points) + 1)];
    why += ev.spilled.length
      ? ` Bumped to ${up}: similar ${ev.spilled[0].key} carried over unfinished.`
      : ` Bumped to ${up}: ${Math.round((rate!.carried / rate!.items) * 100)}% of ${points}-pt items carried over.`;
    refs.push(...ev.spilled.map((x) => x.key));
    points = up;
  }
  if (cal?.velocity && points >= cal.velocity / 2) why += ` That is at least half the team's velocity (${cal.velocity}); consider splitting.`;
  const confidence = Math.min(0.85, 0.35 + 0.1 * ev.done.length + 0.05 * ev.prs.length + (cal?.sprintCount ? 0.05 : 0));
  const idx = scale.indexOf(points);
  return {
    id: item.id,
    points,
    confidence,
    rationale: why,
    refs,
    votes: [
      { persona: "Frontend dev", points, reason: "Heuristic vote (demo provider)." },
      { persona: "Backend dev", points: scale[Math.min(scale.length - 1, idx + (ev.paths.length > 3 ? 1 : 0))], reason: "Heuristic vote (demo provider)." },
      { persona: "QA engineer", points, reason: "Heuristic vote (demo provider)." },
    ],
  };
}

function sprintSummary(cal?: SprintCalibration | null): string {
  if (!cal || cal.sprintCount === 0) return "Sprint history: none yet.";
  const rates = Object.entries(cal.carryRateByPoints)
    .filter(([, r]) => r.items >= 2)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([pts, r]) => `${pts} pts: ${r.carried}/${r.items} carried over`)
    .join("; ");
  return [
    `Sprint history: ${cal.sprintCount} closed sprint(s); velocity ${cal.velocity ?? "?"} pts/sprint (avg of last 3)` +
      (cal.completionRate != null ? `; the team completes ${Math.round(cal.completionRate * 100)}% of committed points.` : "."),
    rates ? `Carry-over by size: ${rates}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
