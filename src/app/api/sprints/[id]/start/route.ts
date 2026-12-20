import { handle, ok } from "@/lib/api";
import { startSprint } from "@/lib/sprints";

export async function POST(_req: Request, ctx: RouteContext<"/api/sprints/[id]/start">) {
  const { id } = await ctx.params;
  return handle(() => ok(startSprint(Number(id))));
}
