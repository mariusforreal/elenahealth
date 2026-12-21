"""Integration checks for medication discontinue and admin user management (imported by integration_test.py)."""
from elena_client import Client
from integration_test_features import check, expect, section

client = Client()


def medications(run_id, tok):
    section("Medication discontinue")
    med = {"patient_id": "IT-0001", "drug": "Discontinue me %s" % run_id, "dose": "1 mg"}
    made = expect("doctor prescribes", client.request("POST", "/api/med/medications", med, tok["doctor"]), 201)
    path = "/api/med/medications/%s/discontinue" % (made.data.get("id") if isinstance(made.data, dict) else 0)
    expect("nurse cannot discontinue", client.request("POST", path, token=tok["nurse"]), 403)
    expect("patient cannot discontinue", client.request("POST", path, token=tok["patient"]), 403)
    stopped = expect("doctor discontinues", client.request("POST", path, token=tok["doctor"]), 200)
    check("discontinued_at is set", isinstance(stopped.data, dict) and bool(stopped.data.get("discontinued_at")), stopped.data)
    expect("discontinuing twice is 409", client.request("POST", path, token=tok["doctor"]), 409)
    expect("missing medication is 404",
           client.request("POST", "/api/med/medications/999999/discontinue", token=tok["doctor"]), 404)
    rows = client.request("GET", "/api/med/patients/IT-0001/medications", token=tok["nurse"]).data
    kept = [m for m in rows if m["id"] == made.data["id"]]
    check("discontinued medication stays in the record", len(kept) == 1 and kept[0]["discontinued_at"], rows)


def users(run_id, tok, password):
    section("User management")
    expect("nurse cannot list users", client.request("GET", "/api/auth/users", token=tok["nurse"]), 403)
    expect("patient cannot list users", client.request("GET", "/api/auth/users", token=tok["patient"]), 403)
    listing = expect("admin lists users", client.request("GET", "/api/auth/users", token=tok["admin"]), 200)
    check("listing never exposes password hashes",
          isinstance(listing.data, list) and not any("hash" in str(u).lower() or "$2" in str(u) for u in listing.data), "hash leaked")
    email = "it-%s@elenahealth.demo" % run_id
    new = {"email": email, "name": "IT User", "role": "nurse", "password": "temporary-pass-1"}
    expect("nurse cannot create users", client.request("POST", "/api/auth/users", new, tok["nurse"]), 403)
    made = expect("admin creates a user", client.request("POST", "/api/auth/users", new, tok["admin"]), 201)
    uid = made.data.get("id") if isinstance(made.data, dict) else "x"
    expect("duplicate email is 409", client.request("POST", "/api/auth/users", new, tok["admin"]), 409)
    expect("short password is 400",
           client.request("POST", "/api/auth/users", dict(new, email="a" + email, password="short"), tok["admin"]), 400)
    expect("patient role needs a patientId",
           client.request("POST", "/api/auth/users", dict(new, email="b" + email, role="patient"), tok["admin"]), 400)
    session = client.login(email, "temporary-pass-1")
    check("new user can sign in", session.user["role"] == "nurse")
    path = "/api/auth/users/%s" % uid
    expect("nurse cannot edit users", client.request("PATCH", path, {"name": "x"}, tok["nurse"]), 403)
    renamed = expect("admin renames the user", client.request("PATCH", path, {"name": "IT Renamed"}, tok["admin"]), 200)
    check("rename is applied", isinstance(renamed.data, dict) and renamed.data["name"] == "IT Renamed", renamed.data)
    expect("edit of an unknown user is 404",
           client.request("PATCH", "/api/auth/users/00000000-0000-0000-0000-000000000000", {"name": "x"}, tok["admin"]), 404)
    expect("malformed id is 404", client.request("PATCH", "/api/auth/users/not-a-uuid", {"name": "x"}, tok["admin"]), 404)
    me = client.request("GET", "/api/auth/me", token=tok["admin"]).data
    expect("admin cannot deactivate themselves",
           client.request("PATCH", "/api/auth/users/%s" % me["id"], {"active": False}, tok["admin"]), 409)
    expect("admin cannot demote themselves",
           client.request("PATCH", "/api/auth/users/%s" % me["id"], {"role": "nurse"}, tok["admin"]), 409)
    expect("admin deactivates the user", client.request("PATCH", path, {"active": False}, tok["admin"]), 200)
    refused = client.request("POST", "/api/auth/login", {"email": email, "password": "temporary-pass-1"})
    check("deactivated user cannot sign in", refused.status == 403, refused.status)
    expect("deactivated user's refresh token is revoked",
           client.request("POST", "/api/auth/refresh", cookie=session.cookie), 401)
    expect("admin reactivates and resets the password", client.request(
        "PATCH", path, {"active": True, "password": "another-pass-22"}, tok["admin"]), 200)
    check("user signs in with the new password", client.login(email, "another-pass-22").user["name"] == "IT Renamed")
