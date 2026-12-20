import "server-only";
import { randomUUID } from "node:crypto";
import { getProvider } from "./ai/provider";
import { breakdownDocument, heuristicBreakdown } from "./ai/breakdown";
import { estimateItems, type EstimateItem } from "./ai/estimate";
import { explainTop, suggestAssignees } from "./ai/assign";
import { repoSummary } from "./ai/context";
import { getCalibration } from "./sprints";
import {
  createDocument,
  createIssue,
  createJob,
  getDocument,
  getProject,
  getRepoSnapshot,
  listIssues,
  listStatuses,
  updateIssue,
  updateJob,
} from "./store";
import type { Issue, Project } from "./types";

export function startImport(project: Project, filename: string, text: string): string {
  const docId = createDocument(project.id, filename, text);
  const id = randomUUID();
  createJob(id, project.id, docId);
  // Fire and forget: this is a local single-process app, the job reports progress through the jobs table.
  void runImport(id, project.key, docId).catch((e: unknown) => {
    updateJob(id, { status: "error", error: e instanceof Error ? e.message : String(e), log: "Failed" });
  });
  return id;
}

async function runImport(jobId: string, projectKey: string, docId: number) {
  const project = getProject(projectKey)!;
  const doc = getDocument(docId)!;
  const provider = getProvider();
  const repo = getRepoSnapshot(project.id);
  const statuses = listStatuses(project.id);
  const backlog = statuses[0];
  const scale = project.board_config.pointScale;
  const calibration = getCalibration(project.id, project.key);

  updateJob(jobId, {
    status: "running",
    stage: "Breaking down the document",
    log: `Using ${provider ? `${provider.name} (${provider.model})` : "the offline demo provider"}${repo ? ` with ${repo.owner}/${repo.repo} as codebase context` : ", no codebase connected"}`,
  });

  const breakdown = provider ? await breakdownDocument(provider, doc.text, repoSummary(repo)) : heuristicBreakdown(doc.text);
  const total = breakdown.epics.reduce((a, e) => a + e.stories.length, 0);
  if (total === 0) throw new Error("No epics or stories could be extracted from the document.");
  updateJob(jobId, { total, stage: "Planning poker", log: `Found ${breakdown.epics.length} epics and ${total} items` });

  const doneStatusIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const done = listIssues(project).filter((i) => i.status_id != null && doneStatusIds.has(i.status_id));
  let progress = 0;

  for (const epic of breakdown.epics) {
    const epicIssue = createIssue(project.id, {
      type: "epic",
      title: epic.title,
      description: epic.description,
      status_id: backlog?.id,
      source_doc_id: docId,
    });
    updateJob(jobId, { log: `Created epic ${epicIssue.key}: ${epic.title}` });

    // Create the epic's items first so they appear in the backlog right away, then estimate them together.
    const created: { issue: Issue; areas: string[] }[] = epic.stories.map((s) => ({
      areas: s.areas,
      issue: createIssue(project.id, {
        type: s.type,
        title: s.title,
        description: [s.description, s.acceptance_criteria.length ? `\nAcceptance criteria:\n${s.acceptance_criteria.map((c) => `- ${c}`).join("\n")}` : "", s.areas.length ? `\nLikely areas: ${s.areas.join(", ")}` : ""].join("\n").trim(),
        priority: s.priority,
        parent_id: epicIssue.id,
        status_id: backlog?.id,
        labels: [],
        source_doc_id: docId,
      }),
    }));

    const items: EstimateItem[] = created.map(({ issue, areas }) => ({
      id: issue.id,
      key: issue.key,
      type: issue.type,
      title: issue.title,
      description: issue.description,
      areas,
      epic: epic.title,
    }));
    const estimates = await estimateItems(provider, items, repo, done, scale, calibration);

    const proj = getProject(projectKey)!;
    for (const est of estimates) {
      updateIssue(est.id, {
        ai_points: est.points,
        story_points: est.points,
        ai_confidence: est.confidence,
        ai_rationale: est.rationale,
        ai_votes: est.votes,
        ai_refs: est.refs,
      });
      if (proj.board_config.assignMode !== "off") {
        applyAssignment(est.id, proj);
      }
      progress++;
    }
    updateJob(jobId, { progress, log: `Estimated ${estimates.length} items in "${epic.title}"` });
  }

  updateJob(jobId, { status: "done", stage: "Complete", log: "Backlog ready" });
}

/** Compute assignee suggestions for one issue; in "auto" mode also set the assignee if it's empty. */
export function applyAssignment(issueId: number, project: Project): Issue {
  const issues = listIssues(project);
  const issue = issues.find((i) => i.id === issueId)!;
  const cands = suggestAssignees(issue, project, issues, listStatuses(project.id), getRepoSnapshot(project.id));
  const top = cands[0];
  return updateIssue(issueId, {
    ai_assignee: top?.name ?? null,
    ai_assignee_reason: explainTop(top),
    ai_assignee_candidates: cands,
    ...(project.board_config.assignMode === "auto" && top && !issue.assignee ? { assignee: top.name } : {}),
  });
}

/** Re-run planning poker for a single issue. */
export async function reestimate(issueId: number, project: Project) {
  const issues = listIssues(project);
  const issue = issues.find((i) => i.id === issueId);
  if (!issue) throw new Error("Issue not found");
  const statuses = listStatuses(project.id);
  const doneIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
  const done = issues.filter((i) => i.id !== issueId && i.status_id != null && doneIds.has(i.status_id));
  const epic = issues.find((i) => i.id === issue.parent_id);
  const [est] = await estimateItems(
    getProvider(),
    [{ id: issue.id, key: issue.key, type: issue.type, title: issue.title, description: issue.description, areas: [], epic: epic?.title ?? null }],
    getRepoSnapshot(project.id),
    done,
    project.board_config.pointScale,
    getCalibration(project.id, project.key),
  );
  return updateIssue(issueId, {
    ai_points: est.points,
    ai_confidence: est.confidence,
    ai_rationale: est.rationale,
    ai_votes: est.votes,
    ai_refs: est.refs,
    ...(issue.story_points == null ? { story_points: est.points } : {}),
  });
}
