"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Issue } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { Avatar, cx } from "./ui";

// Reference categorical slots (validated light-mode palette), assigned in fixed order.
const SERIES_1 = "#257de0";
const SERIES_2 = "#f47230";
const GRID = "#e2e8f0";
const AXIS = { fontSize: 11, fill: "#64748b" };

const DAY = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z");

export function DashboardView() {
  const { bundle, epics } = useProject();
  const [range, setRange] = useState<14 | 30 | 90>(30);
  const statusById = new Map(bundle.statuses.map((s) => [s.id, s]));
  const work = bundle.issues.filter((i) => i.type !== "epic");
  const isDone = (i: Issue) => statusById.get(i.status_id ?? -1)?.category === "done";

  const stats = useMemo(() => {
    const open = work.filter((i) => !isDone(i));
    const done = work.filter(isDone);
    const ai = work.filter((i) => i.ai_points != null);
    const overridden = ai.filter((i) => i.story_points != null && i.story_points !== i.ai_points);
    const mad = overridden.length ? overridden.reduce((a, i) => a + Math.abs((i.story_points ?? 0) - (i.ai_points ?? 0)), 0) / overridden.length : 0;
    return {
      open: open.length,
      ptsOpen: open.reduce((a, i) => a + (i.story_points ?? 0), 0),
      ptsDone: done.reduce((a, i) => a + (i.story_points ?? 0), 0),
      aiShare: work.length ? Math.round((ai.length / work.length) * 100) : 0,
      aiKept: ai.length ? Math.round(((ai.length - overridden.length) / ai.length) * 100) : null,
      mad,
      avgConf: ai.length ? Math.round((ai.reduce((a, i) => a + (i.ai_confidence ?? 0), 0) / ai.length) * 100) : null,
      unassigned: open.filter((i) => !i.assignee).length,
    };
  }, [bundle.issues]); // eslint-disable-line react-hooks/exhaustive-deps

  const byStatus = bundle.statuses.map((s) => ({
    name: s.name,
    color: s.color,
    issues: work.filter((i) => i.status_id === s.id).length,
    points: work.filter((i) => i.status_id === s.id).reduce((a, i) => a + (i.story_points ?? 0), 0),
  }));

  const series = useMemo(() => {
    const end = new Date();
    const days: { day: string; label: string; created: number; resolved: number; scope: number; completed: number }[] = [];
    for (let k = range - 1; k >= 0; k--) {
      const d = new Date(end.getTime() - k * DAY);
      const key = dayKey(d);
      const createdBy = work.filter((i) => dayKey(parse(i.created_at)) <= key);
      const doneBy = work.filter((i) => i.resolved_at && dayKey(parse(i.resolved_at)) <= key && isDone(i));
      days.push({
        day: key,
        label: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        created: work.filter((i) => dayKey(parse(i.created_at)) === key).length,
        resolved: work.filter((i) => i.resolved_at && dayKey(parse(i.resolved_at)) === key).length,
        scope: createdBy.reduce((a, i) => a + (i.story_points ?? 0), 0),
        completed: doneBy.reduce((a, i) => a + (i.story_points ?? 0), 0),
      });
    }
    return days;
  }, [bundle.issues, range]); // eslint-disable-line react-hooks/exhaustive-deps

  const workload = useMemo(() => {
    const m = new Map<string, { name: string; points: number; issues: number }>();
    for (const i of work) {
      if (isDone(i)) continue;
      const n = i.assignee ?? "Unassigned";
      const cur = m.get(n) ?? { name: n, points: 0, issues: 0 };
      cur.points += i.story_points ?? 0;
      cur.issues += 1;
      m.set(n, cur);
    }
    return [...m.values()].sort((a, b) => b.points - a.points);
  }, [bundle.issues]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = bundle.velocity;
  const committedTotal = v.sprints.reduce((a, x) => a + x.committed, 0);
  const completion = committedTotal ? Math.round((v.sprints.reduce((a, x) => a + x.completed, 0) / committedTotal) * 100) : null;
  const active = bundle.sprints.find((x) => x.state === "active") ?? null;

  const burndown = useMemo(() => {
    if (!active?.start_date || !active.end_date) return null;
    const items = work.filter((i) => i.sprint_id === active.id);
    const scope = items.reduce((a, i) => a + (i.story_points ?? 0), 0);
    const s0 = Date.parse(active.start_date + "T00:00:00Z");
    const days = Math.max(1, Math.round((Date.parse(active.end_date + "T00:00:00Z") - s0) / DAY));
    const todayKey = dayKey(new Date());
    const out: { label: string; ideal: number; remaining: number | null }[] = [];
    for (let k = 0; k <= days; k++) {
      const d = new Date(s0 + k * DAY);
      const key = dayKey(d);
      const burned = items
        .filter((i) => isDone(i) && i.resolved_at && dayKey(parse(i.resolved_at)) <= key)
        .reduce((a, i) => a + (i.story_points ?? 0), 0);
      out.push({
        label: d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }),
        ideal: Math.round((scope - (scope * k) / days) * 10) / 10,
        remaining: key <= todayKey ? scope - burned : null,
      });
    }
    return out;
  }, [bundle.issues, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const epicProgress = epics.map((e) => {
    const kids = work.filter((i) => i.parent_id === e.id);
    const total = kids.reduce((a, i) => a + (i.story_points ?? 0), 0);
    const done = kids.filter(isDone).reduce((a, i) => a + (i.story_points ?? 0), 0);
    return { epic: e, total, done, count: kids.length };
  });

  return (
    <div className="pb-10">
      <PageHeader title="Dashboard">
        <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
          {([14, 30, 90] as const).map((r) => (
            <button key={r} onClick={() => setRange(r)} className={cx("rounded px-2.5 py-1 text-xs", range === r ? "bg-slate-800 text-white" : "hover:bg-slate-100")}>
              {r} days
            </button>
          ))}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 px-6 md:grid-cols-4">
        <Stat label="Open issues" value={stats.open} sub={`${stats.unassigned} unassigned`} />
        <Stat label="Points remaining" value={stats.ptsOpen} />
        <Stat label="Points completed" value={stats.ptsDone} />
        <Stat label="AI-estimated" value={`${stats.aiShare}%`} sub="of stories, tasks & bugs" />
        <Stat label="AI estimates kept" value={stats.aiKept == null ? "-" : `${stats.aiKept}%`} sub={stats.mad ? `overrides differ by ${stats.mad.toFixed(1)} pts avg` : "no overrides yet"} />
        <Stat label="Avg AI confidence" value={stats.avgConf == null ? "-" : `${stats.avgConf}%`} />
        <Stat label="Velocity" value={v.average ?? "-"} sub={v.average != null ? "pts/sprint, last 3 sprints" : "no closed sprints yet"} />
        <Stat label="Sprint completion" value={completion == null ? "-" : `${completion}%`} sub="of committed points delivered" />
      </div>

      <div className="grid gap-4 px-6 pt-4 xl:grid-cols-2">
        <Panel title="Burnup" subtitle="Total scope vs completed story points">
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={series} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="scope" name="Scope (pts)" stroke={SERIES_1} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="completed" name="Completed (pts)" stroke={SERIES_2} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </Panel>

        <Panel title="Created vs resolved" subtitle="Issues per day">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={series} margin={{ top: 8, right: 16, left: -16, bottom: 0 }} barGap={2}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: "#f1f5f9" }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="created" name="Created" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={14} />
              <Bar dataKey="resolved" name="Resolved" fill={SERIES_2} radius={[4, 4, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel title={active ? `Burndown · ${active.name}` : "Sprint burndown"} subtitle="Remaining story points in the sprint vs an even pace">
          {burndown ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={burndown} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={24} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                <Line type="linear" dataKey="ideal" name="Even pace" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                <Line type="stepAfter" dataKey="remaining" name="Remaining (pts)" stroke={SERIES_1} strokeWidth={2} dot={{ r: 3, fill: SERIES_1, strokeWidth: 0 }} activeDot={{ r: 4 }} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="py-6 text-slate-400">Start a sprint from the Backlog to see its burndown.</p>
          )}
        </Panel>

        <Panel title="Velocity" subtitle="Committed vs completed points per closed sprint">
          {v.sprints.length === 0 ? (
            <p className="py-6 text-slate-400">Complete a sprint to start measuring velocity.</p>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={v.sprints} margin={{ top: 8, right: 16, left: -16, bottom: 0 }} barGap={2}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: "#f1f5f9" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="committed" name="Committed" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="completed" name="Completed" fill={SERIES_2} radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="Issues by status" subtitle="Stories, tasks, bugs and sub-tasks">
          <ResponsiveContainer width="100%" height={Math.max(160, byStatus.length * 36)}>
            <BarChart data={byStatus} layout="vertical" margin={{ top: 0, right: 40, left: 8, bottom: 0 }}>
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="name" tick={{ ...AXIS, fill: "#334155" }} tickLine={false} axisLine={false} width={96} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} cursor={{ fill: "#f1f5f9" }} formatter={(v, n) => [v, n === "issues" ? "Issues" : n]} />
              <Bar dataKey="issues" radius={[0, 4, 4, 0]} maxBarSize={18} label={{ position: "right", fontSize: 11, fill: "#475569" }}>
                {byStatus.map((s) => (
                  <Cell key={s.name} fill={s.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel title="Workload" subtitle="Open story points by assignee">
          {workload.length === 0 ? (
            <p className="py-6 text-slate-400">No open work.</p>
          ) : (
            <div className="space-y-2 pt-1">
              {workload.map((w) => {
                const max = workload[0].points || 1;
                return (
                  <div key={w.name} className="flex items-center gap-3" title={`${w.name}: ${w.points} pts across ${w.issues} issues`}>
                    <Avatar name={w.name === "Unassigned" ? null : w.name} />
                    <span className="w-28 truncate text-slate-700">{w.name}</span>
                    <div className="h-3 flex-1 rounded-r bg-slate-100">
                      <div className="h-full rounded-r" style={{ width: `${(w.points / max) * 100}%`, background: SERIES_1 }} />
                    </div>
                    <span className="w-24 text-right text-xs text-slate-500">
                      {w.points} pts · {w.issues}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title="Epic progress" subtitle="Completed vs total story points" className="xl:col-span-2">
          {epicProgress.length === 0 ? (
            <p className="py-6 text-slate-400">No epics yet.</p>
          ) : (
            <div className="grid gap-x-8 gap-y-2.5 pt-1 2xl:grid-cols-2">
              {epicProgress.map(({ epic, total, done, count }) => (
                <div key={epic.id} className="flex items-center gap-3" title={`${done} of ${total} pts done`}>
                  <span className="w-14 shrink-0 text-xs text-slate-500">{epic.key}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-700">{epic.title}</span>
                  <div className="flex h-3 w-28 shrink-0 gap-[2px] overflow-hidden rounded">
                    <div style={{ width: `${total ? (done / total) * 100 : 0}%`, background: SERIES_1 }} />
                    <div className="flex-1 bg-slate-200" />
                  </div>
                  <span className="w-24 shrink-0 text-right text-xs text-slate-500">
                    {done}/{total} pts · {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

function Panel({ title, subtitle, children, className }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("card p-4", className)}>
      <div className="mb-3">
        <div className="font-medium">{title}</div>
        {subtitle && <div className="text-xs text-slate-500">{subtitle}</div>}
      </div>
      {children}
    </section>
  );
}
