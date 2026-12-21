import "server-only";
import { likelyPaths, prTokens, similarity, tokenize } from "./context";
import { getVelocity } from "../sprints";
import type { AssigneeCandidate, Issue, Project, RepoSnapshot, Status } from "../types";

/**
 * Explainable assignee scoring. No model call: every number traces back to
 * completed in-app work or merged PRs, so the "why them" note stays honest.
 *
 *   appScore - similarity of the item to work the person finished here
 *              (title/description tokens, shared labels, same epic)
 *   prScore  - similarity to their merged PRs (titles + files touched), plus
 *              overlap between files they've changed and the item's likely paths
 *   load     - open points already assigned to them, plus unassigned items already
 *              suggested for them, measured against their share of team velocity
 *
 * Fit (app + PR) is scaled against the best-fitting person, so one prolific
 * contributor doesn't win everything just by having the most history.
 */
export function suggestAssignees(
  item: Pick<Issue, "id" | "title" | "description" | "labels" | "parent_id">,
  project: Project,
  issues: Issue[],
  statuses: Status[],
  repo: RepoSnapshot | null,
): AssigneeCandidate[] {
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const team = new Map<string, string | null>(); // name -> github login
  for (const m of project.board_config.team) team.set(m.name, m.github);
  for (const i of issues) if (i.assignee && !team.has(i.assignee)) team.set(i.assignee, null);
  if (repo && team.size === 0) {
    // No team configured yet: treat recent PR authors as the candidate pool.
    for (const pr of repo.prs.slice(0, 100)) if (pr.author && !pr.author.endsWith("[bot]")) team.set(pr.author, pr.author);
  }
  if (team.size === 0) return [];

  const text = `${item.title} ${item.description}`;
  const q = tokenize(`${text} ${item.labels.join(" ")}`);
  const paths = repo ? likelyPaths(text, repo.tree, 10) : [];
  const dirs = new Set(paths.map((p) => p.split("/").slice(0, -1).join("/")).filter(Boolean));

  const raw: { name: string; fit: number; load: number; appScore: number; prScore: number; reasons: string[] }[] = [];
  for (const [name, login] of team) {
    const reasons: string[] = [];

    // --- in-app history
    const theirs = issues.filter((i) => i.assignee === name && i.id !== item.id);
    const done = theirs.filter((i) => i.status_id != null && doneIds.has(i.status_id));
    let appScore = 0;
    const matches: { key: string; s: number }[] = [];
    for (const d of done) {
      let s = similarity(q, tokenize(`${d.title} ${d.description.slice(0, 300)} ${d.labels.join(" ")}`));
      if (item.parent_id && d.parent_id === item.parent_id) s += 0.3;
      s += 0.15 * item.labels.filter((l) => d.labels.includes(l)).length;
      if (s > 0.15) matches.push({ key: d.key, s });
      appScore += s;
    }
    matches.sort((a, b) => b.s - a.s);
    if (matches.length) reasons.push(`Finished ${matches.length} similar item(s) here (${matches.slice(0, 3).map((m) => m.key).join(", ")})`);
    if (item.parent_id && done.some((d) => d.parent_id === item.parent_id)) reasons.push("Already delivered work in this epic");

    // --- GitHub history
    let prScore = 0;
    if (repo && login) {
      const prs = repo.prs.filter((p) => p.author?.toLowerCase() === login.toLowerCase());
      const prMatches: number[] = [];
      let fileHits = 0;
      for (const pr of prs) {
        let s = similarity(q, prTokens(pr));
        const hits = pr.files.filter((f) => dirs.has(f.split("/").slice(0, -1).join("/"))).length;
        fileHits += hits;
        s += Math.min(0.5, hits * 0.1);
        if (s > 0.2) prMatches.push(pr.number);
        prScore += s;
      }
      if (prMatches.length) reasons.push(`Merged ${prMatches.length} related PR(s) (${prMatches.slice(0, 3).map((n) => `#${n}`).join(", ")})`);
      if (fileHits > 0 && dirs.size) reasons.push(`Has changed files in ${[...dirs].slice(0, 2).join(", ")}`);
      if (!prs.length) reasons.push(`No merged PRs from @${login} in the synced history`);
    }

    // --- current load: assigned open work, plus unassigned work already suggested for them
    const isOpen = (i: Issue) => i.type !== "epic" && !(i.status_id != null && doneIds.has(i.status_id));
    const assignedPts = theirs.filter(isOpen).reduce((a, i) => a + (i.story_points ?? 0), 0);
    const suggestedPts = issues
      .filter((i) => i.id !== item.id && !i.assignee && i.ai_assignee === name && isOpen(i))
      .reduce((a, i) => a + (i.story_points ?? 0), 0);
    if (assignedPts > 0 || suggestedPts > 0)
      reasons.push(
        suggestedPts > 0 ? `${assignedPts} open points assigned, ${suggestedPts} more suggested` : `${assignedPts} open points already assigned`,
      );

    raw.push({ name, fit: appScore * 1.2 + prScore, load: assignedPts + suggestedPts, appScore, prScore, reasons });
  }

  const maxFit = Math.max(...raw.map((r) => r.fit));
  // About two sprints of one person's share of velocity costs half a point of fit.
  const share = Math.max(4, (getVelocity(project.id).average ?? 8 * team.size) / team.size);
  const out: AssigneeCandidate[] = raw.map((r) => ({
    name: r.name,
    score: round((maxFit > 0 ? r.fit / maxFit : 0) - (0.5 * r.load) / (2 * share)),
    appScore: round(r.appScore),
    prScore: round(r.prScore),
    reasons: r.reasons,
  }));
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

const round = (n: number) => Math.round(n * 100) / 100;

export function explainTop(c: AssigneeCandidate | undefined): string | null {
  if (!c) return null;
  if (c.appScore + c.prScore <= 0.05) return "No strong signal yet; suggested by lowest workload.";
  return c.reasons.filter((r) => !r.startsWith("No merged")).join("; ") || "Closest match on past work.";
}
