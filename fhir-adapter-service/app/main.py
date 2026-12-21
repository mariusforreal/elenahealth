import asyncio

from fastapi import FastAPI, HTTPException, Request

from . import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS fhir_patients (
    id text PRIMARY KEY,
    family text NOT NULL,
    given text NOT NULL,
    birth_date date
);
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
    return resource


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
    return to_fhir_patient(row)
