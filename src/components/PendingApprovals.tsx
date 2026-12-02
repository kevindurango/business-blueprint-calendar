import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Inbox } from "lucide-react";
import { toast } from "sonner";
import type { CalendarEvent } from "@/lib/events";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const range = (e: CalendarEvent) => `${format(parseISO(e.date), "d MMM yyyy")}${e.endDate && e.endDate !== e.date ? ` – ${format(parseISO(e.endDate), "d MMM yyyy")}` : ""}`;

/** Reviewer-only list of pending leave requests with inline Approve/Decline. */
export function PendingApprovals({ pending, userId, onDecide }: {
  pending: CalendarEvent[];
  userId?: string;
  onDecide: (e: CalendarEvent, d: "approved" | "declined") => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const ids = pending.map((e) => e.id).sort().join(",");
  useEffect(() => {
    if (!userId || !ids) return;
    const storeKey = `leave-seen-${userId}`;
    const seen = new Set<string>(JSON.parse(localStorage.getItem(storeKey) ?? "[]"));
    const fresh = ids.split(",").filter((id) => !seen.has(id));
    if (fresh.length) toast.info(`${fresh.length} new leave request${fresh.length > 1 ? "s" : ""} awaiting approval`, { action: { label: "Review", onClick: () => setOpen(true) } });
    localStorage.setItem(storeKey, JSON.stringify(ids.split(",")));
  }, [userId, ids]);
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant="outline" size="sm"><Inbox className="size-4" />Pending approvals{pending.length > 0 && <span className="ml-1 rounded-full bg-destructive px-1.5 text-[11px] font-semibold text-destructive-foreground">{pending.length}</span>}</Button></SheetTrigger>
    <SheetContent className="overflow-y-auto">
      <SheetHeader><SheetTitle>Pending approvals</SheetTitle><SheetDescription>Annual leave requests waiting for a decision.</SheetDescription></SheetHeader>
      <div className="mt-4 grid gap-3">
        {pending.length === 0 && <p className="text-sm text-muted-foreground">No pending requests.</p>}
        {pending.map((e) => <div key={e.id} className="rounded-md border border-border p-3">
          <p className="font-semibold">{e.personName || e.title}</p>
          <p className="text-sm text-muted-foreground">{range(e)}</p>
          {e.description && <p className="mt-2 whitespace-pre-line text-sm">{e.description}</p>}
          <div className="mt-3 flex gap-2">
            <Button size="sm" disabled={busy === e.id} onClick={async () => { setBusy(e.id); await onDecide(e, "approved"); setBusy(null); }}>Approve</Button>
            <Button size="sm" variant="outline" disabled={busy === e.id} onClick={async () => { setBusy(e.id); await onDecide(e, "declined"); setBusy(null); }}>Decline</Button>
          </div>
        </div>)}
      </div>
    </SheetContent>
  </Sheet>;
}
