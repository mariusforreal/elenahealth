"""Integration checks for the audit trail and the forced password change (imported by integration_test.py)."""
import time

from elena_client import Client
from integration_test_features import check, expect, section

client = Client()


def audit_events(tok, query):
    return client.request("GET", "/api/auth/audit?" + query, token=tok["admin"]).data


def wait_for(tok, query, predicate, tries=10):
    """Events from other services arrive asynchronously, so poll briefly."""
    data = None
    for _ in range(tries):
        data = audit_events(tok, query)
        if isinstance(data, dict) and predicate(data):
            return data
        time.sleep(0.5)
    return data


def trail(run_id, tok):
    section("Audit trail")
    expect("nurse cannot read the audit log", client.request("GET", "/api/auth/audit", token=tok["nurse"]), 403)
    expect("patient cannot read the audit log", client.request("GET", "/api/auth/audit", token=tok["patient"]), 403)
    expect("anonymous cannot read the audit log", client.request("GET", "/api/auth/audit"), 401)
    expect("the ingest endpoint is not reachable through the gateway",
           client.request("POST", "/internal/audit", {"service": "x", "action": "y"}), 404)

    # A distinctive bed label lets us find exactly the events this run produced.
    label = "IT-aud-%s" % run_id
    made = client.request("POST", "/api/flow/beds", {"ward": "IT", "label": label}, tok["admin"]).data
    client.request("POST", "/api/flow/beds/%s/assign" % made["id"], {"patient_id": "IT-0001"}, tok["nurse"])
    client.request("POST", "/api/flow/beds/%s/release" % made["id"], token=tok["nurse"])
    client.request("DELETE", "/api/flow/beds/%s" % made["id"], token=tok["admin"])
    found = wait_for(tok, "service=flow&q=%s&limit=50" % label, lambda d: d["total"] >= 4)
    actions = sorted(i["action"] for i in found["items"]) if isinstance(found, dict) else []
    check("bed create, assign, release and delete are all audited",
          actions == ["bed.assign", "bed.create", "bed.delete", "bed.release"], actions)
    assign = next((i for i in found["items"] if i["action"] == "bed.assign"), {})
    check("the audit entry names the acting nurse and role",
          assign.get("actorRole") == "nurse" and bool(assign.get("actorName")), assign)
    check("the audit entry records the patient", assign.get("detail", {}).get("patient") == "IT-0001", assign)

    client.request("GET", "/api/med/patients/IT-0001/medications", token=tok["nurse"])
    viewed = wait_for(tok, "service=med&q=IT-0001", lambda d: any(i["action"] == "record.view" for i in d["items"]))
    check("viewing a patient record is audited", any(i["action"] == "record.view" for i in viewed["items"]), viewed)
    before = audit_events(tok, "service=med&action=record.view&limit=1")["total"]
    client.request("GET", "/api/med/patients/P-1001/medications", token=tok["patient"])
    time.sleep(1.5)
    after = audit_events(tok, "service=med&action=record.view&limit=1")["total"]
    check("a patient viewing their own record is not logged as staff access", after == before, (before, after))

    client.request("POST", "/api/auth/login", {"email": "nobody-%s@elenahealth.demo" % run_id, "password": "wrong-password-1"})
    failed = audit_events(tok, "action=login.failed&q=nobody-%s" % run_id)
    check("failed sign-ins are audited", failed["total"] == 1, failed)

    bad = audit_events(tok, "service=auth%27--&action=x%27")
    check("filters are sanitised, not injected", isinstance(bad, dict) and "items" in bad, bad)
    wild = audit_events(tok, "q=%25")
    check("a literal % in the search is not a wildcard", isinstance(wild, dict) and wild["total"] == 0, wild)
    big = audit_events(tok, "limit=99999")
    check("limit is clamped", isinstance(big, dict) and len(big["items"]) <= 200, big)
