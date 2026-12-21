"""Fire-and-forget audit events sent to auth-service. Auditing never breaks the request it describes."""
import json
import logging
import os
import threading
import urllib.request

from fastapi import Request

log = logging.getLogger("audit")


def _post(payload: dict) -> None:
    url = os.environ.get("AUDIT_URL", "")
    key = os.environ.get("AUDIT_KEY", "")
    if not url or not key:
        return
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "X-Audit-Key": key},
        method="POST",
    )
    try:
        urllib.request.urlopen(req, timeout=3).close()
    except Exception as exc:  # noqa: BLE001 - audit failures must never surface to the caller
        log.warning("audit event not delivered: %s", exc)


def record(request: Request, service: str, action: str, target: str = "", **detail: object) -> None:
    """Send one event in a background thread. The actor comes from the gateway-supplied identity headers."""
    payload = {
        "service": service,
        "action": action,
        "target": target,
        "actorId": request.headers.get("x-user-id", ""),
        "actorRole": request.headers.get("x-user-role", ""),
        "detail": detail,
    }
    threading.Thread(target=_post, args=(payload,), daemon=True).start()
