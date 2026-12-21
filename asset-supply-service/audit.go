package main

import (
	"bytes"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
)

var auditClient = &http.Client{Timeout: 3 * time.Second}

// audit sends one event to auth-service in the background. Auditing never breaks the request it describes.
func audit(r *http.Request, action, target string, detail map[string]any) {
	url, key := os.Getenv("AUDIT_URL"), os.Getenv("AUDIT_KEY")
	if url == "" || key == "" {
		return
	}
	if detail == nil {
		detail = map[string]any{}
	}
	payload, err := json.Marshal(map[string]any{
		"service":   "assets",
		"action":    action,
		"target":    target,
		"actorId":   r.Header.Get("X-User-Id"),
		"actorRole": r.Header.Get("X-User-Role"),
		"detail":    detail,
	})
	if err != nil {
		return
	}
	go func() {
		req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(payload))
		if err != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Audit-Key", key)
		resp, err := auditClient.Do(req)
		if err != nil {
			log.Printf("audit event not delivered: %v", err)
			return
		}
		_ = resp.Body.Close()
	}()
}
