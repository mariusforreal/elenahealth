package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLowStock(t *testing.T) {
	cases := []struct {
		qty, level int
		want       bool
	}{{5, 10, true}, {10, 10, true}, {11, 10, false}, {0, 0, true}}
	for _, c := range cases {
		if got := lowStock(c.qty, c.level); got != c.want {
			t.Errorf("lowStock(%d,%d)=%v want %v", c.qty, c.level, got, c.want)
		}
	}
}

func TestIsStaff(t *testing.T) {
	for role, want := range map[string]bool{"admin": true, "doctor": true, "nurse": true, "patient": false, "": false} {
		if isStaff(role) != want {
			t.Errorf("isStaff(%q) want %v", role, want)
		}
	}
}

func TestRequireRoleRejectsWrongRole(t *testing.T) {
	h := requireRole(isStaff, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	for role, want := range map[string]int{"": 403, "patient": 403, "nurse": 200} {
		req := httptest.NewRequest(http.MethodGet, "/api/assets/", nil)
		req.Header.Set("X-User-Role", role)
		rec := httptest.NewRecorder()
		h(rec, req)
		if rec.Code != want {
			t.Errorf("role %q: got %d want %d", role, rec.Code, want)
		}
	}
}
