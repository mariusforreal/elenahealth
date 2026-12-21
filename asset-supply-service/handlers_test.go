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

func strp(s string) *string { return &s }
func intp(i int) *int       { return &i }

func TestCheckAssetPatch(t *testing.T) {
	cases := []struct {
		name string
		role string
		in   assetPatch
		want int
	}{
		{"empty body", "admin", assetPatch{}, 400},
		{"nurse may change status", "nurse", assetPatch{Status: strp("in use")}, 0},
		{"nurse may not rename", "nurse", assetPatch{Name: strp("x")}, 403},
		{"doctor may not move", "doctor", assetPatch{Location: strp("ICU")}, 403},
		{"admin may rename", "admin", assetPatch{Name: strp("Ventilator")}, 0},
		{"blank name", "admin", assetPatch{Name: strp("   ")}, 400},
		{"bad status", "admin", assetPatch{Status: strp("broken")}, 400},
	}
	for _, c := range cases {
		if got, _ := checkAssetPatch(c.role, c.in); got != c.want {
			t.Errorf("%s: got %d want %d", c.name, got, c.want)
		}
	}
}

func TestCheckSupplyPatch(t *testing.T) {
	cases := []struct {
		name string
		in   supplyPatch
		want int
	}{
		{"empty body", supplyPatch{}, 400},
		{"valid quantity", supplyPatch{Quantity: intp(5)}, 0},
		{"zero is allowed", supplyPatch{Quantity: intp(0), ReorderLevel: intp(0)}, 0},
		{"negative quantity", supplyPatch{Quantity: intp(-1)}, 400},
		{"negative level", supplyPatch{ReorderLevel: intp(-3)}, 400},
		{"absurd quantity", supplyPatch{Quantity: intp(2000000)}, 400},
		{"blank name", supplyPatch{Name: strp("")}, 400},
	}
	for _, c := range cases {
		if got, _ := checkSupplyPatch(c.in); got != c.want {
			t.Errorf("%s: got %d want %d", c.name, got, c.want)
		}
	}
}

func TestAssetStatusesAndAdmin(t *testing.T) {
	for s, want := range map[string]bool{"available": true, "in use": true, "maintenance": true, "retired": true, "": false, "lost": false} {
		if validAssetStatus(s) != want {
			t.Errorf("validAssetStatus(%q) want %v", s, want)
		}
	}
	if !isAdmin("admin") || isAdmin("doctor") || isAdmin("") {
		t.Error("isAdmin must be true only for admin")
	}
}

func TestWriteRoutesRejectNonAdmins(t *testing.T) {
	h := requireRole(isAdmin, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusNoContent) })
	for role, want := range map[string]int{"": 403, "patient": 403, "nurse": 403, "doctor": 403, "admin": 204} {
		req := httptest.NewRequest(http.MethodDelete, "/api/assets/1", nil)
		req.Header.Set("X-User-Role", role)
		rec := httptest.NewRecorder()
		h(rec, req)
		if rec.Code != want {
			t.Errorf("role %q: got %d want %d", role, rec.Code, want)
		}
	}
}
