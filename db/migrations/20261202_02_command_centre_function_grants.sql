-- Supabase grants EXECUTE on new public functions to anon and authenticated by default, which
-- overrode the REVOKE ... FROM PUBLIC in 20261202_01. The functions already refuse callers who
-- aren't admins or linked team members; this makes it explicit that visitors can't call them at all,
-- and that cc_assert_task (an internal helper) isn't callable directly.

REVOKE EXECUTE ON FUNCTION
  public.cc_is_admin(), public.cc_my_person(), public.cc_can_view(), public.cc_by_label(),
  public.cc_assert_task(text), public.cc_set_task_status(text,text,text), public.cc_add_task_note(text,text),
  public.cc_add_my_task(text,text,date,text,text,text), public.cc_edit_my_task(text,text,text),
  public.cc_remove_my_task(text), public.cc_set_focus(uuid,date,text[])
FROM anon;

REVOKE EXECUTE ON FUNCTION public.cc_assert_task(text) FROM authenticated;
