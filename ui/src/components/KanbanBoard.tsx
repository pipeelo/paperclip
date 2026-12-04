import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/lib/router";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { StatusIcon } from "./StatusIcon";
import { PriorityIcon } from "./PriorityIcon";
import { Identity } from "./Identity";
import type { Issue } from "@paperclipai/shared";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { isSuccessfulRunHandoffRequired } from "../lib/successful-run-handoff";

const boardStatuses = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "cancelled",
];

const COLLAPSED_COLUMNS_KEY = "paperclip:kanban-collapsed-columns";
const collapsibleDefaults: Record<string, boolean> = { backlog: true };

function readCollapsedColumns(): Record<string, boolean> {
  try {
    return { ...collapsibleDefaults, ...JSON.parse(localStorage.getItem(COLLAPSED_COLUMNS_KEY) ?? "{}") };
  } catch {
    return { ...collapsibleDefaults };
  }
}

function statusLabel(status: string): string {
  return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

interface Agent {
  id: string;
  name: string;
}

export interface KanbanCustomColumn {
  name: string;
  status: string;
  labelId: string;
}

interface BoardColumn {
  id: string;
  status: string;
  name?: string;
  labelId?: string;
}

interface PendingMove {
  status: string;
  labelIds: string[];
}

interface KanbanBoardProps {
  issues: Issue[];
  customColumns?: KanbanCustomColumn[];
  agents?: Agent[];
  liveIssueIds?: Set<string>;
  columnTotals?: Record<string, number>;
  hasMoreByStatus?: Record<string, boolean>;
  onLoadMoreColumn?: (status: string) => void;
  onUpdateIssue: (id: string, data: Record<string, unknown>) => void | Promise<unknown>;
  fillHeight?: boolean;
}

function ColumnLoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onVisibleRef = useRef(onVisible);
  onVisibleRef.current = onVisible;

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    let scrolled = false;
    const tryLoad = () => {
      if (visible && scrolled) onVisibleRef.current();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        tryLoad();
      },
      { rootMargin: "200px 0px" },
    );
    const onScroll = () => {
      scrolled = true;
      tryLoad();
    };
    observer.observe(element);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);

  return (
    <div ref={ref} className="py-2 text-center text-xs text-muted-foreground/60">
      Loading more…
    </div>
  );
}

/* ── Droppable Column ── */

