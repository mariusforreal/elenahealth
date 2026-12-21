#!/usr/bin/env python3
"""Seed demo data through the public API (safe to run more than once).

    bash scripts/seed.sh                                   # recommended: also loads equipment + FHIR patients
    docker compose --profile tools run --rm tools          # API part only

Needs SEED_DEMO=true so the demo accounts exist.
"""
from elena_client import Client, demo_password

client = Client()

BEDS = (
    [("ICU", "ICU-%d" % n) for n in range(1, 5)]
    + [("Ward A", "A-%d" % (100 + n)) for n in range(1, 7)]
    + [("Ward B", "B-%d" % (200 + n)) for n in range(1, 7)]
)
ADMISSIONS = [("P-1001", "A-101"), ("P-1002", "ICU-1"), ("P-1003", "ICU-2"), ("P-1004", "B-201")]
SUPPLIES = [
    ("Surgical masks", 400),
    ("Gloves (M)", 250),
    ("Syringes 5ml", 180),
    ("Saline 0.9% 500ml", 60),
    ("Bandages", 8),  # at or below the reorder level of 10: shows as low stock
    ("IV cannula 22G", 6),
]
MEDICATIONS = {
    "P-1001": [("Amoxicillin", "500 mg three times daily"), ("Ibuprofen", "400 mg as needed")],
    "P-1002": [("Heparin", "5000 units SC every 12h"), ("Metoprolol", "50 mg twice daily")],
    "P-1003": [("Insulin glargine", "20 units nightly")],
    "P-1004": [("Paracetamol", "1 g every 6 hours")],
}
DISCHARGES = {
    "P-1001": ("Treated for a lower respiratory infection. Recovered well.",
               "Finish the antibiotic course. Return if fever or breathlessness comes back."),
    "P-1005": ("Elective knee arthroscopy, uncomplicated recovery.",
               "Keep the dressing dry for 5 days. Physiotherapy in 2 weeks."),
}


def ok(resp, *statuses):
    if resp.status not in statuses:
        raise SystemExit("seed failed: HTTP %s %s" % (resp.status, resp.data))
    return resp


def main():
    password = demo_password()
    admin = client.login_role("admin", password).token
    doctor = client.login_role("doctor", password).token
    nurse = client.login_role("nurse", password).token

    created = 0
    for ward, label in BEDS:
        if client.request("POST", "/api/flow/beds", {"ward": ward, "label": label}, admin).status == 201:
            created += 1
    print("beds: %d created, %d already present" % (created, len(BEDS) - created))

    beds = ok(client.request("GET", "/api/flow/beds", token=nurse), 200).data
    by_label = {b["label"]: b for b in beds}
    occupied = {b["patient_id"] for b in beds if b["patient_id"]}
    assigned = 0
    for patient, label in ADMISSIONS:
        bed = by_label.get(label)
        if patient in occupied or bed is None or bed["status"] != "free":
            continue
        ok(client.request("POST", "/api/flow/beds/%s/assign" % bed["id"], {"patient_id": patient}, nurse), 200)
        assigned += 1
    print("admissions: %d assigned" % assigned)

    existing = {s["name"] for s in ok(client.request("GET", "/api/supplies/", token=admin), 200).data}
    added = 0
    for name, quantity in SUPPLIES:
        if name not in existing:
            ok(client.request("POST", "/api/supplies/", {"name": name, "quantity": quantity}, admin), 201)
            added += 1
    print("supplies: %d added" % added)

    prescribed = 0
    for patient, meds in MEDICATIONS.items():
        if ok(client.request("GET", "/api/med/patients/%s/medications" % patient, token=doctor), 200).data:
            continue
        for drug, dose in meds:
            ok(client.request("POST", "/api/med/medications", {"patient_id": patient, "drug": drug, "dose": dose}, doctor), 201)
            prescribed += 1
    print("medications: %d prescribed" % prescribed)

    issued = 0
    for patient, (summary, instructions) in DISCHARGES.items():
        if ok(client.request("GET", "/api/discharge/patients/%s" % patient, token=doctor), 200).data:
            continue
        body = {"patientId": patient, "summary": summary, "instructions": instructions}
        ok(client.request("POST", "/api/discharge/", body, doctor), 201)
        issued += 1
    print("discharge summaries: %d issued" % issued)
    print("Seed complete. Equipment and FHIR patients are loaded by scripts/seed.sh.")


if __name__ == "__main__":
    main()
