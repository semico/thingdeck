package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

type PluginFieldOption struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type PluginField struct {
	Key         string              `json:"key"`
	Label       string              `json:"label"`
	Type        string              `json:"type"` // "text", "number", "textarea", "checkbox", "select", "color"
	Default     any                 `json:"default,omitempty"`
	Placeholder string              `json:"placeholder,omitempty"`
	Options     []PluginFieldOption `json:"options,omitempty"`
}

type PluginManifest struct {
	ID             string        `json:"id"`
	Name           string        `json:"name"`
	Version        string        `json:"version,omitempty"`
	Author         string        `json:"author,omitempty"`
	Description    string        `json:"description,omitempty"`
	Icon           string        `json:"icon,omitempty"`
	Color          string        `json:"color,omitempty"`
	DefaultColSpan int           `json:"defaultColSpan,omitempty"`
	DefaultRowSpan int           `json:"defaultRowSpan,omitempty"`
	Entry          string        `json:"entry,omitempty"`
	Fields         []PluginField `json:"fields,omitempty"`
}

var validPluginID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)

func listPlugins(pluginsDir string) ([]PluginManifest, error) {
	if err := os.MkdirAll(pluginsDir, 0o755); err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(pluginsDir)
	if err != nil {
		return nil, err
	}
	out := make([]PluginManifest, 0)
	for _, ent := range entries {
		if !ent.IsDir() || !validPluginID.MatchString(ent.Name()) {
			continue
		}
		manifestPath := filepath.Join(pluginsDir, ent.Name(), "manifest.json")
		raw, err := os.ReadFile(manifestPath)
		if err != nil {
			continue
		}
		var m PluginManifest
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if m.ID == "" {
			m.ID = ent.Name()
		}
		if m.Entry == "" {
			m.Entry = "widget.js"
		}
		if m.DefaultColSpan < 1 {
			m.DefaultColSpan = 1
		}
		if m.DefaultRowSpan < 1 {
			m.DefaultRowSpan = 1
		}
		if m.Icon == "" {
			m.Icon = "🧩"
		}
		if m.Color == "" {
			m.Color = "#334155"
		}
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func installPluginZip(pluginsDir string, zipBytes []byte) (*PluginManifest, error) {
	zr, err := zip.NewReader(bytes.NewReader(zipBytes), int64(len(zipBytes)))
	if err != nil {
		return nil, fmt.Errorf("invalid zip archive: %w", err)
	}

	// Find manifest.json (either at root or one folder deep)
	var manifestFile *zip.File
	var stripPrefix string
	for _, f := range zr.File {
		name := filepath.ToSlash(strings.TrimPrefix(f.Name, "./"))
		if strings.HasPrefix(name, "__MACOSX/") || strings.HasSuffix(name, "/") {
			continue
		}
		if name == "manifest.json" {
			manifestFile = f
			stripPrefix = ""
			break
		}
		parts := strings.Split(name, "/")
		if len(parts) == 2 && parts[1] == "manifest.json" {
			manifestFile = f
			stripPrefix = parts[0] + "/"
			break
		}
	}
	if manifestFile == nil {
		return nil, fmt.Errorf("manifest.json not found in zip")
	}

	rc, err := manifestFile.Open()
	if err != nil {
		return nil, err
	}
	rawManifest, err := io.ReadAll(io.LimitReader(rc, 512*1024))
	_ = rc.Close()
	if err != nil {
		return nil, err
	}

	var manifest PluginManifest
	if err := json.Unmarshal(rawManifest, &manifest); err != nil {
		return nil, fmt.Errorf("invalid manifest.json: %w", err)
	}
	manifest.ID = strings.ToLower(strings.TrimSpace(manifest.ID))
	if !validPluginID.MatchString(manifest.ID) {
		return nil, fmt.Errorf("invalid plugin id %q (use lowercase a-z, 0-9, -, _)", manifest.ID)
	}
	if manifest.Name == "" {
		manifest.Name = manifest.ID
	}
	if manifest.Entry == "" {
		manifest.Entry = "widget.js"
	}

	if err := os.MkdirAll(pluginsDir, 0o755); err != nil {
		return nil, err
	}
	tmpDir, err := os.MkdirTemp(pluginsDir, ".tmp-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmpDir)

	var totalExtracted int64
	const maxExtracted = 10 * 1024 * 1024

	for _, f := range zr.File {
		name := filepath.ToSlash(strings.TrimPrefix(f.Name, "./"))
		if strings.HasPrefix(name, "__MACOSX/") {
			continue
		}
		if stripPrefix != "" {
			if !strings.HasPrefix(name, stripPrefix) {
				continue
			}
			name = strings.TrimPrefix(name, stripPrefix)
		}
		if name == "" || strings.HasSuffix(name, "/") {
			continue
		}
		clean := filepath.Clean(filepath.FromSlash(name))
		if strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
			return nil, fmt.Errorf("unsafe path in zip: %s", f.Name)
		}
		dstPath := filepath.Join(tmpDir, clean)
		if err := os.MkdirAll(filepath.Dir(dstPath), 0o755); err != nil {
			return nil, err
		}
		src, err := f.Open()
		if err != nil {
			return nil, err
		}
		dst, err := os.OpenFile(dstPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			_ = src.Close()
			return nil, err
		}
		n, copyErr := io.Copy(dst, io.LimitReader(src, maxExtracted-totalExtracted+1))
		_ = src.Close()
		_ = dst.Close()
		if copyErr != nil {
			return nil, copyErr
		}
		totalExtracted += n
		if totalExtracted > maxExtracted {
			return nil, fmt.Errorf("plugin archive too large (>10MB)")
		}
	}

	entryPath := filepath.Join(tmpDir, filepath.Clean(manifest.Entry))
	if _, err := os.Stat(entryPath); err != nil {
		return nil, fmt.Errorf("plugin entry file %q not found", manifest.Entry)
	}

	finalDir := filepath.Join(pluginsDir, manifest.ID)
	_ = os.RemoveAll(finalDir)
	if err := os.Rename(tmpDir, finalDir); err != nil {
		return nil, err
	}
	return &manifest, nil
}

func registerPluginRoutes(mux *http.ServeMux, hub *Hub, pluginsDir string) {
	mux.HandleFunc("/api/plugins", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		list, err := listPlugins(pluginsDir)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_ = json.NewEncoder(w).Encode(list)
	})

	mux.HandleFunc("/api/plugins/install", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var zipData []byte
		var err error
		ct := r.Header.Get("Content-Type")
		if strings.HasPrefix(ct, "multipart/form-data") {
			if err := r.ParseMultipartForm(8 << 20); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			f, _, err := r.FormFile("file")
			if err != nil {
				http.Error(w, "missing form file 'file'", http.StatusBadRequest)
				return
			}
			defer f.Close()
			zipData, err = io.ReadAll(io.LimitReader(f, 8<<20))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		} else {
			zipData, err = io.ReadAll(io.LimitReader(r.Body, 8<<20))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		}
		manifest, err := installPluginZip(pluginsDir, zipData)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
			return
		}
		hub.broadcastToDevices(map[string]any{"type": "plugins_updated"})
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "plugin": manifest})
	})

	mux.HandleFunc("/api/plugins/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		id := strings.TrimPrefix(r.URL.Path, "/api/plugins/")
		id = strings.Trim(id, "/")
		if !validPluginID.MatchString(id) {
			http.Error(w, "invalid plugin id", http.StatusBadRequest)
			return
		}
		if r.Method == http.MethodDelete {
			target := filepath.Join(pluginsDir, id)
			if err := os.RemoveAll(target); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			hub.broadcastToDevices(map[string]any{"type": "plugins_updated"})
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
			return
		}
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	})

	mux.HandleFunc("/plugins/", func(w http.ResponseWriter, r *http.Request) {
		rel := strings.TrimPrefix(r.URL.Path, "/plugins/")
		clean := filepath.Clean(filepath.FromSlash(rel))
		if strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		full := filepath.Join(pluginsDir, clean)
		info, err := os.Stat(full)
		if err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if strings.HasSuffix(full, ".js") || strings.HasSuffix(full, ".mjs") {
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		}
		http.ServeFile(w, r, full)
	})
}
