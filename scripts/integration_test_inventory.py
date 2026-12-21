"""Integration checks for equipment and supplies (imported by integration_test.py)."""
from elena_client import Client
from integration_test_features import check, expect, section

client = Client()


def equipment(run_id, tok):
    section("Equipment management")
    expect("nurse cannot add equipment", client.request("POST", "/api/assets/", {"name": "x"}, tok["nurse"]), 403)
    made = expect("admin adds equipment", client.request(
        "POST", "/api/assets/", {"name": "IT-asset-%s" % run_id, "location": "Lab"}, tok["admin"]), 201)
    path = "/api/assets/%s" % (made.data.get("id") if isinstance(made.data, dict) else 0)
    check("new equipment defaults to available",
          isinstance(made.data, dict) and made.data.get("status") == "available", made.data)
    expect("invalid status is 400",
           client.request("POST", "/api/assets/", {"name": "y", "status": "lost"}, tok["admin"]), 400)
    expect("nurse can change status", client.request("PATCH", path, {"status": "in use"}, tok["nurse"]), 200)
    expect("nurse cannot rename equipment", client.request("PATCH", path, {"name": "z"}, tok["nurse"]), 403)
    moved = expect("admin moves equipment", client.request("PATCH", path, {"location": "ICU"}, tok["admin"]), 200)
    check("move is applied and status kept", isinstance(moved.data, dict) and moved.data["location"] == "ICU"
          and moved.data["status"] == "in use", moved.data)
    expect("patient cannot edit equipment", client.request("PATCH", path, {"status": "available"}, tok["patient"]), 403)
    expect("edit of missing equipment is 404",
           client.request("PATCH", "/api/assets/999999", {"status": "available"}, tok["admin"]), 404)
    expect("non-numeric id is 400",
           client.request("PATCH", "/api/assets/abc", {"status": "available"}, tok["admin"]), 400)
    expect("nurse cannot delete equipment", client.request("DELETE", path, token=tok["nurse"]), 403)
    expect("admin deletes equipment", client.request("DELETE", path, token=tok["admin"]), 204)
    expect("deleting twice is 404", client.request("DELETE", path, token=tok["admin"]), 404)


def supplies(run_id, tok):
    section("Supply management")
    name = "IT-supply-m-%s" % run_id
    client.request("POST", "/api/supplies/", {"name": name, "quantity": 20}, tok["admin"])
    row = next(s for s in client.request("GET", "/api/supplies/", token=tok["admin"]).data if s["name"] == name)
    check("supply list exposes reorder_level", "reorder_level" in row, row)
    path = "/api/supplies/%s" % row["id"]
    used = expect("nurse uses stock", client.request("POST", path + "/use", {"amount": 5}, tok["nurse"]), 200)
    check("stock is decremented", isinstance(used.data, dict) and used.data["quantity"] == 15, used.data)
    expect("cannot use more than is in stock", client.request("POST", path + "/use", {"amount": 99}, tok["nurse"]), 409)
    expect("zero amount is 400", client.request("POST", path + "/use", {"amount": 0}, tok["nurse"]), 400)
    expect("patient cannot use stock", client.request("POST", path + "/use", {"amount": 1}, tok["patient"]), 403)
    expect("use of a missing supply is 404",
           client.request("POST", "/api/supplies/999999/use", {"amount": 1}, tok["nurse"]), 404)
    expect("nurse cannot edit a supply", client.request("PATCH", path, {"reorder_level": 3}, tok["nurse"]), 403)
    edited = expect("admin sets quantity and reorder level",
                    client.request("PATCH", path, {"quantity": 4, "reorder_level": 10}, tok["admin"]), 200)
    check("supply is now flagged low", isinstance(edited.data, dict) and edited.data["low"] is True, edited.data)
    expect("negative quantity is 400", client.request("PATCH", path, {"quantity": -1}, tok["admin"]), 400)
    expect("nurse cannot delete a supply", client.request("DELETE", path, token=tok["nurse"]), 403)
    expect("admin deletes a supply", client.request("DELETE", path, token=tok["admin"]), 204)
    expect("deleting a supply twice is 404", client.request("DELETE", path, token=tok["admin"]), 404)
