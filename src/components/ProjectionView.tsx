"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { Issue } from "@/lib/types";
import type { Projection, ProjSprint, ProjTarget, TargetStatus } from "@/lib/projection";
import { PageHeader, useProject } from "./ProjectShell";
import { fmtDate } from "./SprintDialogs";
import { Button, TypeIcon, cx } from "./ui";

const DAY = 86_400_000;
const PX_PER_DAY = 5;
const ROW = 44;
const dnum = (s: string) => Date.parse(s + "T00:00:00Z") / DAY;

const STATUS: Record<TargetStatus, { label: string; icon: string; chip: string; bar: string }> = {
  done: { label: "Done", icon: "✓", chip: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
  on_track: { label: "On track", icon: "✓", chip: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
  at_risk: { label: "At risk", icon: "⚠", chip: "bg-amber-50 text-amber-800", bar: "bg-amber-400" },
  late: { label: "Late", icon: "✕", chip: "bg-red-50 text-red-700", bar: "bg-red-500" },
  no_date: { label: "No due date", icon: "–", chip: "bg-slate-100 text-slate-700", bar: "bg-indigo-400" },
  unschedulable: { label: "Can't schedule", icon: "⛔", chip: "bg-red-50 text-red-700", bar: "bg-slate-300" },
};

function slackText(t: ProjTarget) {
  if (t.slackDays == null) return null;
  const n = Math.abs(t.slackDays);
  const w = n >= 14 ? `${Math.round(n / 7)}w` : `${n}d`;
  return t.slackDays >= 0 ? `${w} early` : `${w} late`;
}

export function ProjectionView() {
  const { bundle } = useProject();
  const key = bundle.project.key;
  const [mode, setMode] = useState<"builtin" | "ai">("builtin");
  const [capacity, setCapacity] = useState("");
  const [p, setP] = useState<Projection | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ mode, ...(capacity ? { capacity } : {}) });
      setP(await api<Projection>(`/api/projects/${key}/projection?${q}`));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [key, mode, capacity]);
  useEffect(() => {
    void load();
  }, [load, bundle]);

  const runAI = async () => {
    setBusy(true);
    setErr(null);
    try {
      setP(await api<Projection>(`/api/projects/${key}/projection/ai`, { method: "POST", json: { capacity: capacity ? Number(capacity) : undefined } }));
      setMode("ai");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-16">
      <PageHeader title="Projection">
        <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
          {(["builtin", "ai"] as const).map((m) => (
            <button
              key={m}
              disabled={m === "ai" && !p?.ai}
              title={m === "ai" && !p?.ai ? "Run the AI sequence first" : undefined}
              onClick={() => setMode(m)}
              className={cx("rounded px-2.5 py-1 text-xs disabled:opacity-40", mode === m ? "bg-slate-800 text-white" : "hover:bg-slate-100")}
            >
              {m === "builtin" ? "Backlog order" : "AI sequence"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-slate-500" title="Override points per sprint">
          Velocity
          <input type="number" min={1} className="input w-20" placeholder={p?.velocity ? String(p.velocity.expected) : "pts"} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </label>
        <Button variant="primary" disabled={busy} onClick={runAI}>
          {busy ? "Sequencing…" : p?.ai ? "✦ Re-run AI sequence" : "✦ Sequence with AI"}
        </Button>
      </PageHeader>

      <div className="space-y-5 px-6">
        {err && <div className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}
        {busy && (
          <div className="card flex items-center gap-3 p-4 text-slate-600">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
            Ordering the backlog around deadlines, dependencies and owners… usually 30–90 seconds.
          </div>
        )}
        {!p ? null : !p.velocity ? (
          <div className="card p-6 text-slate-600">
            No velocity yet, so there&apos;s nothing to project with. Complete a sprint, or enter a velocity (points per sprint) above.
          </div>
        ) : (
          <>
            <Summary p={p} />
            {mode === "ai" && p.ai && <AIPanel p={p} />}
            <Gantt p={p} />
            <SprintList p={p} />
          </>
        )}
      </div>
    </div>
  );
}

function Summary({ p }: { p: Projection }) {
  const project = p.targets.find((t) => t.kind === "project")!;
  const st = STATUS[project.status];
  const counts = { late: 0, at_risk: 0, on_track: 0 } as Record<string, number>;
  for (const t of p.targets) if (t.kind !== "project" && t.due_date && t.status in counts) counts[t.status]++;
  const projected = p.sprints.filter((s) => s.kind === "projected").length;
  const v = p.velocity!;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="card p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Project finish</div>
        {project.status === "done" ? (
          <div className="mt-2 text-lg font-semibold">All work is done</div>
        ) : (
          <>
            <div className="mt-1 text-2xl font-semibold">{fmtDate(project.finish.expected)}</div>
            <div className="text-xs text-slate-500">
              end of {project.finishSprint} · range {fmtDate(project.finish.optimistic)} – {fmtDate(project.finish.pessimistic) ?? "?"}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <span className={cx("shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", st.chip)}>
                {st.icon} {st.label}
              </span>
              <span className="text-slate-600">
                {project.due_date ? <>target {fmtDate(project.due_date)} · {slackText(project)}</> : "Set a target date in Project settings to compare."}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="card p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Assumptions</div>
        <div className="mt-1 text-2xl font-semibold">
          {v.expected} <span className="text-sm font-normal text-slate-500">pts / sprint</span>
        </div>
        <div className="text-xs text-slate-500">
          range {v.pessimistic}–{v.optimistic}: {v.basis}
        </div>
        <p className="mt-3 text-slate-600">
          {p.remainingPoints} pts remaining across {projected} projected sprint{projected === 1 ? "" : "s"} after the current and planned ones. Unestimated items count as {p.assumedPointsForUnestimated} pts.
        </p>
      </div>
      <div className="card p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Epics & milestones with dates</div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {(["late", "at_risk", "on_track"] as const).map((k) => (
            <div key={k} className={cx("rounded-md py-2", STATUS[k].chip)}>
              <div className="text-xl font-semibold">{counts[k]}</div>
              <div className="text-[11px]">
                {STATUS[k].icon} {STATUS[k].label}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">At risk: on time at the expected pace, late at the slow end of the range.</p>
      </div>
    </div>
  );
}

function AIPanel({ p }: { p: Projection }) {
  const ai = p.ai!;
  return (
    <section className="card border-indigo-200 p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="font-semibold text-indigo-950">✦ AI sequence</h2>
        <span className="text-xs text-slate-500">
          {ai.provider === "openai" ? "OpenAI" : "Claude"} · {new Date(ai.created_at).toLocaleString()}
          {ai.newSince > 0 && ` · ${ai.newSince} newer backlog item${ai.newSince > 1 ? "s are" : " is"} appended in backlog order; re-run to include them`}
        </span>
      </div>
      <p className="mt-1.5 text-slate-700">{ai.rationale}</p>
      {ai.risks.length > 0 && (
        <ul className="mt-2 space-y-1 text-amber-900">
          {ai.risks.map((r, k) => (
            <li key={k}>⚠ {r}</li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-slate-500">
        This only changes the projection. To act on it, use Sprint planning or reorder the backlog.
      </p>
    </section>
  );
}

function Gantt({ p }: { p: Projection }) {
  const { openIssue } = useProject();
  const scroller = useRef<HTMLDivElement>(null);
  const rows = p.targets.filter((t) => t.status !== "done");
  const first = p.sprints[0]?.start_date;
  const dues = rows.map((t) => t.due_date).filter((d): d is string => !!d);
  const lastSprint = p.sprints[p.sprints.length - 1]?.end_date;
  const pess = rows.map((t) => t.finish.pessimistic).filter((d): d is string => !!d);
  const end = [lastSprint, ...dues, ...pess].filter(Boolean).sort().pop()!;
  const start = [first, ...dues].filter(Boolean).sort()[0]!;
  const x = (d: string) => (dnum(d) - dnum(start)) * PX_PER_DAY;
  const xEnd = (d: string) => x(d) + PX_PER_DAY; // end of that day
  const width = xEnd(end) + 24;
  const todayX = x(new Date().toISOString().slice(0, 10));

  // Pessimistic-only sprints beyond the expected schedule get faint columns too.
  const cols = useMemo(() => {
    const out: (ProjSprint | { kind: "range"; start_date: string; end_date: string; name: string })[] = [...p.sprints];
    let cur = lastSprint;
    const len = p.sprints.length ? dnum(p.sprints[p.sprints.length - 1].end_date) - dnum(p.sprints[p.sprints.length - 1].start_date) + 1 : 14;
    while (cur && cur < end) {
      const s = new Date((dnum(cur) + 1) * DAY).toISOString().slice(0, 10);
      const e = new Date((dnum(s) + len - 1) * DAY).toISOString().slice(0, 10);
      out.push({ kind: "range", start_date: s, end_date: e, name: "" });
      cur = e;
    }
    return out;
  }, [p.sprints, lastSprint, end]);

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Projected finish vs due date</h2>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
          <span className="flex items-center gap-1.5"><span className="h-2 w-5 rounded-sm bg-emerald-500" />expected</span>
          <span className="flex items-center gap-1.5"><span className="h-1 w-5 rounded-sm bg-slate-300" />slow-end range</span>
          <span className="flex items-center gap-1.5"><span className="text-slate-800">◆</span>due date</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-red-500" />today</span>
        </div>
      </header>
      <div className="flex">
        <div className="w-[420px] shrink-0 border-r border-slate-200">
          <div className="flex h-12 items-end border-b border-slate-200 bg-slate-50 px-3 pb-1.5 text-xs font-medium text-slate-500">
            <span className="flex-1">Work</span>
            <span className="w-14 text-right">Due</span>
            <span className="w-16 text-right">Projected</span>
            <span className="w-[88px] text-center">Status</span>
          </div>
          {rows.map((t) => {
            const st = STATUS[t.status];
            const clickable = t.kind === "epic" && !!t.id;
            return (
              <div key={`${t.kind}${t.id}`} className="flex items-center gap-2 border-b border-slate-100 px-3 text-sm" style={{ height: ROW }}>
                <span className={cx("w-4 shrink-0 text-center", t.kind === "project" ? "text-slate-800" : t.kind === "milestone" ? "text-indigo-600" : "")}>
                  {t.kind === "project" ? "⚑" : t.kind === "milestone" ? "◆" : <TypeIcon type="epic" />}
                </span>
                <div className="min-w-0 flex-1">
                  <button
                    disabled={!clickable}
                    onClick={() => clickable && openIssue(t.id!)}
                    className={cx("block w-full truncate text-left", t.kind === "project" && "font-semibold", clickable && "hover:text-indigo-700")}
                  >
                    {t.name}
                  </button>
                  <div className="truncate text-[11px] text-slate-500">
                    {t.remainingPoints} pts · {t.remainingCount} items{t.unestimatedCount ? ` · ${t.unestimatedCount} unestimated` : ""}
                  </div>
                </div>
                <span className="w-14 shrink-0 text-right text-xs text-slate-600">{t.due_date ? fmtDate(t.due_date) : "–"}</span>
                <span className="w-16 shrink-0 text-right text-xs font-medium">{fmtDate(t.finish.expected)}</span>
                <span className={cx("w-[88px] shrink-0 truncate whitespace-nowrap rounded px-1.5 py-0.5 text-center text-[11px] font-medium", st.chip)} title={slackText(t) ?? st.label}>
                  {st.icon} {t.status === "late" || t.status === "on_track" || t.status === "at_risk" ? slackText(t) : t.status === "no_date" ? "No date" : st.label}
                </span>
              </div>
            );
          })}
        </div>
        <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
          <div className="relative" style={{ width, height: 48 + rows.length * ROW }}>
            {/* sprint columns */}
            {cols.map((c, k) => (
              <div
                key={k}
                className={cx(
                  "absolute bottom-0 top-0 border-r border-slate-200",
                  c.kind === "active" && "bg-indigo-50/60",
                  c.kind === "planned" && "bg-white",
                  c.kind === "projected" && "bg-slate-50/70",
                  c.kind === "range" && "bg-[repeating-linear-gradient(135deg,#f8fafc_0,#f8fafc_6px,#f1f5f9_6px,#f1f5f9_12px)]",
                )}
                style={{ left: x(c.start_date), width: xEnd(c.end_date) - x(c.start_date) }}
              >
                <div className="h-12 border-b border-slate-200 px-1.5 pt-1.5">
                  <div className={cx("truncate text-[11px] font-medium", c.kind === "active" ? "text-indigo-700" : c.kind === "planned" ? "text-slate-700" : "text-slate-500")}>
                    {c.name}
                  </div>
                  <div className="truncate text-[10px] text-slate-400">
                    {fmtDate(c.start_date)}
                    {c.kind !== "range" && ` · ${(c as ProjSprint).points}/${(c as ProjSprint).capacity}`}
                  </div>
                </div>
              </div>
            ))}
            {/* today */}
            {todayX >= 0 && todayX <= width && <div className="absolute bottom-0 top-0 w-px bg-red-500" style={{ left: todayX }} />}
            {/* rows */}
            {rows.map((t, k) => {
              const top = 48 + k * ROW;
              const st = STATUS[t.status];
              const ex = t.finish.expected;
              return (
                <div key={`${t.kind}${t.id}`} className="absolute inset-x-0 border-b border-slate-100" style={{ top, height: ROW }}>
                  {t.start && ex && (
                    <>
                      {t.finish.pessimistic && t.finish.pessimistic > ex && (
                        <div className="absolute h-1 rounded-full bg-slate-300" style={{ top: ROW / 2 - 2, left: xEnd(ex) - 2, width: xEnd(t.finish.pessimistic) - xEnd(ex) + 2 }} title={`Slow end: ${t.finish.pessimistic}`} />
                      )}
                      <div
                        className={cx("absolute h-3.5 rounded", st.bar)}
                        style={{ top: ROW / 2 - 7, left: x(t.start), width: Math.max(6, xEnd(ex) - x(t.start)) }}
                        title={`${t.name}: ${t.start} → ${ex} (range ${t.finish.optimistic ?? "?"} – ${t.finish.pessimistic ?? "?"})`}
                      />
                      {t.finish.optimistic && t.finish.optimistic < ex && (
                        <div className="absolute w-0.5 bg-white/90" style={{ top: ROW / 2 - 7, height: 14, left: xEnd(t.finish.optimistic) - 1 }} title={`Fast end: ${t.finish.optimistic}`} />
                      )}
                    </>
                  )}
                  {t.due_date && (
                    <div
                      className="absolute -translate-x-1/2 text-[13px] leading-none text-slate-800"
                      style={{ top: ROW / 2 - 7, left: xEnd(t.due_date) }}
                      title={`Due ${t.due_date}`}
                    >
                      ◆
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {p.unscheduledIds.length > 0 && (
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-red-700">
          ⛔ {p.unscheduledIds.length} item(s) can&apos;t be scheduled because they wait on work that never gets scheduled (check their dependencies).
        </p>
      )}
    </section>
  );
}

function SprintList({ p }: { p: Projection }) {
  const { byId, openIssue } = useProject();
  const [open, setOpen] = useState<Set<number>>(new Set());
  return (
    <section className="card overflow-hidden">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="font-semibold">Sprint by sprint</h2>
        <p className="text-xs text-slate-500">Current and planned sprints as they stand (overflow past capacity moves forward), then projected sprints filled in {p.mode === "ai" ? "the AI's order" : "backlog order"}.</p>
      </header>
      <div className="divide-y divide-slate-100">
        {p.sprints.map((s) => {
          const items = s.itemIds.map((id) => byId.get(id)).filter((i): i is Issue => !!i);
          const byEpic = new Map<string, number>();
          for (const i of items) {
            const e = i.parent_id ? byId.get(i.parent_id) : null;
            const k = e?.type === "epic" ? e.key : "No epic";
            byEpic.set(k, (byEpic.get(k) ?? 0) + (i.story_points ?? p.assumedPointsForUnestimated));
          }
          const isOpen = open.has(s.index);
          return (
            <div key={s.index}>
              <button
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(s.index)) n.delete(s.index); else n.add(s.index); return n; })}
              >
                <span className="w-3 text-xs text-slate-400">{isOpen ? "▾" : "▸"}</span>
                <span className="w-32 shrink-0 truncate font-medium">{s.name}</span>
                <span
                  className={cx(
                    "w-20 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-medium",
                    s.kind === "active" ? "bg-indigo-100 text-indigo-700" : s.kind === "planned" ? "border border-dashed border-indigo-300 text-indigo-700" : "bg-slate-100 text-slate-600",
                  )}
                >
                  {s.kind === "active" ? "Active" : s.kind === "planned" ? "Planned" : "Projected"}
                </span>
                <span className="w-32 shrink-0 text-xs text-slate-500">
                  {fmtDate(s.start_date)} – {fmtDate(s.end_date)}
                </span>
                <div className="flex w-40 shrink-0 items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, (s.points / Math.max(1, s.capacity)) * 100)}%` }} />
                  </div>
                  <span className="w-14 text-right text-xs tabular-nums text-slate-600">{s.points}/{s.capacity}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                  {[...byEpic.entries()].map(([k, v]) => (
                    <span key={k} className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-700">
                      {k} · {v}
                    </span>
                  ))}
                </div>
              </button>
              {isOpen && (
                <div className="divide-y divide-slate-100 bg-slate-50/50 pl-10">
                  {items.map((i) => (
                    <button key={i.id} onClick={() => openIssue(i.id)} className="flex w-full items-center gap-2 px-4 py-1.5 text-left hover:text-indigo-700">
                      <TypeIcon type={i.type} />
                      <span className="w-16 shrink-0 text-xs text-slate-500">{i.key}</span>
                      <span className="min-w-0 flex-1 truncate">{i.title}</span>
                      <span className="text-xs text-slate-600">{i.story_points ?? `~${p.assumedPointsForUnestimated}`}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
