import { handle, ok } from "@/lib/api";
import { deleteMilestone, updateMilestone } from "@/lib/relations";

export async function PATCH(req: Request, ctx: RouteContext<"/api/milestones/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    updateMilestone(Number(id), await req.json());
    return ok({ ok: true });
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/milestones/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    deleteMilestone(Number(id));
    return ok({ ok: true });
  });
}
