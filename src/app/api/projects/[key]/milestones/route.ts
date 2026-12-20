import { handle, ok, requireProject } from "@/lib/api";
import { createMilestone, listMilestones } from "@/lib/relations";

export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[key]/milestones">) {
  const { key } = await ctx.params;
  return handle(() => ok(listMilestones(requireProject(key).id)));
}

export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/milestones">) {
  const { key } = await ctx.params;
  return handle(async () => ok(createMilestone(requireProject(key).id, await req.json()), 201));
}
