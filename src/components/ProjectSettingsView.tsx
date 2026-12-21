"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { ISSUE_TYPES, STATUS_CATEGORIES, type BoardConfig, type Status, type TeamMember } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { Avatar, Button, TypeIcon, cx, typeLabel } from "./ui";

const CATEGORY_LABEL = { todo: "To do", in_progress: "In progress", done: "Done" };

export function ProjectSettingsView() {
  const { bundle, refresh } = useProject();
  const p = bundle.project;
  const cfg = p.board_config;
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);

  const saveProject = async (patch: Record<string, unknown>) => {
    setErr(null);
    try {
      await api(`/api/projects/${p.key}`, { method: "PATCH", json: patch });
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const saveCfg = (patch: Partial<BoardConfig>) => saveProject({ board_config: patch });

  return (
    <div className="max-w-4xl pb-16">
      <PageHeader title="Project settings" />
      <div className="space-y-6 px-6">
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}

        <Section title="Details">
          <div className="grid grid-cols-[1fr_2fr] gap-3">
            <div>
              <label className="label">Name</label>
              <input className="input" defaultValue={p.name} onBlur={(e) => e.target.value !== p.name && saveProject({ name: e.target.value })} />
            </div>
            <div>
              <label className="label">Description</label>
              <input className="input" defaultValue={p.description} onBlur={(e) => e.target.value !== p.description && saveProject({ description: e.target.value })} />
            </div>
          </div>
        </Section>

        <SprintsSection saveCfg={saveCfg} />

        <MilestonesSection saveCfg={saveCfg} />

        <GitHubSection />

        <StatusesSection />

        <Section title="Board & issue types">
          <div className="space-y-4">
            <div>
              <div className="label">Enabled issue types</div>
              <div className="flex flex-wrap gap-2">
                {ISSUE_TYPES.map((t) => {
                  const on = cfg.enabledTypes.includes(t);
                  return (
                    <button
                      key={t}
                      onClick={() => saveCfg({ enabledTypes: on ? cfg.enabledTypes.filter((x) => x !== t) : [...cfg.enabledTypes, t] })}
                      className={cx("flex items-center gap-1.5 rounded-md border px-2.5 py-1", on ? "border-indigo-300 bg-indigo-50" : "border-slate-200 text-slate-400")}
                    >
                      <TypeIcon type={t} className={on ? "" : "opacity-40"} /> {typeLabel(t)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="label">Card fields</div>
              <div className="flex flex-wrap gap-4">
                {(Object.keys(cfg.cardFields) as (keyof BoardConfig["cardFields"])[]).map((k) => (
                  <label key={k} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={cfg.cardFields[k]} onChange={(e) => saveCfg({ cardFields: { ...cfg.cardFields, [k]: e.target.checked } })} />
                    {{ points: "Story points", assignee: "Assignee", priority: "Priority", epic: "Epic label", aiBadge: "Suggested assignee" }[k]}
                  </label>
                ))}
              </div>
            </div>
            <div className="max-w-md">
              <label className="label">Point scale (comma separated)</label>
              <input
                className="input"
                defaultValue={cfg.pointScale.join(", ")}
                onBlur={(e) => {
                  const scale = [...new Set(e.target.value.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b);
                  if (scale.length >= 2 && scale.join() !== cfg.pointScale.join()) saveCfg({ pointScale: scale });
                }}
              />
              <p className="mt-1 text-xs text-slate-500">AI estimates snap to this scale. Default is Fibonacci.</p>
            </div>
          </div>
        </Section>

        <AssignmentSection />

        <Section title="Danger zone">
          <Button
            variant="danger"
            onClick={async () => {
              if (!confirm(`Delete project ${p.key} and all of its issues? This cannot be undone.`)) return;
              await api(`/api/projects/${p.key}`, { method: "DELETE" });
              router.push("/");
            }}
          >
            Delete project
          </Button>
        </Section>
      </div>
    </div>
  );
}

const addDays = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
export const SPRINT_PRESETS = [7, 14, 21, 28];

function SprintsSection({ saveCfg }: { saveCfg: (p: Partial<BoardConfig>) => Promise<void> }) {
  const { bundle, refresh } = useProject();
  const len = bundle.project.board_config.sprintLengthDays;
  const planned = bundle.sprints.filter((s) => s.state === "planned" && s.start_date);
  const mismatched = planned.filter((s) => s.end_date !== addDays(s.start_date!, len - 1));
  const resize = async () => {
    // Re-chain planned sprints back to back at the new length, starting where the first one starts.
    let start = planned[0]?.start_date ?? null;
    for (const s of planned) {
      const end = addDays(start!, len - 1);
      await api(`/api/sprints/${s.id}`, { method: "PATCH", json: { start_date: start, end_date: end } });
      start = addDays(end, 1);
    }
    await refresh();
  };
  return (
    <Section title="Sprints" desc="Default length for new sprints. Individual sprints can still be edited in the Backlog.">
      <div className="flex flex-wrap items-center gap-2">
        {SPRINT_PRESETS.map((d) => (
          <button
            key={d}
            onClick={() => saveCfg({ sprintLengthDays: d })}
            className={cx("rounded-md border px-3 py-1.5", len === d ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-slate-200 hover:bg-slate-50")}
          >
            {d / 7} week{d > 7 ? "s" : ""}
          </button>
        ))}
        <span className="ml-2 text-slate-500">or</span>
        <input
          type="number"
          min={1}
          max={90}
          className="input w-20"
          defaultValue={len}
          key={len}
          onBlur={(e) => {
            const v = Math.round(Number(e.target.value));
            if (v >= 1 && v <= 90 && v !== len) saveCfg({ sprintLengthDays: v });
          }}
        />
        <span className="text-slate-500">days</span>
      </div>
      {mismatched.length > 0 && (
        <div className="mt-3 flex items-center gap-3 text-slate-600">
          {mismatched.length} planned sprint{mismatched.length > 1 ? "s use" : " uses"} a different length.
          <Button size="sm" onClick={resize}>Resize planned sprints to {len} days</Button>
        </div>
      )}
    </Section>
  );
}

function MilestonesSection({ saveCfg }: { saveCfg: (p: Partial<BoardConfig>) => Promise<void> }) {
  const { bundle, refresh } = useProject();
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const counts = new Map<number, number>();
  for (const i of bundle.issues) if (i.milestone_id != null) counts.set(i.milestone_id, (counts.get(i.milestone_id) ?? 0) + 1);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api(`/api/projects/${bundle.project.key}/milestones`, { method: "POST", json: { name, due_date: due || null } });
    setName("");
    setDue("");
    await refresh();
  };
  const patch = async (id: number, json: Record<string, unknown>) => {
    await api(`/api/milestones/${id}`, { method: "PATCH", json });
    await refresh();
  };
  return (
    <Section
      title="Dates & milestones"
      desc="Sprint planning uses these to pull forward work that has to land by a date. Assign epics or individual issues to a milestone from the issue window; epic due dates count too."
    >
      <div className="mb-4 flex items-center gap-3">
        <label className="label mb-0 w-48">Project target completion</label>
        <input
          type="date"
          className="input w-44"
          value={bundle.project.board_config.targetDate ?? ""}
          onChange={(e) => saveCfg({ targetDate: e.target.value || null })}
        />
      </div>
      <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
        {bundle.milestones.map((m) => (
          <div key={m.id} className="flex items-center gap-3 px-3 py-2">
            <span className="text-indigo-600">◆</span>
            <input className="input flex-1" defaultValue={m.name} onBlur={(e) => e.target.value.trim() && e.target.value !== m.name && patch(m.id, { name: e.target.value })} />
            <input type="date" className="input w-44" value={m.due_date ?? ""} onChange={(e) => patch(m.id, { due_date: e.target.value || null })} />
            <span className="w-16 text-right text-xs text-slate-500">{counts.get(m.id) ?? 0} issues</span>
            <button
              className="text-slate-400 hover:text-red-600"
              title="Delete milestone"
              onClick={async () => {
                if (!confirm(`Delete milestone "${m.name}"? Issues keep their other fields.`)) return;
                await api(`/api/milestones/${m.id}`, { method: "DELETE" });
                await refresh();
              }}
            >
              ✕
            </button>
          </div>
        ))}
        <form onSubmit={add} className="flex items-center gap-3 px-3 py-2">
          <span className="text-slate-300">◆</span>
          <input className="input flex-1" placeholder="New milestone, e.g. Beta launch" value={name} onChange={(e) => setName(e.target.value)} />
          <input type="date" className="input w-44" value={due} onChange={(e) => setDue(e.target.value)} />
          <Button type="submit" size="sm" disabled={!name.trim()}>Add</Button>
        </form>
      </div>
    </Section>
  );
}

function Section({ title, children, desc }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="font-semibold">{title}</h2>
      {desc && <p className="mt-0.5 text-slate-500">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function GitHubSection() {
  const { bundle, refresh } = useProject();
  const p = bundle.project;
  const [repo, setRepo] = useState(p.repo_owner ? `${p.repo_owner}/${p.repo_name}` : "");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const sync = async (connect: boolean) => {
    setBusy(true);
    setErr(null);
    setLog([]);
    try {
      const r = await api<{ log: string[] }>(`/api/projects/${p.key}/github`, { method: "POST", json: connect ? { repo } : {} });
      setLog(r.log);
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Codebase (GitHub)"
      desc="Marathon reads the file tree, languages, README and merged PRs (size, files touched, author, time to merge). This grounds the PRD breakdown, calibrates story points and powers assignee suggestions."
    >
      <div className="flex gap-2">
        <input className="input max-w-md" placeholder="owner/repo or https://github.com/owner/repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
        <Button variant="primary" disabled={busy || !repo.trim() || !!bundle.repo?.demo} onClick={() => sync(true)}>
          {busy ? "Syncing…" : p.repo_owner ? "Save & resync" : "Connect"}
        </Button>
        {p.repo_owner && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              await api(`/api/projects/${p.key}/github`, { method: "DELETE" });
              setRepo("");
              await refresh();
            }}
          >
            Disconnect
          </Button>
        )}
      </div>
      {bundle.repo?.demo && (
        <div className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-amber-900">
          This is the demo project&apos;s mock codebase: a sample file tree and {bundle.repo.prCount} merged PRs. There is no GitHub repo behind it, so
          resyncing isn&apos;t available. Use Reset demo project on the Projects page to restore it.
        </div>
      )}
      {bundle.repo && (
        <div className="mt-3 text-slate-600">
          Last synced {new Date(bundle.repo.syncedAt).toLocaleString()} · {bundle.repo.fileCount} files · {bundle.repo.prCount} merged PRs ·{" "}
          {Object.keys(bundle.repo.languages).slice(0, 4).join(", ")}
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Private repos and PR size/file stats need a <code className="rounded bg-slate-100 px-1">GITHUB_TOKEN</code> in <code className="rounded bg-slate-100 px-1">.env.local</code> (a fine-grained token with read-only Contents and Pull requests access).
      </p>
      {log.length > 0 && <pre className="mt-3 rounded-md bg-slate-50 p-3 font-mono text-xs text-slate-600">{log.join("\n")}</pre>}
      {err && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
    </Section>
  );
}

function StatusesSection() {
  const { bundle, refresh } = useProject();
  const p = bundle.project;
  const cfg = p.board_config;
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Status["category"]>("in_progress");
  const [err, setErr] = useState<string | null>(null);

  const call = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const move = (idx: number, dir: -1 | 1) => {
    const ids = bundle.statuses.map((s) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void call(() => api(`/api/projects/${p.key}/statuses`, { method: "PUT", json: { order: ids } }));
  };
  const patch = (id: number, body: Partial<Status>) => call(() => api(`/api/statuses/${id}`, { method: "PATCH", json: body }));

  return (
    <Section title="Workflow statuses" desc="Statuses are the board's columns. The category decides what counts as done for dashboards and burnup.">
      <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
        {bundle.statuses.map((s, idx) => {
          const hidden = cfg.hiddenStatusIds.includes(s.id);
          const count = bundle.issues.filter((i) => i.status_id === s.id).length;
          return (
            <div key={s.id} className="flex items-center gap-2 px-3 py-2">
              <div className="flex flex-col text-[10px] leading-none text-slate-400">
                <button onClick={() => move(idx, -1)} className="hover:text-slate-700" aria-label="Move up">▲</button>
                <button onClick={() => move(idx, 1)} className="hover:text-slate-700" aria-label="Move down">▼</button>
              </div>
              <input type="color" value={s.color} onChange={(e) => patch(s.id, { color: e.target.value })} className="h-7 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent" />
              <input className="input max-w-48" defaultValue={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && patch(s.id, { name: e.target.value.trim() })} />
              <select className="input w-32" value={s.category} onChange={(e) => patch(s.id, { category: e.target.value as Status["category"] })}>
                {STATUS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
                ))}
              </select>
              <input
                className="input w-24"
                type="number"
                min={0}
                placeholder="WIP limit"
                defaultValue={s.wip_limit ?? ""}
                onBlur={(e) => patch(s.id, { wip_limit: e.target.value === "" ? null : Number(e.target.value) })}
              />
              <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-slate-500">
                <input
                  type="checkbox"
                  checked={!hidden}
                  onChange={() =>
                    call(() =>
                      api(`/api/projects/${p.key}`, {
                        method: "PATCH",
                        json: { board_config: { hiddenStatusIds: hidden ? cfg.hiddenStatusIds.filter((x) => x !== s.id) : [...cfg.hiddenStatusIds, s.id] } },
                      }),
                    )
                  }
                />
                On board
              </label>
              <span className="ml-auto whitespace-nowrap text-xs text-slate-400">{count} issues</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={bundle.statuses.length <= 1}
                onClick={() => {
                  const other = bundle.statuses.find((x) => x.id !== s.id)!;
                  if (count && !confirm(`Delete "${s.name}"? Its ${count} issues move to "${other.name}".`)) return;
                  void call(() => api(`/api/statuses/${s.id}?moveTo=${other.id}`, { method: "DELETE" }));
                }}
              >
                ✕
              </Button>
            </div>
          );
        })}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void call(() => api(`/api/projects/${p.key}/statuses`, { method: "POST", json: { name: name.trim(), category } }));
          setName("");
        }}
      >
        <input className="input max-w-56" placeholder="New status, e.g. QA" value={name} onChange={(e) => setName(e.target.value)} />
        <select className="input w-36" value={category} onChange={(e) => setCategory(e.target.value as Status["category"])}>
          {STATUS_CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
          ))}
        </select>
        <Button type="submit">Add status</Button>
      </form>
      {err && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
    </Section>
  );
}

function AssignmentSection() {
  const { bundle, refresh } = useProject();
  const p = bundle.project;
  const cfg = p.board_config;
  const [name, setName] = useState("");
  const [gh, setGh] = useState("");

  const save = async (patch: Partial<BoardConfig>) => {
    await api(`/api/projects/${p.key}`, { method: "PATCH", json: { board_config: patch } });
    await refresh();
  };
  const setTeam = (team: TeamMember[]) => save({ team });

  return (
    <Section
      title="Assignment"
      desc="Suggestions score each teammate on work they've completed here (similar titles, labels, same epic) and their merged PRs in the code areas the item likely touches, minus a little for current workload."
    >
      <div className="flex gap-2">
        {(["off", "suggest", "auto"] as const).map((m) => (
          <button
            key={m}
            onClick={() => save({ assignMode: m })}
            className={cx("rounded-md border px-3 py-2 text-left", cfg.assignMode === m ? "border-indigo-400 bg-indigo-50" : "border-slate-200 hover:bg-slate-50")}
          >
            <div className="font-medium">{m === "off" ? "Off" : m === "suggest" ? "Suggest" : "Auto-assign"}</div>
            <div className="text-xs text-slate-500">
              {m === "off" ? "No recommendations" : m === "suggest" ? "Show a recommended assignee to accept" : "Assign new items to the top match"}
            </div>
          </button>
        ))}
      </div>

      <div className="mt-5">
        <div className="label">Team members</div>
        <p className="mb-2 text-xs text-slate-500">
          Map each person to their GitHub login so their PR history counts. With no team listed, recent PR authors from the connected repo are used.
        </p>
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {cfg.team.map((m, idx) => (
            <div key={idx} className="flex items-center gap-2 px-3 py-2">
              <Avatar name={m.name} />
              <span className="w-40 truncate font-medium">{m.name}</span>
              <span className="text-slate-500">{m.github ? `@${m.github}` : "no GitHub login"}</span>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setTeam(cfg.team.filter((_, i) => i !== idx))}>
                Remove
              </Button>
            </div>
          ))}
          {cfg.team.length === 0 && <div className="px-3 py-3 text-slate-400">No team members yet.</div>}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void setTeam([...cfg.team, { name: name.trim(), github: gh.trim().replace(/^@/, "") || null }]);
            setName("");
            setGh("");
          }}
        >
          <input className="input max-w-48" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input max-w-48" placeholder="GitHub login" value={gh} onChange={(e) => setGh(e.target.value)} />
          <Button type="submit">Add member</Button>
        </form>
      </div>
    </Section>
  );
}
