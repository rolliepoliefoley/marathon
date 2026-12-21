# Marathon

A lightweight, local-first Jira alternative with an AI planning layer.

- **Projects, epics, stories, tasks, bugs, sub-tasks** with priorities, labels, dates and story points
- **Custom workflows**: add, rename, recolor, reorder and delete statuses; map each to To do / In progress / Done; WIP limits; hide columns
- **Board** with drag and drop and **swimlanes** by epic, assignee, priority or type (dragging across lanes reassigns), filters, configurable card fields
- **Timeline** (Gantt) of epics and their items: drag to move, drag the edge to resize, click to schedule
- **Dashboard**: burnup, created vs resolved, status breakdown, workload, epic progress, AI estimate accuracy
- **Codebase connection** (GitHub): file tree, languages, README and merged PRs (size, files, author, time to merge)
- **PRD/BRD import** (Markdown, text, PDF, .docx): broken into epics, stories and tasks grounded in the codebase, then **AI planning poker** (frontend, backend and QA personas) gives each item points, confidence, rationale and evidence, calibrated on similar merged PRs and your team's completed work
- **Assignee suggestions / auto-assign** from who completed similar items here and who merged PRs in the same code areas, with a "why them" note

## Run it

```bash
npm install
cp .env.example .env.local   # optional; see below
npm run dev
```

Open http://localhost:3000. Data lives in `data/marathon.db` (SQLite via Node's built-in `node:sqlite`, so Node 22.5+).

## Credentials

- **Claude (default provider)**: run `ant auth login` once, or set `ANTHROPIC_API_KEY` in `.env.local`. Model defaults to `claude-opus-5-5` (change it under AI settings).
- **OpenAI** (optional): `OPENAI_API_KEY`, then pick OpenAI in AI settings.
- **GitHub**: public repos work without a token, but PR size/file stats and private repos need `GITHUB_TOKEN` (fine-grained, read-only Contents + Pull requests).
- **Offline demo provider**: no API calls; good for trying the flow.

## Where things live

- `src/lib/ai/breakdown.ts`: PRD to epics/stories prompt and schema
- `src/lib/ai/estimate.ts`: planning-poker prompt, evidence gathering, heuristic fallback
- `src/lib/ai/assign.ts`: explainable assignee scoring
- `src/lib/ai/provider.ts`: pluggable Claude / OpenAI providers (structured JSON output)
- `src/lib/github.ts`: repo + PR ingest
- `src/lib/jobs.ts`: import pipeline (creates items per epic, estimates, assigns)

## Sprints

- **Plan** in the Backlog: `+ Sprint` creates the next sprint, with dates following the previous one. Drag issues between sprints and the backlog. **Suggest scope** fills a planned sprint from the backlog by priority, up to the team's velocity.
- **Run**: one active sprint at a time. The Board shows only the active sprint (toggle **All issues**). The Dashboard shows its burndown.
- **Complete**: records each issue as completed or carried over, then moves unfinished work to the next sprint, a new sprint or the backlog. A sprint closed early ends on that day.
- **Velocity** is the average completed points of the last 3 closed sprints. It appears in the Backlog capacity bars and on the Dashboard as committed vs completed.
- **Calibrated estimates**: AI planning poker and the demo heuristic both see sprint history: velocity, completion rate, carry-over rate per point size, and similar items that carried over. Work that resembles past carry-overs is sized up a step. Anything at least half of velocity is flagged for splitting.
- Closed sprints can't be deleted, because they are the velocity history. `sprint_outcomes` holds the per-issue record.

## Dependencies, milestones and sprint length

- **Dependencies**: in the issue window, mark an issue *blocked by* or *blocking* another. Circular dependencies are rejected. Blocked issues carry a red ⛔ tag on the board and backlog until their blockers are done.
- **Sprint length**: set the default in Project settings (1–4 weeks or any number of days). Planned sprints can be re-chained to the new length. Single sprints can be resized from Edit in the Backlog.
- **Dates & milestones**: set a project target completion date and milestones in Project settings. Assign epics or issues to a milestone from the issue window. Epic due dates count as deadlines too.

