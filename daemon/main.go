package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const AppVersion = "0.3.0"

type SystemStats struct {
	CPU             float64 `json:"cpu"`
	MemPct          float64 `json:"memPct"`
	MemUsedGB       float64 `json:"memUsedGb"`
	MemTotalGB      float64 `json:"memTotalGb"`
	NetUpKbps       float64 `json:"netUpKbps"`
	NetDownKbps     float64 `json:"netDownKbps"`
	BatteryPct      int     `json:"batteryPct"`
	BatteryCharging bool    `json:"batteryCharging"`
}

type NowPlayingInfo struct {
	Title    string  `json:"title"`
	Artist   string  `json:"artist"`
	App      string  `json:"app"`
	Playing  bool    `json:"playing"`
	Artwork  string  `json:"artwork,omitempty"`
	Elapsed  float64 `json:"elapsed,omitempty"`
	Duration float64 `json:"duration,omitempty"`
}

type WeatherInfo struct {
	City      string `json:"city"`
	TempC     string `json:"tempC"`
	FeelsLike string `json:"feelsLike"`
	Desc      string `json:"desc"`
	Icon      string `json:"icon"`
}

type CalendarEventInfo struct {
	Title     string `json:"title"`
	StartUnix int64  `json:"startUnix"`
	Location  string `json:"location,omitempty"`
}

type RPCResult struct {
	OK     bool   `json:"ok"`
	Status int    `json:"status,omitempty"`
	Output string `json:"output,omitempty"`
	Error  string `json:"error,omitempty"`
}

type WireMessage struct {
	Type         string             `json:"type"`
	Config       *DeckConfig        `json:"config,omitempty"`
	Action       *Action            `json:"action,omitempty"`
	Label        string             `json:"label,omitempty"`
	Source       string             `json:"source,omitempty"`
	PageID       string             `json:"pageId,omitempty"`
	FrontmostApp string             `json:"frontmostApp,omitempty"`
	OK           *bool              `json:"ok,omitempty"`
	Message      string             `json:"message,omitempty"`
	Volume       *int               `json:"volume,omitempty"`
	Muted        *bool              `json:"muted,omitempty"`
	Stats        *SystemStats       `json:"stats,omitempty"`
	NowPlaying   *NowPlayingInfo    `json:"nowPlaying,omitempty"`
	Weather      *WeatherInfo       `json:"weather,omitempty"`
	NextEvent    *CalendarEventInfo `json:"nextEvent,omitempty"`
	ReqID        string             `json:"reqId,omitempty"`
	Status       int                `json:"status,omitempty"`
	Output       string             `json:"output,omitempty"`
	Error        string             `json:"error,omitempty"`
	Method       string             `json:"method,omitempty"`
	Path         string             `json:"path,omitempty"`
	ContentType  string             `json:"contentType,omitempty"`
	BodyB64      string             `json:"bodyB64,omitempty"`
	UnixSec      int64              `json:"unixSec,omitempty"`
	Timezone     string             `json:"timezone,omitempty"`
}

type AgentConn interface {
	Transport() string
	WriteJSON(v any) error
	Close() error
}

type WSAgent struct {
	ws *WSConn
}

func (a *WSAgent) Transport() string { return "usb" }
func (a *WSAgent) WriteJSON(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return a.ws.WriteText(data)
}
func (a *WSAgent) Close() error { return a.ws.Close() }

type Hub struct {
	mu            sync.RWMutex
	devices       map[*WSConn]struct{}
	agents        map[AgentConn]struct{}
	frontmostApp  string
	smartCategory string // "", "browser", "ai", "chat", "mail", "dev", "creative"
	inSmartPage   bool
	volume        int
	muted         bool
	stats         *SystemStats
	nowPlaying    *NowPlayingInfo
	weather       *WeatherInfo
	nextEvent     *CalendarEventInfo
	timezone      string
	ota           *OTAProgress
	store         *ConfigStore
	rpcMu         sync.Mutex
	rpcSeq        uint64
	pendingRPC    map[string]chan RPCResult
	voice         *VoiceManager
	httpHandler   http.Handler
}

