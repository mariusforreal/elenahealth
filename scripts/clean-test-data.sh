#!/usr/bin/env bash
# Removes the records created by scripts/integration_test.py (beds "IT-*", supplies "IT-supply-*",
# and everything for patient IT-0001). Run it after each integration test on a live system:
#   bash scripts/clean-test-data.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

psql_db() { docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U elena_admin -d "$1" -c "$2"; }

psql_db flow      "DELETE FROM beds WHERE label LIKE 'IT-%';"
psql_db asset     "DELETE FROM supplies WHERE name LIKE 'IT-supply-%';"
psql_db asset     "DELETE FROM assets WHERE name LIKE 'IT-asset-%';"
psql_db fhir      "DELETE FROM fhir_patients WHERE family LIKE 'Itest%';"
psql_db auth      "DELETE FROM users WHERE email LIKE 'it-%@elenahealth.demo';"
psql_db auth      "DELETE FROM audit_log WHERE target LIKE 'IT-%' OR target LIKE 'it-%' OR target LIKE 'nobody-%' OR target LIKE 'IT %';"
psql_db med       "DELETE FROM medications WHERE patient_id LIKE 'IT-%';"
psql_db discharge "DELETE FROM discharges WHERE patient_id LIKE 'IT-%';"
echo "Integration-test data removed."
