"use client";
import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { api } from "@/lib/client";
import { PRIORITIES, SWIMLANES, type Issue, type Status, type Swimlane } from "@/lib/types";
import { PageHeader, useProject } from "./ProjectShell";
import { BlockedBadge } from "./deps";
import { SourceDocIcon } from "./SourceDoc";
import { CompleteSprintDialog, daysLeft, fmtDate, useSprintStats } from "./SprintDialogs";
import { Avatar, Button, Points, PriorityIcon, TypeIcon, cx, typeLabel } from "./ui";

interface Lane {
  key: string;
  label: string;
  /** Patch applied when a card is dropped into this lane. */
  patch: Partial<Issue>;
}

const LANE_LABEL: Record<Swimlane, string> = { none: "None", epic: "Epic", assignee: "Assignee", priority: "Priority", type: "Issue type" };

export function BoardView() {
  const { bundle, epics, byId, patchIssue, openIssue, refresh, createIssue } = useProject();
  const cfg = bundle.project.board_config;
  const [query, setQuery] = useState("");
  const activeSprint = bundle.sprints.find((s) => s.state === "active") ?? null;
  const [scope, setScope] = useState<"sprint" | "all">("sprint");
  const [completing, setCompleting] = useState(false);
  const sprintStats = useSprintStats();
  const sprintOnly = scope === "sprint" && activeSprint != null;
  const [assigneeFilter, setAssigneeFilter] = useState<string | null>(null);
  const [epicFilter, setEpicFilter] = useState<number | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const columns = bundle.statuses.filter((s) => !cfg.hiddenStatusIds.includes(s.id));
  const cards = useMemo(
    () =>
      bundle.issues
        .filter((i) => i.type !== "epic")
        .filter((i) => !sprintOnly || i.sprint_id === activeSprint!.id)
        .filter((i) => !query || `${i.key} ${i.title}`.toLowerCase().includes(query.toLowerCase()))
        .filter((i) => !assigneeFilter || (assigneeFilter === "__none" ? !i.assignee : i.assignee === assigneeFilter))
        .filter((i) => epicFilter == null || i.parent_id === epicFilter)
        .sort((a, b) => a.position - b.position),
    [bundle.issues, query, assigneeFilter, epicFilter, sprintOnly, activeSprint],
  );
  const assignees = [...new Set(bundle.issues.map((i) => i.assignee).filter(Boolean))] as string[];

  const lanes: Lane[] = useMemo(() => {
    switch (cfg.swimlane) {
      case "epic":
        return [...epics.map((e) => ({ key: `e${e.id}`, label: `${e.key} ${e.title}`, patch: { parent_id: e.id } })), { key: "e0", label: "No epic", patch: { parent_id: null } }];
      case "assignee":
        return [...assignees.sort().map((a) => ({ key: `a:${a}`, label: a, patch: { assignee: a } })), { key: "a:", label: "Unassigned", patch: { assignee: null } }];
      case "priority":
        return PRIORITIES.map((p) => ({ key: `p:${p}`, label: p[0].toUpperCase() + p.slice(1), patch: { priority: p } }));
      case "type":
        return cfg.enabledTypes.filter((t) => t !== "epic").map((t) => ({ key: `t:${t}`, label: typeLabel(t), patch: { type: t } }));
      default:
        return [{ key: "all", label: "", patch: {} }];
    }
  }, [cfg.swimlane, cfg.enabledTypes, epics, assignees.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const laneOf = (i: Issue): string => {
    switch (cfg.swimlane) {
      case "epic":
        return `e${i.parent_id && byId.get(i.parent_id)?.type === "epic" ? i.parent_id : 0}`;
      case "assignee":
        return `a:${i.assignee ?? ""}`;
      case "priority":
        return `p:${i.priority}`;
      case "type":
        return `t:${i.type}`;
      default:
        return "all";
    }
  };

  const setSwimlane = async (swimlane: Swimlane) => {
    await api(`/api/projects/${bundle.project.key}`, { method: "PATCH", json: { board_config: { swimlane } } });
    await refresh();
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (!e.over) return;
    const issue = byId.get(Number(e.active.id));
    if (!issue) return;
    const overId = String(e.over.id);
    let laneKey: string, statusId: number, position = issue.position;
    if (overId.startsWith("card:")) {
      // Dropped onto another card: take its cell and slot in just above it.
      const target = byId.get(Number(overId.slice(5)));
      if (!target || target.id === issue.id) return;
      laneKey = laneOf(target);
      statusId = target.status_id!;
      const cell = cards.filter((c) => c.status_id === statusId && laneOf(c) === laneKey && c.id !== issue.id);
      const idx = cell.findIndex((c) => c.id === target.id);
      const prev = idx > 0 ? cell[idx - 1].position : target.position - 1000;
      position = (prev + target.position) / 2;
    } else {
      const [lk, sid] = overId.split("|");
      laneKey = lk;
      statusId = Number(sid);
      const cell = cards.filter((c) => c.status_id === statusId && laneOf(c) === laneKey && c.id !== issue.id);
      position = cell.length ? cell[cell.length - 1].position + 1000 : issue.position;
    }
    const lane = lanes.find((l) => l.key === laneKey);
    const patch: Partial<Issue> = { position };
    if (statusId !== issue.status_id) patch.status_id = statusId;
    if (lane && laneKey !== laneOf(issue)) Object.assign(patch, lane.patch);
    void patchIssue(issue.id, patch);
  };

  const active = activeId != null ? byId.get(activeId) : null;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title={sprintOnly ? activeSprint!.name : "Board"}>
        {activeSprint && (
          <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
            {(["sprint", "all"] as const).map((v) => (
              <button key={v} onClick={() => setScope(v)} className={cx("rounded px-2.5 py-1 text-xs", scope === v ? "bg-slate-800 text-white" : "hover:bg-slate-100")}>
                {v === "sprint" ? "Active sprint" : "All issues"}
              </button>
            ))}
          </div>
        )}
        {sprintOnly && <Button onClick={() => setCompleting(true)}>Complete sprint</Button>}
        <Button variant="primary" onClick={() => createIssue(sprintOnly ? { sprint_id: activeSprint!.id } : {})}>
          + Create
        </Button>
      </PageHeader>
      {sprintOnly && (() => {
        const st = sprintStats(activeSprint!);
        const left = daysLeft(activeSprint!);
        return (
          <div className="-mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-6 pb-3 text-slate-500">
            <span>{fmtDate(activeSprint!.start_date)} – {fmtDate(activeSprint!.end_date)}{left != null && ` · ${left} day${left === 1 ? "" : "s"} left`}</span>
            <span>{st.donePoints} of {st.points} pts done</span>
            {activeSprint!.goal && <span className="text-slate-600">Goal: {activeSprint!.goal}</span>}
          </div>
        );
      })()}
      {!activeSprint && bundle.sprints.some((s) => s.state === "planned") && (
        <div className="-mt-2 px-6 pb-3 text-slate-500">No active sprint. Start one from the Backlog to focus the board on it.</div>
      )}
      <div className="flex flex-wrap items-center gap-3 px-6 pb-4">
        <input className="input max-w-56" placeholder="Search board" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="flex items-center -space-x-1">
          {assignees.map((a) => (
            <button key={a} onClick={() => setAssigneeFilter(assigneeFilter === a ? null : a)} className={cx("rounded-full ring-2", assigneeFilter === a ? "z-10 ring-indigo-500" : "ring-white")}>
              <Avatar name={a} size={28} />
            </button>
          ))}
          <button
            onClick={() => setAssigneeFilter(assigneeFilter === "__none" ? null : "__none")}
            className={cx("rounded-full ring-2", assigneeFilter === "__none" ? "z-10 ring-indigo-500" : "ring-white")}
          >
            <Avatar name={null} size={28} />
          </button>
        </div>
        <select className="input max-w-52" value={epicFilter ?? ""} onChange={(e) => setEpicFilter(e.target.value ? Number(e.target.value) : null)}>
          <option value="">All epics</option>
          {epics.map((e) => (
            <option key={e.id} value={e.id}>
              {e.key} {e.title}
            </option>
          ))}
        </select>
        <label className="ml-auto flex items-center gap-2 whitespace-nowrap text-slate-500">
          Group by
          <select className="input w-36" value={cfg.swimlane} onChange={(e) => setSwimlane(e.target.value as Swimlane)}>
            {SWIMLANES.map((s) => (
              <option key={s} value={s}>
                {LANE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={(e) => setActiveId(Number(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="min-h-0 flex-1 overflow-auto px-6 pb-6">
          <div className="inline-flex min-w-full flex-col gap-3">
            <div className="sticky top-0 z-10 flex gap-3 bg-[#f6f7f9] pb-1">
              {columns.map((s) => {
                const n = cards.filter((c) => c.status_id === s.id).length;
                const over = s.wip_limit != null && n > s.wip_limit;
                return (
                  <div key={s.id} className="flex w-72 shrink-0 items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                    {s.name}
                    <span className={cx("font-normal", over && "rounded bg-red-100 px-1 text-red-700")}>
                      {n}
                      {s.wip_limit != null && ` / ${s.wip_limit}`}
                    </span>
                  </div>
                );
              })}
            </div>
            {lanes.map((lane) => {
              const laneCards = cards.filter((c) => laneOf(c) === lane.key);
              if (cfg.swimlane !== "none" && laneCards.length === 0 && lane.key !== lanes[lanes.length - 1].key) return null;
              const isCollapsed = collapsed.has(lane.key);
              return (
                <div key={lane.key}>
                  {cfg.swimlane !== "none" && (
                    <button
                      className="mb-1.5 flex items-center gap-2 text-left font-medium text-slate-700"
                      onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(lane.key)) n.delete(lane.key); else n.add(lane.key); return n; })}
                    >
                      <span className="w-3 text-xs text-slate-400">{isCollapsed ? "▸" : "▾"}</span>
                      {cfg.swimlane === "assignee" && <Avatar name={lane.patch.assignee ?? null} size={20} />}
                      {lane.label}
                      <span className="text-xs font-normal text-slate-400">
                        {laneCards.length} issues · {laneCards.reduce((a, c) => a + (c.story_points ?? 0), 0)} pts
                      </span>
                    </button>
                  )}
                  {!isCollapsed && (
                    <div className="flex gap-3">
                      {columns.map((s) => (
                        <Cell key={s.id} id={`${lane.key}|${s.id}`} status={s}>
                          {laneCards.filter((c) => c.status_id === s.id).map((c) => (
                            <Card key={c.id} issue={c} onOpen={() => openIssue(c.id)} hidden={c.id === activeId} />
                          ))}
                        </Cell>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <DragOverlay>{active ? <CardBody issue={active} dragging /> : null}</DragOverlay>
      </DndContext>
      {completing && activeSprint && <CompleteSprintDialog sprint={activeSprint} onClose={() => setCompleting(false)} />}
    </div>
  );
}

function Cell({ id, status, children }: { id: string; status: Status; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-status={status.name}
      className={cx("flex min-h-24 w-72 shrink-0 flex-col gap-2 rounded-lg bg-slate-200/50 p-2 transition", isOver && "bg-indigo-100/70 ring-2 ring-indigo-300")}
    >
      {children}
    </div>
  );
}

function Card({ issue, onOpen, hidden }: { issue: Issue; onOpen: () => void; hidden: boolean }) {
  const drag = useDraggable({ id: issue.id });
  const drop = useDroppable({ id: `card:${issue.id}` });
  return (
    <div
      ref={(n) => {
        drag.setNodeRef(n);
        drop.setNodeRef(n);
      }}
      {...drag.attributes}
      {...drag.listeners}
      onClick={onOpen}
      className={cx("rounded-md", hidden && "opacity-30", drop.isOver && !hidden && "shadow-[0_-3px_0_0_#6366f1]")}
    >
      <CardBody issue={issue} />
    </div>
  );
}

function CardBody({ issue, dragging }: { issue: Issue; dragging?: boolean }) {
  const { bundle, byId } = useProject();
  const f = bundle.project.board_config.cardFields;
  const epic = issue.parent_id ? byId.get(issue.parent_id) : null;
  return (
    <div className={cx("cursor-grab select-none rounded-md border border-slate-200 bg-white p-2.5 shadow-sm hover:border-slate-300", dragging && "rotate-2 shadow-lg")}>
      <div className="leading-snug text-slate-800">{issue.title}</div>
      {f.epic && epic?.type === "epic" && bundle.project.board_config.swimlane !== "epic" && (
        <div className="mt-1.5 inline-block max-w-full truncate rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-700">{epic.title}</div>
      )}
      <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
        <TypeIcon type={issue.type} />
        {f.priority && <PriorityIcon priority={issue.priority} />}
        <span>{issue.key}</span>
        <BlockedBadge issue={issue} />
        <SourceDocIcon issue={issue} />
        <span className="ml-auto flex items-center gap-1.5">
          {f.aiBadge && !issue.assignee && issue.ai_assignee && (
            <span title={`Suggested: ${issue.ai_assignee}${issue.ai_assignee_reason ? ` (${issue.ai_assignee_reason})` : ""}`} className="opacity-50">
              <Avatar name={issue.ai_assignee} size={18} />
            </span>
          )}
          {f.points && <Points issue={issue} />}
          {f.assignee && issue.assignee && <Avatar name={issue.assignee} />}
        </span>
      </div>
    </div>
  );
}
