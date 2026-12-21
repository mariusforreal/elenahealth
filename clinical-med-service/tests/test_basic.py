from fastapi.testclient import TestClient

from app import main


def client(monkeypatch) -> TestClient:
    monkeypatch.setattr(main.db, "init", lambda schema: None)
    return TestClient(main.app)


def test_health(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/health").json() == {"status": "ok"}


def test_only_doctors_prescribe(monkeypatch):
    with client(monkeypatch) as c:
        body = {"patient_id": "P-1", "drug": "Amoxicillin", "dose": "500mg"}
        assert c.post("/api/med/medications", json=body).status_code == 403
        r = c.post("/api/med/medications", json=body, headers={"X-User-Role": "nurse"})
        assert r.status_code == 403


def test_only_doctors_discontinue(monkeypatch):
    with client(monkeypatch) as c:
        for role in ("nurse", "admin", "patient", ""):
            r = c.post("/api/med/medications/1/discontinue", headers={"X-User-Role": role})
            assert r.status_code == 403


def test_patient_cannot_read_another_record(monkeypatch):
    with client(monkeypatch) as c:
        r = c.get(
            "/api/med/patients/P-2/medications",
            headers={"X-User-Role": "patient", "X-Patient-Id": "P-1"},
        )
        assert r.status_code == 403


def test_anonymous_cannot_read(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/api/med/patients/P-1/medications").status_code == 403
