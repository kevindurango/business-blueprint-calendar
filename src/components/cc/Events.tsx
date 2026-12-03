import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, fmtDate, fmtDateYear, plural } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import {
  EVENTS_QUERY_KEY,
  proposal,
  roleInfo,
  srcLabel,
  tierOf,
  typeOfEvent,
  useEventData,
  type CalEvent,
  type Draft,
  type EventData,
  type Proposal,
} from "@/lib/cc/events";
import { Card, Empty, Label, Pill, Section, fieldClass } from "./bits";
import { useCc, useRun } from "./context";

type Sub = "calendar" | "types" | "workflows" | "confirm";

export function EventsView() {
  const q = useEventData(true);
  const [sub, setSub] = useState<Sub>("calendar");
  if (q.isLoading)
    return (
      <p className="text-sm text-muted-foreground">Loading the calendar and workflow reference…</p>
    );
  if (q.isError) return <Empty>Couldn't load events ({(q.error as Error).message}).</Empty>;
  const data = q.data!;
  if (!data.ref)
    return (
      <Empty>
        No event reference loaded yet. Run the Command Centre data import (it carries the workflows
        and event types).
      </Empty>
    );
  const subs: [Sub, string][] = [
    ["calendar", "Calendar events"],
    ["types", "Event types & tiers"],
    ["workflows", "Workflows"],
    ["confirm", "To confirm"],
  ];
  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-tight">Events & workflows</h1>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        Events come straight from the calendar. Event types with a workflow can be turned into a
        project: preview it, save a draft, then approve to create the milestones and dated tasks.
        Only admins can see this tab.
      </p>
      <div className="mt-4 flex flex-wrap gap-1">
        {subs.map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={sub === id ? "default" : "outline"}
            className="rounded-full"
            onClick={() => setSub(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="mt-6">
        {sub === "calendar" && <CalendarEvents data={data} />}
        {sub === "types" && <TypesAndTiers data={data} />}
        {sub === "workflows" && <Workflows data={data} />}
        {sub === "confirm" && <ToConfirm data={data} />}
      </div>
    </div>
  );
}

function useEventsRun() {
  const run = useRun();
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, success?: string) =>
    run(fn, success).then(async (ok) => {
      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
      return ok;
    });
}

// ---------------- Calendar events ----------------

function CalendarEvents({ data }: { data: EventData }) {
  const { m } = useCc();
  const ref = data.ref!;
  const [showPast, setShowPast] = useState(false);
  const { nav } = useCc();
  const [selected, setSelected] = useState<string | null>(nav.eventKey ?? null); // event key
  const draftByKey = new Map(data.drafts.map((d) => [d.key, d]));
  const rows = data.calendar.filter((e) => showPast || (e.end ?? e.start) >= addDays(m.now, -7));
  const sel = data.calendar.find((e) => e.key === selected) ?? null;
  const roles = roleInfo(
    data,
    m.people.map((p) => p.id),
  );
  const selProposal = sel ? proposal(ref, data.settings, data.calendar, sel, roles) : null;

  // Reference events (typed in from the 2027 Master Calendar) that aren't in the calendar yet.
  const missing = ref.CAL_EVENTS.filter(
    (r) =>
      !data.calendar.some((c) => c.start === r.start && typeOfEvent(c, data.settings) === r.type),
  );

  return (
    <div>
      {selProposal && (
        <ProposalPanel
          key={selProposal.key}
          p={selProposal}
          draft={draftByKey.get(selProposal.key)}
          data={data}
          onClose={() => setSelected(null)}
        />
      )}
      {sel && !selProposal && (
        <Card className="mb-4">
          This event's type has no workflow yet, so it can't be turned into a project.{" "}
          <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
            Close
          </Button>
        </Card>
      )}
      <label className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />{" "}
        Show past events
      </label>
      {!rows.length ? (
        <Empty>No upcoming events in the calendar.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                {["Date", "Event", "Type", "Tier", "Workflow", ""].map((h, i) => (
                  <th key={i} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((e) => (
                <EventRow
                  key={e.key}
                  e={e}
                  data={data}
                  draftByKey={draftByKey}
                  onOpen={() => {
                    setSelected(e.key);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {missing.length > 0 && (
        <Section title="2027 events not in the calendar yet" count={missing.length}>
          <p className="mb-2 max-w-3xl text-sm text-muted-foreground">
            These were typed into the Command Centre from the 2027 Master Calendar V2. The calendar
            is the source of truth, so add them there (here, or in the calendar itself) to plan
            their work. Adding one makes it visible in every calendar view.
          </p>
          <RefEvents events={missing} />
        </Section>
      )}
    </div>
  );
}

function EventRow({
  e,
  data,
  draftByKey,
  onOpen,
}: {
  e: CalEvent;
  data: EventData;
  draftByKey: Map<string, Draft>;
  onOpen: () => void;
}) {
  const ref = data.ref!;
  const { m } = useCc();
  const run = useEventsRun();
  const typeId = typeOfEvent(e, data.settings);
  const etype = ref.ETYPES.find((t) => t.id === typeId);
  const tierId = typeId ? tierOf(ref, data.settings, typeId) : null;
  const tier = tierId ? ref.TIERS[tierId] : null;
  const p = etype?.wf
    ? proposal(
        ref,
        data.settings,
        data.calendar,
        e,
        roleInfo(
          data,
          m.people.map((x) => x.id),
        ),
      )
    : null;
  const draft = p ? draftByKey.get(p.key) : undefined;
  const status = !etype
    ? "Type needs review"
    : !etype.wf
      ? tier
        ? "No workflow yet"
        : "Type needs review"
      : draft?.status === "approved"
        ? "Approved · project created"
        : draft
          ? "Draft"
          : "Not generated";
  const overridden = data.settings.eventTypes[e.key] !== undefined;
  return (
    <tr>
      <td className="whitespace-nowrap px-3 py-2">
        {fmtDate(e.start)}
        {e.end && e.end !== e.start && ` – ${fmtDate(e.end)}`} {e.start.slice(0, 4)}
      </td>
      <td className="px-3 py-2 font-medium">{e.title}</td>
      <td className="px-3 py-2">
        <select
          className={cn(fieldClass, "h-8 min-w-[150px]")}
          value={typeId ?? ""}
          aria-label={`Event type for ${e.title}`}
          onChange={(x) => {
            const eventTypes = { ...data.settings.eventTypes };
            if (x.target.value) eventTypes[e.key] = x.target.value;
            else delete eventTypes[e.key];
            void run(
              () => ev.saveEventSettings({ ...data.settings, eventTypes }),
              "Event type saved",
            );
          }}
        >
          <option value="">Needs review</option>
          {ref.ETYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        {overridden && <span className="ml-1 text-[11px] text-muted-foreground">set by you</span>}
      </td>
      <td className="px-3 py-2">
        {tier ? (
          `${tier.label} · ${tier.leadText}`
        ) : (
          <span className="text-muted-foreground">Needs review</span>
        )}
      </td>
      <td className="px-3 py-2">
        <Pill
          className={cn(
            draft?.status === "approved"
              ? "bg-emerald-100 text-emerald-900"
              : draft
                ? "bg-amber-100 text-amber-900"
                : "border border-border text-muted-foreground",
          )}
        >
          {status}
        </Pill>
      </td>
      <td className="px-3 py-2 text-right">
        {p && (
          <Button size="sm" variant="outline" onClick={onOpen}>
            {draft ? "Open" : "Preview workflow"}
          </Button>
        )}
      </td>
    </tr>
  );
}

const REF_CATEGORY: Record<string, { category: string; days?: string[] }> = {
  dd: { category: "deepdive" },
  ww: { category: "workshop" },
  conf: { category: "masterclass", days: ["masterclass", "blueprint", "blueprint", "roundtable"] },
  ft: { category: "fasttrack" },
  igrow: { category: "igrow" },
  adventure: { category: "adventureclub" },
  intl: { category: "conference" },
  masters: { category: "masters" },
  tour: { category: "tour" },
  wbs: { category: "wealth" },
};

function RefEvents({
  events,
}: {
  events: { key: string; title: string; type: string; start: string; end?: string; src: string }[];
}) {
  const run = useEventsRun();
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
      {events.map((r) => {
        const map = REF_CATEGORY[r.type];
        return (
          <li
            key={r.key}
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
          >
            <span>
              <span className="font-medium">{r.title}</span> · {fmtDateYear(r.start)}
              {r.end && ` – ${fmtDateYear(r.end)}`}
            </span>
            {map ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(
                    () => ev.addRefEventToCalendar(r, map.category, map.days ?? null),
                    `Added to the calendar: ${r.title}`,
                  )
                }
              >
                Add to calendar
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Add it in the calendar (no matching calendar type)
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------- Proposal: preview → draft → approve ----------------

function ProposalPanel({
  p,
  draft,
  data,
  onClose,
}: {
  p: Proposal;
  draft?: Draft;
  data: EventData;
  onClose: () => void;
}) {
  const { m, actor, go } = useCc();
  const run = useEventsRun();
  const ref = data.ref!;
  const approved = draft?.status === "approved";
  const lead = draft?.lead_days ?? 7;
  // Choices show immediately; each one is saved to the draft in the background.
  const [local, setLocal] = useState({
    owners: draft?.owners ?? {},
    excluded: draft?.excluded ?? {},
  });
  useEffect(
    () => setLocal({ owners: draft?.owners ?? {}, excluded: draft?.excluded ?? {} }),
    [draft],
  );
  const included = (k: string) => !local.excluded[k];
  const all = p.stages.flatMap((s) => s.tasks);
  const inc = all.filter((t) => included(t.key));
  const past = inc.filter((t) => t.past).length;
  const msCount = p.stages.filter((s) => s.tasks.some((t) => included(t.key))).length;
  const patch = (x: Partial<Pick<Draft, "owners" | "excluded" | "lead_days">>) => {
    // Always save the full set of choices, so two quick changes can't overwrite each other.
    const next = { owners: x.owners ?? local.owners, excluded: x.excluded ?? local.excluded };
    setLocal(next);
    return run(() =>
      ev.saveDraft(
        actor,
        p,
        { ...next, ...(x.lead_days !== undefined ? { lead_days: x.lead_days } : {}) },
        draft,
      ),
    );
  };

  return (
    <Card className="mb-6 border-primary/40">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {approved
              ? "Approved"
              : draft
                ? "Draft · not visible to the team"
                : "Preview · nothing saved yet"}
          </p>
          <h2 className="font-display text-xl font-semibold">{p.name}</h2>
          <p className="text-sm text-muted-foreground">
            {p.wf.label} workflow · {plural(inc.length, "task")} · {plural(msCount, "milestone")}
            {past
              ? ` · ${past} already past their original date (will show as Needs confirmation)`
              : ""}
          </p>
          {p.tier && (
            <p className="text-sm text-muted-foreground">
              {p.tier.label} · lead time {p.tier.leadText}
              {p.prepStart && ` → prep starts ${fmtDateYear(p.prepStart)}`}
            </p>
          )}
          {p.leadConflict && (
            <p className="text-sm text-amber-800 dark:text-amber-300">
              ⚠ The earliest step ({fmtDateYear(p.earliest)}) is before the tier's prep start: lead
              time to confirm.
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="wf-lead">Activation lead (days before each stage's work starts)</Label>
          <input
            id="wf-lead"
            type="number"
            min={0}
            max={365}
            className={cn(fieldClass, "w-28")}
            defaultValue={lead}
            disabled={!draft || approved}
            onBlur={(e) => {
              const v = Math.min(365, Math.max(0, Number(e.target.value) || 0));
              if (v !== lead) void patch({ lead_days: v });
            }}
          />
        </div>
        {!draft && (
          <Button
            onClick={() =>
              void run(
                () => ev.saveDraft(actor, p, {}),
                "Draft saved. Only admins can see it until you approve it.",
              )
            }
          >
            Save as draft for review
          </Button>
        )}
        {draft && !approved && (
          <>
            <Button
              onClick={() =>
                void run(async () => {
                  const id = await ev.approveDraft(
                    actor,
                    ref,
                    p,
                    { ...draft, ...local },
                    m.data.myPersonId,
                  );
                  go({ tab: "projects", projectId: id });
                }, `Approved: ${p.name} created`)
              }
            >
              Approve & create project
            </Button>
            <Button
              variant="ghost"
              onClick={() => void run(() => ev.discardDraft(p.key), "Draft discarded")}
            >
              Discard draft
            </Button>
          </>
        )}
        {approved && draft?.project_id && (
          <Button
            variant="outline"
            onClick={() => go({ tab: "projects", projectId: draft.project_id })}
          >
            Open the project →
          </Button>
        )}
      </div>
      {!draft && (
        <p className="mt-2 text-xs text-muted-foreground">
          Save a draft to choose owners, leave out steps and set the activation lead.
        </p>
      )}

      <div className="mt-4 space-y-4">
        {p.stages.map((s) => {
          const activeFrom = s.workStart ? addDays(s.workStart, -lead) : null;
          return (
            <div key={s.index}>
              <h3 className="text-sm font-semibold">
                {s.name}
                {s.scope === "session"
                  ? " (once per session)"
                  : s.scope === "month"
                    ? " (once per month)"
                    : ""}
              </h3>
              <p className="text-xs text-muted-foreground">
                {s.workStart
                  ? `Work starts ${fmtDateYear(s.workStart)} · active from ${fmtDateYear(activeFrom)} (${activeFrom! > m.now ? "scheduled" : "active now"})`
                  : "No dated steps"}
              </p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {s.tasks.map((t) => (
                  <li
                    key={t.key}
                    className={cn(
                      "grid gap-2 px-3 py-2 text-sm md:grid-cols-[auto_1fr_200px] md:items-center",
                      !included(t.key) && "opacity-50",
                    )}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Include ${t.title}`}
                      checked={included(t.key)}
                      disabled={!draft || approved}
                      onChange={(e) => {
                        const excluded = { ...local.excluded };
                        if (e.target.checked) delete excluded[t.key];
                        else excluded[t.key] = true;
                        void patch({ excluded });
                      }}
                    />
                    <div>
                      <div className="font-medium">{t.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {t.due ? fmtDateYear(t.due) : "Date to confirm"} · {t.rule}
                        {t.comp && ` · ${ref.COMPS[t.comp] ?? t.comp}`}
                        {t.roleTitle
                          ? ` · role: ${t.roleTitle}`
                          : t.ownerRole
                            ? ` · owner in source: ${t.ownerRole}`
                            : " · no role yet"}{" "}
                        · {srcLabel(ref, t.src)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {t.past && (
                          <Pill className="bg-red-100 text-red-900">Past · needs confirmation</Pill>
                        )}
                        {t.weekend && <Pill className="bg-amber-100 text-amber-900">Weekend</Pill>}
                        {t.gate && <Pill className="bg-sky-100 text-sky-900">Gate: {t.gate}</Pill>}
                        {t.flag && <Pill className="bg-amber-100 text-amber-900">⚠ {t.flag}</Pill>}
                      </div>
                    </div>
                    <select
                      className={cn(fieldClass, "h-8")}
                      aria-label={`Assign ${t.title}`}
                      disabled={!draft || approved}
                      value={t.key in local.owners ? local.owners[t.key] || "none" : "role"}
                      onChange={(e) => {
                        const owners = { ...local.owners };
                        // "role" = follow the step's role; "none" = leave unassigned; else a person.
                        if (e.target.value === "role") delete owners[t.key];
                        else owners[t.key] = e.target.value === "none" ? "" : e.target.value;
                        void patch({ owners });
                      }}
                    >
                      <option value="role">
                        {t.defaultOwner
                          ? `${m.person(t.defaultOwner)?.name ?? "Someone"} (${t.roleTitle})`
                          : t.roleTitle
                            ? `No one in ${t.roleTitle}`
                            : "Unassigned (no role)"}
                      </option>
                      <option value="none">Leave unassigned</option>
                      {m.people.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------- Reference views ----------------

function TypesAndTiers({ data }: { data: EventData }) {
  const ref = data.ref!;
  const run = useEventsRun();
  return (
    <div>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {Object.entries(ref.TIERS).map(([id, t]) => (
          <Card key={id}>
            <div className="font-semibold">{t.label}</div>
            <div className="text-sm">Lead time: {t.leadText}</div>
            {t.rule && <p className="mt-1 text-xs text-muted-foreground">{t.rule}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {ref.ETYPES.filter((e) => tierOf(ref, data.settings, e.id) === id)
                .map((e) => e.label)
                .join(", ") || "No types"}
            </p>
          </Card>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {["Event type", "Tier", "Workflow", "Notes"].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ref.ETYPES.map((e) => {
              const current = tierOf(ref, data.settings, e.id);
              const editable = !e.tier || data.settings.tiers[e.id] !== undefined;
              return (
                <tr key={e.id}>
                  <td className="px-3 py-2 font-medium">{e.label}</td>
                  <td className="px-3 py-2">
                    {editable ? (
                      <select
                        className={cn(fieldClass, "h-8 w-auto")}
                        value={current ?? ""}
                        aria-label={`Tier for ${e.label}`}
                        onChange={(x) => {
                          const tiers = { ...data.settings.tiers };
                          if (x.target.value) tiers[e.id] = x.target.value;
                          else delete tiers[e.id];
                          void run(
                            () => ev.saveEventSettings({ ...data.settings, tiers }),
                            x.target.value ? "Tier set" : "Back to Needs review",
                          );
                        }}
                      >
                        <option value="">Needs review</option>
                        {Object.entries(ref.TIERS).map(([id, t]) => (
                          <option key={id} value={id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      ref.TIERS[current ?? ""]?.label
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {e.wf ? (
                      ref.WF[e.wf]?.label
                    ) : (
                      <span className="text-muted-foreground">None yet</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{e.info}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Workflows({ data }: { data: EventData }) {
  const ref = data.ref!;
  const { m } = useCc();
  const run = useEventsRun();
  const activeRoles = data.roles.filter((r) => r.active);
  const roleOf = (wfId: string, stepId: string) =>
    data.stepRoles.find((x) => x.workflow === wfId && x.step_id === stepId)?.role_id ?? "";
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Each step goes to the person in its role when an event's workflow is approved. Change a
        step's role here; who fills each role is set under{" "}
        <span className="font-medium">Roles</span>.
      </p>
      {Object.entries(ref.WF).map(([id, wf]) => (
        <Card key={id}>
          <h2 className="font-display text-lg font-semibold">
            {wf.label}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              {plural(
                wf.stages.reduce((n, s) => n + s.steps.length, 0),
                "step",
              )}
            </span>
          </h2>
          {wf.notes?.map((n, i) => (
            <p key={i} className="mt-1 text-sm text-muted-foreground">
              {n}
            </p>
          ))}
          {wf.stages.map((s) => (
            <div key={s.name} className="mt-3">
              <h3 className="text-sm font-semibold">
                {s.name}
                {s.scope === "session"
                  ? " (once per session)"
                  : s.scope === "month"
                    ? " (once per month)"
                    : ""}
              </h3>
              <ul className="mt-1 space-y-1 text-sm">
                {s.steps.map((st) => {
                  const roleId = roleOf(id, st.id);
                  const role = data.roles.find((r) => r.id === roleId);
                  const holder = role
                    ? (m.person(role.person_id) ?? m.person(role.backup_person_id))
                    : undefined;
                  return (
                    <li key={st.id} className="grid gap-1 md:grid-cols-[1fr_260px] md:items-center">
                      <div>
                        <span className="font-medium">{st.t}</span>
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          · {st.txt}
                          {st.c && ` · ${ref.COMPS[st.c] ?? st.c}`}
                          {st.owner && ` · owner in source: ${st.owner}`} · {srcLabel(ref, st.src)}
                          {st.flag && ` · ⚠ ${st.flag}`}
                        </span>
                      </div>
                      <div>
                        <select
                          className={cn(fieldClass, "h-8")}
                          aria-label={`Role for ${st.t}`}
                          value={roleId}
                          onChange={(e) =>
                            void run(
                              () => ev.setStepRole(id, st.id, e.target.value || null),
                              "Step role saved",
                            )
                          }
                        >
                          <option value="">No role (stays unassigned)</option>
                          {activeRoles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title}
                            </option>
                          ))}
                        </select>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {role
                            ? holder
                              ? `Goes to ${holder.name}`
                              : "No one in this role yet"
                            : "Unassigned"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </Card>
      ))}
    </div>
  );
}

function ToConfirm({ data }: { data: EventData }) {
  const ref = data.ref!;
  const flags = useMemo(() => {
    const out: { where: string; text: string }[] = [];
    for (const wf of Object.values(ref.WF)) {
      for (const s of wf.stages)
        for (const st of s.steps)
          if (st.flag) out.push({ where: `${wf.label} · ${st.t}`, text: st.flag });
      for (const n of wf.notes ?? [])
        if (/confirm|differ|longer/i.test(n)) out.push({ where: wf.label, text: n });
    }
    const unclassified = ref.ETYPES.filter((e) => !tierOf(ref, data.settings, e.id)).map(
      (e) => e.label,
    );
    if (unclassified.length)
      out.push({ where: "Event types", text: `No tier yet: ${unclassified.join(", ")}` });
    out.push({
      where: "Owners",
      text: "Most workflow steps have no named owner; assign them when approving each event.",
    });
    return out;
  }, [ref, data.settings]);
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
      {flags.map((f, i) => (
        <li key={i} className="px-4 py-2 text-sm">
          <span className="font-medium">{f.where}:</span> {f.text}
        </li>
      ))}
    </ul>
  );
}
