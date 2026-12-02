import { useCallback, useEffect, useRef, useState } from "react";
import type { CalendarEvent } from "@/lib/events";

export interface DragState {
  event: CalendarEvent;
  fromDate: string;
  x: number;
  y: number;
  target: string | null;
}

const LONG_PRESS_MS = 200;
const MOUSE_THRESHOLD_PX = 4;

const targetAt = (x: number, y: number) => {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  return el?.closest<HTMLElement>("[data-drop-date]")?.dataset.dropDate ?? null;
};

/**
 * Pointer-based drag & drop for calendar events.
 * Mouse drags start after a small movement threshold; touch drags start on a
 * 200ms long-press so normal taps and page scrolling keep working.
 */
export function useEventDrag(onDrop: (event: CalendarEvent, from: string, to: string) => void) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pending = useRef<{ event: CalendarEvent; from: string; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const movedRef = useRef(false);

  const apply = useCallback((next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
    document.body.style.cursor = next ? "grabbing" : "";
    document.body.style.userSelect = next ? "none" : "";
  }, []);

  const begin = useCallback(
    (x: number, y: number) => {
      const p = pending.current;
      if (!p) return;
      movedRef.current = true;
      apply({ event: p.event, fromDate: p.from, x, y, target: targetAt(x, y) });
    },
    [apply],
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragRef.current) {
        e.preventDefault();
        apply({ ...dragRef.current, x: e.clientX, y: e.clientY, target: targetAt(e.clientX, e.clientY) });
        return;
      }
      const p = pending.current;
      if (!p) return;
      if (e.pointerType === "mouse" && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOUSE_THRESHOLD_PX) {
        begin(e.clientX, e.clientY);
      } else if (e.pointerType !== "mouse" && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) {
        // moved before the long-press fired → treat as a scroll, cancel
        if (timer.current) clearTimeout(timer.current);
        pending.current = null;
      }
    };

    const onUp = () => {
      if (timer.current) clearTimeout(timer.current);
      const current = dragRef.current;
      pending.current = null;
      if (current) {
        if (current.target && current.target !== current.fromDate) {
          onDrop(current.event, current.fromDate, current.target);
        }
        apply(null);
        setTimeout(() => {
          movedRef.current = false;
        }, 0);
      }
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [apply, begin, onDrop]);

  const startDrag = useCallback(
    (e: React.PointerEvent, event: CalendarEvent, from: string) => {
      if (e.button != null && e.button !== 0) return;
      pending.current = { event, from, x: e.clientX, y: e.clientY };
      if (e.pointerType !== "mouse") {
        const { clientX, clientY } = e;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => begin(clientX, clientY), LONG_PRESS_MS);
      }
    },
    [begin],
  );

  /** True right after a drag finished, so the trailing click can be ignored. */
  const justDragged = useCallback(() => movedRef.current, []);

  return { drag, startDrag, justDragged };
}

/** Semi-transparent card that follows the cursor while dragging. */
export function DragGhost({ drag }: { drag: DragState | null }) {
  if (!drag) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-[100] max-w-[220px] translate-x-3 translate-y-3 rounded-lg border border-primary/50 bg-surface/90 px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur-sm"
      style={{ left: drag.x, top: drag.y, opacity: 0.85 }}
    >
      {drag.event.title}
    </div>
  );
}
