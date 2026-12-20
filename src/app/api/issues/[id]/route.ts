import { handle, ok } from "@/lib/api";
import { deleteIssue, getIssue, updateIssue } from "@/lib/store";

export async function GET(_req: Request, ctx: RouteContext<"/api/issues/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    const i = getIssue(Number(id));
    if (!i) throw new Error("Issue not found");
    return ok(i);
  });
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/issues/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => ok(updateIssue(Number(id), await req.json())));
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/issues/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    deleteIssue(Number(id));
    return ok({ ok: true });
  });
}
