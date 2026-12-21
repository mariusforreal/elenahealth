import asyncio
import datetime
from typing import Optional

import psycopg
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from . import audit, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS fhir_patients (
    id text PRIMARY KEY,
    family text NOT NULL,
    given text NOT NULL,
    birth_date date
);
ALTER TABLE fhir_patients ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE fhir_patients ADD COLUMN IF NOT EXISTS phone text;
"""
CLINICAL = {"admin", "doctor", "nurse"}

app = FastAPI(title="fhir-adapter-service")


def to_fhir_patient(row: dict) -> dict:
    """Map an internal patient row to a minimal FHIR R4 Patient resource."""
    resource = {
        "resourceType": "Patient",
        "id": row["id"],
        "name": [{"family": row["family"], "given": [row["given"]]}],
    }
    if row.get("birth_date"):
        resource["birthDate"] = str(row["birth_date"])
    if row.get("gender"):
        resource["gender"] = row["gender"]
    if row.get("phone"):
        resource["telecom"] = [{"system": "phone", "value": row["phone"]}]
    return resource


GENDERS = {"male", "female", "other", "unknown"}


class PatientIn(BaseModel):
    family: str = Field(min_length=1, max_length=80)
    given: str = Field(min_length=1, max_length=80)
    birth_date: Optional[datetime.date] = None
    gender: Optional[str] = Field(default=None, max_length=10)
    phone: Optional[str] = Field(default=None, max_length=40)


class PatientPatch(BaseModel):
    family: Optional[str] = Field(default=None, min_length=1, max_length=80)
    given: Optional[str] = Field(default=None, min_length=1, max_length=80)
    birth_date: Optional[datetime.date] = None
    gender: Optional[str] = Field(default=None, max_length=10)
    phone: Optional[str] = Field(default=None, max_length=40)


def check_gender(gender: Optional[str]) -> None:
    if gender is not None and gender not in GENDERS:
        raise HTTPException(status_code=422, detail="gender must be one of: " + ", ".join(sorted(GENDERS)))


def check_birth_date(value: Optional[datetime.date]) -> None:
    if value is not None and (value > datetime.date.today() or value.year < 1900):
        raise HTTPException(status_code=422, detail="birth_date is not a plausible date")


def require_clinical(request: Request) -> str:
    role = request.headers.get("x-user-role", "")
    if role not in CLINICAL:
        raise HTTPException(status_code=403, detail="Forbidden")
    return role


def summary(row: dict) -> dict:
    """Compact row for the patient directory (the FHIR resource is served by the read endpoint)."""
    return {
        "id": row["id"],
        "family": row["family"],
        "given": row["given"],
        "birth_date": str(row["birth_date"]) if row.get("birth_date") else None,
        "gender": row.get("gender"),
        "phone": row.get("phone"),
    }


@app.on_event("startup")
async def startup() -> None:
    await asyncio.to_thread(db.init, SCHEMA)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/api/fhir/metadata")
def metadata(request: Request) -> dict:
    return {
        "resourceType": "CapabilityStatement",
        "status": "active",
        "fhirVersion": "4.0.1",
        "kind": "instance",
        "format": ["json"],
        "rest": [{"mode": "server", "resource": [{"type": "Patient", "interaction": [{"code": "read"}]}]}],
    }


@app.get("/api/fhir/patients")
def list_patients(request: Request, q: str = "", limit: int = 50, offset: int = 0) -> dict:
    """Patient directory with search by name or ID. Staff only: patients cannot browse other patients."""
    require_clinical(request)
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    term = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    where = "WHERE id ILIKE %s OR family ILIKE %s OR given ILIKE %s OR (given || ' ' || family) ILIKE %s"
    params = (term, term, term, term)
    with db.connect() as conn:
        total = conn.execute("SELECT count(*) AS n FROM fhir_patients " + where, params).fetchone()["n"]
        rows = conn.execute(
            "SELECT * FROM fhir_patients " + where + " ORDER BY family, given, id LIMIT %s OFFSET %s",
            params + (limit, offset),
        ).fetchall()
    return {"total": total, "items": [summary(r) for r in rows]}


@app.post("/api/fhir/patients", status_code=201)
def create_patient(body: PatientIn, request: Request) -> dict:
    """Register a patient. The ID (P-####) is generated here so clients never invent identifiers."""
    require_clinical(request)
    check_gender(body.gender)
    check_birth_date(body.birth_date)
    with db.connect() as conn:
        for _ in range(5):
            # Highest numeric suffix + 1; the primary key rejects a concurrent duplicate and we retry.
            nxt = conn.execute(
                "SELECT COALESCE(MAX(substring(id from '^P-([0-9]+)$')::int), 1000) + 1 AS n FROM fhir_patients"
            ).fetchone()["n"]
            try:
                row = conn.execute(
                    "INSERT INTO fhir_patients (id, family, given, birth_date, gender, phone) "
                    "VALUES (%s, %s, %s, %s, %s, %s) RETURNING *",
                    ("P-%d" % nxt, body.family.strip(), body.given.strip(), body.birth_date, body.gender, body.phone),
                ).fetchone()
                audit.record(request, "fhir", "patient.create", row["id"])
                return summary(row)
            except psycopg.errors.UniqueViolation:
                continue
    raise HTTPException(status_code=503, detail="Could not allocate a patient ID, please retry")


@app.patch("/api/fhir/patients/{patient_id}")
def update_patient(patient_id: str, body: PatientPatch, request: Request) -> dict:
    require_clinical(request)
    fields = body.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=400, detail="Nothing to update")
    check_gender(fields.get("gender"))
    check_birth_date(fields.get("birth_date"))
    if ("family" in fields and fields["family"] is None) or ("given" in fields and fields["given"] is None):
        raise HTTPException(status_code=422, detail="family and given cannot be empty")
    # Column names come from the model's own field names (never from client input), values are bound.
    assignments = ", ".join("%s = %%s" % name for name in fields)
    with db.connect() as conn:
        row = conn.execute(
            "UPDATE fhir_patients SET " + assignments + " WHERE id = %s RETURNING *",
            tuple(fields.values()) + (patient_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    audit.record(request, "fhir", "patient.update", patient_id, fields=sorted(fields))
    return summary(row)


@app.get("/api/fhir/Patient/{patient_id}")
def get_patient(patient_id: str, request: Request) -> dict:
    role = request.headers.get("x-user-role", "")
    own = request.headers.get("x-patient-id", "")
    if not (role in CLINICAL or (role == "patient" and own == patient_id)):
        raise HTTPException(status_code=403, detail="Forbidden")
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM fhir_patients WHERE id = %s", (patient_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    if role != "patient":
        audit.record(request, "fhir", "record.view", patient_id, section="profile")
    return to_fhir_patient(row)
