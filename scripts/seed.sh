#!/usr/bin/env bash
# Loads demo data. Safe to run repeatedly. Run from anywhere on the server:
#   bash scripts/seed.sh
# Equipment and FHIR patients have no write API, so they are inserted with SQL as the postgres admin
# (local socket inside the container). Everything else goes through the public API (seed.py).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

psql_db() { docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U elena_admin -d "$1"; }

echo "Seeding equipment..."
psql_db asset <<'SQL'
INSERT INTO assets (name, location, status)
SELECT v.name, v.location, v.status
FROM (VALUES
  ('Ventilator V-01',      'ICU',       'available'),
  ('Ventilator V-02',      'ICU',       'in use'),
  ('Defibrillator D-01',   'ICU',       'available'),
  ('Infusion pump IP-11',  'Ward A',    'available'),
  ('Wheelchair WC-03',     'Ward A',    'available'),
  ('Infusion pump IP-12',  'Ward B',    'maintenance'),
  ('ECG monitor E-07',     'Ward B',    'available'),
  ('Portable X-ray PX-1',  'Radiology', 'in use')
) AS v(name, location, status)
WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.name = v.name);
SQL

echo "Seeding FHIR patients..."
psql_db fhir <<'SQL'
INSERT INTO fhir_patients (id, family, given, birth_date) VALUES
  ('P-1001', 'Patient', 'Pat',   '1985-04-12'),
  ('P-1002', 'Santos',  'Maria', '1972-09-30'),
  ('P-1003', 'Okafor',  'James', '1958-01-18'),
  ('P-1004', 'Tran',    'Linh',  '1999-06-03'),
  ('P-1005', 'Haddad',  'Omar',  '1990-11-22')
ON CONFLICT (id) DO NOTHING;
SQL

echo "Seeding beds, supplies, medications and discharge summaries via the API..."
docker compose --profile tools run --rm tools python /scripts/seed.py
