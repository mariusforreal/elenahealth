#!/usr/bin/env python3
"""End-to-end test of the running stack through the gateway.

    docker compose --profile tools run --rm tools python /scripts/integration_test.py

Needs SEED_DEMO=true (demo accounts). Test records use the IT- prefix and patient ID IT-0001, so they
never touch the seeded demo patients. Exits non-zero if any check fails.
"""
import json
import sys
import uuid

import integration_test_audit as audit_checks
import integration_test_features as features
import integration_test_inventory as inventory
import integration_test_password as passwords
import integration_test_users as users
from elena_client import ROLES, Client, demo_password, ws_open, ws_read_text

client = Client()
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print("  %s  %s%s" % ("PASS" if ok else "FAIL", name, "" if ok else "   <- " + str(detail)))


def expect(name, resp, *statuses):
    check(name, resp.status in statuses, "got HTTP %s %s, wanted %s" % (resp.status, resp.data, statuses))
    return resp


def section(title):
    print("\n" + title)


def cookie_from(resp):
    for header in resp.headers.get_all("Set-Cookie") or []:
        if header.startswith("refresh="):
            return header.split(";", 1)[0]
    return None


def new_features(run_id, tok, password):
    features.bind(check, expect, section)
    features.beds(run_id, tok)
    features.patients(run_id, tok)
    inventory.equipment(run_id, tok)
    inventory.supplies(run_id, tok)
    users.medications(run_id, tok)
    users.users(run_id, tok, password)
    passwords.forced_change(run_id, tok)
    audit_checks.trail(run_id, tok)


