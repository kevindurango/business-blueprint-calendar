-- Leave approval by email: send new and changed leave requests to n8n from the database itself.
-- Replaces the Supabase dashboard webhook, which needs the pg_net extension (it wasn't enabled, so nothing was
-- sent). The payload is the same as a Supabase database webhook: { type, table, schema, record, old_record }.
-- The n8n address and secret are kept in a locked table (no access from the app or the API), set in step 2 below.
-- Safe to re-run.

-- 1. The extension that lets the database make web requests (requests are queued, so saving leave never waits on n8n).
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.app_webhooks (
  name text PRIMARY KEY,
  url text NOT NULL CHECK (url ~* '^https://'),
  secret_header text NOT NULL DEFAULT 'x-webhook-secret',
  secret text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_webhooks ENABLE ROW LEVEL SECURITY;  -- no policies: nobody can read it through the API
REVOKE ALL ON public.app_webhooks FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_leave_webhook() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE hook public.app_webhooks;
BEGIN
  IF NEW.team_kind IS DISTINCT FROM 'leave' THEN RETURN NULL; END IF;
  SELECT * INTO hook FROM public.app_webhooks WHERE name = 'leave';
  IF NOT FOUND THEN RETURN NULL; END IF;  -- not set up yet
  PERFORM net.http_post(
    url := hook.url,
    body := jsonb_build_object(
      'type', TG_OP,
      'table', TG_TABLE_NAME,
      'schema', TG_TABLE_SCHEMA,
      'record', to_jsonb(NEW),
      'old_record', CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END),
    headers := jsonb_build_object('Content-Type', 'application/json', hook.secret_header, hook.secret),
    timeout_milliseconds := 5000);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Leave webhook not sent: %', SQLERRM;  -- never block saving leave
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.send_leave_webhook() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS leave_webhook ON public.custom_events;
CREATE TRIGGER leave_webhook AFTER INSERT OR UPDATE ON public.custom_events
  FOR EACH ROW EXECUTE FUNCTION public.send_leave_webhook();

-- 2. Set the n8n address and secret. Run this part once with your own values (it isn't stored in the code):
--
-- INSERT INTO public.app_webhooks (name, url, secret_header, secret)
-- VALUES ('leave', 'https://YOUR-N8N/webhook/bb-leave-request', 'x-webhook-secret', 'YOUR-SECRET')
-- ON CONFLICT (name) DO UPDATE SET url = EXCLUDED.url, secret_header = EXCLUDED.secret_header,
--   secret = EXCLUDED.secret, updated_at = now();
--
-- 3. After submitting a test leave request, see what n8n answered (200 = received):
--
-- SELECT created, status_code, left(content::text, 200) AS response, error_msg
-- FROM net._http_response ORDER BY created DESC LIMIT 5;
