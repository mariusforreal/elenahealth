"""Integration checks for beds, the patient directory, equipment and supplies (imported by integration_test.py)."""
from elena_client import Client

client = Client()
_hooks = {}


def bind(check, expect, section):
    _hooks.update(check=check, expect=expect, section=section)


def check(*a, **k):
    return _hooks["check"](*a, **k)


def expect(*a, **k):
    return _hooks["expect"](*a, **k)


def section(*a, **k):
    return _hooks["section"](*a, **k)


def beds(run_id, tok):
    section("Bed edit and delete")
    bed = client.request("POST", "/api/flow/beds", {"ward": "IT", "label": "IT-e-%s" % run_id}, tok["admin"]).data
    other = client.request("POST", "/api/flow/beds", {"ward": "IT", "label": "IT-f-%s" % run_id}, tok["admin"]).data
    path = "/api/flow/beds/%s" % bed["id"]
    renamed = "IT-r-%s" % run_id
    expect("nurse cannot rename a bed", client.request("PATCH", path, {"label": renamed}, tok["nurse"]), 403)
    done = expect("admin renames a bed", client.request("PATCH", path, {"label": renamed}, tok["admin"]), 200)
    check("rename is applied", isinstance(done.data, dict) and done.data.get("label") == renamed, done.data)
    expect("rename to an existing label is 409",
           client.request("PATCH", path, {"label": other["label"]}, tok["admin"]), 409)
    expect("empty patch is 400", client.request("PATCH", path, {}, tok["admin"]), 400)
    expect("rename of a missing bed is 404",
           client.request("PATCH", "/api/flow/beds/999999", {"ward": "X"}, tok["admin"]), 404)
    client.request("POST", path + "/assign", {"patient_id": "IT-0001"}, tok["nurse"])
    expect("occupied bed cannot be deleted", client.request("DELETE", path, token=tok["admin"]), 409)
    client.request("POST", path + "/release", token=tok["nurse"])
    expect("nurse cannot delete a bed", client.request("DELETE", path, token=tok["nurse"]), 403)
    expect("admin deletes a free bed", client.request("DELETE", path, token=tok["admin"]), 200)
    expect("deleted bed is gone", client.request("DELETE", path, token=tok["admin"]), 404)
    client.request("DELETE", "/api/flow/beds/%s" % other["id"], token=tok["admin"])


def patients(run_id, tok):
    section("Patient directory")
    expect("patient cannot browse the directory",
           client.request("GET", "/api/fhir/patients", token=tok["patient"]), 403)
    listing = expect("staff list patients", client.request("GET", "/api/fhir/patients", token=tok["nurse"]), 200)
    check("directory has total and items",
          isinstance(listing.data, dict) and "total" in listing.data and "items" in listing.data, listing.data)
    family = "Itest%s" % run_id
    body = {"family": family, "given": "Zed", "birth_date": "1980-02-03", "gender": "female", "phone": "555-0100"}
    expect("patient cannot register patients", client.request("POST", "/api/fhir/patients", body, tok["patient"]), 403)
    made = expect("nurse registers a patient", client.request("POST", "/api/fhir/patients", body, tok["nurse"]), 201)
    pid = made.data.get("id") if isinstance(made.data, dict) else None
    check("generated ID looks like P-####", bool(pid) and pid.startswith("P-") and pid[2:].isdigit(), made.data)
    expect("future birth date is 422",
           client.request("POST", "/api/fhir/patients", dict(body, birth_date="2999-01-01"), tok["nurse"]), 422)
    expect("unknown gender is 422",
           client.request("POST", "/api/fhir/patients", dict(body, gender="robot"), tok["nurse"]), 422)
    found = client.request("GET", "/api/fhir/patients?q=%s" % family.lower(), token=tok["doctor"]).data
    check("search finds the patient by family name (case-insensitive)",
          found["total"] == 1 and found["items"][0]["id"] == pid, found)
    by_id = client.request("GET", "/api/fhir/patients?q=%s" % pid, token=tok["doctor"]).data
    check("search finds the patient by ID", any(p["id"] == pid for p in by_id["items"]), by_id)
    wild = client.request("GET", "/api/fhir/patients?q=%25", token=tok["doctor"]).data
    check("a literal % in the search is not a wildcard", wild["total"] == 0, wild)
    paged = client.request("GET", "/api/fhir/patients?limit=1&offset=0", token=tok["doctor"]).data
    check("limit is honoured", len(paged["items"]) <= 1, paged)
    edited = expect("doctor edits a patient", client.request(
        "PATCH", "/api/fhir/patients/%s" % pid, {"phone": "555-0199", "given": "Zoe"}, tok["doctor"]), 200)
    check("edit is applied", isinstance(edited.data, dict) and edited.data["phone"] == "555-0199"
          and edited.data["given"] == "Zoe", edited.data)
    expect("edit of a missing patient is 404",
           client.request("PATCH", "/api/fhir/patients/P-999999", {"given": "X"}, tok["doctor"]), 404)
    expect("patient cannot edit patients",
           client.request("PATCH", "/api/fhir/patients/%s" % pid, {"given": "X"}, tok["patient"]), 403)
    fhir = client.request("GET", "/api/fhir/Patient/%s" % pid, token=tok["nurse"]).data
    check("FHIR resource carries gender and telecom", isinstance(fhir, dict) and fhir.get("gender") == "female"
          and fhir.get("telecom", [{}])[0].get("value") == "555-0199", fhir)
