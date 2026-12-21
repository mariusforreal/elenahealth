#!/usr/bin/env bash
# Adds a larger demo data set (100 patients, 30 beds, 28 equipment items, 20 patient logins). Safe to rerun.
#   bash scripts/seed-bulk.sh
# Run scripts/seed.sh first if this is a fresh install (it creates the four demo accounts this script signs in with).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

docker compose --profile tools run --rm tools python /scripts/seed_bulk.py

# Accounts created through the API must change their password at first sign-in. These are shared demo
# logins (password = DEMO_PASSWORD), so exempt them the same way the four built-in demo accounts are.
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U elena_admin -d auth \
  -c "UPDATE users SET must_change_password = false WHERE email LIKE 'pt.%@elenahealth.demo';"
echo "Patient demo logins: pt.<given>.<family>@elenahealth.demo (password: DEMO_PASSWORD from .env)."
