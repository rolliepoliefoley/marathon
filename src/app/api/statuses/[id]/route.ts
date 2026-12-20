import { handle, ok } from "@/lib/api";
import { deleteStatus, updateStatus } from "@/lib/store";

export async function PATCH(req: Request, ctx: RouteContext<"/api/statuses/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    updateStatus(Number(id), await req.json());
    return ok({ ok: true });
  });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/statuses/[id]">) {
  const { id } = await ctx.params;
  return handle(() => {
    const moveTo = new URL(req.url).searchParams.get("moveTo");
    deleteStatus(Number(id), moveTo ? Number(moveTo) : undefined);
    return ok({ ok: true });
  });
}
