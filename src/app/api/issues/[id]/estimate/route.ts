import { handle, ok } from "@/lib/api";
import { getIssue } from "@/lib/store";
import { getProjectById } from "@/lib/lookup";
import { reestimate } from "@/lib/jobs";

export async function POST(_req: Request, ctx: RouteContext<"/api/issues/[id]/estimate">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const issue = getIssue(Number(id));
    if (!issue) throw new Error("Issue not found");
    return ok(await reestimate(issue.id, getProjectById(issue.project_id)));
  });
}
