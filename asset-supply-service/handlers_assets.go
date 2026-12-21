package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func registerAssetRoutes(mux *http.ServeMux, pool *pgxpool.Pool) {
	mux.HandleFunc("POST /api/assets/", requireRole(isAdmin, func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Name     string `json:"name"`
			Location string `json:"location"`
			Status   string `json:"status"`
		}
		if !decodeBody(w, r, &in) {
			return
		}
		in.Name, in.Location = strings.TrimSpace(in.Name), strings.TrimSpace(in.Location)
		if in.Status == "" {
			in.Status = "available"
		}
		if in.Name == "" || len(in.Name) > 120 || len(in.Location) > 120 || !validAssetStatus(in.Status) {
			detail(w, http.StatusBadRequest, "name is required and status must be available, in use, maintenance or retired")
			return
		}
		var id int
		err := pool.QueryRow(r.Context(),
			`INSERT INTO assets (name, location, status) VALUES ($1, $2, $3) RETURNING id`,
			in.Name, in.Location, in.Status).Scan(&id)
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		audit(r, "asset.create", in.Name, map[string]any{"location": in.Location})
		writeJSON(w, http.StatusCreated, map[string]any{"id": id, "name": in.Name, "location": in.Location, "status": in.Status})
	}))

	mux.HandleFunc("PATCH /api/assets/{id}", requireRole(isStaff, func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		var in assetPatch
		if !decodeBody(w, r, &in) {
			return
		}
		if status, msg := checkAssetPatch(r.Header.Get("X-User-Role"), in); status != 0 {
			detail(w, status, msg)
			return
		}
		var name, location, state string
		err := pool.QueryRow(r.Context(),
			`UPDATE assets SET name = COALESCE($1, name), location = COALESCE($2, location), status = COALESCE($3, status)
 WHERE id = $4 RETURNING name, location, status`,
			in.Name, in.Location, in.Status, id).Scan(&name, &location, &state)
		if errors.Is(err, pgx.ErrNoRows) {
			detail(w, http.StatusNotFound, "Asset not found")
			return
		}
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		audit(r, "asset.update", name, map[string]any{"status": state, "location": location})
		writeJSON(w, http.StatusOK, map[string]any{"id": id, "name": name, "location": location, "status": state})
	}))

	mux.HandleFunc("DELETE /api/assets/{id}", requireRole(isAdmin, func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		tag, err := pool.Exec(r.Context(), `DELETE FROM assets WHERE id = $1`, id)
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		if tag.RowsAffected() == 0 {
			detail(w, http.StatusNotFound, "Asset not found")
			return
		}
		audit(r, "asset.delete", strconv.Itoa(id), nil)
		w.WriteHeader(http.StatusNoContent)
	}))
}
