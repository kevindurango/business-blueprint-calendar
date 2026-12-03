-- Command Centre roles: who fills each role, and which role does each workflow step.
-- When an event's workflow is approved, each step goes to the person in its role (or their backup).
-- Admin only: team members don't see this.

CREATE TABLE public.cc_roles (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title text NOT NULL UNIQUE CHECK (length(trim(title)) BETWEEN 1 AND 120),
  person_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  backup_person_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The role behind each workflow step, e.g. ('conf', 'C06') -> Graphic Designer.
CREATE TABLE public.cc_step_roles (
  workflow text NOT NULL,
  step_id text NOT NULL,
  role_id text NOT NULL REFERENCES public.cc_roles(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workflow, step_id)
);

CREATE TRIGGER cc_roles_updated_at BEFORE UPDATE ON public.cc_roles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER cc_step_roles_updated_at BEFORE UPDATE ON public.cc_step_roles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.cc_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cc_step_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cc_roles, public.cc_step_roles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_roles, public.cc_step_roles TO authenticated;
GRANT ALL ON public.cc_roles, public.cc_step_roles TO service_role;
CREATE POLICY cc_admin_all ON public.cc_roles FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
CREATE POLICY cc_admin_all ON public.cc_step_roles FOR ALL TO authenticated USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
