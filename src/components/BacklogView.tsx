"use client";
import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { api } from "@/lib/client";
import type { Issue, Sprint } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { BlockedBadge } from "./deps";
import { SourceDocTag } from "./SourceDoc";
import { CompleteSprintDialog, EditSprintDialog, daysLeft, fmtDate, useSprintStats } from "./SprintDialogs";
import { Avatar, Button, Empty, PriorityIcon, TypeIcon, cx } from "./ui";

export function BacklogView() {
  const { bundle, epics, openIssue, createIssue, patchIssue, refresh, byId } = useProject();
  const [filter, setFilter] = useState<"all" | "open" | "review">("open");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const docFilter = params.get("doc") ? Number(params.get("doc")) : null;
  const setDocFilter = (id: number | null) => router.replace(id == null ? pathname : `${pathname}?doc=${id}`);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Sprint | null>(null);
  const [completing, setCompleting] = useState<Sprint | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const statusById = new Map(bundle.statuses.map((s) => [s.id, s]));
  const isDone = (i: Issue) => statusById.get(i.status_id ?? -1)?.category === "done";
  const openSprints = bundle.sprints.filter((s) => s.state !== "closed");
  const openSprintIds = new Set(openSprints.map((s) => s.id));
  const inOpenSprint = (i: Issue) => i.sprint_id != null && openSprintIds.has(i.sprint_id);
  const toggle = (k: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const matches = (i: Issue) =>
    (docFilter == null || i.source_doc_id === docFilter) &&
    (filter === "open" ? !isDone(i) : filter === "review" ? i.ai_points != null && (i.ai_confidence ?? 1) < 0.6 : true);
  const items = bundle.issues.filter((i) => i.type !== "epic" && !inOpenSprint(i)).filter(matches);
  const groups: { epic: Issue | null; items: Issue[] }[] = [
    ...epics.map((e) => ({ epic: e, items: items.filter((i) => i.parent_id === e.id) })),
    { epic: null, items: items.filter((i) => !i.parent_id || !epics.some((e) => e.id === i.parent_id)) },
  ];
  const totalPts = items.reduce((a, i) => a + (i.story_points ?? 0), 0);
  const pendingSuggestions = bundle.issues.filter((i) => i.type !== "epic" && !isDone(i) && !i.assignee && i.ai_assignee);
  const hasActive = openSprints.some((s) => s.state === "active");

  const call = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const acceptAllSuggestions = () =>
    call(() => Promise.all(pendingSuggestions.map((i) => api(`/api/issues/${i.id}`, { method: "PATCH", json: { assignee: i.ai_assignee } }))));

  const dragged = dragId != null ? byId.get(dragId) : null;

  return (
    <div className="pb-10">
      <PageHeader title="Backlog">
        <Link href={`/p/${bundle.project.key}/import`}>
          <Button>✦ Import PRD / BRD</Button>
        </Link>
        <Button onClick={() => call(() => api(`/api/projects/${bundle.project.key}/sprints`, { method: "POST", json: {} }))}>+ Sprint</Button>
        <Button variant="secondary" onClick={() => createIssue({ type: "epic" })}>+ Epic</Button>
        <Button variant="primary" onClick={() => createIssue({})}>+ Issue</Button>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-4 px-6 pb-4 text-slate-500">
        <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
          {(["open", "all", "review"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cx("rounded px-2.5 py-1 text-xs", filter === f ? "bg-slate-800 text-white" : "hover:bg-slate-100")}>
              {f === "open" ? "Open" : f === "all" ? "All" : "Low-confidence estimates"}
            </button>
          ))}
        </div>
        {bundle.documents.length > 0 && (
          <select
            className={cx("input h-8 w-56 py-0 text-xs", docFilter != null && "border-sky-400 bg-sky-50")}
            value={docFilter ?? ""}
            onChange={(e) => setDocFilter(e.target.value ? Number(e.target.value) : null)}
            title="Show only issues created from one uploaded document"
          >
            <option value="">All sources</option>
            {bundle.documents.map((d) => (
              <option key={d.id} value={d.id}>
                📄 {d.filename} · {new Date(d.created_at + "Z").toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </option>
            ))}
          </select>
        )}
        <span title="Average completed points over the last 3 closed sprints">
          Velocity: <b className="text-slate-700">{bundle.velocity.average ?? "–"}</b>
          {bundle.velocity.average != null ? " pts/sprint" : " (complete a sprint to measure)"}
        </span>
        {pendingSuggestions.length > 0 && (
          <Button size="sm" className="ml-auto" onClick={acceptAllSuggestions}>
            Accept {pendingSuggestions.length} suggested assignee{pendingSuggestions.length > 1 ? "s" : ""}
          </Button>
        )}
      </div>
      {err && <div className="mx-6 mb-4 rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</div>}

      {bundle.issues.length === 0 && openSprints.length === 0 ? (
        <div className="px-6">
          <Empty title="Your backlog is empty">
            Create issues by hand, or{" "}
            <Link className="text-indigo-600 hover:underline" href={`/p/${bundle.project.key}/import`}>drop in a PRD or BRD</Link>{" "}
            and Marathon will break it into epics and stories with story points.
          </Empty>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          onDragStart={(e) => setDragId(Number(e.active.id))}
          onDragCancel={() => setDragId(null)}
          onDragEnd={(e) => {
            setDragId(null);
            const issue = byId.get(Number(e.active.id));
            if (!issue || !e.over) return;
            const target = String(e.over.id) === "backlog" ? null : Number(String(e.over.id).slice(7));
            const current = inOpenSprint(issue) ? issue.sprint_id : null;
            if (target !== current) void patchIssue(issue.id, { sprint_id: target });
          }}
        >
          <div className="space-y-4 px-6">
            {openSprints.map((s) => (
              <SprintSection
                key={s.id}
                sprint={s}
                collapsed={collapsed.has(`s${s.id}`)}
                onToggle={() => toggle(`s${s.id}`)}
                canStart={!hasActive}
                filter={matches}
                onEdit={() => setEditing(s)}
                onComplete={() => setCompleting(s)}
                call={call}
              />
            ))}

            <BacklogDrop>
              <div className="flex items-center gap-2 px-1 pb-2 pt-1">
                <span className="font-semibold">Backlog</span>
                <span className="text-xs text-slate-400">{items.length} issues · {totalPts} pts · drag items onto a sprint to plan it</span>
              </div>
              <div className="space-y-3">
                {groups.map(({ epic, items: rows }) => {
                  if (!epic && rows.length === 0) return null;
                  if (docFilter != null && rows.length === 0 && epic?.source_doc_id !== docFilter) return null;
                  const key = `e${epic?.id ?? 0}`;
                  const open = !collapsed.has(key);
                  const pts = rows.reduce((a, i) => a + (i.story_points ?? 0), 0);
                  const kids = bundle.issues.filter((i) => i.parent_id === epic?.id && i.type !== "epic");
                  const doneCount = kids.filter(isDone).length;
                  return (
                    <section key={key} className="card overflow-hidden">
                      <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
                        <button className="w-4 text-xs text-slate-400" onClick={() => toggle(key)}>{open ? "▾" : "▸"}</button>
                        {epic ? (
                          <button className="flex items-center gap-2 font-medium hover:text-indigo-700" onClick={() => openIssue(epic.id)}>
                            <TypeIcon type="epic" /> <span className="text-xs text-slate-500">{epic.key}</span> {epic.title}
                          </button>
                        ) : null}
                        {epic ? (
                          <SourceDocTag issue={epic} compact />
                        ) : (
                          <span className="font-medium text-slate-600">No epic</span>
                        )}
                        <span className="ml-2 text-xs text-slate-400">{rows.length} in backlog · {pts} pts</span>
                        {epic && kids.length > 0 && (
                          <div className="ml-auto flex items-center gap-2 text-xs text-slate-500">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                              <div className="h-full bg-emerald-500" style={{ width: `${(doneCount / kids.length) * 100}%` }} />
                            </div>
                            {doneCount}/{kids.length} done
                          </div>
                        )}
                      </div>
                      {open && (
                        <div className="divide-y divide-slate-100">
                          {rows.map((i) => (
                            <Row key={i.id} issue={i} onOpen={() => openIssue(i.id)} onPatch={(p) => patchIssue(i.id, p)} dragging={i.id === dragId} />
                          ))}
                          <button className="w-full px-4 py-2 text-left text-slate-400 hover:bg-slate-50 hover:text-slate-600" onClick={() => createIssue({ parent_id: epic?.id ?? null })}>
                            + Add issue{epic ? ` to ${epic.key}` : ""}
                          </button>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </BacklogDrop>
          </div>
          <DragOverlay>
            {dragged ? (
              <div className="card flex items-center gap-2 px-3 py-2 shadow-lg">
                <TypeIcon type={dragged.type} /> <span className="text-xs text-slate-500">{dragged.key}</span> {dragged.title}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
      {editing && <EditSprintDialog sprint={editing} onClose={() => setEditing(null)} />}
      {completing && <CompleteSprintDialog sprint={completing} onClose={() => setCompleting(null)} />}
    </div>
  );
}

function BacklogDrop({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "backlog" });
  return (
    <div ref={setNodeRef} className={cx("rounded-lg p-1 transition", isOver && "bg-indigo-50 ring-2 ring-indigo-300")}>
      {children}
    </div>
  );
}

function SprintSection({
  sprint,
  collapsed,
  onToggle,
  canStart,
  filter,
  onEdit,
  onComplete,
  call,
}: {
  sprint: Sprint;
  collapsed: boolean;
  onToggle: () => void;
  canStart: boolean;
  filter: (i: Issue) => boolean;
  onEdit: () => void;
  onComplete: () => void;
  call: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const { bundle, openIssue, patchIssue } = useProject();
  const stats = useSprintStats()(sprint);
  const { setNodeRef, isOver } = useDroppable({ id: `sprint:${sprint.id}` });
  const velocity = bundle.velocity.average;
  const rows = stats.items.filter(filter).sort((a, b) => a.position - b.position);
  const over = velocity != null && stats.points > velocity;
  const left = daysLeft(sprint);

  const suggest = () =>
    call(async () => {
      let capacity: number | undefined;
      if (velocity == null) {
        const v = prompt("No velocity yet. How many points should this sprint hold?", "20");
        if (!v) return;
        capacity = Number(v);
      }
      await api(`/api/sprints/${sprint.id}/suggest`, { method: "POST", json: { apply: true, capacity } });
    });

  return (
    <section ref={setNodeRef} className={cx("card overflow-hidden transition", isOver && "ring-2 ring-indigo-300", sprint.state === "active" && "border-indigo-200")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2.5">
        <button className="w-4 text-xs text-slate-400" onClick={onToggle}>{collapsed ? "▸" : "▾"}</button>
        <span className="font-semibold">{sprint.name}</span>
        <span className={cx("rounded px-1.5 py-0.5 text-[11px] font-medium", sprint.state === "active" ? "bg-indigo-100 text-indigo-700" : "bg-slate-200 text-slate-600")}>
          {sprint.state === "active" ? "Active" : "Planned"}
        </span>
        <span className="text-xs text-slate-500">
          {fmtDate(sprint.start_date)} – {fmtDate(sprint.end_date)}
          {sprint.state === "active" && left != null && ` · ${left} day${left === 1 ? "" : "s"} left`}
        </span>
        <span className="text-xs text-slate-500">
          {stats.items.length} issues · {sprint.state === "active" ? `${stats.donePoints}/${stats.points}` : stats.points} pts
          {stats.unestimated > 0 && <span className="text-amber-600"> · {stats.unestimated} unestimated</span>}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {sprint.state === "planned" && (
            <Button size="sm" onClick={suggest} title="Fill from the backlog up to the team's velocity, highest priority first">
              ✦ Suggest scope
            </Button>
          )}
          {sprint.state === "planned" ? (
            <Button size="sm" variant="primary" disabled={!canStart || stats.items.length === 0} title={!canStart ? "Complete the active sprint first" : undefined} onClick={() => call(() => api(`/api/sprints/${sprint.id}/start`, { method: "POST" }))}>
              Start sprint
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={onComplete}>Complete sprint</Button>
          )}
          <Button size="sm" variant="ghost" onClick={onEdit}>Edit</Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => confirm(`Delete ${sprint.name}? Its issues go back to the backlog.`) && call(() => api(`/api/sprints/${sprint.id}`, { method: "DELETE" }))}
          >
            ✕
          </Button>
        </div>
        {sprint.goal && <div className="w-full pl-6 text-slate-600">Goal: {sprint.goal}</div>}
        <CapacityBar points={stats.points} done={sprint.state === "active" ? stats.donePoints : 0} velocity={velocity} over={over} />
      </div>
      {!collapsed && (
        <div className="divide-y divide-slate-100">
          {rows.map((i) => (
            <Row key={i.id} issue={i} onOpen={() => openIssue(i.id)} onPatch={(p) => patchIssue(i.id, p)} />
          ))}
          {rows.length === 0 && (
            <div className="px-4 py-5 text-center text-slate-400">
              {stats.items.length ? "No issues match the filter." : "Drag issues here from the backlog, or use Suggest scope."}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function CapacityBar({ points, done, velocity, over }: { points: number; done: number; velocity: number | null; over: boolean }) {
  if (velocity == null) return null;
  const max = Math.max(points, velocity) || 1;
  return (
    <div className="flex w-full items-center gap-3 pl-6 text-xs text-slate-500">
      <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-200" title={`${points} pts planned vs ${velocity} velocity`}>
        <div className={cx("absolute inset-y-0 left-0", over ? "bg-amber-400" : "bg-indigo-300")} style={{ width: `${(points / max) * 100}%` }} />
        <div className="absolute inset-y-0 left-0 bg-indigo-600" style={{ width: `${(done / max) * 100}%` }} />
        <div className="absolute inset-y-0 w-0.5 bg-slate-700" style={{ left: `${(velocity / max) * 100}%` }} />
      </div>
      <span className={cx("w-44 text-right", over && "font-medium text-amber-700")}>
        {points} / {velocity} pts capacity{over ? " · over" : ""}
      </span>
    </div>
  );
}

function Row({ issue, onOpen, onPatch, dragging }: { issue: Issue; onOpen: () => void; onPatch: (p: Partial<Issue>) => void; dragging?: boolean }) {
  const { bundle } = useProject();
  const drag = useDraggable({ id: issue.id });
  const status = bundle.statuses.find((s) => s.id === issue.status_id);
  const scale = bundle.project.board_config.pointScale;
  const lowConf = issue.ai_points != null && (issue.ai_confidence ?? 1) < 0.6;
  return (
    <div ref={drag.setNodeRef} className={cx("group flex items-center gap-3 px-4 py-2 hover:bg-slate-50/80", dragging && "opacity-30")}>
      <span {...drag.listeners} {...drag.attributes} className="cursor-grab select-none text-slate-300 group-hover:text-slate-500" title="Drag to a sprint">
        ⋮⋮
      </span>
      <TypeIcon type={issue.type} />
      <span className="w-16 shrink-0 text-xs text-slate-500">{issue.key}</span>
      <button className="min-w-0 flex-1 truncate text-left hover:text-indigo-700" onClick={onOpen}>
        {issue.title}
      </button>
      <BlockedBadge issue={issue} />
      <SourceDocTag issue={issue} compact />
      {issue.carryovers > 0 && (
        <span title={`Carried over from ${issue.carryovers} sprint(s) unfinished`} className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
          ↻ {issue.carryovers}
        </span>
      )}
      {issue.ai_rationale && (
        <span title={issue.ai_rationale} className={cx("hidden text-xs md:inline", lowConf ? "text-amber-600" : "text-indigo-500")}>
          ✦ {Math.round((issue.ai_confidence ?? 0) * 100)}%
        </span>
      )}
      <PriorityIcon priority={issue.priority} />
      {status && (
        <span className="w-24 truncate rounded px-1.5 py-0.5 text-center text-[11px] font-medium" style={{ background: `${status.color}22`, color: status.color }}>
          {status.name}
        </span>
      )}
      <select
        title={issue.ai_points != null ? `AI suggested ${issue.ai_points}` : "Story points"}
        className={cx(
          "h-6 w-14 rounded-full border px-1.5 text-center text-xs font-semibold outline-none",
          issue.ai_points != null && issue.ai_points === issue.story_points ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-slate-100 text-slate-700",
        )}
        value={issue.story_points ?? ""}
        onChange={(e) => onPatch({ story_points: e.target.value === "" ? null : Number(e.target.value) })}
      >
        <option value="">-</option>
        {scale.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>
      <div className="flex w-8 justify-end">
        {issue.assignee ? (
          <Avatar name={issue.assignee} />
        ) : issue.ai_assignee ? (
          <button title={`Assign to suggested ${issue.ai_assignee}: ${issue.ai_assignee_reason ?? ""}`} onClick={() => onPatch({ assignee: issue.ai_assignee })} className="opacity-40 hover:opacity-100">
            <Avatar name={issue.ai_assignee} />
          </button>
        ) : (
          <Avatar name={null} />
        )}
      </div>
    </div>
  );
}
