"""Tiny HTTP client for the ElenaHealth gateway (standard library only).

Shared by seed.py and integration_test.py. Requests go to BASE_URL with the Host header set to
APP_DOMAIN, because the gateway drops requests for any other host.
"""
import json
import os
import time
import urllib.error
import urllib.request
from collections import namedtuple

ROLES = ("admin", "doctor", "nurse", "patient")

Response = namedtuple("Response", "status data headers")
Session = namedtuple("Session", "token user cookie")


class Client:
    def __init__(self, base=None, domain=None):
        self.base = (base or os.environ.get("BASE_URL", "http://gateway-service:80")).rstrip("/")
        self.domain = domain or os.environ.get("APP_DOMAIN", "elenahealth.romiandsons.com")

    def request(self, method, path, body=None, token=None, headers=None, cookie=None):
        hdrs = {"Host": self.domain, "Accept": "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            hdrs["Content-Type"] = "application/json"
        if token:
            hdrs["Authorization"] = "Bearer " + token
        if cookie:
            hdrs["Cookie"] = cookie
        hdrs.update(headers or {})

        for attempt in range(6):
            req = urllib.request.Request(self.base + path, data=data, method=method, headers=hdrs)
            try:
                with urllib.request.urlopen(req, timeout=15) as resp:
                    status, raw, resp_headers = resp.status, resp.read(), resp.headers
            except urllib.error.HTTPError as err:
                status, raw, resp_headers = err.code, err.read(), err.headers
            if status == 429 and attempt < 5:
                time.sleep(7)  # the gateway rate-limits auth routes to 10 requests per minute
                continue
            break

        text = raw.decode("utf-8", "replace") if raw else ""
        try:
            parsed = json.loads(text) if text else None
        except ValueError:
            parsed = text
        return Response(status, parsed, resp_headers)

    def login(self, email, password):
        resp = self.request("POST", "/api/auth/login", {"email": email, "password": password})
        if resp.status != 200:
            raise RuntimeError("login failed for %s: HTTP %s %s" % (email, resp.status, resp.data))
        cookie = None
        for header in resp.headers.get_all("Set-Cookie") or []:
            if header.startswith("refresh="):
                cookie = header.split(";", 1)[0]
        return Session(resp.data["accessToken"], resp.data["user"], cookie)

    def login_role(self, role, password):
        return self.login("%s@elenahealth.demo" % role, password)


def demo_password():
    password = os.environ.get("DEMO_PASSWORD", "")
    if len(password) < 10:
        raise SystemExit("DEMO_PASSWORD is missing or shorter than 10 characters (set it in .env).")
    return password


def ws_open(client, path, token, timeout=10):
    """Minimal WebSocket handshake (RFC 6455). Returns (socket, HTTP status line, leftover bytes).

    Retries after a short pause while the gateway rate limiter answers 429.
    """
    import base64
    import socket
    from urllib.parse import urlparse

    parsed = urlparse(client.base)
    for attempt in range(8):
        sock = socket.create_connection((parsed.hostname, parsed.port or 80), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            "GET %s?token=%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, token, client.domain, key)
        )
        sock.sendall(request.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                break
            buf += chunk
        status_line = buf.split(b"\r\n", 1)[0].decode("latin-1")
        if " 429 " in status_line and attempt < 7:
            sock.close()
            time.sleep(2)
            continue
        return sock, status_line, buf.split(b"\r\n\r\n", 1)[-1]


def ws_read_text(sock, leftover=b"", timeout=10):
    """Read one unfragmented text frame sent by the server."""
    sock.settimeout(timeout)
    buf = leftover

    def need(n):
        nonlocal buf
        while len(buf) < n:
            chunk = sock.recv(4096)
            if not chunk:
                raise EOFError("connection closed")
            buf += chunk

    need(2)
    length = buf[1] & 0x7F
    offset = 2
    if length == 126:
        need(4)
        length, offset = int.from_bytes(buf[2:4], "big"), 4
    elif length == 127:
        need(10)
        length, offset = int.from_bytes(buf[2:10], "big"), 10
    need(offset + length)
    return buf[offset:offset + length].decode("utf-8", "replace")
