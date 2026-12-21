import { handle, ok, requireProject } from "@/lib/api";
import { parseRepo, syncRepo } from "@/lib/github";
import { getRepoSnapshot, saveRepoSnapshot, updateProject } from "@/lib/store";
import { db } from "@/lib/db";

/** Body: { repo?: "owner/name" | URL } - connects (if given) and syncs. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/github">) {
  const { key } = await ctx.params;
  return handle(async () => {
    let project = requireProject(key);
    if (getRepoSnapshot(project.id)?.demo) throw new Error("The demo project uses a mock codebase; there is no GitHub repo to sync");
    const body = (await req.json().catch(() => ({}))) as { repo?: string };
    if (body.repo) {
      const r = parseRepo(body.repo);
      if (!r) throw new Error("Use owner/name or a GitHub URL");
      project = updateProject(key, { repo_owner: r.owner, repo_name: r.repo });
    }
    if (!project.repo_owner || !project.repo_name) throw new Error("No repository connected");
    const log: string[] = [];
    const snap = await syncRepo(project.repo_owner, project.repo_name, (m) => log.push(m));
    saveRepoSnapshot(project.id, snap);
    return ok({ log, prCount: snap.prs.length, fileCount: snap.tree.length });
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/projects/[key]/github">) {
  const { key } = await ctx.params;
  return handle(() => {
    const p = updateProject(key, { repo_owner: null, repo_name: null });
    db().prepare("DELETE FROM repo_snapshots WHERE project_id = ?").run(p.id);
    return ok({ ok: true });
  });
}
