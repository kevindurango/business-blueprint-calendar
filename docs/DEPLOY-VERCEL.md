---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-02
---

# Deploying the calendar to Vercel

This runs your own copy of the BB Operations calendar: a **Supabase** project for the database and
sign-in, and **Vercel** for the website. Nothing here touches the existing Lovable calendar.

Plan for about 45 minutes. You'll need a Supabase account, a Vercel account, and access to Google Cloud
(for "Continue with Google").

---

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard → **New project**.
2. Name it `business-blueprint-calendar`, choose the **Sydney** region, and set a strong database password.
   Keep that password in your password manager; it never goes in the code.
3. Wait for the project to finish setting up.

## 2. Set up the database

Pick one:

- **In the browser (no tools needed):** ask Claude for `calendar-setup.sql` (or run
  `scripts/setup-database.sh --print > calendar-setup.sql`), open Supabase → **SQL Editor** → **New query**,
  paste the whole file and click **Run**.
- **From a terminal with `psql`:** copy the connection string from Supabase → **Connect** →
  **Session pooler**, then run:

  ```bash
  DATABASE_URL='postgresql://...' scripts/setup-database.sh
  ```

Either way it creates every table, rule and function the calendar uses, in the right order.
Run it once only, on the new empty project.

## 3. Turn on sign-in

In Supabase → **Authentication**:

1. **Sign In / Providers → Email:** leave it on, and keep **Confirm email** on. The team rules only
   trust confirmed `@businessblueprint.com` addresses.
2. **Sign In / Providers → Google:**
   1. In Google Cloud Console → **APIs & Services → Credentials → Create credentials → OAuth client ID**,
      type **Web application**.
   2. Under **Authorized redirect URIs** add the callback URL that Supabase shows on its Google provider page
      (it looks like `https://<project-ref>.supabase.co/auth/v1/callback`).
   3. Copy the Google **Client ID** and **Client secret** into Supabase's Google provider and save.
3. **URL Configuration:** set **Site URL** to your Vercel address (from step 4, e.g.
   `https://business-blueprint-calendar.vercel.app`) and add `https://<your-vercel-address>/auth` under
   **Redirect URLs**. Add your custom domain too if you use one.
4. **Emails (recommended):** Supabase's built-in email sender only sends a few emails an hour. For a team,
   add your own SMTP sender under **Emails → SMTP Settings**.

## 4. Deploy on Vercel

1. Go to https://vercel.com/new and import `kevindurango/business-blueprint-calendar`.
2. Leave the framework as **Other**; `vercel.json` already sets the install and build commands.
3. **No environment variables are needed.** The Supabase project URL and publishable key live in
   `src/integrations/supabase/public-config.ts` (both are public by design). Fill them in from Supabase →
   **Project Settings → Data API** (Project URL) and **API Keys** (Publishable key) before deploying.
   Never put the secret key (`sb_secret_...`) in the code. The app doesn't use it.
   Optional: set `STARTINFINITY_API_TOKEN` in Vercel only if you want new events pushed to Start Infinity.

4. Click **Deploy**. When it finishes, copy the address back into Supabase (step 3.3).

## 5. Give your admins their role

Nobody gets edit rights automatically (that was switched off on purpose). After each admin has signed up
and confirmed their email once, run this in Supabase → **SQL Editor**, with your own list of emails:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users
where lower(email) in ('monica@businessblueprint.com', 'kevin@businessblueprint.com')
  and email_confirmed_at is not null
on conflict (user_id, role) do nothing;
```

Use `'editor'` instead of `'admin'` for people who should edit events but not manage the team.

Confirmed `@businessblueprint.com` accounts can add their own leave, travel and birthdays without a role.

## 6. Bring the existing events across

A new database starts with only the 2026 events that are built into the code. Events, 2027 entries and
custom event types added in the Lovable calendar live in Lovable's database and need copying over
separately (ask Claude). Team leave entries are tied to each person's old account, so the team re-enters
those, or they're copied without an owner.

---

## What changed in the code for Vercel

- `vite.config.ts`: builds for Vercel when Vercel runs the build. Lovable builds are unaffected.
- `src/routes/auth.tsx`: "Continue with Google" uses Supabase's Google sign-in directly instead of
  Lovable's login service, so it works outside Lovable.
- `public/bb-logo.png`: the logo is served by the app itself instead of Lovable's file storage.
- `src/integrations/supabase/public-config.ts`: the Supabase URL and publishable key, so Vercel needs no
  environment variables (variables still override it when set, e.g. on Lovable).
- `vercel.json`, `scripts/setup-database.sh`, this guide, and a refreshed `package-lock.json`.
