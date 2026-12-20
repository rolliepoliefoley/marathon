import { handle, ok, requireProject } from "@/lib/api";
import { createSprint, listSprints } from "@/lib/sprints";

export async function GET(_req: Request, ctx: RouteContext<"/api/projects/[key]/sprints">) {
  const { key } = await ctx.params;
  return handle(() => ok(listSprints(requireProject(key).id)));
}

export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/sprints">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const p = requireProject(key);
    const body = (await req.json().catch(() => ({}))) as { name?: string; goal?: string; start_date?: string; end_date?: string };
    return ok(createSprint(p.id, body, p.board_config.sprintLengthDays), 201);
  });
}
