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


def test_only_admin_edits_or_deletes_beds(monkeypatch):
    with client(monkeypatch) as c:
        for role in ("nurse", "doctor", "patient", ""):
            headers = {"X-User-Role": role}
            assert c.patch("/api/flow/beds/1", json={"label": "X"}, headers=headers).status_code == 403
            assert c.delete("/api/flow/beds/1", headers=headers).status_code == 403


def test_bed_patch_needs_a_field_and_valid_values(monkeypatch):
    with client(monkeypatch) as c:
        admin = {"X-User-Role": "admin"}
        assert c.patch("/api/flow/beds/1", json={}, headers=admin).status_code == 400
        assert c.patch("/api/flow/beds/1", json={"label": ""}, headers=admin).status_code == 422


def test_bed_payload_is_validated(monkeypatch):
    with client(monkeypatch) as c:
        r = c.post("/api/flow/beds", json={"ward": ""}, headers={"X-User-Role": "admin"})
        assert r.status_code == 422
