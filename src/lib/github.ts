import "server-only";
import type { RepoPR, RepoSnapshot } from "./types";

const API = "https://api.github.com";

function headers(): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "marathon",
  };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function gh<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: headers(), cache: "no-store" });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

export function parseRepo(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\.git$/, "");
  const m = s.match(/github\.com[/:]([^/]+)\/([^/#?]+)/) ?? s.match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

const IGNORED = /(^|\/)(node_modules|dist|build|vendor|\.next|coverage|\.git)\//;

const PR_QUERY = `
query($owner: String!, $repo: String!, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: MERGED, first: 50, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title additions deletions changedFiles createdAt mergedAt
        author { login }
        labels(first: 10) { nodes { name } }
        files(first: 40) { nodes { path } }
      }
    }
  }
}`;

interface GqlPR {
  number: number;
  title: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  createdAt: string;
  mergedAt: string;
  author: { login: string } | null;
  labels: { nodes: { name: string }[] };
  files: { nodes: { path: string }[] } | null;
}

const hours = (a: string, b: string) => Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 36e5);

async function fetchPRsGraphQL(owner: string, repo: string, max: number): Promise<RepoPR[]> {
  const out: RepoPR[] = [];
  let cursor: string | null = null;
  while (out.length < max) {
    const res = await fetch(`${API}/graphql`, {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ query: PR_QUERY, variables: { owner, repo, cursor } }),
      cache: "no-store",
    });
    const data = (await res.json()) as {
      data?: { repository: { pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: GqlPR[] } } };
      errors?: { message: string }[];
    };
    if (data.errors?.length) throw new Error(`GitHub GraphQL: ${data.errors[0].message}`);
    const page = data.data!.repository.pullRequests;
    for (const n of page.nodes) {
      out.push({
        number: n.number,
        title: n.title,
        author: n.author?.login ?? null,
        additions: n.additions,
        deletions: n.deletions,
        changedFiles: n.changedFiles,
        files: n.files?.nodes.map((f) => f.path) ?? [],
        labels: n.labels.nodes.map((l) => l.name),
        createdAt: n.createdAt,
        mergedAt: n.mergedAt,
        hoursToMerge: Math.round(hours(n.createdAt, n.mergedAt) * 10) / 10,
      });
    }
    if (!page.pageInfo.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
  }
  return out.slice(0, max);
}

/** Without a token GraphQL is unavailable; REST gives titles/authors but no size stats. */
async function fetchPRsREST(owner: string, repo: string, max: number): Promise<RepoPR[]> {
  type P = { number: number; title: string; user: { login: string } | null; labels: { name: string }[]; created_at: string; merged_at: string | null };
  const list = await gh<P[]>(`/repos/${owner}/${repo}/pulls?state=closed&per_page=100&sort=updated&direction=desc`);
  return list
    .filter((p) => p.merged_at)
    .slice(0, max)
    .map((p) => ({
      number: p.number,
      title: p.title,
      author: p.user?.login ?? null,
      additions: null,
      deletions: null,
      changedFiles: null,
      files: [],
      labels: p.labels.map((l) => l.name),
      createdAt: p.created_at,
      mergedAt: p.merged_at!,
      hoursToMerge: Math.round(hours(p.created_at, p.merged_at!) * 10) / 10,
    }));
}

export async function syncRepo(owner: string, repo: string, log: (m: string) => void = () => {}): Promise<RepoSnapshot> {
  const meta = await gh<{ default_branch: string; description: string | null }>(`/repos/${owner}/${repo}`);
  log(`Repository found (default branch ${meta.default_branch})`);

  const [languages, tree, readme] = await Promise.all([
    gh<Record<string, number>>(`/repos/${owner}/${repo}/languages`).catch(() => ({})),
    gh<{ tree: { path: string; type: string }[] }>(`/repos/${owner}/${repo}/git/trees/${meta.default_branch}?recursive=1`)
      .then((t) => t.tree.filter((e) => e.type === "blob" && !IGNORED.test(e.path)).map((e) => e.path))
      .catch(() => [] as string[]),
    fetch(`${API}/repos/${owner}/${repo}/readme`, { headers: { ...headers(), Accept: "application/vnd.github.raw+json" }, cache: "no-store" })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => ""),
  ]);
  log(`Read ${tree.length} files, ${Object.keys(languages).length} languages`);

  let prs: RepoPR[];
  if (process.env.GITHUB_TOKEN) {
    prs = await fetchPRsGraphQL(owner, repo, 200);
    log(`Read ${prs.length} merged PRs with size and file stats`);
  } else {
    prs = await fetchPRsREST(owner, repo, 100);
    log(`Read ${prs.length} merged PRs (no GITHUB_TOKEN, so no size/file stats)`);
  }

  return {
    owner,
    repo,
    defaultBranch: meta.default_branch,
    description: meta.description,
    languages,
    readme: readme.slice(0, 8000),
    tree: tree.slice(0, 5000),
    prs,
    syncedAt: new Date().toISOString(),
  };
}
