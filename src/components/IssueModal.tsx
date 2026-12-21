"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ISSUE_TYPES, PRIORITIES, type Issue, type RepoPR } from "@/lib/types";
import { useProject } from "./ProjectShell";
import { SourceDocTag } from "./SourceDoc";
import { Avatar, Button, Modal, Points, PriorityIcon, TypeIcon, cx, typeLabel } from "./ui";

export function teamNames(bundle: ReturnType<typeof useProject>["bundle"]): string[] {
  const s = new Set<string>(bundle.project.board_config.team.map((m) => m.name));
  for (const i of bundle.issues) if (i.assignee) s.add(i.assignee);
  return [...s].sort();
}

export function IssueModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { bundle, byId, epics, patchIssue, refresh, openIssue } = useProject();
  const issue = byId.get(id);
  const [title, setTitle] = useState(issue?.title ?? "");
  const [desc, setDesc] = useState(issue?.description ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setTitle(issue?.title ?? "");
    setDesc(issue?.description ?? "");
  }, [issue?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!issue) return null;
  const set = (patch: Partial<Issue>) => patchIssue(issue.id, patch).catch((e) => setErr(e.message));
  const children = bundle.issues.filter((i) => i.parent_id === issue.id);
  const parent = issue.parent_id ? byId.get(issue.parent_id) : null;
  const scale = bundle.project.board_config.pointScale;
  const team = teamNames(bundle);

  const run = async (label: string, path: string) => {
    setBusy(label);
    setErr(null);
    try {
      await api(path, { method: "POST" });
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} width={980}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
        {parent && (
          <>
            <button className="flex items-center gap-1 hover:text-indigo-600" onClick={() => openIssue(parent.id)}>
              <TypeIcon type={parent.type} /> {parent.key}
            </button>
            <span>/</span>
          </>
        )}
        <TypeIcon type={issue.type} />
        <span className="font-medium text-slate-700">{issue.key}</span>
        <SourceDocTag issue={issue} />
        <div className="ml-auto flex gap-1">
          <Button
            size="sm"
            variant="danger"
            onClick={async () => {
              if (!confirm(`Delete ${issue.key}? This cannot be undone.`)) return;
              await api(`/api/issues/${issue.id}`, { method: "DELETE" });
              onClose();
              await refresh();
            }}
          >
            Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            ✕
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_300px]">
        <div className="space-y-5 p-5">
          <input
            className="w-full rounded-md px-1 py-1 text-xl font-semibold outline-none hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title !== issue.title && set({ title })}
          />
          <div>
            <div className="label">Description</div>
            <textarea
              className="input min-h-44 font-[inherit] leading-relaxed"
              value={desc}
              placeholder="Add a description…"
              onChange={(e) => setDesc(e.target.value)}
              onBlur={() => desc !== issue.description && set({ description: desc })}
            />
          </div>

          {issue.type !== "epic" && (
            <section className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
              <div className="mb-2 flex items-center justify-between">
                <div className="font-medium text-indigo-900">✦ AI planning poker</div>
                <div className="flex gap-1">
                  {issue.ai_points != null && issue.story_points !== issue.ai_points && (
                    <Button size="sm" onClick={() => set({ story_points: issue.ai_points })}>
                      Use {issue.ai_points} pts
                    </Button>
                  )}
                  <Button size="sm" disabled={!!busy} onClick={() => run("estimate", `/api/issues/${issue.id}/estimate`)}>
                    {busy === "estimate" ? "Estimating…" : issue.ai_points == null ? "Estimate" : "Re-estimate"}
                  </Button>
                </div>
              </div>
              {issue.ai_points == null ? (
                <p className="text-slate-500">No AI estimate yet.</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-baseline gap-3">
                    <span className="text-2xl font-semibold text-indigo-700">{issue.ai_points}</span>
                    <span className="text-slate-500">points · {Math.round((issue.ai_confidence ?? 0) * 100)}% confidence</span>
                  </div>
                  {issue.ai_rationale && <p className="leading-relaxed text-slate-700">{issue.ai_rationale}</p>}
                  {issue.ai_votes && (
                    <div className="grid grid-cols-3 gap-2">
                      {issue.ai_votes.map((v) => (
                        <div key={v.persona} className="rounded-md border border-slate-200 bg-white p-2.5">
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            {v.persona}
                            <span className="grid h-6 w-5 place-items-center rounded border border-slate-300 bg-slate-50 font-semibold text-slate-800">
                              {v.points}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-snug text-slate-600">{v.reason}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {issue.ai_refs && issue.ai_refs.length > 0 && (
                    <div className="text-xs text-slate-500">Evidence: {issue.ai_refs.join(", ")}</div>
                  )}
                </div>
              )}
            </section>
          )}

          {issue.type === "epic" && (
            <section>
              <div className="label">
                Child items ({children.length}) · {children.reduce((a, c) => a + (c.story_points ?? 0), 0)} points
              </div>
              <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {children.map((c) => (
                  <button key={c.id} onClick={() => openIssue(c.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50">
                    <TypeIcon type={c.type} />
                    <span className="w-16 shrink-0 text-xs text-slate-500">{c.key}</span>
                    <span className="flex-1 truncate">{c.title}</span>
                    <Points issue={c} />
                  </button>
                ))}
                {children.length === 0 && <div className="px-3 py-3 text-slate-400">No child items.</div>}
              </div>
            </section>
          )}
          {issue.type !== "epic" && <Dependencies issue={issue} onError={setErr} />}
          <LinkedPRs issue={issue} />
          {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        </div>

        <div className="space-y-4 border-l border-slate-100 bg-slate-50/60 p-5">
          <Field label="Status">
            <select className="input" value={issue.status_id ?? ""} onChange={(e) => set({ status_id: Number(e.target.value) })}>
              {bundle.statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Assignee">
            <div className="flex items-center gap-2">
              <Avatar name={issue.assignee} />
              <input
                className="input"
                list="team-list"
                defaultValue={issue.assignee ?? ""}
                key={issue.assignee ?? ""}
                placeholder="Unassigned"
                onBlur={(e) => e.target.value !== (issue.assignee ?? "") && set({ assignee: e.target.value.trim() || null })}
              />
              <datalist id="team-list">
                {team.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
          </Field>

          {issue.type !== "epic" && bundle.project.board_config.assignMode !== "off" && (
            <div className="rounded-md border border-slate-200 bg-white p-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Suggested assignee</span>
                <button className="text-xs text-indigo-600 hover:underline" disabled={!!busy} onClick={() => run("assign", `/api/issues/${issue.id}/assign`)}>
                  {busy === "assign" ? "…" : "Recompute"}
                </button>
              </div>
              {issue.ai_assignee ? (
                <>
                  <div className="flex items-center gap-2">
                    <Avatar name={issue.ai_assignee} />
                    <span className="font-medium">{issue.ai_assignee}</span>
                    {issue.assignee !== issue.ai_assignee && (
                      <Button size="sm" className="ml-auto" onClick={() => set({ assignee: issue.ai_assignee })}>
                        Assign
                      </Button>
                    )}
                  </div>
                  {issue.ai_assignee_reason && <p className="mt-1.5 text-xs leading-snug text-slate-600">Why: {issue.ai_assignee_reason}</p>}
                  {issue.ai_assignee_candidates && issue.ai_assignee_candidates.length > 1 && (
                    <details className="mt-2 text-xs text-slate-500">
                      <summary className="cursor-pointer">Other candidates</summary>
                      <ul className="mt-1 space-y-1">
                        {issue.ai_assignee_candidates.slice(1).map((c) => (
                          <li key={c.name}>
                            <button className="font-medium text-slate-700 hover:text-indigo-600" onClick={() => set({ assignee: c.name })}>
                              {c.name}
                            </button>{" "}
                            · score {c.score} {c.reasons.length > 0 && `· ${c.reasons[0]}`}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500">Add team members in project settings, connect a repo, or click Recompute.</p>
              )}
            </div>
          )}

          <Field label="Type">
            <select className="input" value={issue.type} onChange={(e) => set({ type: e.target.value as Issue["type"] })}>
              {ISSUE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Priority">
            <div className="flex items-center gap-2">
              <PriorityIcon priority={issue.priority} />
              <select className="input" value={issue.priority} onChange={(e) => set({ priority: e.target.value as Issue["priority"] })}>
                {PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
          </Field>
          {issue.type !== "epic" && (
            <>
              <Field label="Story points">
                <select
                  className="input"
                  value={issue.story_points ?? ""}
                  onChange={(e) => set({ story_points: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">None</option>
                  {scale.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={issue.type === "subtask" ? "Parent" : "Epic"}>
                <select
                  className="input"
                  value={issue.parent_id ?? ""}
                  onChange={(e) => set({ parent_id: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">None</option>
                  {(issue.type === "subtask" ? bundle.issues.filter((i) => i.type !== "epic" && i.type !== "subtask") : epics).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.key} {e.title}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {issue.type !== "epic" && (
            <Field label="Sprint">
              <select
                className="input"
                value={issue.sprint_id ?? ""}
                onChange={(e) => set({ sprint_id: e.target.value === "" ? null : Number(e.target.value) })}
              >
                <option value="">Backlog</option>
                {bundle.sprints
                  .filter((s) => s.state !== "closed" || s.id === issue.sprint_id)
                  .map((s) => (
                    <option key={s.id} value={s.id} disabled={s.state === "closed"}>
                      {s.name}
                      {s.state === "active" ? " (active)" : s.state === "closed" ? " (closed)" : ""}
                    </option>
                  ))}
              </select>
              {issue.carryovers > 0 && <p className="mt-1 text-xs text-amber-700">↻ Carried over from {issue.carryovers} sprint(s) unfinished</p>}
            </Field>
          )}
          {(bundle.milestones.length > 0 || issue.milestone_id != null) && (
            <Field label="Milestone">
              <select className="input" value={issue.milestone_id ?? ""} onChange={(e) => set({ milestone_id: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">None</option>
                {bundle.milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.due_date ? ` · ${m.due_date}` : ""}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Start">
              <input type="date" className="input" value={issue.start_date ?? ""} onChange={(e) => set({ start_date: e.target.value || null })} />
            </Field>
            <Field label="Due">
              <input type="date" className="input" value={issue.due_date ?? ""} onChange={(e) => set({ due_date: e.target.value || null })} />
            </Field>
          </div>
          <Field label="Labels (comma separated)">
            <input
              className="input"
              defaultValue={issue.labels.join(", ")}
              key={issue.labels.join(",")}
              onBlur={(e) => {
                const labels = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
                if (labels.join(",") !== issue.labels.join(",")) set({ labels });
              }}
            />
          </Field>
          <div className="pt-2 text-xs leading-relaxed text-slate-400">
            Created {new Date(issue.created_at + "Z").toLocaleString()}
            <br />
            Updated {new Date(issue.updated_at + "Z").toLocaleString()}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Dependencies({ issue, onError }: { issue: Issue; onError: (e: string | null) => void }) {
  const { bundle, byId, openIssue, refresh } = useProject();
  const [kind, setKind] = useState<"blockedBy" | "blocks">("blockedBy");
  const [target, setTarget] = useState("");
  const doneIds = new Set(bundle.statuses.filter((s) => s.category === "done").map((s) => s.id));
  const linked = new Set([...issue.blocked_by, ...issue.blocks, issue.id]);
  const options = bundle.issues.filter((i) => i.type !== "epic" && !linked.has(i.id));

  const add = async () => {
    if (!target) return;
    onError(null);
    try {
      await api(`/api/issues/${issue.id}/links`, { method: "POST", json: { [kind]: Number(target) } });
      setTarget("");
      await refresh();
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const remove = async (k: "blockedBy" | "blocks", other: number) => {
    await api(`/api/issues/${issue.id}/links?${k}=${other}`, { method: "DELETE" });
    await refresh();
  };
  const row = (k: "blockedBy" | "blocks", id: number) => {
    const o = byId.get(id);
    if (!o) return null;
    const done = o.status_id != null && doneIds.has(o.status_id);
    return (
      <div key={`${k}${id}`} className="group flex items-center gap-2 px-3 py-1.5">
        <span className={cx("w-20 shrink-0 text-xs", k === "blockedBy" && !done ? "font-medium text-red-600" : "text-slate-500")}>
          {k === "blockedBy" ? "Blocked by" : "Blocks"}
        </span>
        <button onClick={() => openIssue(o.id)} className={cx("flex min-w-0 flex-1 items-center gap-2 text-left hover:text-indigo-700", done && "text-slate-400 line-through")}>
          <TypeIcon type={o.type} /> <span className="text-xs text-slate-500">{o.key}</span> <span className="truncate">{o.title}</span>
        </button>
        <button onClick={() => remove(k, id)} className="text-slate-300 opacity-0 hover:text-red-600 group-hover:opacity-100" title="Remove dependency">✕</button>
      </div>
    );
  };

  return (
    <section>
      <div className="label">Dependencies</div>
      <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
        {issue.blocked_by.map((id) => row("blockedBy", id))}
        {issue.blocks.map((id) => row("blocks", id))}
        <div className="flex items-center gap-2 p-2">
          <select className="input w-32 shrink-0" value={kind} onChange={(e) => setKind(e.target.value as "blockedBy" | "blocks")}>
            <option value="blockedBy">Blocked by</option>
            <option value="blocks">Blocks</option>
          </select>
          <select className="input min-w-0 flex-1" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Pick an issue…</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>{o.key} · {o.title}</option>
            ))}
          </select>
          <Button size="sm" disabled={!target} onClick={add}>Add</Button>
        </div>
      </div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="label">{label}</div>
      {children}
    </div>
  );
}

type LinkedPR = RepoPR & { issueKey: string | null };

/** Merged PRs whose title mentions this issue's key (or, for an epic, its children's keys). */
function LinkedPRs({ issue }: { issue: Issue }) {
  const { bundle } = useProject();
  const [data, setData] = useState<{ prs: LinkedPR[]; repo: { owner: string; repo: string; demo: boolean } | null } | null>(null);
  useEffect(() => {
    let live = true;
    void api<{ prs: LinkedPR[]; repo: { owner: string; repo: string; demo: boolean } | null }>(`/api/issues/${issue.id}/prs`)
      .then((d) => live && setData(d))
      .catch(() => live && setData({ prs: [], repo: null }));
    return () => {
      live = false;
    };
  }, [issue.id]);
  if (!bundle.repo || !data) return null;
  const { prs, repo } = data;
  const isEpic = issue.type === "epic";
  return (
    <section>
      <div className="label">
        Pull requests{prs.length > 0 && <span className="ml-1 font-normal normal-case text-slate-400">· {prs.length} merged</span>}
      </div>
      {prs.length === 0 ? (
        <div className="rounded-md border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
          No merged PRs mention {isEpic ? "this epic's items" : <code className="rounded bg-slate-100 px-1">{issue.key}</code>} yet. Put the key in a PR title to link it.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {prs.slice(0, 12).map((p) => {
            const title = p.title.replace(new RegExp(`^\\[?${p.issueKey ?? "@@"}\\]?:?\\s*`, "i"), "");
            const body = (
              <>
                <span className="w-12 shrink-0 font-mono text-xs text-slate-500">#{p.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {isEpic && p.issueKey && <span className="mr-1.5 text-xs text-slate-500">{p.issueKey}</span>}
                    {title}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {p.author ?? "unknown"} · merged {new Date(p.mergedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} ·{" "}
                    {p.hoursToMerge < 24 ? `${Math.round(p.hoursToMerge)}h` : `${Math.round(p.hoursToMerge / 24)}d`} to merge
                    {p.changedFiles != null && ` · ${p.changedFiles} files`}
                  </span>
                </span>
                {p.additions != null && (
                  <span className="shrink-0 whitespace-nowrap font-mono text-xs">
                    <span className="text-emerald-700">+{p.additions}</span> <span className="text-red-700">−{p.deletions ?? 0}</span>
                  </span>
                )}
              </>
            );
            return repo && !repo.demo ? (
              <a
                key={p.number}
                href={`https://github.com/${repo.owner}/${repo.repo}/pull/${p.number}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50"
              >
                {body}
              </a>
            ) : (
              <div key={p.number} className="flex items-center gap-2 px-3 py-2" title={p.files.join("\n")}>
                {body}
              </div>
            );
          })}
          {prs.length > 12 && <div className="px-3 py-1.5 text-xs text-slate-500">+{prs.length - 12} more</div>}
        </div>
      )}
    </section>
  );
}
