// Shared between client and server.

export const ISSUE_TYPES = ["epic", "story", "task", "bug", "subtask"] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const PRIORITIES = ["highest", "high", "medium", "low", "lowest"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUS_CATEGORIES = ["todo", "in_progress", "done"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

export const FIBONACCI = [0, 1, 2, 3, 5, 8, 13, 21] as const;

export const SWIMLANES = ["none", "epic", "assignee", "priority", "type"] as const;
export type Swimlane = (typeof SWIMLANES)[number];

export interface BoardConfig {
  swimlane: Swimlane;
  hiddenStatusIds: number[];
  enabledTypes: IssueType[];
  cardFields: { points: boolean; assignee: boolean; priority: boolean; epic: boolean; aiBadge: boolean };
  pointScale: number[];
  /** auto = apply the top suggested assignee; suggest = only show it */
  assignMode: "off" | "suggest" | "auto";
  /** Default length for new sprints, in days. */
  sprintLengthDays: number;
  /** Anticipated completion date for the whole project (YYYY-MM-DD). */
  targetDate: string | null;
  /** People who can be assigned, mapped to their GitHub logins. */
  team: TeamMember[];
}

export interface TeamMember {
  name: string;
  github: string | null;
}

export const DEFAULT_BOARD_CONFIG: BoardConfig = {
  swimlane: "none",
  hiddenStatusIds: [],
  enabledTypes: [...ISSUE_TYPES],
  cardFields: { points: true, assignee: true, priority: true, epic: true, aiBadge: true },
  pointScale: [...FIBONACCI],
  assignMode: "suggest",
  sprintLengthDays: 14,
  targetDate: null,
  team: [],
};

export interface Project {
  id: number;
  key: string;
  name: string;
  description: string;
  repo_owner: string | null;
  repo_name: string | null;
  board_config: BoardConfig;
  created_at: string;
}

export interface Status {
  id: number;
  project_id: number;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wip_limit: number | null;
}

export interface AssigneeCandidate {
  name: string;
  score: number;
  appScore: number;
  prScore: number;
  reasons: string[];
}

export interface PokerVote {
  persona: string;
  points: number;
  reason: string;
}

export interface Issue {
  id: number;
  project_id: number;
  num: number;
  key: string;
  type: IssueType;
  title: string;
  description: string;
  status_id: number | null;
  priority: Priority;
  assignee: string | null;
  labels: string[];
  parent_id: number | null;
  sprint_id: number | null;
  milestone_id: number | null;
  /** Issue ids that must be done before this one (blocked by). */
  blocked_by: number[];
  /** Issue ids this one is blocking. */
  blocks: number[];
  /** How many closed sprints this issue was carried out of unfinished. */
  carryovers: number;
  story_points: number | null;
  ai_points: number | null;
  ai_confidence: number | null;
  ai_rationale: string | null;
  ai_votes: PokerVote[] | null;
  ai_refs: string[] | null;
  ai_assignee: string | null;
  ai_assignee_reason: string | null;
  ai_assignee_candidates: AssigneeCandidate[] | null;
  start_date: string | null;
  due_date: string | null;
  position: number;
  source_doc_id: number | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface RepoPR {
  number: number;
  title: string;
  author: string | null;
  additions: number | null;
  deletions: number | null;
  changedFiles: number | null;
  files: string[];
  labels: string[];
  createdAt: string;
  mergedAt: string;
  hoursToMerge: number;
}

export interface RepoSnapshot {
  owner: string;
  repo: string;
  defaultBranch: string;
  description: string | null;
  languages: Record<string, number>;
  readme: string;
  tree: string[];
  prs: RepoPR[];
  syncedAt: string;
  /** Mock snapshot from the demo project; there is no GitHub repo behind it. */
  demo?: boolean;
}

export interface Job {
  id: string;
  project_id: number;
  doc_id: number | null;
  status: "queued" | "running" | "done" | "error";
  stage: string;
  progress: number;
  total: number;
  log: string[];
  error: string | null;
  created_at: string;
}

export type SprintState = "planned" | "active" | "closed";

export interface Sprint {
  id: number;
  project_id: number;
  name: string;
  goal: string;
  state: SprintState;
  start_date: string | null;
  end_date: string | null;
  committed_points: number | null;
  completed_points: number | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface Velocity {
  /** Average completed points over the last (up to) 3 closed sprints, or null with no history. */
  average: number | null;
  sprints: { id: number; name: string; committed: number; completed: number }[];
}

export interface Milestone {
  id: number;
  project_id: number;
  name: string;
  due_date: string | null;
  description: string;
}

export interface SourceDoc {
  id: number;
  filename: string;
  created_at: string;
}

export interface ProjectBundle {
  project: Project;
  statuses: Status[];
  issues: Issue[];
  sprints: Sprint[];
  milestones: Milestone[];
  documents: SourceDoc[];
  velocity: Velocity;
  repo: { syncedAt: string; prCount: number; fileCount: number; languages: Record<string, number>; demo: boolean } | null;
}

export type AIProviderName = "claude" | "openai" | "demo";

export interface AppSettings {
  aiProvider: AIProviderName;
  claudeModel: string;
  openaiModel: string;
  configured: { anthropic: boolean; openai: boolean; github: boolean };
}

// ---------- Sprint planning ----------

export interface SuggestedPick {
  id: number;
  key: string;
  title: string;
  points: number | null;
  priority: Priority;
  assignee: string | null;
  reason: string;
  /** Nearest deadline this item counts toward, if any. */
  deadline: string | null;
}

export interface PersonPlan {
  name: string;
  capacity: number | null;
  carryIn: number;
  /** Points already scheduled in the target sprint before this suggestion. */
  existing: number;
  planned: number;
}

export interface SprintSuggestion {
  provider: "claude" | "openai" | "heuristic";
  target: { id: number | null; name: string; start_date: string; end_date: string };
  capacity: number;
  carryInPoints: number;
  carryInIds: number[];
  existingPoints: number;
  picks: SuggestedPick[];
  people: PersonPlan[];
  summary: string;
  warnings: string[];
  leftOut: { key: string; reason: string }[];
}
