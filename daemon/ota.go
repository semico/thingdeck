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
	"sync"
	"time"
)

type OTAProgress struct {
	Active  bool   `json:"active"`
	Stage   string `json:"stage"`   // "idle", "downloading_web", "downloading_bin", "installing_web", "installing_bin", "restarting", "error"
	Pct     int    `json:"pct"`     // 0..100
	Tag     string `json:"tag,omitempty"`
	Message string `json:"message,omitempty"`
}

var otaMu sync.Mutex

func (h *Hub) setOTAProgress(p OTAProgress) {
	h.mu.Lock()
	h.ota = &p
	h.mu.Unlock()
	h.broadcastToDevices(map[string]any{
		"type": "ota_progress",
		"ota":  p,
	})
}

func registerOTARoutes(mux *http.ServeMux, hub *Hub) {
	mux.HandleFunc("/api/ota/update", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !otaMu.TryLock() {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": "已有热更新任务正在进行中"})
			return
		}
		defer otaMu.Unlock()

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

		fail := func(msg string) {
			hub.setOTAProgress(OTAProgress{Active: false, Stage: "error", Pct: 0, Tag: tag, Message: msg})
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": msg})
		}

		binURL := fmt.Sprintf("https://github.com/semico/thingdeck/releases/download/%s/thingdeckd-arm64", tag)
		webURL := fmt.Sprintf("https://github.com/semico/thingdeck/releases/download/%s/thingdeck-web.tar.gz", tag)

		log.Printf("[ota] requesting %s from Mac agent...", tag)

		// 1. Download web bundle
		hub.setOTAProgress(OTAProgress{Active: true, Stage: "downloading_web", Pct: 12, Tag: tag, Message: "正在下载前端界面包..."})
		webRes := hub.callAgentRPC(map[string]any{
			"kind": "http_b64",
			"url":  webURL,
		}, 45*time.Second)
		if !webRes.OK || webRes.Output == "" {
			fail("下载前端包失败: " + webRes.Error)
			return
		}
		webBytes, err := base64.StdEncoding.DecodeString(webRes.Output)
		if err != nil {
			fail("前端包解码失败: " + err.Error())
			return
		}

		// 2. Download daemon binary
		hub.setOTAProgress(OTAProgress{Active: true, Stage: "downloading_bin", Pct: 35, Tag: tag, Message: "正在下载核心服务程序 (6.8 MB)..."})
		binRes := hub.callAgentRPC(map[string]any{
			"kind": "http_b64",
			"url":  binURL,
		}, 150*time.Second)
		if !binRes.OK || binRes.Output == "" {
			fail("下载守护进程失败: " + binRes.Error)
			return
		}
		binBytes, err := base64.StdEncoding.DecodeString(binRes.Output)
		if err != nil || len(binBytes) < 1024*1024 {
			fail("守护进程二进制校验失败")
			return
		}

		// 3. Extract web bundle
		hub.setOTAProgress(OTAProgress{Active: true, Stage: "installing_web", Pct: 75, Tag: tag, Message: "正在校验并写入前端资源..."})
		webNew := "/var/lib/thingdeck/web.new"
		webDir := "/var/lib/thingdeck/web"
		_ = os.RemoveAll(webNew)
		if err := extractTarGz(webBytes, webNew); err != nil {
			fail("解压前端包失败: " + err.Error())
			return
		}
		_ = os.RemoveAll(webDir + ".old")
		if _, err := os.Stat(webDir); err == nil {
			_ = os.Rename(webDir, webDir+".old")
		}
		if err := os.Rename(webNew, webDir); err != nil {
			fail("替换前端目录失败: " + err.Error())
			return
		}
		_ = os.RemoveAll(webDir + ".old")

		// 4. Write new daemon binary
		hub.setOTAProgress(OTAProgress{Active: true, Stage: "installing_bin", Pct: 90, Tag: tag, Message: "正在写入核心服务程序..."})
		binDir := "/var/lib/thingdeck/bin"
		if err := os.MkdirAll(binDir, 0o755); err != nil {
			fail(err.Error())
			return
		}
		binTmp := filepath.Join(binDir, "thingdeckd.new")
		binDst := filepath.Join(binDir, "thingdeckd")
		if err := os.WriteFile(binTmp, binBytes, 0o755); err != nil {
			fail("写入守护进程失败: " + err.Error())
			return
		}
		if err := os.Rename(binTmp, binDst); err != nil {
			fail("替换守护进程失败: " + err.Error())
			return
		}

		hub.setOTAProgress(OTAProgress{Active: true, Stage: "restarting", Pct: 100, Tag: tag, Message: "更新完成，正在重启服务..."})
		log.Printf("[ota] updated to %s (%d bytes bin, %d bytes web); restarting...", tag, len(binBytes), len(webBytes))
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":      true,
			"message": "已更新到 " + tag + "，设备服务将在 2 秒内自动重启",
		})

		go func() {
			time.Sleep(800 * time.Millisecond)
			os.Exit(0)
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
