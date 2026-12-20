"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Issue, SprintSuggestion } from "@/lib/types";
import type { Deadline, PersonStats, PlanningContext, SprintForecast } from "@/lib/planning";
import { PageHeader, useProject } from "./ProjectShell";
import { BlockedBadge } from "./deps";
import { fmtDate } from "./SprintDialogs";
import { Avatar, Button, PriorityIcon, TypeIcon, cx } from "./ui";

type Ctx = Omit<PlanningContext, "backlog"> & { backlog: number[] };

export function PlanningView() {
  const { bundle, refresh } = useProject();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [capacity, setCapacity] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<SprintSuggestion | null>(null);
  const [applied, setApplied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setCtx(await api<Ctx>(`/api/projects/${bundle.project.key}/planning`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [bundle.project.key]);
  // Reload whenever the bundle changes (issue edits, sprint changes).
  useEffect(() => {
    void load();
  }, [load, bundle]);

  const suggest = async () => {
    setBusy(true);
    setErr(null);
    setApplied(null);
    try {
      setPlan(
        await api<SprintSuggestion>(`/api/projects/${bundle.project.key}/planning/suggest`, {
          method: "POST",
          json: { capacity: capacity ? Number(capacity) : undefined },
        }),
      );
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!ctx) return <PageHeader title="Sprint planning" />;
  const noCapacity = ctx.capacity == null && !capacity;

  return (
    <div className="pb-16">
      <PageHeader title="Sprint planning">
        <label className="flex items-center gap-2 text-slate-500" title="Override the capacity used for the next sprint">
          Capacity
          <input
            type="number"
            min={1}
            className="input"
            style={{ width: 80 }}
            placeholder={ctx.capacity != null ? String(ctx.capacity) : "pts"}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </label>
        <Button variant="primary" disabled={busy || noCapacity} onClick={suggest} title={noCapacity ? "Enter a capacity: there's no velocity yet" : undefined}>
          {busy ? "Planning…" : "✦ Suggest next sprint"}
        </Button>
      </PageHeader>

      <div className="space-y-5 px-6">
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        {applied && (
          <div className="flex items-center gap-3 rounded-md bg-emerald-50 px-3 py-2 text-emerald-800">
            {applied}
            <Link className="font-medium underline" href={`/p/${bundle.project.key}/backlog`}>Open the backlog</Link>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          <ForecastCard f={ctx.active} />
          <NextSprintCard ctx={ctx} capacityOverride={capacity ? Number(capacity) : null} />
          <DeadlinesCard deadlines={ctx.deadlines} />
        </div>

        {busy && (
          <div className="card flex items-center gap-3 p-5 text-slate-600">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
            Weighing velocity, carry-over, deadlines, dependencies and each person&apos;s load… AI planning usually takes 30–90 seconds.
          </div>
        )}
        {plan && !busy && (
          <SuggestionPanel
            plan={plan}
            onDiscard={() => setPlan(null)}
            onApplied={async (msg) => {
              setPlan(null);
              setApplied(msg);
              await refresh();
            }}
          />
        )}

        <div className="grid gap-5 xl:grid-cols-2">
          <CurrentByAssignee ctx={ctx} />
          <TopBacklog ids={ctx.backlog} deadlines={ctx.deadlines} />
        </div>

        <TeamTable people={ctx.people} plan={plan} />
      </div>
    </div>
  );
}

// ---------- Summary cards ----------

function ForecastCard({ f }: { f: SprintForecast | null }) {
  if (!f)
    return (
      <div className="card p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Current sprint</div>
        <p className="mt-2 text-slate-500">No active sprint. Start one from the Backlog to get a forecast.</p>
      </div>
    );
  const max = Math.max(f.totalPoints, 1);
  const left = Math.max(0, f.totalDays - f.elapsedDays);
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Current sprint</div>
        <div className="text-xs text-slate-500">{left} day{left === 1 ? "" : "s"} left</div>
      </div>
      <div className="mt-1 font-semibold">{f.sprint.name}</div>
      <div className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200">
        <div className="absolute inset-y-0 left-0 bg-indigo-300" style={{ width: `${((f.donePoints + f.inProgressPoints) / max) * 100}%` }} />
        <div className="absolute inset-y-0 left-0 bg-indigo-600" style={{ width: `${(f.donePoints / max) * 100}%` }} />
        <div className="absolute inset-y-0 w-0.5 bg-slate-800" style={{ left: `calc(${(f.projectedDone / max) * 100}% - 1px)` }} title="Projected finish" />
      </div>
      <div className="mt-1.5 flex gap-3 text-xs text-slate-500">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-indigo-600" />{f.donePoints} done</span>
        <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-indigo-300" />{f.inProgressPoints} in progress</span>
        <span>of {f.totalPoints} pts</span>
      </div>
      <div className={cx("mt-3 rounded-md px-2.5 py-1.5", f.onTrack ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>
        {f.onTrack ? "On track to finish everything" : `~${f.projectedCarry} pts (${f.likelyCarryIds.length} items) likely to carry over`}
      </div>
      <p className="mt-2 text-xs text-slate-500">Projected {f.projectedDone} pts from {f.basis}.</p>
    </div>
  );
}

function NextSprintCard({ ctx, capacityOverride }: { ctx: Ctx; capacityOverride: number | null }) {
  const cap = capacityOverride ?? ctx.capacity;
  const carry = ctx.active?.projectedCarry ?? 0;
  const committed = carry + ctx.next.existingPoints;
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Next sprint</div>
      <div className="mt-1 font-semibold">
        {ctx.next.name}
        {ctx.next.id == null && <span className="ml-2 text-xs font-normal text-slate-500">(created when you apply a plan)</span>}
      </div>
      <div className="text-xs text-slate-500">
        {fmtDate(ctx.next.start_date)} – {fmtDate(ctx.next.end_date)} · {ctx.next.lengthDays} days
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-md bg-slate-50 py-2">
          <dt className="text-[11px] text-slate-500">Capacity</dt>
          <dd className="text-lg font-semibold">{cap ?? "–"}</dd>
        </div>
        <div className="rounded-md bg-slate-50 py-2">
          <dt className="text-[11px] text-slate-500">Carry-in</dt>
          <dd className="text-lg font-semibold">{carry}</dd>
        </div>
        <div className="rounded-md bg-slate-50 py-2">
          <dt className="text-[11px] text-slate-500">Scheduled</dt>
          <dd className="text-lg font-semibold">{ctx.next.existingPoints}</dd>
        </div>
        <div className="rounded-md bg-indigo-50 py-2">
          <dt className="text-[11px] text-indigo-700" title="Capacity minus carry-in and already scheduled work">Room</dt>
          <dd className="text-lg font-semibold text-indigo-800">{cap != null ? Math.max(0, Math.round(cap - committed)) : "–"}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-slate-500">
        {capacityOverride != null ? "Using your capacity override." : ctx.capacityBasis.charAt(0).toUpperCase() + ctx.capacityBasis.slice(1) + "."}
        {ctx.completionRate != null && ` The team delivers ${Math.round(ctx.completionRate * 100)}% of what it commits.`}
      </p>
    </div>
  );
}

function DeadlinesCard({ deadlines }: { deadlines: Deadline[] }) {
  const { bundle } = useProject();
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Deadlines</div>
      {deadlines.length === 0 ? (
        <p className="mt-2 text-slate-500">
          No milestones or due dates on open work.{" "}
          <Link className="text-indigo-600 hover:underline" href={`/p/${bundle.project.key}/settings`}>Add milestones</Link> or epic due dates so planning can pull that work forward.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {deadlines.slice(0, 5).map((d) => (
            <li key={`${d.kind}${d.id}`} className="flex items-start gap-2">
              <span className={cx("mt-0.5", d.kind === "milestone" ? "text-indigo-600" : d.kind === "epic" ? "text-violet-600" : "text-slate-700")}>
                {d.kind === "milestone" ? "◆" : d.kind === "epic" ? "⚡" : "⚑"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{d.name}</div>
                <div className="text-xs text-slate-500">
                  {fmtDate(d.due_date)} · {d.remainingPoints} pts left · {d.sprintsLeft === 0 ? "past due" : `${d.sprintsLeft} sprint${d.sprintsLeft > 1 ? "s" : ""}, needs ${d.neededPerSprint}/sprint`}
                </div>
              </div>
              {d.atRisk && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">At risk</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Columns ----------

function IssueLine({ issue, right, muted }: { issue: Issue; right?: React.ReactNode; muted?: boolean }) {
  const { openIssue, bundle } = useProject();
  const status = bundle.statuses.find((s) => s.id === issue.status_id);
  return (
    <div className={cx("flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50/80", muted && "opacity-70")}>
      <TypeIcon type={issue.type} />
      <span className="w-16 shrink-0 text-xs text-slate-500">{issue.key}</span>
      <button className="min-w-0 flex-1 truncate text-left hover:text-indigo-700" onClick={() => openIssue(issue.id)}>{issue.title}</button>
      <BlockedBadge issue={issue} />
      {right}
      <PriorityIcon priority={issue.priority} />
      {status && (
        <span className="w-20 truncate rounded px-1.5 py-0.5 text-center text-[11px] font-medium" style={{ background: `${status.color}22`, color: status.color }}>
          {status.name}
        </span>
      )}
      <span className="w-8 text-right text-xs font-semibold text-slate-700">{issue.story_points ?? "–"}</span>
    </div>
  );
}

function CurrentByAssignee({ ctx }: { ctx: Ctx }) {
  const { bundle } = useProject();
  const f = ctx.active;
  const done = new Set(bundle.statuses.filter((s) => s.category === "done").map((s) => s.id));
  const open = f ? bundle.issues.filter((i) => i.sprint_id === f.sprint.id && i.type !== "epic" && !(i.status_id != null && done.has(i.status_id))) : [];
  const carry = new Set(f?.likelyCarryIds ?? []);
  const groups = new Map<string, Issue[]>();
  for (const i of open) groups.set(i.assignee ?? "", [...(groups.get(i.assignee ?? "") ?? []), i]);
  const vel = new Map(ctx.people.map((p) => [p.name, p.velocity]));
  const names = [...groups.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));

  return (
    <section className="card overflow-hidden">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Current sprint: incomplete work by assignee</h2>
        <p className="text-xs text-slate-500">{f ? `${open.length} open items in ${f.sprint.name}` : "No active sprint"}</p>
      </header>
      {open.length === 0 ? (
        <p className="px-4 py-6 text-center text-slate-400">{f ? "Everything in the current sprint is done." : "Start a sprint from the Backlog."}</p>
      ) : (
        names.map((n) => {
          const items = groups.get(n)!;
          const pts = items.reduce((a, i) => a + (i.story_points ?? 0), 0);
          const v = vel.get(n);
          return (
            <div key={n || "none"} className="border-b border-slate-100 last:border-0">
              <div className="flex items-center gap-2 bg-slate-50/70 px-3 py-1.5">
                <Avatar name={n || null} />
                <span className="font-medium">{n || "Unassigned"}</span>
                <span className="text-xs text-slate-500">
                  {items.length} open · {pts} pts{v != null && ` · velocity ${v}`}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((i) => (
                  <IssueLine
                    key={i.id}
                    issue={i}
                    right={carry.has(i.id) ? <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">likely carry</span> : null}
                  />
                ))}
              </div>
            </div>
          );
        })
      )}
    </section>
  );
}

function TopBacklog({ ids, deadlines }: { ids: number[]; deadlines: Deadline[] }) {
  const { byId } = useProject();
  const [n, setN] = useState(15);
  const deadlineOf = new Map<number, Deadline>();
  // The project target covers every issue, so tag rows only with nearer milestone/epic dates.
  for (const d of deadlines) if (d.kind !== "project") for (const id of d.issueIds) if (!deadlineOf.has(id)) deadlineOf.set(id, d);
  const items = ids.map((id) => byId.get(id)).filter((i): i is Issue => !!i);
  return (
    <section className="card overflow-hidden">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Top of the backlog</h2>
        <p className="text-xs text-slate-500">Unscheduled work by priority, then nearest deadline, then backlog order · {items.length} items</p>
      </header>
      <div className="divide-y divide-slate-100">
        {items.slice(0, n).map((i, k) => {
          const d = deadlineOf.get(i.id);
          return (
            <div key={i.id} className="flex items-center">
              <span className="w-7 shrink-0 pl-3 text-xs text-slate-400">{k + 1}</span>
              <div className="min-w-0 flex-1">
                <IssueLine
                  issue={i}
                  right={
                    <>
                      {d && (
                        <span title={`${d.name} · ${d.due_date}`} className={cx("hidden shrink-0 rounded px-1.5 py-0.5 text-[11px] md:inline", d.atRisk ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600")}>
                          {d.kind === "milestone" ? "◆" : d.kind === "epic" ? "⚡" : "⚑"} {fmtDate(d.due_date)}
                        </span>
                      )}
                      {i.assignee ? (
                        <Avatar name={i.assignee} />
                      ) : i.ai_assignee ? (
                        <span className="opacity-40" title={`Suggested: ${i.ai_assignee}`}><Avatar name={i.ai_assignee} /></span>
                      ) : (
                        <Avatar name={null} />
                      )}
                    </>
                  }
                />
              </div>
            </div>
          );
        })}
        {items.length === 0 && <p className="px-4 py-6 text-center text-slate-400">The backlog is empty.</p>}
      </div>
      {items.length > n && (
        <button className="w-full border-t border-slate-100 px-4 py-2 text-slate-500 hover:bg-slate-50" onClick={() => setN(n + 15)}>
          Show more ({items.length - n} left)
        </button>
      )}
    </section>
  );
}

function TeamTable({ people, plan }: { people: PersonStats[]; plan: SprintSuggestion | null }) {
  if (!people.length) return null;
  const planned = new Map(plan?.people.map((p) => [p.name, p]) ?? []);
  return (
    <section className="card overflow-hidden">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Team</h2>
        <p className="text-xs text-slate-500">Individual velocity is the average points each person completed per sprint over the last 3 closed sprints.</p>
      </header>
      <table className="w-full text-left">
        <thead className="bg-slate-50/70 text-xs text-slate-500">
          <tr>
            <th className="px-4 py-2 font-medium">Person</th>
            <th className="px-3 py-2 text-right font-medium">Velocity</th>
            <th className="px-3 py-2 text-right font-medium">Open in sprint</th>
            <th className="px-3 py-2 text-right font-medium">Likely carry</th>
            <th className="px-3 py-2 text-right font-medium">Assigned in backlog</th>
            {plan && <th className="px-4 py-2 text-right font-medium">Suggested next sprint</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {people.map((p) => {
            const pp = planned.get(p.name);
            return (
              <tr key={p.name}>
                <td className="px-4 py-2"><span className="flex items-center gap-2"><Avatar name={p.name} />{p.name}</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{p.velocity ?? "–"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.openPoints} <span className="text-xs text-slate-400">({p.openCount})</span></td>
                <td className={cx("px-3 py-2 text-right tabular-nums", p.likelyCarryPoints > 0 && "text-amber-700")}>{p.likelyCarryPoints}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.backlogPoints} <span className="text-xs text-slate-400">({p.backlogCount})</span></td>
                {plan && (
                  <td className="px-4 py-2 text-right tabular-nums">
                    {pp ? `${pp.carryIn + pp.existing + pp.planned} / ~${pp.capacity ?? "?"}` : "–"}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

// ---------- Suggestion ----------

function SuggestionPanel({ plan, onDiscard, onApplied }: { plan: SprintSuggestion; onDiscard: () => void; onApplied: (msg: string) => void }) {
  const { bundle } = useProject();
  const [rows, setRows] = useState(plan.picks.map((p) => ({ ...p, on: true })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showLeft, setShowLeft] = useState(false);
  const team = plan.people.map((p) => p.name);
  const selected = rows.filter((r) => r.on);
  const selectedPts = selected.reduce((a, r) => a + (r.points ?? 0), 0);
  const total = selectedPts + plan.carryInPoints + plan.existingPoints;
  const load = new Map(plan.people.map((p) => [p.name, { cap: p.capacity, carry: p.carryIn + p.existing, planned: 0 }]));
  for (const r of selected) if (r.assignee && load.has(r.assignee)) load.get(r.assignee)!.planned += r.points ?? 0;

  const apply = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/projects/${bundle.project.key}/planning/apply`, {
        method: "POST",
        json: {
          sprintId: plan.target.id,
          sprint: plan.target.id == null ? { name: plan.target.name, start_date: plan.target.start_date, end_date: plan.target.end_date } : undefined,
          picks: selected.map((r) => ({ id: r.id, assignee: r.assignee })),
        },
      });
      onApplied(`Added ${selected.length} items (${selectedPts} pts) to ${plan.target.name}.`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="card overflow-hidden border-indigo-200">
      <header className="flex flex-wrap items-start gap-3 border-b border-indigo-100 bg-indigo-50/60 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-indigo-950">
            ✦ Suggested plan for {plan.target.name}
            <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
              {plan.provider === "heuristic" ? "Built-in planner" : plan.provider === "claude" ? "Claude" : "OpenAI"}
            </span>
          </h2>
          <p className="mt-1 text-slate-700">{plan.summary}</p>
        </div>
      </header>

      {plan.warnings.length > 0 && (
        <ul className="space-y-1 border-b border-slate-100 bg-amber-50/60 px-4 py-2.5 text-amber-900">
          {plan.warnings.map((w, k) => (
            <li key={k}>⚠ {w}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 border-b border-slate-100 px-4 py-3 sm:grid-cols-2 xl:grid-cols-4">
        {[...load.entries()].map(([name, l]) => {
          const used = l.carry + l.planned;
          const max = Math.max(used, l.cap ?? 0, 1);
          const over = l.cap != null && used > l.cap * 1.1;
          return (
            <div key={name}>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-slate-700"><Avatar name={name} />{name}</span>
                <span className={cx("tabular-nums", over ? "font-medium text-amber-700" : "text-slate-500")}>
                  {used} / ~{l.cap ?? "?"} pts
                </span>
              </div>
              <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="absolute inset-y-0 left-0 bg-slate-400" style={{ width: `${(l.carry / max) * 100}%` }} title={`${l.carry} pts carry-in or already scheduled`} />
                <div className={cx("absolute inset-y-0", over ? "bg-amber-400" : "bg-indigo-500")} style={{ left: `${(l.carry / max) * 100}%`, width: `${(l.planned / max) * 100}%` }} />
                {l.cap != null && <div className="absolute inset-y-0 w-0.5 bg-slate-800" style={{ left: `calc(${(l.cap / max) * 100}% - 1px)` }} />}
              </div>
            </div>
          );
        })}
      </div>

      <div className="divide-y divide-slate-100">
        {rows.map((r, k) => (
          <div key={r.id} className={cx("flex items-start gap-3 px-4 py-2.5", !r.on && "opacity-50")}>
            <input
              type="checkbox"
              className="mt-1"
              checked={r.on}
              onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, on: e.target.checked } : x)))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <PriorityIcon priority={r.priority} />
                <span className="shrink-0 whitespace-nowrap text-xs text-slate-500">{r.key}</span>
                <span className="truncate font-medium">{r.title}</span>
                {r.deadline && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">◆ {r.deadline}</span>}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">{r.reason}</p>
            </div>
            <select
              className="input shrink-0"
              style={{ width: 144 }}
              value={r.assignee ?? ""}
              onChange={(e) => setRows(rows.map((x, j) => (j === k ? { ...x, assignee: e.target.value || null } : x)))}
            >
              <option value="">Unassigned</option>
              {team.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <span className="w-8 shrink-0 pt-1 text-right font-semibold">{r.points ?? "–"}</span>
          </div>
        ))}
        {rows.length === 0 && <p className="px-4 py-5 text-center text-slate-500">Nothing fits: the carry-over already fills the sprint, or every candidate is blocked.</p>}
      </div>

      {plan.leftOut.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-2">
          <button className="text-xs text-slate-500 hover:text-slate-700" onClick={() => setShowLeft(!showLeft)}>
            {showLeft ? "▾" : "▸"} {plan.leftOut.length} high-priority item{plan.leftOut.length > 1 ? "s" : ""} left out
          </button>
          {showLeft && (
            <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
              {plan.leftOut.map((x) => (
                <li key={x.key}>
                  <span className="text-slate-500">{x.key}</span> · {x.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {err && <div className="mx-4 mb-3 rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3">
        <span className={cx("tabular-nums", total > plan.capacity * 1.1 ? "font-medium text-amber-700" : "text-slate-600")}>
          {selectedPts} pts new + {plan.carryInPoints} carry-in{plan.existingPoints ? ` + ${plan.existingPoints} already scheduled` : ""} = {total} of {plan.capacity} capacity
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onDiscard}>Discard</Button>
          <Button variant="primary" disabled={busy || selected.length === 0} onClick={apply}>
            {busy ? "Applying…" : plan.target.id == null ? `Create ${plan.target.name} and add ${selected.length}` : `Add ${selected.length} to ${plan.target.name}`}
          </Button>
        </div>
      </footer>
    </section>
  );
}
