---
brand: business-blueprint
type: guide
status: draft
owner: Kevin
updated: 2026-12-03
---

# Leave approval by email (n8n)

When a team member submits leave in the Team calendar, the leave reviewers (Monica and Joshua) get an email.
If a reviewer replies with any form of approval ("Approved", "Yes, that's fine", "go ahead", a thumbs up), the
request is marked approved in the calendar and the requester gets the usual in-app notification. Anything else
(a decline, a question) changes nothing, and the reviewer is told to decline or review it in the calendar.

The n8n workflow is `n8n-leave-approval.json` (stored in bb-hub under
`brands/business-blueprint/automations/n8n/`). The database side is
`db/migrations/20261203_01_leave_email_approval.sql`.

## How it fits together

1. **A database trigger** on `custom_events` (`db/migrations/20261208_01_leave_webhook.sql`) posts every new or
   changed leave entry to the n8n webhook, in the same format as a Supabase database webhook. It uses the `pg_net`
   extension (the SQL turns it on); the n8n address and secret are kept in the locked `app_webhooks` table.
2. **n8n** keeps only new or re-dated **pending leave** and emails the reviewers from a Gmail account. The subject
   carries a reference, e.g. `[Leave custom-1234…]`.
3. **n8n checks that Gmail inbox every minute** for replies that have the reference and come **from a reviewer's
   address**. The quoted original email is removed, then an n8n **AI Agent** (with the chat model you attach) classifies
   the reply as approve, decline or unclear. A Structured Output Parser keeps its answer to exactly those three.
4. **Approve:** n8n calls `approve_leave_by_email` in the database with n8n's secret key. The function checks again
   that the sender is a reviewer, approves only a request that is still pending, and notifies the requester. A second
   approval, or one for a request already decided in the app, changes nothing.
5. n8n replies to the reviewer to confirm what happened.

Reviewers are listed in one place in the database, `leave_reviewer_emails()`, used by the app and by email approval.
The n8n Code nodes have the same list (`APPROVERS`). Keep both in step.

## Setting it up

1. **Database:** run `db/migrations/20261203_01_leave_email_approval.sql` in Supabase → SQL Editor.
2. **Import** `n8n-leave-approval.json` into n8n (Workflows → Import from file).
3. **Credentials in n8n** (the file contains none):
   - *Leave submitted (Supabase webhook)*: a **Header Auth** credential, e.g. name `x-webhook-secret`, value a long
     random string.
   - *Email the reviewers*, *Reviewer replied*, *Reply to the reviewer*: a **Gmail** credential for the mailbox that
     sends the emails and receives replies (e.g. an ops@ address).
   - *Is it an approval? (AI Agent)*: attach a **Chat Model** node underneath it (click the + under "Chat Model"),
     e.g. OpenRouter, OpenAI, Anthropic or Gemini, with its credential. A fast, low-cost model is enough.
   - *Approve in the calendar*: a **Header Auth** credential with name `apikey` and the Supabase **secret** key
     (`sb_secret_…`, Project Settings → API Keys). Keep it only in n8n.
4. **Settings:** in the Code nodes *New leave to approve?* and *Read reviewer reply*, set `CALENDAR_URL` to the
   Vercel address, and check `APPROVERS`.
5. **Activate** the workflow and copy the webhook's **Production URL**.
6. **Connect the database to n8n:** run `db/migrations/20261208_01_leave_webhook.sql` in Supabase → SQL Editor,
   then run its step 2 (the `INSERT INTO public.app_webhooks …` lines) with the n8n Production URL and the same header
   name and value as the Header Auth credential from step 3. If you made a webhook under Database → Webhooks before,
   delete it, or each request is sent twice.
7. **Test:** submit a short leave request in the Team calendar. The SQL's step 3 shows n8n's answer (200 = received)
   and any error. Then reply "Approved" from a reviewer's mailbox and check the calendar within a couple of minutes.

## Notes

- Approval by email only approves. Declining stays in the calendar (the email links to the request).
- Replies must keep the `[Leave …]` reference in the subject and come from a reviewer's own address.
- Each classified reply is one small request to the chat model you attach. Anything the agent can't classify
  clearly counts as "unclear", so nothing is approved by accident.