function KanbanColumn({
  id,
  status,
  title,
  issues,
  agents,
  liveIssueIds,
  total,
  hasMore,
  onLoadMore,
  collapsed,
  onToggleCollapse,
  fillHeight,
}: {
  id: string;
  status: string;
  title?: string;
  issues: Issue[];
  agents?: Agent[];
  liveIssueIds?: Set<string>;
  total?: number;
  hasMore?: boolean;
  onLoadMore?: (status: string) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  fillHeight?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const label = title ?? statusLabel(status);

  if (collapsed) {
    return (
      <button
        ref={setNodeRef}
        type="button"
        onClick={onToggleCollapse}
        title={`Expand ${label}`}
        aria-expanded={false}
        className={`flex flex-col items-center gap-2 shrink-0 min-w-[48px] w-[48px] py-2 rounded-md transition-colors ${
          isOver ? "bg-accent/40" : "bg-muted/20 hover:bg-muted/40"
        }`}
      >
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
        <StatusIcon status={status} />
        <span className="text-xs text-muted-foreground/60 tabular-nums">{total ?? issues.length}</span>
        <span className="[writing-mode:vertical-rl] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
      </button>
    );
  }

  const isEmpty = issues.length === 0 && id === "cancelled";

  return (
    <div className={`flex flex-col shrink-0 transition-[width,min-width] ${fillHeight ? "md:min-h-0" : ""} ${isEmpty && !isOver ? "min-w-[48px] w-[48px]" : "min-w-[260px] w-[260px]"}`}>
      <div className={`flex items-center gap-2 px-2 py-2 mb-1 ${isEmpty && !isOver ? "justify-center" : ""}`}>
        <StatusIcon status={status} />
        {(!isEmpty || isOver) && (
          <>
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {label}
            </span>
            <span className="text-xs text-muted-foreground/60 ml-auto tabular-nums">
              {total ?? issues.length}
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title={`Collapse ${label}`}
                aria-expanded
                className="rounded p-0.5 text-muted-foreground hover:bg-accent/50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>
      <div
        ref={setNodeRef}
        className={`flex-1 min-h-[120px] rounded-md p-1 space-y-1 transition-colors ${fillHeight ? "md:overflow-y-auto" : ""} ${
          isOver ? "bg-accent/40" : "bg-muted/20"
        }`}
      >
        <SortableContext
          items={issues.map((i) => i.id)}
          strategy={verticalListSortingStrategy}
        >
          {issues.map((issue) => (
            <KanbanCard
              key={issue.id}
              issue={issue}
              agents={agents}
              isLive={liveIssueIds?.has(issue.id)}
            />
          ))}
        </SortableContext>
        {hasMore && onLoadMore ? (
          <ColumnLoadMore key={issues.length} onVisible={() => onLoadMore(status)} />
        ) : null}
      </div>
    </div>
  );
}

/* ── Draggable Card ── */

function KanbanCard({
  issue,
  agents,
  isLive,
  isOverlay,
}: {
  issue: Issue;
  agents?: Agent[];
  isLive?: boolean;
  isOverlay?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: issue.id, data: { issue } });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const agentName = (id: string | null) => {
    if (!id || !agents) return null;
    return agents.find((a) => a.id === id)?.name ?? null;
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`rounded-md border bg-card p-2.5 cursor-grab active:cursor-grabbing transition-shadow ${
        isDragging && !isOverlay ? "opacity-30" : ""
      } ${isOverlay ? "shadow-lg ring-1 ring-primary/20" : "hover:shadow-sm"}`}
    >
      <Link
        to={`/issues/${issue.identifier ?? issue.id}`}
        disableIssueQuicklook
        className="block no-underline text-inherit"
        onClick={(e) => {
          // Prevent navigation during drag
          if (isDragging) e.preventDefault();
        }}
      >
        <div className="flex items-start gap-1.5 mb-1.5">
          <span className="text-xs text-muted-foreground font-mono shrink-0">
            {issue.identifier ?? issue.id.slice(0, 8)}
          </span>
          {isSuccessfulRunHandoffRequired(issue) ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-50/60 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-300/35 dark:bg-amber-400/10 dark:text-amber-300"
              title="This issue needs a next step"
              aria-label="Needs next step"
            >
              <AlertTriangle className="h-3 w-3" />
              Next step
            </span>
          ) : null}
          {isLive && (
            <span className="relative flex h-2 w-2 shrink-0 mt-0.5">
              <span className="animate-pulse absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
            </span>
          )}
        </div>
        <p className="text-sm leading-snug line-clamp-2 mb-2">{issue.title}</p>
        <div className="flex items-center gap-2">
          <PriorityIcon priority={issue.priority} />
          {issue.assigneeAgentId && (() => {
            const name = agentName(issue.assigneeAgentId);
            return name ? (
              <Identity name={name} size="xs" />
            ) : (
              <span className="text-xs text-muted-foreground font-mono">
                {issue.assigneeAgentId.slice(0, 8)}
              </span>
            );
          })()}
        </div>
      </Link>
    </div>
  );
}

/* ── Main Board ── */