func matchSmartCategory(appName string) string {
	a := strings.ToLower(strings.TrimSpace(appName))
	if a == "" {
		return ""
	}
	containsAny := func(keywords ...string) bool {
		for _, k := range keywords {
			if strings.Contains(a, k) {
				return true
			}
		}
		return false
	}
	switch {
	case containsAny("antigravity", "chatgpt", "claude", "cursor", "windsurf", "cherry studio", "poe", "ollama", "perplexity", "kimi", "doubao", "豆包", "deepseek"):
		return "ai"
	case containsAny("chrome", "safari", "arc", "firefox", "edge", "brave", "opera", "vivaldi", "orion", "zen"):
		return "browser"
	case containsAny("wechat", "微信", "slack", "discord", "telegram", "feishu", "飞书", "lark", "dingtalk", "钉钉", "messages", "信息", "whatsapp", "qq", "teams", "zoom"):
		return "chat"
	case containsAny("mail", "邮件", "spark", "outlook", "thunderbird", "mimestream", "airmail", "foxmail"):
		return "mail"
	case containsAny("terminal", "终端", "iterm", "ghostty", "warp", "xcode", "code", "intellij", "pycharm", "goland", "webstorm", "zed", "sublime"):
		return "dev"
	case containsAny("figma", "sketch", "photoshop", "illustrator", "premiere", "final cut", "davinci", "jianying", "剪映", "notion", "obsidian", "logseq", "craft"):
		return "creative"
	default:
		return ""
	}
}

func NewHub(store *ConfigStore) *Hub {
	h := &Hub{
		devices:    make(map[*WSConn]struct{}),
		agents:     make(map[AgentConn]struct{}),
		store:      store,
		volume:     -1,
		pendingRPC: make(map[string]chan RPCResult),
	}
	h.voice = NewVoiceManager(h)
	return h
}

func (h *Hub) callAgentRPC(payload map[string]any, timeout time.Duration) RPCResult {
	h.rpcMu.Lock()
	h.rpcSeq++
	reqID := fmt.Sprintf("rpc-%d-%d", time.Now().UnixNano(), h.rpcSeq)
	ch := make(chan RPCResult, 1)
	h.pendingRPC[reqID] = ch
	h.rpcMu.Unlock()

	defer func() {
		h.rpcMu.Lock()
		delete(h.pendingRPC, reqID)
		h.rpcMu.Unlock()
	}()

	payload["type"] = "rpc_request"
	payload["reqId"] = reqID
	if !h.sendToAgents(payload) {
		return RPCResult{OK: false, Error: "Mac 代理未连接"}
	}

	select {
	case res := <-ch:
		return res
	case <-time.After(timeout):
		return RPCResult{OK: false, Error: "Mac 代理响应超时"}
	}
}

func (h *Hub) transportLocked() string {
	hasBT := false
	for a := range h.agents {
		if a.Transport() == "usb" {
			return "usb"
		}
		if a.Transport() == "bluetooth" {
			hasBT = true
		}
	}
	if hasBT {
		return "bluetooth"
	}
	return "offline"
}

func (h *Hub) statusSnapshot() map[string]any {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return map[string]any{
		"version":       AppVersion,
		"agentOnline":   len(h.agents) > 0,
		"agentCount":    len(h.agents),
		"transport":     h.transportLocked(),
		"deviceCount":   len(h.devices),
		"frontmostApp":  h.frontmostApp,
		"smartCategory": h.smartCategory,
		"inSmartPage":   h.inSmartPage,
		"volume":        h.volume,
		"muted":         h.muted,
		"stats":         h.stats,
		"nowPlaying":    h.nowPlaying,
		"weather":       h.weather,
		"nextEvent":     h.nextEvent,
		"timezone":      h.timezone,
		"ota":           h.ota,
	}
}

func (h *Hub) broadcastToDevices(msg any) {
	data, err := json.Marshal(msg)
	if err != nil {
		return
	}
	h.mu.RLock()
	conns := make([]*WSConn, 0, len(h.devices))
	for c := range h.devices {
		conns = append(conns, c)
	}
	h.mu.RUnlock()
	for _, c := range conns {
		if err := c.WriteText(data); err != nil {
			h.removeDevice(c)
		}
	}
}

