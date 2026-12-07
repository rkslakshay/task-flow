"use client";

import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Archive, ArchiveRestore, Bookmark, BookmarkPlus, CheckCheck, CheckSquare, Filter, FolderInput, ListChecks, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cn, Confirm, Empty, Input, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger, Segmented, Select } from "@/components/ui";
import { archiveTasks, deleteTasks, newId, restoreTasks, setStatus, toggleDone, updateTask } from "@/lib/client/actions";
import { dispatch, getData, useData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import { EMPTY_FILTERS, filterTasks, positionBetween, sortTasks, type SortKey, type TaskFilters } from "@/lib/task-utils";
import { PRIORITIES, STATUSES, type SavedView, type Status, type Task } from "@/lib/types";
import { TaskRow } from "./task-row";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "manual", label: "Manual order" },
  { value: "priority", label: "Priority" },
  { value: "due", label: "Due date" },
  { value: "created", label: "Newest" },
  { value: "updated", label: "Recently updated" },
  { value: "title", label: "Title" },
];

const ANY = "__any";
const PAGE_SIZE = 100;

function SortableRow({ task, ...rest }: { task: Task; active?: boolean; hideProject?: boolean; selected: boolean; selectable: boolean; onSelect: (v: boolean) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn("bg-surface", isDragging && "relative z-10 rounded-lg shadow-float ring-1 ring-line-strong")}>
      <TaskRow task={task} {...rest} dragHandle={{ ...attributes, ...listeners }} />
    </div>
  );
}

