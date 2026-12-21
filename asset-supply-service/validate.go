package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

var assetStatuses = map[string]bool{"available": true, "in use": true, "maintenance": true, "retired": true}

func isAdmin(role string) bool { return role == "admin" }

func validAssetStatus(s string) bool { return assetStatuses[s] }

func detail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"detail": msg})
}

// decodeBody reads a small JSON body into v and writes a 400 itself when it is malformed.
func decodeBody(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		detail(w, http.StatusBadRequest, "invalid JSON body")
		return false
	}
	return true
}

func pathID(w http.ResponseWriter, r *http.Request) (int, bool) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id < 1 {
		detail(w, http.StatusBadRequest, "invalid id")
		return 0, false
	}
	return id, true
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

type assetPatch struct {
	Name     *string `json:"name"`
	Location *string `json:"location"`
	Status   *string `json:"status"`
}

// checkAssetPatch validates a PATCH body for the given role. It returns an HTTP status (0 = ok) and message.
func checkAssetPatch(role string, p assetPatch) (int, string) {
	if p.Name == nil && p.Location == nil && p.Status == nil {
		return http.StatusBadRequest, "nothing to update"
	}
	// Clinical staff may only change an item's status (e.g. mark it in use); admins manage the register.
	if (p.Name != nil || p.Location != nil) && !isAdmin(role) {
		return http.StatusForbidden, "Only admins can rename or move equipment"
	}
	if p.Name != nil {
		*p.Name = strings.TrimSpace(*p.Name)
		if *p.Name == "" || len(*p.Name) > 120 {
			return http.StatusBadRequest, "name must be 1-120 characters"
		}
	}
	if p.Location != nil {
		*p.Location = strings.TrimSpace(*p.Location)
		if len(*p.Location) > 120 {
			return http.StatusBadRequest, "location must be at most 120 characters"
		}
	}
	if p.Status != nil && !validAssetStatus(*p.Status) {
		return http.StatusBadRequest, "status must be one of: available, in use, maintenance, retired"
	}
	return 0, ""
}

type supplyPatch struct {
	Name         *string `json:"name"`
	Quantity     *int    `json:"quantity"`
	ReorderLevel *int    `json:"reorder_level"`
}

func checkSupplyPatch(p supplyPatch) (int, string) {
	if p.Name == nil && p.Quantity == nil && p.ReorderLevel == nil {
		return http.StatusBadRequest, "nothing to update"
	}
	if p.Name != nil {
		*p.Name = strings.TrimSpace(*p.Name)
		if *p.Name == "" || len(*p.Name) > 120 {
			return http.StatusBadRequest, "name must be 1-120 characters"
		}
	}
	if p.Quantity != nil && (*p.Quantity < 0 || *p.Quantity > 1000000) {
		return http.StatusBadRequest, "quantity must be between 0 and 1000000"
	}
	if p.ReorderLevel != nil && (*p.ReorderLevel < 0 || *p.ReorderLevel > 1000000) {
		return http.StatusBadRequest, "reorder_level must be between 0 and 1000000"
	}
	return 0, ""
}