def main():
    password = demo_password()
    run_id = uuid.uuid4().hex[:6]

    section("Public edge")
    resp = client.request("GET", "/")
    check("frontend served", resp.status == 200 and '<div id="app">' in str(resp.data), resp.status)
    expect("unknown /api path is 404 JSON", client.request("GET", "/api/nope"), 404)
    expect("protected route without token is 401", client.request("GET", "/api/flow/beds"), 401)
    expect("websocket without token is 401", client.request("GET", "/ws"), 401)
    expect("bad token is 401", client.request("GET", "/api/flow/beds", token="not.a.jwt"), 401)
    expect("wrong password is 401", client.request(
        "POST", "/api/auth/login", {"email": "doctor@elenahealth.demo", "password": "wrong-password"}), 401)
    expect("login without credentials is 400", client.request("POST", "/api/auth/login", {}), 400)

    section("Login as every role")
    sessions = {}
    for role in ROLES:
        try:
            sessions[role] = client.login_role(role, password)
            check("login %s" % role, sessions[role].user["role"] == role)
        except RuntimeError as err:
            check("login %s" % role, False, err)
    if len(sessions) != len(ROLES):
        print("\nCannot continue without all demo accounts (is SEED_DEMO=true and DEMO_PASSWORD correct?).")
        return False
    tok = {role: s.token for role, s in sessions.items()}
    own_pid = sessions["patient"].user["patientId"]
    check("patient account has a patient ID", bool(own_pid), sessions["patient"].user)

    section("Auth service")
    me = expect("/api/auth/me", client.request("GET", "/api/auth/me", token=tok["nurse"]), 200)
    check("/me returns the caller", isinstance(me.data, dict) and me.data.get("role") == "nurse", me.data)
    forged = client.request("GET", "/api/flow/beds", token=tok["patient"],
                            headers={"X-User-Role": "admin", "X-User-Id": "forged"})
    expect("forged X-User-Role header cannot elevate a patient", forged, 403)

    section("Session refresh and rotation")
    fresh = client.login_role("nurse", password)
    check("login sets a refresh cookie", fresh.cookie is not None)
    if fresh.cookie:
        first = expect("refresh with cookie", client.request("POST", "/api/auth/refresh", cookie=fresh.cookie), 200)
        check("refresh returns a new access token", isinstance(first.data, dict) and bool(first.data.get("accessToken")))
        expect("old refresh token is rejected (rotation)",
               client.request("POST", "/api/auth/refresh", cookie=fresh.cookie), 401)
        new_cookie = cookie_from(first)
        check("refresh issues a new cookie", new_cookie is not None)
        if new_cookie:
            expect("logout", client.request("POST", "/api/auth/logout", cookie=new_cookie), 204)
            expect("refresh after logout is rejected",
                   client.request("POST", "/api/auth/refresh", cookie=new_cookie), 401)
    expect("refresh without cookie is 401", client.request("POST", "/api/auth/refresh"), 401)

    section("Patient flow (beds)")
    label = "IT-%s" % run_id
    new_bed = {"ward": "IT", "label": label}
    expect("staff can list beds", client.request("GET", "/api/flow/beds", token=tok["nurse"]), 200)
    expect("patient cannot list beds", client.request("GET", "/api/flow/beds", token=tok["patient"]), 403)
    expect("doctor cannot create a bed", client.request("POST", "/api/flow/beds", new_bed, tok["doctor"]), 403)
    created = expect("admin creates a bed", client.request("POST", "/api/flow/beds", new_bed, tok["admin"]), 201)
    expect("duplicate bed is 409", client.request("POST", "/api/flow/beds", new_bed, tok["admin"]), 409)
    expect("invalid bed is 422", client.request("POST", "/api/flow/beds", {"ward": "", "label": ""}, tok["admin"]), 422)
    bed_id = created.data.get("id") if isinstance(created.data, dict) else None
    if bed_id:
        base = "/api/flow/beds/%s" % bed_id
        expect("patient cannot assign a bed",
               client.request("POST", base + "/assign", {"patient_id": "IT-0001"}, tok["patient"]), 403)
        expect("nurse assigns the bed",
               client.request("POST", base + "/assign", {"patient_id": "IT-0001"}, tok["nurse"]), 200)
        expect("assigning an occupied bed is 409",
               client.request("POST", base + "/assign", {"patient_id": "IT-0002"}, tok["nurse"]), 409)
        released = expect("nurse releases the bed", client.request("POST", base + "/release", token=tok["nurse"]), 200)
        check("released bed is free", isinstance(released.data, dict) and released.data.get("status") == "free",
              released.data)
    expect("release of a missing bed is 404",
           client.request("POST", "/api/flow/beds/999999/release", token=tok["nurse"]), 404)

    section("Clinical medication")
    med = {"patient_id": "IT-0001", "drug": "Test drug %s" % run_id, "dose": "1 tablet"}
    expect("doctor prescribes", client.request("POST", "/api/med/medications", med, tok["doctor"]), 201)
    expect("nurse cannot prescribe", client.request("POST", "/api/med/medications", med, tok["nurse"]), 403)
    expect("admin cannot prescribe", client.request("POST", "/api/med/medications", med, tok["admin"]), 403)
    expect("patient cannot prescribe", client.request("POST", "/api/med/medications", med, tok["patient"]), 403)
    expect("invalid prescription is 422",
           client.request("POST", "/api/med/medications", {"patient_id": "IT-0001"}, tok["doctor"]), 422)
    listed = expect("nurse reads any patient's medications",
                    client.request("GET", "/api/med/patients/IT-0001/medications", token=tok["nurse"]), 200)
    check("prescription is listed",
          isinstance(listed.data, list) and any(m["drug"] == med["drug"] for m in listed.data), listed.data)
    expect("patient reads own medications",
           client.request("GET", "/api/med/patients/%s/medications" % own_pid, token=tok["patient"]), 200)
    expect("patient cannot read another patient's medications",
           client.request("GET", "/api/med/patients/IT-0001/medications", token=tok["patient"]), 403)

    section("Assets and supplies")
    expect("staff list assets", client.request("GET", "/api/assets/", token=tok["nurse"]), 200)
    expect("patient cannot list assets", client.request("GET", "/api/assets/", token=tok["patient"]), 403)
    expect("staff list supplies", client.request("GET", "/api/supplies/", token=tok["doctor"]), 200)
    expect("patient cannot list supplies", client.request("GET", "/api/supplies/", token=tok["patient"]), 403)
    item = "IT-supply-%s" % run_id
    expect("admin adds a supply", client.request("POST", "/api/supplies/", {"name": item, "quantity": 50}, tok["admin"]), 201)
    expect("adding again accumulates", client.request("POST", "/api/supplies/", {"name": item, "quantity": 7}, tok["admin"]), 201)
    supplies = client.request("GET", "/api/supplies/", token=tok["admin"]).data
    row = next((s for s in supplies if s["name"] == item), None) if isinstance(supplies, list) else None
    check("quantities add up to 57 and are not low", bool(row) and row["quantity"] == 57 and row["low"] is False, row)
    expect("doctor cannot add supplies", client.request("POST", "/api/supplies/", {"name": item, "quantity": 1}, tok["doctor"]), 403)
    expect("negative quantity is 400", client.request("POST", "/api/supplies/", {"name": item, "quantity": -1}, tok["admin"]), 400)

    section("Discharge portal")
    summary = {"patientId": "IT-0001", "summary": "Test summary %s" % run_id, "instructions": "Rest"}
    expect("doctor issues a discharge summary", client.request("POST", "/api/discharge/", summary, tok["doctor"]), 201)
    expect("nurse cannot issue one", client.request("POST", "/api/discharge/", summary, tok["nurse"]), 403)
    expect("patient cannot issue one", client.request("POST", "/api/discharge/", summary, tok["patient"]), 403)
    expect("missing summary is 400", client.request("POST", "/api/discharge/", {"patientId": "IT-0001"}, tok["doctor"]), 400)
    got = expect("nurse reads discharge summaries",
                 client.request("GET", "/api/discharge/patients/IT-0001", token=tok["nurse"]), 200)
    check("summary is listed",
          isinstance(got.data, list) and any(d["summary"] == summary["summary"] for d in got.data), got.data)
    expect("patient reads own discharge summaries",
           client.request("GET", "/api/discharge/patients/%s" % own_pid, token=tok["patient"]), 200)
    expect("patient cannot read others' summaries",
           client.request("GET", "/api/discharge/patients/IT-0001", token=tok["patient"]), 403)

    section("FHIR adapter")
    meta = expect("capability statement", client.request("GET", "/api/fhir/metadata", token=tok["doctor"]), 200)
    check("FHIR version is 4.0.1", isinstance(meta.data, dict) and meta.data.get("fhirVersion") == "4.0.1", meta.data)
    fhir = client.request("GET", "/api/fhir/Patient/%s" % own_pid, token=tok["patient"])
    check("patient reads own FHIR record (200, or 404 if not seeded)", fhir.status in (200, 404), fhir.status)
    if fhir.status == 200:
        check("FHIR resource is a Patient",
              fhir.data.get("resourceType") == "Patient" and fhir.data.get("id") == own_pid, fhir.data)
    expect("patient cannot read another FHIR record",
           client.request("GET", "/api/fhir/Patient/IT-0001", token=tok["patient"]), 403)
    expect("staff get 404 for an unknown patient",
           client.request("GET", "/api/fhir/Patient/NOPE-0", token=tok["nurse"]), 404)

    new_features(run_id, tok, password)

    section("Live updates (WebSocket)")
    sock, status_line, leftover = ws_open(client, "/ws", tok["nurse"])
    check("staff can open the websocket", " 101 " in status_line, status_line)
    if " 101 " in status_line:
        live_bed = client.request("POST", "/api/flow/beds", {"ward": "IT", "label": "IT-ws-%s" % run_id}, tok["admin"]).data
        try:
            event = json.loads(ws_read_text(sock, leftover))
            check("bed.created event is pushed to staff",
                  event.get("type") == "bed.created" and event["bed"]["id"] == live_bed["id"], event)
        except (OSError, EOFError, ValueError, KeyError) as err:
            check("bed.created event is pushed to staff", False, err)
    sock.close()
    psock, pstatus, pleft = ws_open(client, "/ws", tok["patient"])
    refused = " 403 " in pstatus
    if " 101 " in pstatus:
        # The service may accept the upgrade and then close at once (code 4403); a close frame has opcode 8.
        try:
            frame = pleft or psock.recv(64)
            refused = (not frame) or (frame[0] & 0x0F) == 8
        except OSError:
            refused = True
    check("patient websocket is refused", refused, pstatus)
    psock.close()

    return all(results)


if __name__ == "__main__":
    ok = main()
    print("\n%d/%d checks passed" % (sum(results), len(results)))
    sys.exit(0 if ok else 1)
