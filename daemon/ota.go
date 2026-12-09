package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func registerOTARoutes(mux *http.ServeMux, hub *Hub) {
	mux.HandleFunc("/api/ota/update", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Tag string `json:"tag"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil || strings.TrimSpace(req.Tag) == "" {
			http.Error(w, `{"ok":false,"error":"missing release tag"}`, http.StatusBadRequest)
			return
		}
		tag := strings.TrimSpace(req.Tag)
		if !strings.HasPrefix(tag, "v") {
			tag = "v" + tag
		}

		binURL := fmt.Sprintf("https://github.com/semico/thingdeck/releases/download/%s/thingdeckd-arm64", tag)
		webURL := fmt.Sprintf("https://github.com/semico/thingdeck/releases/download/%s/thingdeck-web.tar.gz", tag)

		log.Printf("[ota] requesting %s from Mac agent...", tag)

		// 1. Download web bundle first (small, fast sanity check)
		webRes := hub.callAgentRPC(map[string]any{
			"kind": "http_b64",
			"url":  webURL,
		}, 45*time.Second)
		if !webRes.OK || webRes.Output == "" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":    false,
				"error": "下载前端包失败: " + webRes.Error,
			})
			return
		}
		webBytes, err := base64.StdEncoding.DecodeString(webRes.Output)
		if err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "前端包解码失败: " + err.Error()})
			return
		}

		// 2. Download daemon binary
		binRes := hub.callAgentRPC(map[string]any{
			"kind": "http_b64",
			"url":  binURL,
		}, 90*time.Second)
		if !binRes.OK || binRes.Output == "" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok":    false,
				"error": "下载守护进程失败: " + binRes.Error,
			})
			return
		}
		binBytes, err := base64.StdEncoding.DecodeString(binRes.Output)
		if err != nil || len(binBytes) < 1024*1024 {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "守护进程二进制校验失败"})
			return
		}

		// 3. Extract web bundle to /var/lib/thingdeck/web.new -> atomic swap
		webNew := "/var/lib/thingdeck/web.new"
		webDir := "/var/lib/thingdeck/web"
		_ = os.RemoveAll(webNew)
		if err := extractTarGz(webBytes, webNew); err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "解压前端包失败: " + err.Error()})
			return
		}
		_ = os.RemoveAll(webDir + ".old")
		if _, err := os.Stat(webDir); err == nil {
			_ = os.Rename(webDir, webDir+".old")
		}
		if err := os.Rename(webNew, webDir); err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "替换前端目录失败: " + err.Error()})
			return
		}
		_ = os.RemoveAll(webDir + ".old")

		// 4. Write new daemon binary to /var/lib/thingdeck/bin/thingdeckd
		binDir := "/var/lib/thingdeck/bin"
		if err := os.MkdirAll(binDir, 0o755); err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
			return
		}
		binTmp := filepath.Join(binDir, "thingdeckd.new")
		binDst := filepath.Join(binDir, "thingdeckd")
		if err := os.WriteFile(binTmp, binBytes, 0o755); err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "写入守护进程失败: " + err.Error()})
			return
		}
		if err := os.Rename(binTmp, binDst); err != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "替换守护进程失败: " + err.Error()})
			return
		}

		log.Printf("[ota] updated to %s (%d bytes bin, %d bytes web); restarting...", tag, len(binBytes), len(webBytes))
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":      true,
			"message": "已更新到 " + tag + "，设备服务将在 2 秒内自动重启",
		})

		go func() {
			time.Sleep(800 * time.Millisecond)
			os.Exit(0) // systemd Restart=always launches the updated /var/lib/thingdeck/bin/thingdeckd
		}()
	})
}

func extractTarGz(data []byte, destDir string) error {
	gz, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	cleanDest := filepath.Clean(destDir)
	if err := os.MkdirAll(cleanDest, 0o755); err != nil {
		return err
	}
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return err
		}
		name := strings.TrimPrefix(filepath.Clean(hdr.Name), "./")
		if name == "" || name == "." || strings.HasPrefix(name, "..") || filepath.IsAbs(name) {
			continue
		}
		target := filepath.Join(cleanDest, name)
		if !strings.HasPrefix(target, cleanDest+string(filepath.Separator)) && target != cleanDest {
			continue
		}
		switch hdr.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			f, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
			if err != nil {
				return err
			}
			_, copyErr := io.Copy(f, io.LimitReader(tr, 16*1024*1024))
			_ = f.Close()
			if copyErr != nil {
				return copyErr
			}
		}
	}
	return nil
}