## Sprint planning

`Sprint planning` in the sidebar shows:
- **Current sprint forecast**: done, in progress and the projected finish. The forecast uses the sprint's pace so far and the team's velocity, and it lists the items likely to carry over.
- **Next sprint**: capacity (team velocity scaled to the sprint length), expected carry-in, work already scheduled, and the room left.
- **Deadlines**: milestones, epic due dates and the project target, with points left, sprints left, the pace needed and an at-risk flag.
- **Incomplete work by assignee** in the current sprint, and **the top of the backlog** ranked by priority, then nearest deadline, then backlog order.
- **Team**: individual velocity (average completed points per sprint over the last 3), open work, likely carry-over and backlog assignments.

**✦ Suggest next sprint** fills the next sprint. Inputs:
- the current sprint's projected carry-over
- work already scheduled
- team and individual velocity
- deadlines (work due within the sprint comes first, then at-risk milestones)
- priority and dependencies (blockers must be done, finishing, or picked earlier)
- who already owns or knows each area

Claude plans the sprint and explains each pick. The built-in planner follows the same rules without AI (demo mode or AI failure). Every plan is checked against the data for unknown issues, dependency gaps and overloads. You can untick items and change assignees before **Add to sprint**. If no planned sprint exists, the next one is created.

## Projection

`Projection` shows when each epic, milestone and the whole project will likely finish, next to its due date.

- **How it's built**:
  - It starts from the current sprint's forecast, where likely carry-over moves forward.
  - It keeps your planned sprints as they are; anything over capacity spills into the next sprint.
  - It fills projected sprints from the rest of the backlog at your velocity, never placing an item before its open blockers.
  - Unestimated items count as the median estimate.
- **Range**: the expected date uses average velocity. The bar's grey tail shows the slow end, your slowest recent sprint or −20% until there's history.
  - *At risk* means on time at the expected pace but late at the slow end.
- **Backlog order vs AI sequence**: *Backlog order* fills sprints by priority. **✦ Sequence with AI** asks Claude to order the backlog around milestones, due dates, dependency chains and owner bottlenecks, then shows the resulting dates with its rationale and risks. The sequence is saved per project.
  - It only changes the projection. Use Sprint planning to act on it.

## Source documents

Every epic and item created from an uploaded PRD/BRD carries a 📄 tag:
- in the issue window and the backlog
- as an icon on board cards

Click the tag to open the document's text and everything created from it. The backlog's source filter (or `?doc=<id>`) shows only one document's work.

## Demo project

On the Projects page, **Load demo project** creates `DEMO`, a sample team building *Trailhead*, a group trip-planning web app. It is all mock data, made to show what Marathon does with real history:
- **Team:** four developers (frontend, backend, full-stack and platform), each with a GitHub login.
- **Codebase:** a mock snapshot with a file tree, README, languages and 52 merged PRs. PR titles carry issue keys, so each issue shows its pull requests. There is no real GitHub repo behind it, so resync is turned off.
- **Sprints:** 4 closed sprints with velocity history (23 → 29 points, including carry-over), an active sprint, a part-filled planned sprint, a backlog with dependencies, a **Public beta** milestone and a project target date.

Clicking the button again resets the project. The project's seed lives in `src/lib/demo/`.

**Demo script:** open **Import PRD** and click **Use sample PRD** (`public/demo/trailhead-shared-budget-prd.md`, a shared trip budget and expense-splitting feature). Claude breaks it into epics and stories, estimates each one against the team's past work and PRs, and suggests assignees. Then:
- **Projection** shows the new work pushing the Public beta date back. **✦ Sequence with AI** reorders the backlog to protect it.
- **Sprint planning → ✦ Suggest next sprint** fills the planned sprint up to the team's velocity.
