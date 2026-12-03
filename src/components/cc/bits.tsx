import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { late } from "@/lib/cc/compute";
import { PRIORITY_LABEL, STATUS_LABEL, type Task, type TaskStatus } from "@/lib/cc/types";

const STATUS_CLASS: Record<TaskStatus, string> = {
  not_started: "bg-muted text-muted-foreground",
  in_progress: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  blocked: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  done: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
};

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const StatusPill = ({ status }: { status: TaskStatus }) => (
  <Pill className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</Pill>
);

export function PriorityPill({ t }: { t: Task }) {
  if (t.priority === "normal") return null;
  const cls =
    t.priority === "critical"
      ? "bg-red-600 text-white"
      : t.priority === "high"
        ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        : "bg-muted text-muted-foreground";
  return <Pill className={cls}>{PRIORITY_LABEL[t.priority]}</Pill>;
}

export function DuePill({ t, text }: { t: Task; text: string }) {
  if (t.status === "done") return null;
  return (
    <Pill
      className={
        late(t)
          ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900"
          : "border border-border text-muted-foreground"
      }
    >
      {text}
    </Pill>
  );
}

/** A count beside a heading, e.g. "Needs your attention (46)". */
export const CountBadge = ({ n }: { n: number }) => (
  <span className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-muted px-2 py-0.5 align-middle font-sans text-xs font-semibold tabular-nums text-muted-foreground">
    {n}
  </span>
);

/** A titled block on a page. Sections are spaced well apart so each one reads as its own group. */
export function Section({
  title,
  count,
  action,
  description,
  children,
  className,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("mt-10", className)}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight">
            {title}
            {count !== undefined && <CountBadge n={count} />}
          </h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card p-4",
        onClick && "cursor-pointer transition hover:border-primary/50",
        className,
      )}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}

export function Kpi({ label, value, tone }: { label: string; value: number; tone?: "bad" }) {
  // Zero is quiet, so the numbers that need a look stand out.
  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-4",
        tone === "bad" && value > 0 ? "border-red-200 dark:border-red-900" : "border-border",
      )}
    >
      <div
        className={cn(
          "font-display text-3xl font-semibold tabular-nums",
          value === 0 && "text-muted-foreground/60",
          tone === "bad" && value > 0 && "text-red-600",
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** Stacked bar of task statuses. */
export function StatusBar({
  c,
}: {
  c: { done: number; in_progress: number; blocked: number; not_started: number; total: number };
}) {
  if (!c.total) return <div className="h-2 rounded-full bg-muted" />;
  const seg = (n: number, cls: string) =>
    n ? <div className={cls} style={{ width: `${(n / c.total) * 100}%` }} /> : null;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      {seg(c.done, "bg-emerald-500")}
      {seg(c.in_progress, "bg-sky-500")}
      {seg(c.blocked, "bg-red-500")}
      {seg(c.not_started, "bg-slate-300 dark:bg-slate-600")}
    </div>
  );
}

export const LOAD_CLASS = {
  none: "text-muted-foreground",
  light: "text-emerald-700 dark:text-emerald-400",
  mod: "text-amber-700 dark:text-amber-400",
  heavy: "text-red-600",
} as const;
export const LOAD_BAR = {
  none: "bg-slate-300",
  light: "bg-emerald-500",
  mod: "bg-amber-500",
  heavy: "bg-red-500",
} as const;

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
    {children}
  </p>
);

export const fieldClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
export const Label = ({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) => (
  <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-muted-foreground">
    {children}
  </label>
);