export function KanbanBoard({
  issues: serverIssues,
  customColumns,
  agents,
  liveIssueIds,
  columnTotals: serverColumnTotals,
  hasMoreByStatus,
  onLoadMoreColumn,
  onUpdateIssue,
  fillHeight = false,
}: KanbanBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pendingMoves, setPendingMoves] = useState<Record<string, PendingMove>>({});
  const [collapsedColumns, setCollapsedColumns] = useState(readCollapsedColumns);

  const toggleCollapse = useCallback((columnId: string) => {
    setCollapsedColumns((prev) => {
      const next = { ...prev, [columnId]: !prev[columnId] };
      localStorage.setItem(COLLAPSED_COLUMNS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const issues = useMemo(
    () => serverIssues.map((issue) => {
      const move = pendingMoves[issue.id];
      return move ? { ...issue, status: move.status as Issue["status"], labelIds: move.labelIds } : issue;
    }),
    [serverIssues, pendingMoves],
  );

  const columns = useMemo<BoardColumn[]>(
    () => boardStatuses.flatMap((status) => [
      { id: status, status },
      ...(customColumns ?? [])
        .filter((column) => column.status === status)
        .map((column) => ({ id: `label:${column.labelId}`, status, name: column.name, labelId: column.labelId })),
    ]),
    [customColumns],
  );

  const columnIdOf = useCallback(
    (issue: Issue) =>
      columns.find((column) => column.labelId && column.status === issue.status && issue.labelIds?.includes(column.labelId))?.id
      ?? issue.status,
    [columns],
  );

  const columnTotals = useMemo(() => {
    if (!serverColumnTotals) return undefined;
    const totals = { ...serverColumnTotals };
    for (const issue of serverIssues) {
      const move = pendingMoves[issue.id];
      if (!move || move.status === issue.status) continue;
      totals[issue.status] = (totals[issue.status] ?? 0) - 1;
      totals[move.status] = (totals[move.status] ?? 0) + 1;
    }
    for (const issue of issues) {
      if (columnIdOf(issue) !== issue.status) totals[issue.status] = (totals[issue.status] ?? 0) - 1;
    }
    return totals;
  }, [serverColumnTotals, serverIssues, pendingMoves, issues, columnIdOf]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const columnIssues = useMemo(() => {
    const grouped: Record<string, Issue[]> = {};
    for (const column of columns) {
      grouped[column.id] = [];
    }
    for (const issue of issues) {
      grouped[columnIdOf(issue)]?.push(issue);
    }
    return grouped;
  }, [issues, columns, columnIdOf]);

  const activeIssue = useMemo(
    () => (activeId ? issues.find((i) => i.id === activeId) : null),
    [activeId, issues]
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(event.active.id as string);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;

    const issueId = active.id as string;
    const issue = issues.find((i) => i.id === issueId);
    if (!issue) return;

    const overIssue = issues.find((i) => i.id === over.id);
    const targetId = overIssue ? columnIdOf(overIssue) : (over.id as string);
    const target = columns.find((column) => column.id === targetId);
    if (!target || target.id === columnIdOf(issue)) return;

    const customLabelIds = new Set(columns.flatMap((column) => (column.labelId ? [column.labelId] : [])));
    const currentLabelIds = issue.labelIds ?? [];
    const labelIds = [
      ...currentLabelIds.filter((labelId) => !customLabelIds.has(labelId)),
      ...(target.labelId ? [target.labelId] : []),
    ];
    const labelsChanged =
      labelIds.length !== currentLabelIds.length || labelIds.some((labelId) => !currentLabelIds.includes(labelId));
    const move: PendingMove = { status: target.status, labelIds };

    setPendingMoves((prev) => ({ ...prev, [issueId]: move }));
    void Promise.resolve(
      onUpdateIssue(issueId, {
        ...(target.status !== issue.status ? { status: target.status } : {}),
        ...(labelsChanged ? { labelIds } : {}),
      }),
    )
      .catch(() => undefined)
      .finally(() => {
        setPendingMoves((prev) => {
          if (prev[issueId] !== move) return prev;
          const { [issueId]: _settled, ...rest } = prev;
          return rest;
        });
      });
  }

  function handleDragOver(_event: DragOverEvent) {
    // Could be used for visual feedback; keeping simple for now
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      <div className={`flex gap-3 overflow-x-auto pb-4 -mx-2 px-2 ${fillHeight ? "md:min-h-0 md:flex-1" : ""}`}>
        {columns.map((column) => (
          <KanbanColumn
            key={column.id}
            id={column.id}
            status={column.status}
            title={column.name}
            issues={columnIssues[column.id] ?? []}
            agents={agents}
            liveIssueIds={liveIssueIds}
            total={columnTotals && !column.labelId ? (columnTotals[column.status] ?? 0) : undefined}
            hasMore={hasMoreByStatus?.[column.status]}
            onLoadMore={onLoadMoreColumn}
            collapsed={column.id in collapsibleDefaults ? collapsedColumns[column.id] : undefined}
            onToggleCollapse={column.id in collapsibleDefaults ? () => toggleCollapse(column.id) : undefined}
            fillHeight={fillHeight}
          />
        ))}
      </div>
      <DragOverlay>
        {activeIssue ? (
          <KanbanCard issue={activeIssue} agents={agents} isOverlay />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
