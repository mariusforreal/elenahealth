package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const schema = `
CREATE TABLE IF NOT EXISTS assets (
id serial PRIMARY KEY,
name text NOT NULL,
location text NOT NULL DEFAULT '',
status text NOT NULL DEFAULT 'available'
);
CREATE TABLE IF NOT EXISTS supplies (
id serial PRIMARY KEY,
name text NOT NULL UNIQUE,
quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
reorder_level integer NOT NULL DEFAULT 10
);`

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func connect(url string) *pgxpool.Pool {
	for i := 0; i < 30; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		pool, err := pgxpool.New(ctx, url)
		if err == nil {
			if _, err = pool.Exec(ctx, schema); err == nil {
				cancel()
				return pool
			}
			pool.Close()
		}
		cancel()
		time.Sleep(2 * time.Second)
	}
	log.Fatal("database unavailable")
	return nil
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	pool := connect(os.Getenv("DATABASE_URL"))
	defer pool.Close()
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           newRouter(pool),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("asset-supply-service listening on %s", port)
	log.Fatal(srv.ListenAndServe())
}
