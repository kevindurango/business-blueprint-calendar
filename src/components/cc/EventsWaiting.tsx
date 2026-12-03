import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { fmtDate, plural } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import { firstName } from "@/lib/cc/compute";
import { EVENTS_QUERY_KEY, eventsWaiting, roleInfo, useEventData } from "@/lib/cc/events";
import { leaveByPerson } from "@/lib/cc/schedule";
import { Section } from "./bits";
import { useCc, useRun } from "./context";

/** New calendar events whose workflow is ready: each step already assigned by role. One click approves. */
export function EventsWaiting() {
  const { m, actor, go } = useCc();
  const [showAll, setShowAll] = useState(false);
  const run = useRun();
  const qc = useQueryClient();
  const q = useEventData(actor.isAdmin);
  if (!actor.isAdmin || !q.data?.ref) return null;
  const data = q.data;
  const ref = data.ref!;
  const waiting = eventsWaiting(
    data,
    roleInfo(
      data,
      m.people.map((p) => p.id),
    ),
  );
  if (!waiting.length) return null;
  const shown = showAll ? waiting : waiting.slice(0, 3);
  return (
    <Section
      title="New events ready to approve"
      count={waiting.length}
      description="Upcoming calendar events with a workflow. Steps are assigned by role; nothing reaches the team until you approve."
    >
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-sky-200 bg-card dark:border-sky-900">
        {shown.map((p) => {
          const tasks = p.stages.flatMap((s) => s.tasks);
          const assigned = tasks.filter((t) => t.defaultOwner).length;
          const people = new Set(tasks.map((t) => t.defaultOwner).filter(Boolean)).size;
          const past = tasks.filter((t) => t.past).length;
          return (
            <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium">{p.name}</div>
                <p className="text-xs text-muted-foreground">
                  {p.wf.label} workflow · starts {fmtDate(p.sessions[0].start)} ·{" "}
                  {plural(tasks.length, "task")}, {assigned} assigned by role to{" "}
                  {plural(people, "person", "people")}
                  {assigned < tasks.length ? ` · ${tasks.length - assigned} unassigned` : ""}
                  {past ? ` · ${past} already past their date` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void run(async () => {
                      await ev.approveWithRoles(
                        actor,
                        ref,
                        p,
                        m.data.myPersonId,
                        leaveByPerson(data.leave, m.people),
                        (id) => firstName(m.person(id)) || "The assignee",
                      );
                      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
                    }, `Approved: ${p.name}`)
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => go({ tab: "events", eventKey: p.event.key })}
                >
                  Review first
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {waiting.length > 3 && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${waiting.length}`}
        </Button>
      )}
    </Section>
  );
}
