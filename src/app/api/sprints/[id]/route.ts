import { handle, ok } from "@/lib/api";
import { deleteSprint, updateSprint } from "@/lib/sprints";

export async function PATCH(req: Request, ctx: RouteContext<"/api/sprints/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => ok(updateSprint(Number(id), await req.json())));
}

/** Deletes a planned/active sprint; its issues return to the backlog. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/sprints/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    deleteSprint(Number(id));
    return ok({ ok: true });
  });
}
