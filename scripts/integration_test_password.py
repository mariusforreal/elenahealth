"""Integration checks for the forced password change (imported by integration_test.py)."""
from elena_client import Client
from integration_test_features import check, expect, section

client = Client()


def forced_change(run_id, tok):
    section("Forced password change")
    email = "it-pw-%s@elenahealth.demo" % run_id
    temp, chosen = "temporary-pass-1", "chosen-pass-2468"
    made = expect("admin creates a user with a temporary password", client.request(
        "POST", "/api/auth/users", {"email": email, "name": "IT Pw", "role": "nurse", "password": temp}, tok["admin"]), 201)
    check("new accounts are flagged to change their password",
          isinstance(made.data, dict) and made.data.get("mustChangePassword") is True, made.data)

    first = client.login(email, temp)
    check("login reports mustChangePassword", first.user.get("mustChangePassword") is True, first.user)
    expect("a pending account cannot read beds", client.request("GET", "/api/flow/beds", token=first.token), 403)
    expect("a pending account cannot read patients", client.request("GET", "/api/fhir/patients", token=first.token), 403)
    expect("a pending account cannot read the audit log", client.request("GET", "/api/auth/audit", token=first.token), 403)
    expect("a pending account can still call /me", client.request("GET", "/api/auth/me", token=first.token), 200)
    expect("the websocket is refused while a change is pending", client.request("GET", "/ws?token=%s" % first.token), 403)

    path = "/api/auth/password"
    expect("wrong current password is 401",
           client.request("POST", path, {"current": "not-the-password", "next": chosen}, first.token), 401)
    expect("short new password is 400", client.request("POST", path, {"current": temp, "next": "short"}, first.token), 400)
    expect("unchanged password is 400", client.request("POST", path, {"current": temp, "next": temp}, first.token), 400)
    expect("anonymous cannot change a password", client.request("POST", path, {"current": temp, "next": chosen}), 401)
    changed = expect("correct change succeeds", client.request("POST", path, {"current": temp, "next": chosen}, first.token), 200)
    data = changed.data if isinstance(changed.data, dict) else {}
    check("the new session is no longer flagged", data.get("user", {}).get("mustChangePassword") is False, data)
    expect("the new token can use the app", client.request("GET", "/api/flow/beds", token=data.get("accessToken")), 200)
    refused = client.request("POST", "/api/auth/login", {"email": email, "password": temp})
    check("the temporary password stops working", refused.status == 401, refused.status)
    check("the chosen password works and is not flagged", client.login(email, chosen).user.get("mustChangePassword") is False)
    expect("other sessions are revoked after a change",
           client.request("POST", "/api/auth/refresh", cookie=first.cookie), 401)

    uid = made.data["id"]
    expect("admin reset sets a new temporary password", client.request(
        "PATCH", "/api/auth/users/%s" % uid, {"password": "reset-by-admin-9"}, tok["admin"]), 200)
    check("an admin reset forces another change", client.login(email, "reset-by-admin-9").user.get("mustChangePassword") is True)
    demo = client.login_role("nurse", __import__("os").environ["DEMO_PASSWORD"])
    check("seeded demo accounts are not forced to change", demo.user.get("mustChangePassword") is False, demo.user)
