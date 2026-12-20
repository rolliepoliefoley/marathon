import { handle, ok } from "@/lib/api";
import { completeSprint, createSprint, getSprint } from "@/lib/sprints";
import { getProjectById } from "@/lib/lookup";

/** Body: { moveTo: number | "new" | null } - where unfinished issues go. */
export async function POST(req: Request, ctx: RouteContext<"/api/sprints/[id]/complete">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const sprint = getSprint(Number(id));
    if (!sprint) throw new Error("Sprint not found");
    const { moveTo } = (await req.json().catch(() => ({}))) as { moveTo?: number | "new" | null };
    let target: number | null = typeof moveTo === "number" ? moveTo : null;
    if (moveTo === "new") {
      const p = getProjectById(sprint.project_id);
      target = createSprint(p.id, {}, p.board_config.sprintLengthDays).id;
    }
    return ok(completeSprint(sprint.id, target));
  });
}
