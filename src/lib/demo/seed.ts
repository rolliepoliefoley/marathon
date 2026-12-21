import "server-only";
import { db, tx } from "../db";
import { createIssue, createProject, deleteProject, getProject, listIssues, listStatuses, saveRepoSnapshot, updateProject } from "../store";
import { createMilestone, addLink } from "../relations";
import { applyAssignment } from "../jobs";
import type { Project, RepoPR, RepoSnapshot } from "../types";
import { AREA_FILES, DEMO_KEY, DEMO_REPO, EPICS, EXTRA_FILES, EXTRA_PRS, ISSUES, MILESTONE, README, SPRINTS, TARGET_DATE, TEAM, type Area } from "./data";

/** Small deterministic PRNG so the demo looks the same every time it's loaded. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const at = (iso: string, hour: number) => `${iso} ${String(Math.max(0, Math.min(23, Math.round(hour)))).padStart(2, "0")}:${String((hour * 37) % 60 | 0).padStart(2, "0")}:00`;
const githubOf = (name: string | null) => TEAM.find((t) => t.name === name)?.github ?? null;

function pickFiles(area: Area, n: number, r: () => number): string[] {
  const pool = [...AREA_FILES[area]];
  const out: string[] = [];
  while (out.length < Math.min(n, pool.length)) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}

/**
 * Create (or recreate) the DEMO project: a mock team, four closed sprints with history,
 * an active and a planned sprint, a backlog, a milestone, dependencies, and a mock
 * codebase snapshot whose merged PRs are tied to the completed issues by key.
 */