function FilterPopover({ f, set, hideProject }: { f: TaskFilters; set: (p: Partial<TaskFilters>) => void; hideProject?: boolean }) {
  const projects = useData((d) => d.projects);
  const labels = useData((d) => d.labels);
  const categories = useData((d) => d.categories);
  const active = f.statuses.length + f.priorities.length + (f.projectId && !hideProject ? 1 : 0) + (f.categoryId ? 1 : 0) + (f.labelId ? 1 : 0) + (f.due !== "any" ? 1 : 0);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button className={active ? "border-accent/50" : undefined}><Filter /> Filter{active ? ` (${active})` : ""}</Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3" align="end">
        <div>
          <p className="mb-1 text-xs text-muted">Status</p>
          <div className="flex flex-wrap gap-1">
            {STATUSES.map((s) => (
              <button key={s.id} type="button" aria-pressed={f.statuses.includes(s.id)} onClick={() => set({ statuses: toggle(f.statuses, s.id) })} className={cn("rounded-md border px-2 py-0.5 text-xs", f.statuses.includes(s.id) ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:bg-surface-3")}>{s.label}</button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs text-muted">Priority</p>
          <div className="flex flex-wrap gap-1">
            {PRIORITIES.map((p) => (
              <button key={p.id} type="button" aria-pressed={f.priorities.includes(p.id)} onClick={() => set({ priorities: toggle(f.priorities, p.id) })} className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs", f.priorities.includes(p.id) ? "border-accent bg-accent/15 text-ink" : "border-line text-muted hover:bg-surface-3")}>
                <span className="size-1.5 rounded-full" style={{ background: p.color }} />{p.label}
              </button>
            ))}
          </div>
        </div>
        <Select ariaLabel="Filter by due date" value={f.due} onValueChange={(v) => set({ due: v as TaskFilters["due"] })} options={[{ value: "any", label: "Any due date" }, { value: "overdue", label: "Overdue" }, { value: "today", label: "Due today" }, { value: "week", label: "Due this week" }, { value: "none", label: "No due date" }]} />
        {!hideProject && (
          <Select ariaLabel="Filter by project" value={f.projectId ?? ANY} onValueChange={(v) => set({ projectId: v === ANY ? null : v })} options={[{ value: ANY, label: "Any project" }, { value: "none", label: "No project" }, ...projects.map((p) => ({ value: p.id, label: p.name, color: p.color }))]} />
        )}
        <Select ariaLabel="Filter by category" value={f.categoryId ?? ANY} onValueChange={(v) => set({ categoryId: v === ANY ? null : v })} options={[{ value: ANY, label: "Any category" }, ...categories.map((c) => ({ value: c.id, label: c.name, color: c.color }))]} />
        <Select ariaLabel="Filter by label" value={f.labelId ?? ANY} onValueChange={(v) => set({ labelId: v === ANY ? null : v })} options={[{ value: ANY, label: "Any label" }, ...labels.map((l) => ({ value: l.id, label: l.name, color: l.color }))]} />
        {active > 0 && (
          <Button size="sm" variant="ghost" className="w-full" onClick={() => set({ statuses: [], priorities: [], categoryId: null, labelId: null, due: "any", ...(hideProject ? {} : { projectId: null }) })}>Clear filters</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function BulkBar({ ids, clear, archivedView }: { ids: string[]; clear: () => void; archivedView: boolean }) {
  const tasks = useData((d) => d.tasks);
  const projects = useData((d) => d.projects);
  const [confirm, setConfirm] = useState(false);
  const selected = tasks.filter((t) => ids.includes(t.id));
  const applyStatus = (status: Status) => {
    selected.forEach((t) => setStatus(t, status));
    clear();
  };
  return (
    <div data-testid="bulk-bar" className="anim-in sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-line-strong bg-surface-3 p-1.5 shadow-float">
      <span className="tabular px-2 text-[13px] font-medium">{ids.length} selected</span>
      <Button size="sm" onClick={() => applyStatus("done")}><CheckCheck /> Complete</Button>
      <Menu>
        <MenuTrigger asChild><Button size="sm"><ListChecks /> Set</Button></MenuTrigger>
        <MenuContent align="start">
          <MenuLabel>Status</MenuLabel>
          {STATUSES.map((s) => <MenuItem key={s.id} onSelect={() => applyStatus(s.id)}><span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}</MenuItem>)}
          <MenuSeparator />
          <MenuLabel>Priority</MenuLabel>
          {PRIORITIES.map((p) => <MenuItem key={p.id} onSelect={() => { ids.forEach((id) => updateTask(id, { priority: p.id })); clear(); }}><span className="size-2 rounded-full" style={{ background: p.color }} />{p.label}</MenuItem>)}
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild><Button size="sm"><FolderInput /> Move</Button></MenuTrigger>
        <MenuContent align="start">
          <MenuItem onSelect={() => { ids.forEach((id) => updateTask(id, { projectId: null })); clear(); }}>No project</MenuItem>
          {projects.map((p) => <MenuItem key={p.id} onSelect={() => { ids.forEach((id) => updateTask(id, { projectId: p.id, inbox: false })); clear(); }}><span className="size-2 rounded-sm" style={{ background: p.color }} />{p.name}</MenuItem>)}
        </MenuContent>
      </Menu>
      {archivedView ? (
        <Button size="sm" onClick={() => { restoreTasks(ids); clear(); }}><ArchiveRestore /> Restore</Button>
      ) : (
        <Button size="sm" onClick={() => { archiveTasks(ids); clear(); }}><Archive /> Archive</Button>
      )}
      <Button size="sm" variant="danger" onClick={() => setConfirm(true)}><Trash2 /> Delete</Button>
      <Button size="iconSm" variant="ghost" className="ml-auto" aria-label="Clear selection" onClick={clear}><X /></Button>
      <Confirm open={confirm} onOpenChange={setConfirm} title={`Delete ${ids.length} task${ids.length === 1 ? "" : "s"}?`} body="They and their subtasks will be permanently deleted. Archive them instead if you may need them later." onConfirm={() => { deleteTasks(ids); clear(); }} />
    </div>
  );
}

const sameView = (a: TaskFilters, aSort: SortKey, b: SavedView) => aSort === b.sort && JSON.stringify({ ...EMPTY_FILTERS, ...a }) === JSON.stringify({ ...EMPTY_FILTERS, ...b.filters });

/** Named filter + sort combinations, stored with the account so every device has them. */
function SavedViewsBar({ filters, sort, apply }: { filters: TaskFilters; sort: SortKey; apply: (v: SavedView | null) => void }) {
  const views = useData((d) => d.user.settings.savedViews ?? []);
  // Saved views live in the account's settings: a read-only demo account can use, not change, them.
  const readOnly = useReadOnly();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const current = views.find((v) => sameView(filters, sort, v));
  const isDefault = sort === "priority" && JSON.stringify(filters) === JSON.stringify(EMPTY_FILTERS);
  const save = () => {
    const clean = name.trim();
    if (!clean) return;
    const view: SavedView = { id: newId(), name: clean, filters: { ...filters }, sort };
    if (!dispatch({ type: "settings.update", settings: { savedViews: [...views, view] } })) return;
    setName("");
    setOpen(false);
  };
  const remove = (id: string) => dispatch({ type: "settings.update", settings: { savedViews: views.filter((v) => v.id !== id) } });
  if (!views.length && isDefault) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Saved views">
      <button type="button" aria-pressed={isDefault} onClick={() => apply(null)} className={cn("h-7 rounded-full border px-3 text-xs transition-colors max-sm:h-9", isDefault ? "border-accent bg-accent/12 text-ink" : "border-line text-muted hover:bg-surface-2 hover:text-ink")}>
        All open
      </button>
      {views.map((v) => (
        <span key={v.id} className={cn("flex h-7 items-center rounded-full border text-xs transition-colors max-sm:h-9", current?.id === v.id ? "border-accent bg-accent/12 text-ink" : "border-line text-muted hover:bg-surface-2 hover:text-ink")}>
          <button type="button" aria-pressed={current?.id === v.id} onClick={() => apply(v)} className="flex h-full items-center gap-1.5 pr-1 pl-3">
            <Bookmark className="size-3" />
            {v.name}
          </button>
          {!readOnly && (
            <button type="button" aria-label={"Delete view " + v.name} onClick={() => remove(v.id)} className="mr-1 rounded-full p-1 text-faint hover:bg-surface-3 hover:text-ink">
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {!current && !isDefault && !readOnly && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost"><BookmarkPlus /> Save view</Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-2">
              <p className="text-xs text-muted">Save these filters and this sort as a view.</p>
              <Input aria-label="View name" placeholder="e.g. Urgent this week" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <Button type="submit" variant="primary" size="sm" className="w-full" disabled={!name.trim()}>Save view</Button>
            </form>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
};

export function TaskList({ projectId }: { projectId?: string }) {
  const tasks = useData((d) => d.tasks);
  // A saved view can be opened directly, e.g. from the command palette: /tasks?view=<id>
  // Read only: React may discard this first render and run it again before it commits (a slow
  // navigation is interrupted by other updates), and the URL is not updated until then, so the
  // pending view is cleared only after mounting (the effect below), never here.
  const [initialView] = useState(() => {
    if (projectId) return null;
    const id = useUI.getState().pendingView ?? new URLSearchParams(location.search).get("view");
    return id ? ((getData().user.settings.savedViews ?? []).find((v) => v.id === id) ?? null) : null;
  });
  useEffect(() => {
    if (!projectId && useUI.getState().pendingView) useUI.setState({ pendingView: null });
  }, [projectId]);
  const [filters, setFilters] = useState<TaskFilters>(initialView ? { ...EMPTY_FILTERS, ...initialView.filters } : { ...EMPTY_FILTERS, projectId: projectId ?? null });
  const [sort, setSort] = useState<SortKey>(initialView?.sort ?? "priority");
  const [cursor, setCursor] = useState(-1);
  const search = useRef<HTMLInputElement>(null);
  const applyView = (v: SavedView | null) => {
    setFilters(v ? { ...EMPTY_FILTERS, ...v.filters } : { ...EMPTY_FILTERS });
    setSort(v?.sort ?? "priority");
    setCursor(-1);
  };
  // The command palette opens a saved view on this page without a reload.
  useEffect(() => {
    if (projectId) return;
    const onApply = (e: Event) => {
      const view = (getData().user.settings.savedViews ?? []).find((v) => v.id === (e as CustomEvent<string>).detail);
      if (!view) return;
      setFilters({ ...EMPTY_FILTERS, ...view.filters });
      setSort(view.sort);
      setCursor(-1);
    };
    window.addEventListener("taskflow:apply-view", onApply);
    return () => window.removeEventListener("taskflow:apply-view", onApply);
  }, [projectId]);
  const [selected, setSelected] = useState<string[]>([]);
  const [selectingState, setSelecting] = useState(false);
  // Bulk selection only exists to change tasks, so a read-only demo account never enters it.
  const readOnly = useReadOnly();
  const selecting = selectingState && !readOnly;
  const set = (p: Partial<TaskFilters>) => setFilters((f) => ({ ...f, ...p }));

  const [limit, setLimit] = useState(PAGE_SIZE);
  const visible = useMemo(() => sortTasks(filterTasks(tasks, filters), sort), [tasks, filters, sort]);
  // Rendering is capped: thousands of rows would make every interaction slow.
  const shown = useMemo(() => visible.slice(0, limit), [visible, limit]);
  // Mouse + Touch, not Pointer + Touch: a pointer sensor claims touches first and then cancels.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 80, tolerance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = shown.map((t) => t.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    const rest = shown.filter((t) => t.id !== active.id);
    const position = positionBetween(rest[to - 1]?.position, rest[to]?.position);
    if (from >= 0) updateTask(String(active.id), { position });
  };

  // Keyboard: J/K move, Enter or O opens, X completes, Delete removes (with undo), / searches.
  const latest = useRef({ shown, cursor });
  useEffect(() => {
    latest.current = { shown, cursor };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      const { shown: list, cursor: at } = latest.current;
      const current = at >= 0 ? list[at] : undefined;
      const move = (to: number) => {
        e.preventDefault();
        setCursor(Math.max(0, Math.min(list.length - 1, to)));
        requestAnimationFrame(() => document.querySelector('[data-testid="task-row"][data-active="true"]')?.scrollIntoView({ block: "nearest" }));
      };
      if (e.key === "j") move(at + 1);
      else if (e.key === "k") move(at < 0 ? 0 : at - 1);
      else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (current && (e.key === "Enter" || e.key === "o")) {
        e.preventDefault();
        useUI.getState().openTask(current.id);
      } else if (current && e.key === "x") toggleDone(current);
      else if (current && (e.key === "Delete" || e.key === "#")) deleteTasks([current.id]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const activeId = cursor >= 0 ? shown[cursor]?.id : undefined;

  const clearSel = () => {
    setSelected([]);
    setSelecting(false);
  };
  const emptyText = filters.query || filters.statuses.length || filters.priorities.length || filters.due !== "any" ? "No tasks match these filters" : filters.view === "archived" ? "Nothing archived" : filters.view === "completed" ? "Nothing completed yet" : "No open tasks";

  return (
    <div>
      {!projectId && <SavedViewsBar filters={filters} sort={sort} apply={applyView} />}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-faint" />
          <Input ref={search} aria-label="Search tasks" placeholder="Search tasks" className="pl-8" value={filters.query} onChange={(e) => set({ query: e.target.value })} />
        </div>
        <Segmented value={filters.view} onChange={(v) => { set({ view: v }); clearSel(); }} options={[{ value: "active", label: "Open" }, { value: "completed", label: "Done" }, { value: "archived", label: "Archived" }]} />
        <FilterPopover f={filters} set={set} hideProject={!!projectId} />
        <Select ariaLabel="Sort tasks" className="w-40" value={sort} onValueChange={(v) => setSort(v as SortKey)} options={SORTS} />
        {!readOnly && <Button aria-pressed={selecting} className={selecting ? "border-accent/50" : undefined} onClick={() => (selecting ? clearSel() : setSelecting(true))}><CheckSquare /> Select</Button>}
      </div>

      {selecting && selected.length > 0 && <BulkBar ids={selected} clear={clearSel} archivedView={filters.view === "archived"} />}
      {selecting && (
        <div className="mb-2 flex gap-3 px-1 text-xs text-muted">
          <button type="button" className="hover:text-ink" onClick={() => setSelected(visible.map((t) => t.id))}>Select all {visible.length}</button>
          <button type="button" className="hover:text-ink" onClick={() => setSelected([])}>Select none</button>
        </div>
      )}

      <Card className="overflow-hidden">
        {visible.length ? (
          sort === "manual" ? (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                <div className="divide-y divide-line">
                  {shown.map((t) => (
                    <SortableRow key={t.id} task={t} active={t.id === activeId} hideProject={!!projectId} selectable={selecting} selected={selected.includes(t.id)} onSelect={(v) => setSelected((s) => (v ? [...s, t.id] : s.filter((x) => x !== t.id)))} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          ) : (
            <div className="divide-y divide-line">
              {shown.map((t) => (
                <TaskRow key={t.id} task={t} active={t.id === activeId} hideProject={!!projectId} selectable={selecting} selected={selected.includes(t.id)} onSelect={(v) => setSelected((s) => (v ? [...s, t.id] : s.filter((x) => x !== t.id)))} />
              ))}
            </div>
          )
        ) : (
          <Empty icon={<CheckSquare />} title={emptyText} action={filters.view === "active" && !readOnly ? <Button variant="primary" onClick={() => useUI.getState().openQuickAdd(projectId ? { projectId } : undefined)}>New task</Button> : undefined} />
        )}
      </Card>
      {shown.length < visible.length && (
        <Button className="mt-2 w-full" onClick={() => setLimit((l) => l + PAGE_SIZE * 2)}>Show more ({visible.length - shown.length} left)</Button>
      )}
      {visible.length > 0 && <p className="tabular mt-2 px-1 text-xs text-faint">{visible.length} task{visible.length === 1 ? "" : "s"}{sort !== "manual" && !readOnly ? " · choose Manual order to drag and drop" : ""}</p>}
    </div>
  );
}
