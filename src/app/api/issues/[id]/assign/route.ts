import { handle, ok } from "@/lib/api";
import { getIssue } from "@/lib/store";
import { getProjectById } from "@/lib/lookup";
import { applyAssignment } from "@/lib/jobs";

/** Recompute assignee suggestions for one issue. */
export async function POST(_req: Request, ctx: RouteContext<"/api/issues/[id]/assign">) {
  const { id } = await ctx.params;
  return handle(() => {
    const issue = getIssue(Number(id));
    if (!issue) throw new Error("Issue not found");
    return ok(applyAssignment(issue.id, getProjectById(issue.project_id)));
  });
}
