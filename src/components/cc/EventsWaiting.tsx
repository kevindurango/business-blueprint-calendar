import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { fmtDate, plural } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import { firstName } from "@/lib/cc/compute";
import { EVENTS_QUERY_KEY, eventsWaiting, roleInfo, useEventData } from "@/lib/cc/events";
import { leaveByPerson } from "@/lib/cc/schedule";
import { Card } from "./bits";
import { useCc, useRun } from "./context";

/** New calendar events whose workflow is ready: each step already assigned by role. One click approves. */
export function EventsWaiting() {
  const { m, actor, go } = useCc();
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
  return (
    <div className="mt-6 space-y-3">
      <h2 className="font-display text-lg font-semibold">
        New events ready to approve{" "}
        <span className="text-sm font-normal text-muted-foreground">{waiting.length}</span>
      </h2>
      <p className="text-sm text-muted-foreground">
        Upcoming calendar events with a workflow. Steps are assigned by role; nothing reaches the
        team until you approve.
      </p>
      {waiting.map((p) => {
        const tasks = p.stages.flatMap((s) => s.tasks);
        const assigned = tasks.filter((t) => t.defaultOwner).length;
        const people = new Set(tasks.map((t) => t.defaultOwner).filter(Boolean)).size;
        const past = tasks.filter((t) => t.past).length;
        return (
          <Card key={p.key} className="border-sky-300 bg-sky-50/50 dark:bg-sky-950/20">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{p.name}</div>
                <p className="text-sm text-muted-foreground">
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
            </div>
          </Card>
        );
      })}
    </div>
  );
}
