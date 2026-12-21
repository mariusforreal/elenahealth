import asyncio
from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from . import audit, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS medications (
    id serial PRIMARY KEY,
    patient_id text NOT NULL,
    drug text NOT NULL,
    dose text NOT NULL,
    prescribed_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE medications ADD COLUMN IF NOT EXISTS discontinued_at timestamptz;
ALTER TABLE medications ADD COLUMN IF NOT EXISTS discontinued_by text;
CREATE INDEX IF NOT EXISTS medications_patient_idx ON medications (patient_id);
"""
CLINICAL = {"admin", "doctor", "nurse"}

app = FastAPI(title="clinical-med-service")


class MedicationIn(BaseModel):
    patient_id: str = Field(min_length=1, max_length=40)
    drug: str = Field(min_length=1, max_length=120)
    dose: str = Field(min_length=1, max_length=60)


def caller(request: Request) -> tuple[str, str, Optional[str]]:
    return (
        request.headers.get("x-user-role", ""),
        request.headers.get("x-user-id", ""),
        request.headers.get("x-patient-id") or None,
    )


@app.on_event("startup")
async def startup() -> None:
    await asyncio.to_thread(db.init, SCHEMA)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/med/medications", status_code=201)
def prescribe(body: MedicationIn, request: Request) -> dict:
    role, user_id, _ = caller(request)
    if role != "doctor":
        raise HTTPException(status_code=403, detail="Only doctors can prescribe")
    with db.connect() as conn:
        row = conn.execute(
            "INSERT INTO medications (patient_id, drug, dose, prescribed_by) VALUES (%s, %s, %s, %s) RETURNING *",
            (body.patient_id, body.drug, body.dose, user_id),
        ).fetchone()
    audit.record(request, "med", "medication.prescribe", body.patient_id, drug=body.drug, dose=body.dose)
    return row


@app.post("/api/med/medications/{med_id}/discontinue")
def discontinue(med_id: int, request: Request) -> dict:
    """Stop a medication. The row is kept (with who/when) so the clinical history stays complete."""
    role, user_id, _ = caller(request)
    if role != "doctor":
        raise HTTPException(status_code=403, detail="Only doctors can discontinue a medication")
    with db.connect() as conn:
        row = conn.execute(
            "UPDATE medications SET discontinued_at = now(), discontinued_by = %s "
            "WHERE id = %s AND discontinued_at IS NULL RETURNING *",
            (user_id, med_id),
        ).fetchone()
        if row is None:
            exists = conn.execute("SELECT 1 FROM medications WHERE id = %s", (med_id,)).fetchone()
            if exists:
                raise HTTPException(status_code=409, detail="Medication is already discontinued")
            raise HTTPException(status_code=404, detail="Medication not found")
    audit.record(request, "med", "medication.discontinue", row["patient_id"], drug=row["drug"])
    return row


@app.get("/api/med/patients/{patient_id}/medications")
def patient_medications(patient_id: str, request: Request) -> list[dict]:
    role, _, own_patient = caller(request)
    # Clinical staff see any patient; a patient sees only their own record.
    allowed = role in CLINICAL or (role == "patient" and own_patient == patient_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Forbidden")
    with db.connect() as conn:
        rows = conn.execute(
            "SELECT * FROM medications WHERE patient_id = %s ORDER BY created_at DESC",
            (patient_id,),
        ).fetchall()
    # Reading a patient record is audited, except patients viewing their own.
    if role != "patient":
        audit.record(request, "med", "record.view", patient_id, section="medications")
    return rows
