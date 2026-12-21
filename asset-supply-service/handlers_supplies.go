package main

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func supplyJSON(id int, name string, qty, level int) map[string]any {
	return map[string]any{"id": id, "name": name, "quantity": qty, "reorder_level": level, "low": lowStock(qty, level)}
}

func registerSupplyRoutes(mux *http.ServeMux, pool *pgxpool.Pool) {
	mux.HandleFunc("PATCH /api/supplies/{id}", requireRole(isAdmin, func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		var in supplyPatch
		if !decodeBody(w, r, &in) {
			return
		}
		if status, msg := checkSupplyPatch(in); status != 0 {
			detail(w, status, msg)
			return
		}
		var name string
		var qty, level int
		err := pool.QueryRow(r.Context(),
			`UPDATE supplies SET name = COALESCE($1, name), quantity = COALESCE($2, quantity),
 reorder_level = COALESCE($3, reorder_level) WHERE id = $4 RETURNING name, quantity, reorder_level`,
			in.Name, in.Quantity, in.ReorderLevel, id).Scan(&name, &qty, &level)
		if errors.Is(err, pgx.ErrNoRows) {
			detail(w, http.StatusNotFound, "Supply not found")
			return
		}
		if isUniqueViolation(err) {
			detail(w, http.StatusConflict, "A supply with that name already exists")
			return
		}
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		audit(r, "supply.update", name, map[string]any{"quantity": qty, "reorder_level": level})
		writeJSON(w, http.StatusOK, supplyJSON(id, name, qty, level))
	}))

	mux.HandleFunc("POST /api/supplies/{id}/use", requireRole(isStaff, func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		var in struct {
			Amount int `json:"amount"`
		}
		if !decodeBody(w, r, &in) {
			return
		}
		if in.Amount < 1 || in.Amount > 1000000 {
			detail(w, http.StatusBadRequest, "amount must be a positive number")
			return
		}
		var name string
		var qty, level int
		// The quantity check lives in the WHERE clause so two concurrent withdrawals cannot overdraw stock.
		err := pool.QueryRow(r.Context(),
			`UPDATE supplies SET quantity = quantity - $1 WHERE id = $2 AND quantity >= $1
 RETURNING name, quantity, reorder_level`, in.Amount, id).Scan(&name, &qty, &level)
		if errors.Is(err, pgx.ErrNoRows) {
			var exists bool
			if qerr := pool.QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM supplies WHERE id = $1)`, id).Scan(&exists); qerr != nil {
				detail(w, http.StatusInternalServerError, "Internal error")
				return
			}
			if exists {
				detail(w, http.StatusConflict, "Not enough stock")
			} else {
				detail(w, http.StatusNotFound, "Supply not found")
			}
			return
		}
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		audit(r, "supply.use", name, map[string]any{"amount": in.Amount, "remaining": qty})
		writeJSON(w, http.StatusOK, supplyJSON(id, name, qty, level))
	}))

	mux.HandleFunc("DELETE /api/supplies/{id}", requireRole(isAdmin, func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		tag, err := pool.Exec(r.Context(), `DELETE FROM supplies WHERE id = $1`, id)
		if err != nil {
			detail(w, http.StatusInternalServerError, "Internal error")
			return
		}
		if tag.RowsAffected() == 0 {
			detail(w, http.StatusNotFound, "Supply not found")
			return
		}
		audit(r, "supply.delete", strconv.Itoa(id), nil)
		w.WriteHeader(http.StatusNoContent)
	}))
}
