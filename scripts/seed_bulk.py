#!/usr/bin/env python3
"""Bulk demo data: 100 patients, 30 beds, 28 equipment items and 20 patient logins.

    bash scripts/seed-bulk.sh        # recommended (also lets the 20 patient logins skip the forced password change)

Safe to run repeatedly: existing patients (by name), beds (by label), equipment (by name) and users (by email)
are skipped. Medications, discharges and bed admissions are only added for patients created in this run, so a
re-run never reads existing patient records (and so adds nothing to the audit log).
"""
import time

import seed_data
from elena_client import Client, demo_password

client = Client()
PATIENT_USERS = 20


def ok(resp, *statuses):
    if resp.status not in statuses:
        raise SystemExit("bulk seed failed: HTTP %s %s" % (resp.status, resp.data))
    return resp.data


def write(method, path, body, token, *statuses):
    time.sleep(0.06)  # stay well inside the gateway's per-IP rate limit
    return ok(client.request(method, path, body, token), *statuses)


def directory(token):
    """Every patient in the directory, as {(family, given): id}."""
    found, offset = {}, 0
    while True:
        page = ok(client.request("GET", "/api/fhir/patients?limit=200&offset=%d" % offset, token=token), 200)
        for p in page["items"]:
            found[(p["family"], p["given"])] = p["id"]
        offset += 200
        if offset >= page["total"]:
            return found


def main():
    password = demo_password()
    admin = client.login_role("admin", password).token
    doctor = client.login_role("doctor", password).token
    nurse = client.login_role("nurse", password).token

    wanted = seed_data.patients(100)
    known = directory(nurse)
    created = []
    for p in wanted:
        if (p["family"], p["given"]) in known:
            continue
        made = write("POST", "/api/fhir/patients", p, nurse, 201)
        known[(p["family"], p["given"])] = made["id"]
        created.append(made["id"])
    print("patients: %d created, %d already present" % (len(created), len(wanted) - len(created)))

    beds = ok(client.request("GET", "/api/flow/beds", token=nurse), 200)
    have = {b["label"] for b in beds}
    added = [b for b in seed_data.NEW_BEDS if b[1] not in have]
    for ward, label in added:
        write("POST", "/api/flow/beds", {"ward": ward, "label": label}, admin, 201)
    print("beds: %d created, %d already present" % (len(added), len(seed_data.NEW_BEDS) - len(added)))

    fresh = {b["label"]: b for b in ok(client.request("GET", "/api/flow/beds", token=nurse), 200)}
    admitted = 0
    free_new = [fresh[label] for _, label in seed_data.NEW_BEDS if label in fresh and fresh[label]["status"] == "free"]
    for pid, bed in zip(created[:15], free_new):
        write("POST", "/api/flow/beds/%s/assign" % bed["id"], {"patient_id": pid}, nurse, 200)
        admitted += 1
    print("admissions: %d patients placed in beds" % admitted)

    existing = {a["name"] for a in ok(client.request("GET", "/api/assets/", token=nurse), 200)}
    new_items = [e for e in seed_data.NEW_EQUIPMENT if e[0] not in existing]
    for name, location, status in new_items:
        write("POST", "/api/assets/", {"name": name, "location": location, "status": status}, admin, 201)
    print("equipment: %d added, %d already present" % (len(new_items), len(seed_data.NEW_EQUIPMENT) - len(new_items)))

    meds = notes = 0
    for i, pid in enumerate(created):
        if i % 2 == 0:
            drug, dose = seed_data.DRUGS[i % len(seed_data.DRUGS)]
            write("POST", "/api/med/medications", {"patient_id": pid, "drug": drug, "dose": dose}, doctor, 201)
            meds += 1
        if i % 7 == 0:
            summary, instructions = seed_data.DISCHARGES[i % len(seed_data.DISCHARGES)]
            write("POST", "/api/discharge/", {"patientId": pid, "summary": summary, "instructions": instructions}, doctor, 201)
            notes += 1
    print("medications: %d prescribed, discharge summaries: %d issued" % (meds, notes))

    users = {u["email"] for u in ok(client.request("GET", "/api/auth/users", token=admin), 200)}
    made_users = 0
    for p in wanted[:PATIENT_USERS]:
        email = seed_data.email_for(p)
        if email in users:
            continue
        body = {"email": email, "name": "%s %s" % (p["given"], p["family"]), "role": "patient",
                "patientId": known[(p["family"], p["given"])], "password": password}
        write("POST", "/api/auth/users", body, admin, 201)
        made_users += 1
    print("patient logins: %d created, %d already present" % (made_users, PATIENT_USERS - made_users))
    print("Bulk seed complete.")


if __name__ == "__main__":
    main()