func (h *Hub) sendToAgents(msg any) bool {
	h.mu.RLock()
	// Prefer USB agent if both USB and Bluetooth are connected to avoid double execution
	var preferred AgentConn
	for a := range h.agents {
		if a.Transport() == "usb" {
			preferred = a
			break
		}
		if preferred == nil {
			preferred = a
		}
	}
	h.mu.RUnlock()

	if preferred == nil {
		return false
	}
	if err := preferred.WriteJSON(msg); err != nil {
		h.removeAgent(preferred)
		return false
	}
	return true
}

func (h *Hub) addDevice(c *WSConn) {
	h.mu.Lock()
	h.devices[c] = struct{}{}
	online := len(h.agents) > 0
	transport := h.transportLocked()
	front := h.frontmostApp
	smartCat := h.smartCategory
	inSmart := h.inSmartPage
	vol := h.volume
	muted := h.muted
	stats := h.stats
	np := h.nowPlaying
	wx := h.weather
	ev := h.nextEvent
	h.mu.Unlock()

	cfg := h.store.Get()
	initMsg := map[string]any{
		"type":          "init",
		"config":        cfg,
		"agentOnline":   online,
		"transport":     transport,
		"frontmostApp":  front,
		"smartCategory": smartCat,
		"inSmartPage":   inSmart,
		"volume":        vol,
		"muted":         muted,
		"stats":         stats,
		"nowPlaying":    np,
		"weather":       wx,
		"nextEvent":     ev,
	}
	if data, err := json.Marshal(initMsg); err == nil {
		_ = c.WriteText(data)
	}
}

func (h *Hub) removeDevice(c *WSConn) {
	h.mu.Lock()
	delete(h.devices, c)
	h.mu.Unlock()
	_ = c.Close()
}

func (h *Hub) addAgent(a AgentConn) {
	h.mu.Lock()
	h.agents[a] = struct{}{}
	total := len(h.agents)
	h.mu.Unlock()
	log.Printf("[agent:%s] connected (total=%d)", a.Transport(), total)
	h.broadcastStatus()
}

func (h *Hub) removeAgent(a AgentConn) {
	h.mu.Lock()
	delete(h.agents, a)
	total := len(h.agents)
	h.mu.Unlock()
	_ = a.Close()
	log.Printf("[agent:%s] disconnected (total=%d)", a.Transport(), total)
	h.broadcastStatus()
}

func (h *Hub) broadcastStatus() {
	snap := h.statusSnapshot()
	snap["type"] = "status"
	h.broadcastToDevices(snap)
}

func (h *Hub) broadcastConfig() {
	cfg := h.store.Get()
	h.broadcastToDevices(map[string]any{
		"type":   "config_updated",
		"config": cfg,
	})
}

