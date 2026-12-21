package main

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"
)

func isStaff(role string) bool {
	return role == "admin" || role == "doctor" || role == "nurse"
}

// requireRole rejects the request unless the gateway-supplied role passes check.
func requireRole(check func(string) bool, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !check(r.Header.Get("X-User-Role")) {
			writeJSON(w, http.StatusForbidden, map[string]string{"detail": "Forbidden"})
			return
		}
		next(w, r)
	}
}

func newRouter(pool *pgxpool.Pool) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	mux.HandleFunc("GET /api/assets/", requireRole(isStaff, func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(r.Context(), `SELECT id, name, location, status FROM assets ORDER BY name`)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Internal error"})
			return
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id int
			var name, location, status string
			if err := rows.Scan(&id, &name, &location, &status); err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Internal error"})
				return
			}
			out = append(out, map[string]any{"id": id, "name": name, "location": location, "status": status})
		}
		writeJSON(w, http.StatusOK, out)
	}))

	mux.HandleFunc("GET /api/supplies/", requireRole(isStaff, func(w http.ResponseWriter, r *http.Request) {
		rows, err := pool.Query(r.Context(), `SELECT id, name, quantity, reorder_level FROM supplies ORDER BY name`)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Internal error"})
			return
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id, qty, level int
			var name string
			if err := rows.Scan(&id, &name, &qty, &level); err != nil {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Internal error"})
				return
			}
			out = append(out, map[string]any{"id": id, "name": name, "quantity": qty, "reorder_level": level, "low": lowStock(qty, level)})
		}
		writeJSON(w, http.StatusOK, out)
	}))

	mux.HandleFunc("POST /api/supplies/", requireRole(func(r string) bool { return r == "admin" }, func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		var in struct {
			Name     string `json:"name"`
			Quantity int    `json:"quantity"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Name == "" || in.Quantity < 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"detail": "name and non-negative quantity required"})
			return
		}
		var id int
		err := pool.QueryRow(r.Context(),
			`INSERT INTO supplies (name, quantity) VALUES ($1, $2)
 ON CONFLICT (name) DO UPDATE SET quantity = supplies.quantity + EXCLUDED.quantity
 RETURNING id`, in.Name, in.Quantity).Scan(&id)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"detail": "Internal error"})
			return
		}
		audit(r, "supply.add", in.Name, map[string]any{"quantity": in.Quantity})
		writeJSON(w, http.StatusCreated, map[string]string{"id": strconv.Itoa(id)})
	}))

	registerAssetRoutes(mux, pool)
	registerSupplyRoutes(mux, pool)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"detail": "Not found"})
	})
	return mux
}

// lowStock reports whether a supply has fallen to or below its reorder level.
func lowStock(quantity, reorderLevel int) bool {
	return quantity <= reorderLevel
}
