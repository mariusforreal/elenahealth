import datetime

from fastapi.testclient import TestClient

from app import main


def client(monkeypatch) -> TestClient:
    monkeypatch.setattr(main.db, "init", lambda schema: None)
    return TestClient(main.app)


def test_health(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/health").json() == {"status": "ok"}


def test_metadata_is_fhir_r4(monkeypatch):
    with client(monkeypatch) as c:
        body = c.get("/api/fhir/metadata").json()
        assert body["resourceType"] == "CapabilityStatement"
        assert body["fhirVersion"] == "4.0.1"


def test_to_fhir_patient_maps_fields():
    resource = main.to_fhir_patient(
        {"id": "P-1", "family": "Doe", "given": "Jane", "birth_date": datetime.date(1990, 1, 2)}
    )
    assert resource["resourceType"] == "Patient"
    assert resource["name"][0] == {"family": "Doe", "given": ["Jane"]}
    assert resource["birthDate"] == "1990-01-02"


def test_patient_read_requires_authorised_role(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/api/fhir/Patient/P-1").status_code == 403
        r = c.get("/api/fhir/Patient/P-2", headers={"X-User-Role": "patient", "X-Patient-Id": "P-1"})
        assert r.status_code == 403