func (h *Hub) handleAction(action Action, label string, source string) (bool, string) {
	switch action.Type {
	case "", "none":
		return true, ""
	case "voice_input":
		return h.voice.Toggle(action.Locale, action.PressEnter)
	case "switch_page":
		if action.PageID == "__smart__" {
			h.mu.Lock()
			if h.smartCategory != "" {
				h.inSmartPage = true
			}
			h.mu.Unlock()
			h.broadcastStatus()
			return true, "已切到 -1 屏"
		}
		targetID := action.PageID
		if targetID == "__home__" {
			cfg := h.store.Get()
			if len(cfg.Pages) > 0 {
				targetID = cfg.Pages[0].ID
			}
		}
		h.mu.Lock()
		h.inSmartPage = false
		h.mu.Unlock()
		if _, changed := h.store.SetActivePage(targetID); changed {
			h.broadcastConfig()
		}
		h.broadcastStatus()
		return true, "已切换页面"
	case "next_page", "prev_page":
		h.mu.Lock()
		wasSmart := h.inSmartPage
		hasSmart := h.smartCategory != ""
		h.mu.Unlock()

		cfg := h.store.Get()
		if len(cfg.Pages) > 0 {
			if wasSmart {
				h.mu.Lock()
				h.inSmartPage = false
				h.mu.Unlock()
				target := cfg.Pages[0].ID
				if action.Type == "prev_page" {
					target = cfg.Pages[len(cfg.Pages)-1].ID
				}
				_, _ = h.store.SetActivePage(target)
				h.broadcastConfig()
				h.broadcastStatus()
				return true, "已切换页面"
			}
			idx := 0
			for i, p := range cfg.Pages {
				if p.ID == cfg.ActivePageID {
					idx = i
					break
				}
			}
			if action.Type == "prev_page" && idx == 0 && hasSmart {
				h.mu.Lock()
				h.inSmartPage = true
				h.mu.Unlock()
				h.broadcastStatus()
				return true, "已切到 -1 屏"
			}
			if len(cfg.Pages) > 1 {
				if action.Type == "next_page" {
					idx = (idx + 1) % len(cfg.Pages)
				} else {
					idx = (idx - 1 + len(cfg.Pages)) % len(cfg.Pages)
				}
				if _, changed := h.store.SetActivePage(cfg.Pages[idx].ID); changed {
					h.broadcastConfig()
				}
			}
		}
		return true, "已切换页面"
	default:
		ok := h.sendToAgents(map[string]any{
			"type":   "execute",
			"action": action,
			"label":  label,
			"source": source,
		})
		if !ok {
			h.broadcastToDevices(map[string]any{
				"type":    "hud",
				"ok":      false,
				"label":   label,
				"message": "Mac 代理未连接",
			})
			return false, "Mac 代理未连接"
		}
		return true, "已发送到 Mac 代理"
	}
}

func (h *Hub) handleDeviceWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgradeWebSocket(w, r)
	if err != nil {
		return
	}
	h.addDevice(conn)
	defer h.removeDevice(conn)

	for {
		data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var msg WireMessage
		if err := json.Unmarshal(data, &msg); err != nil {
			continue
		}
		switch msg.Type {
		case "trigger":
			if msg.Action != nil {
				h.handleAction(*msg.Action, msg.Label, msg.Source)
			}
		case "set_active_page":
			if msg.PageID != "" {
				if _, changed := h.store.SetActivePage(msg.PageID); changed {
					h.broadcastConfig()
				}
			}
		case "ping":
			_ = conn.WriteText([]byte(`{"type":"pong"}`))
		}
	}
}

