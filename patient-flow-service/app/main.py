import asyncio
import contextlib
from typing import Optional

import psycopg
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from . import audit, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS beds (
    id serial PRIMARY KEY,
    ward text NOT NULL,
    label text NOT NULL UNIQUE,
    patient_id text,
    status text NOT NULL DEFAULT 'free'
);
"""
STAFF = {"admin", "doctor", "nurse"}

app = FastAPI(title="patient-flow-service")
clients: set[WebSocket] = set()


class BedIn(BaseModel):
    ward: str = Field(min_length=1, max_length=60)
    label: str = Field(min_length=1, max_length=30)


class BedPatch(BaseModel):
    ward: Optional[str] = Field(default=None, min_length=1, max_length=60)
    label: Optional[str] = Field(default=None, min_length=1, max_length=30)


class AssignIn(BaseModel):
    patient_id: str = Field(min_length=1, max_length=40)


def require_staff(request: Request) -> str:
    role = request.headers.get("x-user-role", "")
    if role not in STAFF:
        raise HTTPException(status_code=403, detail="Forbidden")
    return role


async def broadcast(event: dict) -> None:
    for ws in list(clients):
        try:
            await ws.send_json(event)
        except Exception:
            clients.discard(ws)


@app.on_event("startup")
async def startup() -> None:
    await asyncio.to_thread(db.init, SCHEMA)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/api/flow/beds")
def list_beds(request: Request) -> list[dict]:
    require_staff(request)
    with db.connect() as conn:
        return conn.execute("SELECT * FROM beds ORDER BY ward, label").fetchall()


@app.post("/api/flow/beds", status_code=201)
async def create_bed(bed: BedIn, request: Request) -> dict:
    if require_staff(request) != "admin":
        raise HTTPException(status_code=403, detail="Forbidden")
    with db.connect() as conn:
        row = conn.execute(
            "INSERT INTO beds (ward, label) VALUES (%s, %s) ON CONFLICT (label) DO NOTHING RETURNING *",
            (bed.ward, bed.label),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=409, detail="Bed already exists")
    audit.record(request, "flow", "bed.create", row["label"], ward=row["ward"])
    await broadcast({"type": "bed.created", "bed": row})
    return row


@app.post("/api/flow/beds/{bed_id}/assign")
async def assign_bed(bed_id: int, body: AssignIn, request: Request) -> dict:
    require_staff(request)
    with db.connect() as conn:
        row = conn.execute(
            "UPDATE beds SET patient_id = %s, status = 'occupied' WHERE id = %s AND status = 'free' RETURNING *",
            (body.patient_id, bed_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=409, detail="Bed missing or not free")
    audit.record(request, "flow", "bed.assign", row["label"], patient=body.patient_id)
    await broadcast({"type": "bed.assigned", "bed": row})
    return row


@app.post("/api/flow/beds/{bed_id}/release")
async def release_bed(bed_id: int, request: Request) -> dict:
    require_staff(request)
    with db.connect() as conn:
        row = conn.execute(
            "UPDATE beds SET patient_id = NULL, status = 'free' WHERE id = %s RETURNING *",
            (bed_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Bed not found")
    audit.record(request, "flow", "bed.release", row["label"])
    await broadcast({"type": "bed.released", "bed": row})
    return row


@app.patch("/api/flow/beds/{bed_id}")
async def update_bed(bed_id: int, body: BedPatch, request: Request) -> dict:
    if require_staff(request) != "admin":
        raise HTTPException(status_code=403, detail="Forbidden")
    if body.ward is None and body.label is None:
        raise HTTPException(status_code=400, detail="Nothing to update")
    try:
        with db.connect() as conn:
            row = conn.execute(
                "UPDATE beds SET ward = COALESCE(%s, ward), label = COALESCE(%s, label) WHERE id = %s RETURNING *",
                (body.ward, body.label, bed_id),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="A bed with that label already exists")
    if row is None:
        raise HTTPException(status_code=404, detail="Bed not found")
    audit.record(request, "flow", "bed.update", row["label"], ward=row["ward"])
    await broadcast({"type": "bed.updated", "bed": row})
    return row


@app.delete("/api/flow/beds/{bed_id}")
async def delete_bed(bed_id: int, request: Request) -> dict:
    if require_staff(request) != "admin":
        raise HTTPException(status_code=403, detail="Forbidden")
    with db.connect() as conn:
        row = conn.execute(
            "DELETE FROM beds WHERE id = %s AND status = 'free' RETURNING *", (bed_id,)
        ).fetchone()
        if row is None:
            exists = conn.execute("SELECT 1 FROM beds WHERE id = %s", (bed_id,)).fetchone()
            if exists:
                raise HTTPException(status_code=409, detail="Release the bed before deleting it")
            raise HTTPException(status_code=404, detail="Bed not found")
    audit.record(request, "flow", "bed.delete", row["label"])
    await broadcast({"type": "bed.deleted", "bed": row})
    return row


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket) -> None:
    # The gateway has already validated the token; it only forwards authenticated sockets.
    role: Optional[str] = ws.headers.get("x-user-role")
    if role not in STAFF:
        await ws.close(code=4403)
        return
    await ws.accept()
    clients.add(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(ws)
        with contextlib.suppress(Exception):
            await ws.close()
