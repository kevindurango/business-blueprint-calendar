-- NZ Sales Tour workflow (from the "Sales Tour – Pre-Tour, Tour Day & Post-Tour" flowchart, Dec 2026).
-- Only the BBAU team's steps become tasks. NZ-side steps they wait for become gates (name + pending/confirmed),
-- confirmed by an admin or the project lead when the NZ team says they're done.
-- Adds the "NZ Sales Tour" event type and workflow to the event reference; nothing else changes. Safe to re-run.
-- In-person NZ sales events (not "Online") in the calendar use this type; days close together are one tour.

UPDATE public.cc_settings
SET value = jsonb_set(
  jsonb_set(value, '{WF,nztour}', $wf${
    "label": "NZ Sales Tour",
    "type": "nztour",
    "group": "tour",
    "notes": [
      "Only BB AU steps are tasks. NZ steps they depend on are gates: confirm them when the NZ team says they're done.",
      "Days of a multi-city tour that are close together form one tour: pre-tour tasks once, after-event tasks per day."
    ],
    "gates": [
      { "id": "G04", "name": "NZ: event details shared (pre-tour step 4)",
        "src": "Sales Tour flowchart · Pre-Tour 4 (Josh): BBAU name, purpose, audience, dates, venue, parking, gifts" },
      { "id": "G10", "name": "NZ: promo content written by the marketing company (pre-tour step 10)",
        "src": "Sales Tour flowchart · Pre-Tour 10 (Marketing company): promo emails, social media copy" }
    ],
    "stages": [
      { "name": "Pre-tour", "steps": [
        { "id": "NZT07", "t": "Campaign setup", "txt": "10 weeks before the tour",
          "desc": "Landing page; images & assets; Ontraport & gift automations; UTM links (email, TikTok, FB).",
          "src": "Sales Tour flowchart · Pre-Tour 7", "owner": "BBAU team",
          "when": { "k": "first", "d": 70 }, "needs": ["G04"] },
        { "id": "NZT11", "t": "Landing page live: test registration & UTM links, notify the BBNZ team",
          "txt": "9 weeks before the tour",
          "desc": "Test registration and the UTM links, then let the BBNZ team know the landing page is live.",
          "src": "Sales Tour flowchart · Pre-Tour 11", "owner": "BBAU team",
          "when": { "k": "first", "d": 63 }, "after": ["NZT07"] },
        { "id": "NZT14", "t": "Load promo emails in Ontraport", "txt": "7 weeks before the tour",
          "desc": "Load the marketing company's promo emails into Ontraport.",
          "src": "Sales Tour flowchart · Pre-Tour 14", "owner": "BBAU team",
          "when": { "k": "first", "d": 49 }, "after": ["NZT11"], "needs": ["G10"] }
      ] },
      { "name": "After each event", "scope": "session", "steps": [
        { "id": "NZTP4", "t": "Attendee gift sent by automation", "txt": "day after the event",
          "desc": "Check the attendee gift automation has sent for this event.",
          "src": "Sales Tour flowchart · Post-Tour 4", "owner": "BBAU team",
          "when": { "k": "after", "d": 1 } },
        { "id": "NZTP5", "t": "Thank-you emails & Ontraport CRM tags", "txt": "day after the event",
          "desc": "Send the thank-you emails and tag attendees in Ontraport.",
          "src": "Sales Tour flowchart · Post-Tour 5", "owner": "BBAU team",
          "when": { "k": "after", "d": 1 }, "after": ["NZTP4"] }
      ] }
    ]
  }$wf$::jsonb),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' <> 'nztour'), '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object(
         'id', 'nztour', 'label', 'NZ Sales Tour', 'tier', 'big', 'wf', 'nztour',
         'info', 'Sales Tour flowchart: BB AU steps are tasks, NZ steps are gates')))
WHERE key = 'eventref';

-- Check
SELECT value->'WF'->'nztour'->>'label' AS workflow,
       (SELECT e->>'label' FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' = 'nztour') AS event_type
FROM public.cc_settings WHERE key = 'eventref';