func (h *Hub) handleAgentMessage(agent AgentConn, data []byte) {
	var msg WireMessage
	if err := json.Unmarshal(data, &msg); err != nil {
		return
	}
	switch msg.Type {
	case "frontmost_app":
		h.mu.Lock()
		h.frontmostApp = msg.FrontmostApp
		h.mu.Unlock()

		cfg := h.store.Get()
		if cfg.Settings.AutoSwitchByApp && msg.FrontmostApp != "" {
			appLower := strings.ToLower(msg.FrontmostApp)
			matchedCustom := ""
			for _, p := range cfg.Pages {
				for _, part := range strings.Split(p.AppRule, ",") {
					rule := strings.TrimSpace(strings.ToLower(part))
					if rule != "" && strings.Contains(appLower, rule) {
						matchedCustom = p.ID
						break
					}
				}
				if matchedCustom != "" {
					break
				}
			}

			if matchedCustom != "" {
				// Priority 1: User custom page rule
				h.mu.Lock()
				h.smartCategory = ""
				h.inSmartPage = false
				h.mu.Unlock()
				if _, changed := h.store.SetActivePage(matchedCustom); changed {
					h.broadcastConfig()
				}
			} else if cfg.Settings.IsSmartPageEnabled() {
				cat := matchSmartCategory(msg.FrontmostApp)
				if cat != "" {
					// Priority 2: Built-in -1 smart context page
					h.mu.Lock()
					h.smartCategory = cat
					h.inSmartPage = true
					h.mu.Unlock()
				} else {
					// Priority 3: Auto-fallback to home page (index 0)
					h.mu.Lock()
					h.smartCategory = ""
					h.inSmartPage = false
					h.mu.Unlock()
					if len(cfg.Pages) > 0 {
						if _, changed := h.store.SetActivePage(cfg.Pages[0].ID); changed {
							h.broadcastConfig()
						}
					}
				}
			} else {
				// Smart page disabled -> auto-fallback to home page
				h.mu.Lock()
				h.smartCategory = ""
				h.inSmartPage = false
				h.mu.Unlock()
				if len(cfg.Pages) > 0 {
					if _, changed := h.store.SetActivePage(cfg.Pages[0].ID); changed {
						h.broadcastConfig()
					}
				}
			}
		}
		h.broadcastStatus()
	case "system_stats":
		if msg.Stats != nil {
			h.mu.Lock()
			h.stats = msg.Stats
			h.mu.Unlock()
			h.broadcastToDevices(map[string]any{
				"type":  "system_stats",
				"stats": msg.Stats,
			})
		}
	case "now_playing":
		h.mu.Lock()
		h.nowPlaying = msg.NowPlaying
		h.mu.Unlock()
		h.broadcastToDevices(map[string]any{
			"type":       "now_playing",
			"nowPlaying": msg.NowPlaying,
		})
	case "weather":
		if msg.Weather != nil {
			h.mu.Lock()
			h.weather = msg.Weather
			h.mu.Unlock()
			h.broadcastToDevices(map[string]any{
				"type":    "weather",
				"weather": msg.Weather,
			})
		}
	case "next_event":
		h.mu.Lock()
		h.nextEvent = msg.NextEvent
		h.mu.Unlock()
		h.broadcastToDevices(map[string]any{
			"type":      "next_event",
			"nextEvent": msg.NextEvent,
		})
	case "result":
		h.mu.Lock()
		if msg.Volume != nil {
			h.volume = *msg.Volume
		}
		if msg.Muted != nil {
			h.muted = *msg.Muted
		}
		h.mu.Unlock()
		okVal := true
		if msg.OK != nil {
			okVal = *msg.OK
		}
		h.broadcastToDevices(map[string]any{
			"type":    "hud",
			"ok":      okVal,
			"label":   msg.Label,
			"message": msg.Message,
			"volume":  msg.Volume,
			"muted":   msg.Muted,
		})
	case "sync_time":
		if msg.UnixSec > 0 {
			syncSystemClock(msg.UnixSec)
		}
		if msg.Timezone != "" {
			h.mu.Lock()
			h.timezone = msg.Timezone
			h.mu.Unlock()
		}
		h.broadcastStatus()
	case "http_proxy":
		if msg.ReqID != "" && h.httpHandler != nil {
			go func(m WireMessage) {
				method := m.Method
				if method == "" {
					method = http.MethodGet
				}
				path := m.Path
				if !strings.HasPrefix(path, "/") {
					path = "/" + path
				}
				var bodyReader io.Reader
				if m.BodyB64 != "" {
					if rawBody, err := base64.StdEncoding.DecodeString(m.BodyB64); err == nil {
						bodyReader = bytes.NewReader(rawBody)
					}
				}
				req := httptest.NewRequest(method, "http://127.0.0.1:7700"+path, bodyReader)
				if m.ContentType != "" {
					req.Header.Set("Content-Type", m.ContentType)
				}
				rec := httptest.NewRecorder()
				h.httpHandler.ServeHTTP(rec, req)
				ct := rec.Header().Get("Content-Type")
				if ct == "" {
					ct = "application/json"
				}
				_ = agent.WriteJSON(map[string]any{
					"type":        "http_proxy_response",
					"reqId":       m.ReqID,
					"status":      rec.Code,
					"contentType": ct,
					"bodyB64":     base64.StdEncoding.EncodeToString(rec.Body.Bytes()),
				})
			}(msg)
		}
	case "rpc_response":
		if msg.ReqID != "" {
			okVal := true
			if msg.OK != nil {
				okVal = *msg.OK
			}
			h.rpcMu.Lock()
			ch, exists := h.pendingRPC[msg.ReqID]
			h.rpcMu.Unlock()
			if exists {
				select {
				case ch <- RPCResult{OK: okVal, Status: msg.Status, Output: msg.Output, Error: msg.Error}:
				default:
				}
			}
		}
	case "ping":
		_ = agent.WriteJSON(map[string]any{"type": "pong"})
	}
}

