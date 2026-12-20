import { handle, ok, requireProject } from "@/lib/api";
import { createSprint, getSprint } from "@/lib/sprints";
import { tx } from "@/lib/db";
import { updateIssue } from "@/lib/store";

/**
 * Body: { sprintId: number | null, sprint?: {name,start_date,end_date}, picks: [{ id, assignee }] }.
 * Creates the sprint when sprintId is null, then moves the picks into it and sets assignees.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/projects/[key]/planning/apply">) {
  const { key } = await ctx.params;
  return handle(async () => {
    const project = requireProject(key);
    const body = (await req.json()) as {
      sprintId: number | null;
      sprint?: { name?: string; start_date?: string; end_date?: string };
      picks: { id: number; assignee: string | null }[];
    };
    const sprintId = tx(() => {
      let id = body.sprintId;
      if (id != null) {
        const s = getSprint(id);
        if (!s || s.project_id !== project.id || s.state !== "planned") throw new Error("Pick a planned sprint");
      } else {
        id = createSprint(project.id, body.sprint ?? {}, project.board_config.sprintLengthDays).id;
      }
      for (const p of body.picks) updateIssue(p.id, { sprint_id: id, ...(p.assignee ? { assignee: p.assignee } : {}) });
      return id;
    });
    return ok({ sprintId, count: body.picks.length });
  });
}