export async function seedDemo(): Promise<Project> {
  if (getProject(DEMO_KEY)) deleteProject(DEMO_KEY);
  const r = rng(20261020);
  let project = createProject({
    key: DEMO_KEY,
    name: "Demo",
    description: "Sample project: Trailhead, a group trip-planning web app. Mock team, codebase and PR history for demoing Marathon.",
  });
  project = updateProject(DEMO_KEY, {
    repo_owner: DEMO_REPO.owner,
    repo_name: DEMO_REPO.repo,
    board_config: {
      ...project.board_config,
      swimlane: "none",
      assignMode: "suggest",
      sprintLengthDays: 14,
      targetDate: TARGET_DATE,
      team: TEAM.map((t) => ({ name: t.name, github: t.github })),
    },
  });
  const pid = project.id;
  const statuses = listStatuses(pid);
  const statusId = (name: string) => statuses.find((s) => s.name === name)!.id;

  const prs: RepoPR[] = [];
  tx(() => {
    const d = db();
    // ---- Sprints ----
    const sprintIds = new Map<number, number>();
    for (const s of SPRINTS) {
      const state = s.n <= 4 ? "closed" : s.n === 5 ? "active" : "planned";
      const res = d
        .prepare(
          "INSERT INTO sprints (project_id, name, goal, state, start_date, end_date, started_at, completed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          pid,
          `Sprint ${s.n}`,
          s.goal,
          state,
          s.start,
          s.end,
          state === "planned" ? null : at(s.start, 9),
          state === "closed" ? at(s.end, 17) : null,
          at(addDays(s.start, -3), 10),
        );
      sprintIds.set(s.n, Number(res.lastInsertRowid));
    }

    // ---- Milestone ----
    const ms = createMilestone(pid, { name: MILESTONE.name, due_date: MILESTONE.due, description: MILESTONE.description });

    // ---- Epics ----
    const epicIds = new Map<string, number>();
    for (const e of EPICS) {
      const done = ISSUES.filter((i) => i.epic === e.id).every((i) => i.status === "Done");
      const epic = createIssue(pid, {
        type: "epic",
        title: e.title,
        description: e.description,
        status_id: statusId(done ? "Done" : e.start <= "2026-12-20" ? "In Progress" : "To Do"),
        priority: "high",
        start_date: e.start,
        due_date: e.due,
      });
      epicIds.set(e.id, epic.id);
      d.prepare("UPDATE issues SET milestone_id = ?, created_at = ?, resolved_at = ? WHERE id = ?").run(
        e.milestone ? ms.id : null,
        at(addDays(e.start, -5), 11),
        done ? at(e.due ?? "2026-12-13", 16) : null,
        epic.id,
      );
    }

    // ---- Issues ----
    const byTitle = new Map<string, number>();
    const keyOf = new Map<number, string>();
    let prNum = 12; // the repo's first few PRs were scaffolding
    const sprintPts = new Map<number, { committed: number; completed: number }>();
    for (const n of sprintIds.keys()) sprintPts.set(n, { committed: 0, completed: 0 });

    for (const it of ISSUES) {
      const last = it.sprints[it.sprints.length - 1];
      const first = it.sprints[0];
      const issue = createIssue(pid, {
        type: it.type,
        title: it.title,
        description: it.description,
        status_id: statusId(it.status),
        priority: it.priority,
        assignee: it.assignee,
        parent_id: it.epic ? epicIds.get(it.epic)! : null,
        sprint_id: last != null ? sprintIds.get(last)! : null,
        story_points: it.points,
        labels: [it.area],
      });
      byTitle.set(it.title, issue.id);
      keyOf.set(issue.id, issue.key);

      // Timestamps: created a few days before its first sprint (backlog items: spread over the last weeks).
      const created = first != null ? addDays(SPRINTS[first - 1].start, -Math.floor(2 + r() * 8)) : addDays("2026-11-20", Math.floor(r() * 28));
      const resolvedDay = it.status === "Done" && last != null ? addDays(SPRINTS[last - 1].start, it.doneDay ?? 10) : null;
      d.prepare("UPDATE issues SET created_at = ?, updated_at = ?, resolved_at = ? WHERE id = ?").run(
        at(created, 10 + r() * 6),
        resolvedDay ? at(resolvedDay, 15) : at("2026-12-19", 12),
        resolvedDay ? at(resolvedDay, 15 + r() * 3) : null,
        issue.id,
      );

      // Sprint history: carried over in every sprint but the last; completed (or not) in the last.
      for (const n of it.sprints) {
        const pts = sprintPts.get(n)!;
        pts.committed += it.points ?? 0;
        if (n <= 4) {
          const finished = n === last && it.status === "Done";
          if (finished) pts.completed += it.points ?? 0;
          d.prepare("INSERT INTO sprint_outcomes (sprint_id, issue_id, points, outcome) VALUES (?, ?, ?, ?)").run(
            sprintIds.get(n)!,
            issue.id,
            it.points,
            finished ? "completed" : "carried",
          );
        }
      }

      // Merged PRs for finished work (big items land in two PRs). Their titles carry the issue key.
      if (it.status === "Done" && resolvedDay && it.assignee) {
        const parts = (it.points ?? 1) >= 5 ? 2 : 1;
        for (let p = 0; p < parts; p++) {
          const size = (it.points ?? 1) / parts;
          const additions = Math.round(size * (55 + r() * 70) * (it.type === "bug" ? 0.4 : 1));
          const deletions = Math.round(additions * (it.type === "bug" ? 0.8 : 0.15 + r() * 0.3));
          const hours = Math.round((4 + size * (3 + r() * 6)) * 10) / 10;
          const merged = Date.parse(`${resolvedDay}T15:00:00Z`) - (parts - 1 - p) * 2 * DAY;
          const files = pickFiles(it.area, Math.max(2, Math.round(size * 1.3 + r() * 2)), r);
          prs.push({
            number: prNum++,
            title: `${issue.key}: ${parts === 2 ? (p === 0 ? "Part 1 – " : "Part 2 – ") : ""}${it.title}`,
            author: githubOf(it.assignee),
            additions,
            deletions,
            changedFiles: files.length,
            files,
            labels: [it.type === "bug" ? "bug" : it.type === "task" ? "chore" : "feature", it.area],
            createdAt: new Date(merged - hours * 3_600_000).toISOString(),
            mergedAt: new Date(merged).toISOString(),
            hoursToMerge: hours,
          });
        }
      }
    }
    for (const x of EXTRA_PRS) {
      const merged = Date.parse(`${addDays(SPRINTS[x.sprint - 1].start, x.day)}T13:00:00Z`);
      const files = pickFiles(x.area, x.size + 1, r);
      const additions = Math.round(x.size * (30 + r() * 60));
      prs.push({
        number: 0,
        title: x.title,
        author: x.author,
        additions,
        deletions: Math.round(additions * 0.4),
        changedFiles: files.length,
        files,
        labels: x.labels,
        createdAt: new Date(merged - 6 * 3_600_000).toISOString(),
        mergedAt: new Date(merged).toISOString(),
        hoursToMerge: 6,
      });
    }
    // Number every PR in merge order, as GitHub would have.
    prs.sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
    prs.forEach((p, i) => (p.number = 12 + i));

    // ---- Dependencies ----
    for (const it of ISSUES) {
      for (const t of it.blockedBy ?? []) addLink(byTitle.get(t)!, byTitle.get(it.title)!);
    }

    // ---- Sprint totals (what Marathon would have recorded at start/complete) ----
    for (const [n, id] of sprintIds) {
      const p = sprintPts.get(n)!;
      if (n <= 5) d.prepare("UPDATE sprints SET committed_points = ? WHERE id = ?").run(p.committed, id);
      if (n <= 4) d.prepare("UPDATE sprints SET completed_points = ? WHERE id = ?").run(p.completed, id);
    }
  });

  // ---- Mock codebase snapshot ----
  const tree = [...new Set([...Object.values(AREA_FILES).flat(), ...EXTRA_FILES])].sort();
  const snap: RepoSnapshot = {
    owner: DEMO_REPO.owner,
    repo: DEMO_REPO.repo,
    defaultBranch: "main",
    description: "Plan group trips together: shared itinerary, map, packing list and notifications.",
    languages: { TypeScript: 412_000, CSS: 18_500, JavaScript: 9_200, PLpgSQL: 6_100 },
    readme: README,
    tree,
    prs: prs.reverse(), // newest first, like the GitHub API
    syncedAt: new Date().toISOString(),
    demo: true,
  };
  saveRepoSnapshot(pid, snap);

  // Groomed backlog items already have points; the newest ones are left unestimated
  // so the demo can show an AI estimate live (Estimate in the issue window).
  project = getProject(DEMO_KEY)!;
  // Assignee suggestions for everything not yet assigned, from completed work and PR history.
  for (const i of listIssues(project)) if (i.type !== "epic" && !i.assignee) applyAssignment(i.id, project);
  return project;
}
