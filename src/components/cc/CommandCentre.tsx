import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { createModel } from "@/lib/cc/compute";
import { useCcData, useRefresh } from "@/lib/cc/data";
import { firstName } from "@/lib/cc/compute";
import { Empty } from "./bits";
import { CcProvider, type AdminTab, type Nav } from "./context";
import { FutureWork, Overview, PeopleView, Workload } from "./AdminViews";
import { ProjectsView } from "./Projects";
import { EventsView } from "./Events";
import { TeamList } from "./TeamList";
import { RolesView } from "./Roles";
import { TeamView } from "./TeamView";

const NAV_KEY = "cc.nav";
const DEFAULT_NAV: Nav = {
  mode: "admin",
  tab: "overview",
  personId: null,
  projectId: null,
  previewId: null,
  teamTab: "mine",
};

function loadNav(): Nav {
  try {
    const raw = localStorage.getItem(NAV_KEY);
    return raw ? { ...DEFAULT_NAV, ...(JSON.parse(raw) as Partial<Nav>) } : DEFAULT_NAV;
  } catch {
    return DEFAULT_NAV;
  }
}

const SETUP_TABS = new Set<AdminTab>(["events", "team-list", "roles"]);
const FIRST_SETUP_TAB: AdminTab = "events";

export function CommandCentre() {
  const auth = useAuth();
  const signedIn = !!auth.session;
  const query = useCcData(signedIn);
  const refresh = useRefresh();
  const [nav, setNav] = useState<Nav>(DEFAULT_NAV);
  useEffect(() => setNav(loadNav()), []);
  const go = useCallback((patch: Partial<Nav>) => {
    setNav((n) => {
      const next = { ...n, ...patch };
      if (patch.tab && patch.tab !== n.tab && !("projectId" in patch)) next.projectId = null;
      if (patch.tab && !("eventKey" in patch)) next.eventKey = null;
      try {
        localStorage.setItem(NAV_KEY, JSON.stringify(next));
      } catch {
        /* per-viewer convenience only */
      }
      return next;
    });
    window.scrollTo({ top: 0 });
  }, []);

  const data = query.data;
  const mode = data?.isAdmin ? nav.mode : "team";
  const model = useMemo(() => (data ? createModel(data, mode) : null), [data, mode]);

  if (auth.loading || (signedIn && query.isLoading))
    return (
      <Shell>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Shell>
    );
  if (!signedIn) {
    return (
      <Shell>
        <Empty>
          Sign in with your work email to see your worklist.{" "}
          <Link
            to="/auth"
            className="underline underline-offset-2"
            onClick={() => sessionStorage.setItem("leave-review-return", "/command")}
          >
            Team sign in
          </Link>
        </Empty>
      </Shell>
    );
  }
  if (query.isError)
    return (
      <Shell>
        <Empty>
          Couldn't load the Command Centre ({(query.error as Error).message}). Reload to try again.
        </Empty>
      </Shell>
    );
  if (!data || !model) {
    return (
      <Shell>
        <Empty>
          You're signed in as {auth.user?.email}, but that email isn't linked to anyone on the
          Command Centre team list yet. Ask an admin to add it, then reload.
        </Empty>
      </Shell>
    );
  }

  const actor = {
    byLabel: data.byLabel,
    isAdmin: data.isAdmin,
    onBehalfOf:
      data.isAdmin && mode === "team" && nav.previewId && nav.previewId !== data.myPersonId
        ? nav.previewId
        : null,
  };
  const previewName = actor.onBehalfOf ? model.person(actor.onBehalfOf)?.name : null;
  const tabs: [AdminTab, string, number?][] = [
    ["overview", "Team overview"],
    ["people", "People"],
    ["projects", "Projects"],
    ["future", "Future work", model.scheduledTasks().length],
    ["workload", "Workload & delegate"],
    ["events", "Events & workflows"],
    ["team-list", "Team list"],
    ["roles", "Roles"],
  ];

  return (
    <CcProvider value={{ m: model, actor, nav: { ...nav, mode }, go, refresh }}>
      <Shell
        right={
          data.isAdmin && (
            <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-1">
              <Button
                size="sm"
                className="rounded-full"
                variant={mode === "admin" ? "default" : "ghost"}
                onClick={() => go({ mode: "admin" })}
              >
                Admin
              </Button>
              <Button
                size="sm"
                className="rounded-full"
                variant={mode === "team" ? "default" : "ghost"}
                onClick={() => go({ mode: "team" })}
              >
                Team view
              </Button>
            </div>
          )
        }
      >
        <p
          className={
            previewName
              ? "mb-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              : "mb-3 text-xs text-muted-foreground"
          }
        >
          {previewName
            ? `Previewing ${previewName}'s worklist. Anything you change is recorded as ${actor.byLabel} for ${firstName(model.person(actor.onBehalfOf))}, never as them.`
            : `Signed in as ${actor.byLabel}.${data.isAdmin ? " Restricted projects and management notes are visible to admins only." : ""}`}
        </p>
        {mode === "admin" ? (
          <>
            <nav
              className="mb-6 flex flex-wrap gap-1 border-b border-border"
              aria-label="Command Centre sections"
            >
              {tabs.map(([id, label, count]) => {
                // Everyday pages on the left; setup pages smaller and to the right.
                const setup = SETUP_TABS.has(id);
                return (
                  <Fragment key={id}>
                    {id === FIRST_SETUP_TAB && (
                      <span className="hidden self-center pl-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70 sm:ml-auto sm:inline">
                        Setup
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => go({ tab: id })}
                      className={cn(
                        "-mb-px border-b-2 px-3 py-2 font-medium",
                        setup ? "text-sm" : "text-base",
                        nav.tab === id
                          ? "border-primary text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                      {count ? (
                        <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs">{count}</span>
                      ) : null}
                    </button>
                  </Fragment>
                );
              })}
            </nav>
            {nav.tab === "overview" && <Overview />}
            {nav.tab === "people" && <PeopleView />}
            {nav.tab === "projects" && <ProjectsView />}
            {nav.tab === "events" && <EventsView />}
            {nav.tab === "future" && <FutureWork />}
            {nav.tab === "workload" && <Workload />}
            {nav.tab === "team-list" && <TeamList />}
            {nav.tab === "roles" && <RolesView />}
          </>
        ) : (
          <TeamView />
        )}
      </Shell>
    </CcProvider>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="cc-brand mx-auto w-full max-w-[1400px] px-4 py-6 [--radius:0.375rem] sm:px-6 sm:py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img src="/bb-logo.png" alt="Business Blueprint" className="h-6 w-auto" />
          <span className="font-display text-lg font-semibold tracking-tight">Command Centre</span>
        </div>
        <div className="flex items-center gap-2">
          {right}
          <Button asChild size="sm" variant="ghost">
            <Link to="/">Calendar</Link>
          </Button>
        </div>
      </header>
      {children}
    </div>
  );
}
