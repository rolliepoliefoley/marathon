import "server-only";
import type { Issue, RepoPR, RepoSnapshot } from "../types";

const STOP = new Set(
  "the and for with that this from into when then than have has will shall should would could can able user users each every also only must need needs any all are was were been being our your their its not but use using used via per new add adds added update updates make makes allow allows support supports feature features story task should page screen".split(
    " ",
  ),
);

/** Lowercased word tokens, splitting camelCase, snake_case and path separators. */
export function tokenize(text: string): Set<string> {
  const words = text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
  return new Set(words);
}

export function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}

/** Overlap normalised by the size of the query, 0..1. */
export function similarity(query: Set<string>, doc: Set<string>): number {
  if (!query.size || !doc.size) return 0;
  return overlap(query, doc) / Math.sqrt(query.size * Math.min(doc.size, 40));
}

const prTokenCache = new WeakMap<RepoPR, Set<string>>();
export function prTokens(pr: RepoPR): Set<string> {
  let t = prTokenCache.get(pr);
  if (!t) {
    t = tokenize(`${pr.title} ${pr.labels.join(" ")} ${pr.files.join(" ")}`);
    prTokenCache.set(pr, t);
  }
  return t;
}

export function similarPRs(text: string, prs: RepoPR[], k = 5): (RepoPR & { sim: number })[] {
  const q = tokenize(text);
  return prs
    .map((pr) => ({ ...pr, sim: similarity(q, prTokens(pr)) }))
    .filter((p) => p.sim > 0.15)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k);
}

/** Code paths whose segments best match the text: a cheap "where would this change land" guess. */
export function likelyPaths(text: string, tree: string[], k = 8): string[] {
  const q = tokenize(text);
  if (!q.size) return [];
  return tree
    .map((p) => ({ p, s: overlap(q, tokenize(p)) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.length - b.p.length)
    .slice(0, k)
    .map((x) => x.p);
}

export function similarDoneIssues(text: string, done: Issue[], k = 5): (Issue & { sim: number })[] {
  const q = tokenize(text);
  return done
    .filter((i) => i.story_points != null)
    .map((i) => ({ ...i, sim: similarity(q, tokenize(`${i.title} ${i.labels.join(" ")}`)) }))
    .filter((i) => i.sim > 0.15)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function prStats(prs: RepoPR[]) {
  const sized = prs.filter((p) => p.additions != null);
  return {
    count: prs.length,
    medianLines: median(sized.map((p) => (p.additions ?? 0) + (p.deletions ?? 0))),
    medianFiles: median(sized.map((p) => p.changedFiles ?? 0)),
    medianHoursToMerge: median(prs.map((p) => p.hoursToMerge)),
  };
}

/** Compact description of the codebase for the breakdown prompt. */
export function repoSummary(snap: RepoSnapshot | null): string {
  if (!snap) return "No codebase connected.";
  const totalBytes = Object.values(snap.languages).reduce((a, b) => a + b, 0) || 1;
  const langs = Object.entries(snap.languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([l, b]) => `${l} ${Math.round((b / totalBytes) * 100)}%`)
    .join(", ");
  const dirs = new Map<string, number>();
  for (const p of snap.tree) {
    const parts = p.split("/");
    const d = parts.length > 2 ? parts.slice(0, 2).join("/") : parts.length > 1 ? parts[0] : "(root)";
    dirs.set(d, (dirs.get(d) ?? 0) + 1);
  }
  const topDirs = [...dirs.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([d, n]) => `  ${d}/ (${n} files)`)
    .join("\n");
  const st = prStats(snap.prs);
  return [
    `Repository: ${snap.owner}/${snap.repo}${snap.description ? ` - ${snap.description}` : ""}`,
    `Languages: ${langs || "unknown"}`,
    `Files: ${snap.tree.length}. Main directories:\n${topDirs}`,
    `Merged PRs analysed: ${st.count}; median size ${st.medianLines ?? "?"} lines across ${st.medianFiles ?? "?"} files; median ${st.medianHoursToMerge ?? "?"}h open-to-merge.`,
    snap.readme ? `README (excerpt):\n${snap.readme.slice(0, 2500)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
