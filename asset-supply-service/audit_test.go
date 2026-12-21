package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAuditSendsActorAndKey(t *testing.T) {
	got := make(chan map[string]any, 1)
	keys := make(chan string, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		keys <- r.Header.Get("X-Audit-Key")
		got <- body
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()
	t.Setenv("AUDIT_URL", srv.URL)
	t.Setenv("AUDIT_KEY", "0123456789abcdef")

	req := httptest.NewRequest(http.MethodPost, "/api/supplies/", nil)
	req.Header.Set("X-User-Id", "u1")
	req.Header.Set("X-User-Role", "admin")
	audit(req, "supply.add", "Gauze", map[string]any{"quantity": 5})

	select {
	case body := <-got:
		if body["service"] != "assets" || body["action"] != "supply.add" || body["target"] != "Gauze" ||
			body["actorId"] != "u1" || body["actorRole"] != "admin" {
			t.Errorf("unexpected event: %v", body)
		}
		if k := <-keys; k != "0123456789abcdef" {
			t.Errorf("audit key not sent, got %q", k)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no audit event received")
	}
}

func TestAuditIsNoOpWithoutConfig(t *testing.T) {
	t.Setenv("AUDIT_URL", "")
	t.Setenv("AUDIT_KEY", "")
	audit(httptest.NewRequest(http.MethodGet, "/", nil), "x", "y", nil) // must not panic or block
}
