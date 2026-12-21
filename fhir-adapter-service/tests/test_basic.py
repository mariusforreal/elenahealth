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


def test_fhir_patient_includes_gender_and_phone():
    resource = main.to_fhir_patient(
        {"id": "P-1", "family": "Doe", "given": "Jane", "birth_date": None, "gender": "female", "phone": "555"}
    )
    assert resource["gender"] == "female"
    assert resource["telecom"] == [{"system": "phone", "value": "555"}]
    assert "birthDate" not in resource


def test_directory_and_writes_are_staff_only(monkeypatch):
    with client(monkeypatch) as c:
        body = {"family": "Doe", "given": "Jane"}
        for role in ("patient", ""):
            headers = {"X-User-Role": role}
            assert c.get("/api/fhir/patients", headers=headers).status_code == 403
            assert c.post("/api/fhir/patients", json=body, headers=headers).status_code == 403
            assert c.patch("/api/fhir/patients/P-1001", json={"given": "J"}, headers=headers).status_code == 403


def test_patient_input_is_validated(monkeypatch):
    with client(monkeypatch) as c:
        staff = {"X-User-Role": "nurse"}
        assert c.post("/api/fhir/patients", json={"family": "", "given": "J"}, headers=staff).status_code == 422
        bad_gender = {"family": "Doe", "given": "J", "gender": "robot"}
        assert c.post("/api/fhir/patients", json=bad_gender, headers=staff).status_code == 422
        future = {"family": "Doe", "given": "J", "birth_date": "2999-01-01"}
        assert c.post("/api/fhir/patients", json=future, headers=staff).status_code == 422
        assert c.patch("/api/fhir/patients/P-1001", json={}, headers=staff).status_code == 400
        assert c.patch("/api/fhir/patients/P-1001", json={"family": None}, headers=staff).status_code == 422


def test_summary_is_compact():
    row = {"id": "P-1", "family": "Doe", "given": "J", "birth_date": datetime.date(2000, 1, 1), "gender": None, "phone": None}
    assert main.summary(row) == {
        "id": "P-1", "family": "Doe", "given": "J", "birth_date": "2000-01-01", "gender": None, "phone": None
    }


def test_patient_read_requires_authorised_role(monkeypatch):
    with client(monkeypatch) as c:
        assert c.get("/api/fhir/Patient/P-1").status_code == 403
        r = c.get("/api/fhir/Patient/P-2", headers={"X-User-Role": "patient", "X-Patient-Id": "P-1"})
        assert r.status_code == 403
