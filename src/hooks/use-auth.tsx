import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface AuthState {
  session: Session | null;
  user: User | null;
  /** True only for team members holding the editor/admin role. */
  canEdit: boolean;
  isTeamMember: boolean;
  canReviewLeave: boolean;
  loading: boolean;
}

/**
 * Session + permission state. Everyone can read the calendar; only users with
 * the editor (or admin) role may add, edit, delete or reschedule events.
 */
export function useAuth(): AuthState {
  const [session, setSession] = useState<Session | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [isTeamMember, setIsTeamMember] = useState(false);
  const [canReviewLeave, setCanReviewLeave] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const resolveRole = async (next: Session | null) => {
      if (!next) {
        if (active) setCanEdit(false);
        if (active) { setIsTeamMember(false); setCanReviewLeave(false); }
        return;
      }
      const [admin, team, reviewer] = await Promise.all([
        supabase.rpc("can_edit_events", { _user_id: next.user.id }),
        supabase.rpc("is_team_member"),
        supabase.rpc("can_review_leave"),
      ]);
      if (active) { setCanEdit(Boolean(admin.data)); setIsTeamMember(Boolean(team.data)); setCanReviewLeave(Boolean(reviewer.data)); }
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "INITIAL_SESSION"].includes(event)) return;
      setSession(next);
      queueMicrotask(() => void resolveRole(next));
    });

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await resolveRole(data.session);
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { session, user: session?.user ?? null, canEdit, isTeamMember, canReviewLeave, loading };
}
