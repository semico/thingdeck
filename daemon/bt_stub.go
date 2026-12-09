//go:build !linux

package main

import (
	"encoding/json"
	"net/http"
)

func startBluetoothServer(hub *Hub, channel uint8) {}

func registerBluetoothRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/bt/status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"powered":      false,
			"discoverable": false,
			"pairable":     false,
			"alias":        "Thing Deck",
			"address":      "",
			"devices":      []any{},
		})
	})
}
