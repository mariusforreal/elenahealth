#!/bin/sh
# Runs once, when the Postgres data volume is first created.
# One database and one login role per microservice; a role can only reach its own database.
set -eu

create_db() {
  name="$1"; password="$2"
  if [ -z "$password" ]; then echo "missing password for $name" >&2; exit 1; fi
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
CREATE ROLE ${name}_svc LOGIN PASSWORD '${password}';
CREATE DATABASE ${name} OWNER ${name}_svc;
REVOKE ALL ON DATABASE ${name} FROM PUBLIC;
SQL
}

create_db auth "$AUTH_DB_PASSWORD"
create_db flow "$FLOW_DB_PASSWORD"
create_db med "$MED_DB_PASSWORD"
create_db asset "$ASSET_DB_PASSWORD"
create_db discharge "$DISCHARGE_DB_PASSWORD"
create_db fhir "$FHIR_DB_PASSWORD"
