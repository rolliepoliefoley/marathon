import { handle, ok, requireProject } from "@/lib/api";
import { createIssue, type IssueInput } from "@/lib/store";
import { applyAssignment, reestimate } from "@/lib/jobs";

/** Body: IssueInput & { estimate?: boolean } - estimate runs AI planning poker on the new item. */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/issues">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const project = requireProject(key);
    const { estimate, ...input } = (await req.json()) as IssueInput & { estimate?: boolean };
    let issue = createIssue(project.id, input);
    if (issue.type !== "epic" && project.board_config.assignMode !== "off") issue = applyAssignment(issue.id, project);
    if (estimate && issue.type !== "epic") {
      try {
        issue = await reestimate(issue.id, project);
      } catch (e) {
        console.error("[estimate]", e);
      }
    }
    return ok(issue, 201);
  });
}
