#!/usr/bin/env bash
# Sets up a brand-new, empty Supabase database for the calendar.
# Applies every migration in order: supabase/migrations, then drizzle/migrations, then db/migrations.
#
# Usage:
#   DATABASE_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres' scripts/setup-database.sh
#
# Get the connection string from Supabase: Project → Connect → "Session pooler".
# Run it once, on an empty project. It stops at the first error and refuses to run twice.
#
# No psql? Print everything as one file and paste it into Supabase → SQL Editor instead:
#   scripts/setup-database.sh --print > calendar-setup.sql
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--print" ]; then
  for f in supabase/migrations/*.sql; do printf '\n-- %s\n' "$f"; cat "$f"; printf '\n'; done
  for f in drizzle/migrations/0*.sql; do printf '\n-- %s\n' "$f"; sed 's/--> statement-breakpoint//' "$f"; printf '\n'; done
  for f in db/migrations/*.sql; do [ -e "$f" ] || continue; printf '\n-- %s\n' "$f"; cat "$f"; printf '\n'; done
  exit 0
fi

: "${DATABASE_URL:?Set DATABASE_URL to the new Supabase database connection string}"
command -v psql >/dev/null || { echo "psql is required (install the PostgreSQL client)"; exit 1; }

already=$(psql "$DATABASE_URL" -Atc "select to_regclass('public.custom_events') is not null")
if [ "$already" = "t" ]; then
  echo "This database already has the calendar tables. Nothing was changed."
  exit 1
fi

for f in supabase/migrations/*.sql; do
  echo "Applying $f"
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$f"
done

for f in drizzle/migrations/0*.sql; do
  echo "Applying $f"
  # drizzle separates statements with this marker; psql doesn't need it.
  sed 's/--> statement-breakpoint//' "$f" | psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1
done

# Changes made after the move off Lovable (e.g. the Command Centre), in name order.
for f in db/migrations/*.sql; do
  [ -e "$f" ] || continue
  echo "Applying $f"
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$f"
done

echo "Done. Next: give your admins their role (see docs/DEPLOY-VERCEL.md, step 5)."
