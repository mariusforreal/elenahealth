import json

from starlette.requests import Request

from app import audit


def make_request(headers: dict) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "method": "GET", "path": "/", "headers": raw})


class ImmediateThread:
    def __init__(self, target, args=(), daemon=None):
        self.target, self.args = target, args

    def start(self):
        self.target(*self.args)


def test_record_sends_actor_from_gateway_headers(monkeypatch):
    sent = []
    monkeypatch.setenv("AUDIT_URL", "http://audit.test/internal/audit")
    monkeypatch.setenv("AUDIT_KEY", "k" * 16)
    monkeypatch.setattr(audit.threading, "Thread", ImmediateThread)

    class Resp:
        def close(self):
            pass

    def fake_urlopen(req, timeout):
        sent.append((req.full_url, dict(req.header_items()), json.loads(req.data)))
        return Resp()

    monkeypatch.setattr(audit.urllib.request, "urlopen", fake_urlopen)
    audit.record(make_request({"X-User-Id": "u1", "X-User-Role": "nurse"}), "svc", "thing.done", "P-1", n=2)
    url, headers, body = sent[0]
    assert url == "http://audit.test/internal/audit"
    assert headers["X-audit-key"] == "k" * 16
    assert body == {
        "service": "svc", "action": "thing.done", "target": "P-1",
        "actorId": "u1", "actorRole": "nurse", "detail": {"n": 2},
    }


def test_record_is_a_no_op_without_configuration(monkeypatch):
    monkeypatch.delenv("AUDIT_URL", raising=False)
    monkeypatch.delenv("AUDIT_KEY", raising=False)
    monkeypatch.setattr(audit.threading, "Thread", ImmediateThread)
    monkeypatch.setattr(audit.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(AssertionError("called")))
    audit.record(make_request({}), "svc", "x")


def test_delivery_failure_never_raises(monkeypatch):
    monkeypatch.setenv("AUDIT_URL", "http://audit.test/x")
    monkeypatch.setenv("AUDIT_KEY", "k" * 16)
    monkeypatch.setattr(audit.threading, "Thread", ImmediateThread)
    monkeypatch.setattr(audit.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError("down")))
    audit.record(make_request({}), "svc", "x")
