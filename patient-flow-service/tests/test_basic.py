from fastapi.testclient import TestClient

from app import main


def client(monkeypatch) -> TestClient:
    monkeypatch.setattr(main.db, "init", lambda schema: None)
    return TestClient(main.app)


def test_health(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/health").json() == {"status": "ok"}


def test_beds_require_staff_role(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/api/flow/beds").status_code == 403
        assert c.get("/api/flow/beds", headers={"X-User-Role": "patient"}).status_code == 403


def test_only_admin_creates_beds(monkeypatch):
    with client(monkeypatch) as c:
        r = c.post(
            "/api/flow/beds",
            json={"ward": "A", "label": "A1"},
            headers={"X-User-Role": "nurse"},
        )
        assert r.status_code == 403


def test_bed_payload_is_validated(monkeypatch):
    with client(monkeypatch) as c:
        r = c.post("/api/flow/beds", json={"ward": ""}, headers={"X-User-Role": "admin"})
        assert r.status_code == 422
