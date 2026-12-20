"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Issue } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { Button, TypeIcon, cx } from "./ui";

const DAY = 86_400_000;
const toDay = (s: string) => Math.floor(new Date(s + "T00:00:00Z").getTime() / DAY);
const fromDay = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
const today = () => Math.floor(Date.now() / DAY);

type Zoom = "week" | "month" | "quarter";
const PX_PER_DAY: Record<Zoom, number> = { week: 36, month: 14, quarter: 5 };

export function TimelineView() {
  const { bundle, epics, patchIssue, openIssue } = useProject();
  const [zoom, setZoom] = useState<Zoom>("month");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const px = PX_PER_DAY[zoom];

  const childrenOf = (id: number) => bundle.issues.filter((i) => i.parent_id === id);
  const span = (i: Issue): [number, number] | null => {
    if (i.start_date || i.due_date) {
      const s = toDay(i.start_date ?? i.due_date!);
      const e = toDay(i.due_date ?? i.start_date!);
      return [Math.min(s, e), Math.max(s, e)];
    }
    return null;
  };
  /** Epics without their own dates span their children. */
  const derived = (e: Issue): [number, number] | null => {
    const spans = childrenOf(e.id).map(span).filter(Boolean) as [number, number][];
    if (!spans.length) return null;
    return [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))];
  };

  const [start, end] = useMemo(() => {
    const all = bundle.issues.map(span).filter(Boolean) as [number, number][];
    const t = today();
    const lo = Math.min(t - 14, ...all.map((s) => s[0]));
    const hi = Math.max(t + 90, ...all.map((s) => s[1]));
    return [lo - 7, hi + 21];
  }, [bundle.issues]); // eslint-disable-line react-hooks/exhaustive-deps

  const width = (end - start) * px;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Open scrolled so today sits near the left edge.
    if (scroller.current) scroller.current.scrollLeft = Math.max(0, (today() - start - 10) * px);
  }, [start, px, epics.length]);
  const months: { label: string; x: number }[] = [];
  for (let d = start; d <= end; d++) {
    const dt = new Date(d * DAY);
    const isFirst = dt.getUTCDate() === 1;
    // Skip the partial leading month when the next month boundary is too close to fit its label.
    if (d === start && !isFirst && new Date((d + 1) * DAY).getUTCMonth() === dt.getUTCMonth() && 32 - dt.getUTCDate() < 70 / px) continue;
    if (isFirst || d === start)
      months.push({ label: dt.toLocaleDateString(undefined, { month: "short", year: zoom === "quarter" || dt.getUTCMonth() === 0 ? "numeric" : undefined, timeZone: "UTC" }), x: (d - start) * px });
  }
  const weeks: number[] = [];
  if (zoom !== "quarter") for (let d = start; d <= end; d++) if (new Date(d * DAY).getUTCDay() === 1) weeks.push((d - start) * px);

  const rows: { issue: Issue; depth: number }[] = [];
  for (const e of epics) {
    rows.push({ issue: e, depth: 0 });
    if (expanded.has(e.id)) for (const c of childrenOf(e.id)) rows.push({ issue: c, depth: 1 });
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Timeline">
        <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
          {(["week", "month", "quarter"] as const).map((z) => (
            <button key={z} onClick={() => setZoom(z)} className={cx("rounded px-2.5 py-1 text-xs capitalize", zoom === z ? "bg-slate-800 text-white" : "hover:bg-slate-100")}>
              {z}s
            </button>
          ))}
        </div>
        <Button onClick={() => setExpanded(expanded.size ? new Set() : new Set(epics.map((e) => e.id)))}>{expanded.size ? "Collapse all" : "Expand all"}</Button>
      </PageHeader>
      <p className="-mt-2 px-6 pb-3 text-xs text-slate-500">Drag bars to move, drag the right edge to resize. Click an empty track to schedule an item.</p>
      {epics.length === 0 ? (
        <div className="px-6 text-slate-500">Create epics (or import a PRD) to plan a timeline.</div>
      ) : (
        <div className="mx-6 mb-6 flex min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="w-72 shrink-0 border-r border-slate-200">
            <div className="h-10 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-500">Work</div>
            {bundle.sprints.length > 0 && <div className="h-7 border-b border-slate-200 bg-slate-50/50 px-3 py-1.5 text-xs text-slate-500">Sprints</div>}
            {rows.map(({ issue, depth }) => (
              <div key={issue.id} className="flex h-10 items-center gap-2 border-b border-slate-100 px-3" style={{ paddingLeft: 12 + depth * 20 }}>
                {depth === 0 ? (
                  <button className="w-3 text-xs text-slate-400" onClick={() => setExpanded((s) => { const n = new Set(s); if (n.has(issue.id)) n.delete(issue.id); else n.add(issue.id); return n; })}>
                    {expanded.has(issue.id) ? "▾" : "▸"}
                  </button>
                ) : null}
                <TypeIcon type={issue.type} />
                <button className="truncate text-left hover:text-indigo-700" onClick={() => openIssue(issue.id)}>
                  {issue.title}
                </button>
              </div>
            ))}
          </div>
          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto">
            <div style={{ width }} className="relative">
              <div className="relative h-10 border-b border-slate-200 bg-slate-50">
                {months.map((m) => (
                  <div key={m.x} className="absolute top-0 h-full border-l border-slate-200 px-2 pt-2.5 text-xs text-slate-500" style={{ left: m.x }}>
                    {m.label}
                  </div>
                ))}
              </div>
              {bundle.sprints.length > 0 && (
                <div className="relative h-7 border-b border-slate-200 bg-slate-50/50">
                  {[...bundle.sprints]
                    .reverse() // draw closed first so the active sprint sits on top
                    .filter((sp) => sp.start_date && sp.end_date)
                    .map((sp) => {
                      const a = toDay(sp.start_date!);
                      const b = toDay(sp.end_date!);
                      return (
                        <div
                          key={sp.id}
                          title={`${sp.name} (${sp.state}): ${sp.start_date} → ${sp.end_date}${sp.goal ? ` · ${sp.goal}` : ""}`}
                          className={cx(
                            "absolute top-1 flex h-5 items-center overflow-hidden rounded px-1.5 text-[11px] font-medium",
                            sp.state === "active" ? "bg-indigo-600 text-white" : sp.state === "closed" ? "bg-slate-200 text-slate-500" : "border border-dashed border-indigo-300 bg-white text-indigo-700",
                          )}
                          style={{ left: (a - start) * px + 1, width: Math.max(px, (b - a + 1) * px) - 2 }}
                        >
                          <span className="truncate">{sp.name}</span>
                        </div>
                      );
                    })}
                </div>
              )}
              <div className={cx("pointer-events-none absolute inset-x-0 bottom-0", bundle.sprints.length > 0 ? "top-[4.25rem]" : "top-10")}>
                {weeks.map((x) => (
                  <div key={x} className="absolute h-full border-l border-slate-100" style={{ left: x }} />
                ))}
                <div className="absolute h-full w-0.5 bg-rose-400" style={{ left: (today() - start) * px }} title="Today" />
              </div>
              {rows.map(({ issue }) => {
                const own = span(issue);
                const s = own ?? (issue.type === "epic" ? derived(issue) : null);
                return (
                  <Track
                    key={issue.id}
                    issue={issue}
                    span={s}
                    derived={!own && !!s}
                    start={start}
                    px={px}
                    onChange={(a, b) => patchIssue(issue.id, { start_date: fromDay(a), due_date: fromDay(b) })}
                    onOpen={() => openIssue(issue.id)}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Track({
  issue,
  span,
  derived,
  start,
  px,
  onChange,
  onOpen,
}: {
  issue: Issue;
  span: [number, number] | null;
  derived: boolean;
  start: number;
  px: number;
  onChange: (s: number, e: number) => void;
  onOpen: () => void;
}) {
  const [drag, setDrag] = useState<{ dx: number; mode: "move" | "resize" } | null>(null);
  const origin = useRef(0);
  const moved = useRef(false);

  const begin = (e: React.PointerEvent, mode: "move" | "resize") => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    origin.current = e.clientX;
    moved.current = false;
    setDrag({ dx: 0, mode });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = Math.round((e.clientX - origin.current) / px);
    if (dx !== 0) moved.current = true;
    setDrag({ ...drag, dx });
  };
  const finish = () => {
    if (!drag || !span) return setDrag(null);
    if (moved.current) {
      const [s, e] = span;
      if (drag.mode === "move") onChange(s + drag.dx, e + drag.dx);
      else onChange(s, Math.max(s, e + drag.dx));
    } else onOpen();
    setDrag(null);
  };

  let bar = span;
  if (bar && drag) bar = drag.mode === "move" ? [bar[0] + drag.dx, bar[1] + drag.dx] : [bar[0], Math.max(bar[0], bar[1] + drag.dx)];
  const color = issue.type === "epic" ? "bg-violet-500" : issue.type === "bug" ? "bg-red-400" : issue.type === "task" ? "bg-sky-500" : "bg-emerald-500";

  return (
    <div
      className="relative h-10 border-b border-slate-100 hover:bg-slate-50/60"
      onClick={(e) => {
        if (span) return;
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        const d = start + Math.floor(x / px);
        onChange(d, d + Math.max(3, (issue.story_points ?? 3) * 1.5));
      }}
    >
      {bar && (
        <div
          onPointerDown={(e) => !derived && begin(e, "move")}
          onPointerMove={onMove}
          onPointerUp={finish}
          onClick={(e) => {
            e.stopPropagation();
            if (derived) onOpen();
          }}
          title={`${issue.key}: ${fromDay(bar[0])} → ${fromDay(bar[1])}${derived ? " (from child items)" : ""}`}
          className={cx(
            "absolute top-2 flex h-6 select-none items-center overflow-hidden rounded-md px-2 text-xs font-medium text-white shadow-sm",
            derived ? "cursor-pointer bg-violet-300 bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgba(255,255,255,.25)_4px,rgba(255,255,255,.25)_8px)]" : cx(color, "cursor-grab"),
          )}
          style={{ left: (bar[0] - start) * px, width: Math.max(px, (bar[1] - bar[0] + 1) * px) }}
        >
          <span className="truncate">{issue.key}</span>
          {!derived && (
            <span onPointerDown={(e) => begin(e, "resize")} className="absolute right-0 top-0 h-full w-2 cursor-ew-resize hover:bg-white/30" />
          )}
        </div>
      )}
    </div>
  );
}
