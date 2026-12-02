CREATE TYPE public.app_role AS ENUM ('admin', 'editor', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.can_edit_events(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin'::public.app_role, 'editor'::public.app_role)
  )
$$;

CREATE OR REPLACE FUNCTION public.grant_editor_for_approved_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND lower(NEW.email) IN ('monica@businessblueprint.com', 'joshua@businessblueprint.com') THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'editor'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created_grant_editor
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.grant_editor_for_approved_email();

CREATE TRIGGER on_auth_user_confirmed_grant_editor
AFTER UPDATE OF email_confirmed_at ON auth.users
FOR EACH ROW
WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
EXECUTE FUNCTION public.grant_editor_for_approved_email();

CREATE TABLE public.custom_events (
  id text PRIMARY KEY,
  title text NOT NULL,
  date date NOT NULL,
  end_date date,
  time text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT 'Team',
  category text NOT NULL,
  day_categories text[],
  description text NOT NULL DEFAULT '',
  url text,
  action_label text,
  speaker text,
  short text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.custom_events TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_events TO authenticated;
GRANT ALL ON public.custom_events TO service_role;
ALTER TABLE public.custom_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view events" ON public.custom_events FOR SELECT USING (true);
CREATE POLICY "Editors can add events" ON public.custom_events
  FOR INSERT TO authenticated WITH CHECK (public.can_edit_events(auth.uid()));
CREATE POLICY "Editors can update events" ON public.custom_events
  FOR UPDATE TO authenticated USING (public.can_edit_events(auth.uid()))
  WITH CHECK (public.can_edit_events(auth.uid()));
CREATE POLICY "Editors can delete events" ON public.custom_events
  FOR DELETE TO authenticated USING (public.can_edit_events(auth.uid()));

CREATE TABLE public.event_deletions (
  key text PRIMARY KEY,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.event_deletions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_deletions TO authenticated;
GRANT ALL ON public.event_deletions TO service_role;
ALTER TABLE public.event_deletions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can view removed events" ON public.event_deletions FOR SELECT USING (true);
CREATE POLICY "Editors can remove events" ON public.event_deletions
  FOR INSERT TO authenticated WITH CHECK (public.can_edit_events(auth.uid()));
CREATE POLICY "Editors can restore events" ON public.event_deletions
  FOR DELETE TO authenticated USING (public.can_edit_events(auth.uid()));

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
CREATE TRIGGER custom_events_updated_at BEFORE UPDATE ON public.custom_events
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();