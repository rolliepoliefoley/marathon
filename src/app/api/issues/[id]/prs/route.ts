import { handle, ok } from "@/lib/api";
import { getIssue, getRepoSnapshot, listIssues } from "@/lib/store";
import { getProjectById } from "@/lib/lookup";

/**
 * Merged PRs tied to an issue: any PR whose title mentions the issue's key (e.g. "DEMO-12: ...").
 * For an epic, the PRs of its child items.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/issues/[id]/prs">) {
  const { id } = await ctx.params;
  return handle(() => {
    const issue = getIssue(Number(id));
    if (!issue) throw new Error("Issue not found");
    const project = getProjectById(issue.project_id);
    const snap = getRepoSnapshot(project.id);
    if (!snap) return ok({ prs: [], repo: null });
    const keys = issue.type === "epic" ? listIssues(project).filter((i) => i.parent_id === issue.id).map((i) => i.key) : [issue.key];
    if (!keys.length) return ok({ prs: [], repo: { owner: snap.owner, repo: snap.repo, demo: !!snap.demo } });
    const re = new RegExp(`\\b(${keys.map((k) => k.replace(/[^A-Z0-9-]/gi, "")).join("|")})(?!\\d)`, "i");
    const prs = snap.prs
      .filter((p) => re.test(p.title))
      .map((p) => ({ ...p, issueKey: p.title.match(re)?.[1]?.toUpperCase() ?? null }))
      .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
    return ok({ prs, repo: { owner: snap.owner, repo: snap.repo, demo: !!snap.demo } });
  });
}