func (h *Hub) handleAgentWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgradeWebSocket(w, r)
	if err != nil {
		return
	}
	agent := &WSAgent{ws: conn}
	h.addAgent(agent)
	defer h.removeAgent(agent)

	_ = agent.WriteJSON(map[string]any{
		"type":   "hello",
		"config": h.store.Get(),
	})

	for {
		data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		h.handleAgentMessage(agent, data)
	}
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func applyBrightness(pct int) {
	if pct < 5 {
		pct = 5
	}
	if pct > 100 {
		pct = 100
	}
	matches, _ := filepath.Glob("/sys/class/backlight/*/max_brightness")
	for _, maxPath := range matches {
		dir := filepath.Dir(maxPath)
		maxBytes, err := os.ReadFile(maxPath)
		if err != nil {
			continue
		}
		var maxVal int
		if _, err := fmt.Sscanf(strings.TrimSpace(string(maxBytes)), "%d", &maxVal); err != nil || maxVal <= 0 {
			continue
		}
		val := (maxVal * pct) / 100
		if val < 1 {
			val = 1
		}
		_ = os.WriteFile(filepath.Join(dir, "brightness"), []byte(fmt.Sprintf("%d", val)), 0o644)
	}
}

func main() {
	listenAddr := flag.String("listen", "0.0.0.0:7700", "HTTP/WS listen address")
	webDir := flag.String("web", "/var/lib/thingdeck/web", "Static web bundle directory")
	configPath := flag.String("config", "/var/lib/thingdeck/config.json", "Path to persisted config.json")
	pluginsDir := flag.String("plugins", "/var/lib/thingdeck/plugins", "Directory for installed widget plugins")
	btChannel := flag.Int("bt-channel", 4, "Bluetooth RFCOMM channel (0 to disable)")
	flag.Parse()

	store, err := NewConfigStore(*configPath)
	if err != nil {
		log.Fatalf("failed to load config: %v", err)
	}
	hub := NewHub(store)

	if *btChannel > 0 {
		go startBluetoothServer(hub, uint8(*btChannel))
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws/device", hub.handleDeviceWS)
	mux.HandleFunc("/ws/agent", hub.handleAgentWS)

	mux.HandleFunc("/api/status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(hub.statusSnapshot())
	})

	mux.HandleFunc("/api/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodGet:
			_ = json.NewEncoder(w).Encode(store.Get())
		case http.MethodPut, http.MethodPost:
			body, err := io.ReadAll(io.LimitReader(r.Body, 4*1024*1024))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			var cfg DeckConfig
			if err := json.Unmarshal(body, &cfg); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			if err := store.Set(cfg); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			applyBrightness(cfg.Settings.Brightness)
			hub.broadcastConfig()
			hub.sendToAgents(map[string]any{
				"type":   "config_updated",
				"config": store.Get(),
			})
			_ = json.NewEncoder(w).Encode(store.Get())
		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
	})

	mux.HandleFunc("/api/trigger", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Action Action `json:"action"`
			Label  string `json:"label"`
			Source string `json:"source"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		ok, msg := hub.handleAction(req.Action, req.Label, req.Source)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": ok, "message": msg})
	})

	mux.HandleFunc("/api/rpc", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req map[string]any
		if err := json.NewDecoder(io.LimitReader(r.Body, 512*1024)).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		res := hub.callAgentRPC(req, 12*time.Second)
		_ = json.NewEncoder(w).Encode(res)
	})

	registerPluginRoutes(mux, hub, *pluginsDir)
	registerVoiceRoutes(mux, hub.voice)
	registerBluetoothRoutes(mux)
	registerOTARoutes(mux, hub)

	fs := http.FileServer(http.Dir(*webDir))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		clean := filepath.Clean(r.URL.Path)
		full := filepath.Join(*webDir, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			fs.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(*webDir, "index.html"))
	})

	handler := withCORS(mux)
	hub.httpHandler = handler

	srv := &http.Server{
		Addr:              *listenAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	log.Printf("thingdeckd listening on %s (web=%s, config=%s, bt_ch=%d)", *listenAddr, *webDir, *configPath, *btChannel)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("server error: %v", err)
	}
}
