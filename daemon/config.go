package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
)

type Action struct {
	Type       string      `json:"type"`
	Keys       []string    `json:"keys,omitempty"`
	KeysB      []string    `json:"keysB,omitempty"`
	URL        string      `json:"url,omitempty"`
	Method     string      `json:"method,omitempty"`
	App        string      `json:"app,omitempty"`
	Path       string      `json:"path,omitempty"`
	Text       string      `json:"text,omitempty"`
	PressEnter bool        `json:"pressEnter,omitempty"`
	Command    string      `json:"command,omitempty"`
	Script     string      `json:"script,omitempty"`
	Sound      string      `json:"sound,omitempty"`
	Name       string      `json:"name,omitempty"`
	PageID     string      `json:"pageId,omitempty"`
	Title      string      `json:"title,omitempty"`
	Body       string      `json:"body,omitempty"`
	Locale     string      `json:"locale,omitempty"`
	Steps      []MacroStep `json:"steps,omitempty"`
}

type MacroStep struct {
	Action  Action `json:"action"`
	DelayMs int    `json:"delayMs,omitempty"`
}

type DeckButton struct {
	ID               string         `json:"id"`
	Label            string         `json:"label"`
	Subtitle         string         `json:"subtitle,omitempty"`
	ShowLabel        *bool          `json:"showLabel,omitempty"`
	ShowSubtitle     *bool          `json:"showSubtitle,omitempty"`
	Icon             string         `json:"icon,omitempty"`
	IconSvg          string         `json:"iconSvg,omitempty"`
	IconImage        string         `json:"iconImage,omitempty"`
	Color            string         `json:"color,omitempty"`
	Widget           string         `json:"widget,omitempty"` // "", "cpu_mem", "pomodoro", "clock", "media_bar", "note", "now_playing", "weather", "net_battery", "calendar", "script", "plugin"
	ColSpan          int            `json:"colSpan,omitempty"`
	RowSpan          int            `json:"rowSpan,omitempty"`
	NoteText         string         `json:"noteText,omitempty"`
	PomodoroWorkMin  int            `json:"pomodoroWorkMin,omitempty"`
	PomodoroBreakMin int            `json:"pomodoroBreakMin,omitempty"`
	PluginID         string         `json:"pluginId,omitempty"`
	PluginConfig     map[string]any `json:"pluginConfig,omitempty"`
	ScriptMode       string         `json:"scriptMode,omitempty"` // "shell" | "http"
	ScriptCommand    string         `json:"scriptCommand,omitempty"`
	ScriptInterval   int            `json:"scriptInterval,omitempty"`
	Action           Action         `json:"action"`
}

type PhysicalButton struct {
	Label  string `json:"label"`
	Action Action `json:"action"`
}

type DialConfig struct {
	Label string `json:"label"`
	CW    Action `json:"cw"`
	CCW   Action `json:"ccw"`
	Press Action `json:"press"`
}

type DeckPage struct {
	ID                      string                    `json:"id"`
	Name                    string                    `json:"name"`
	Icon                    string                    `json:"icon,omitempty"`
	AppRule                 string                    `json:"appRule,omitempty"`
	Cols                    int                       `json:"cols"`
	Rows                    int                       `json:"rows"`
	Buttons                 map[string]DeckButton     `json:"buttons"`
	Dial                    DialConfig                `json:"dial"`
	PhysicalButtonOverrides map[string]PhysicalButton `json:"physicalButtonOverrides,omitempty"`
	DialOverride            *DialConfig               `json:"dialOverride,omitempty"`
}

type LayoutTuning struct {
	PadLeft         int `json:"padLeft,omitempty"`
	PadRight        int `json:"padRight,omitempty"`
	PadTop          int `json:"padTop,omitempty"`
	PadBottom       int `json:"padBottom,omitempty"`
	RightWidth      int `json:"rightWidth,omitempty"`
	TopBarHeight    int `json:"topBarHeight,omitempty"`
	BottomBarHeight int `json:"bottomBarHeight,omitempty"`
	GridGap         int `json:"gridGap,omitempty"`
	RailGap         int `json:"railGap,omitempty"`
	RailBottom      int `json:"railBottom,omitempty"`
}

type DeckSettings struct {
	Brightness       int           `json:"brightness"`
	AutoSwitchByApp  bool          `json:"autoSwitchByApp"`
	SmartPageEnabled *bool         `json:"smartPageEnabled,omitempty"`
	WeatherCity      string        `json:"weatherCity,omitempty"`
	Language         string        `json:"language,omitempty"` // "zh", "en", etc.
	ShowHud          bool          `json:"showHud"`
	ShowPageTitle    *bool         `json:"showPageTitle,omitempty"`
	ShowTopLabels    *bool         `json:"showTopLabels,omitempty"`
	ShowRightLabels  *bool         `json:"showRightLabels,omitempty"`
	ShowBottomStats  *bool         `json:"showBottomStats,omitempty"`
	Theme            string        `json:"theme"`      // "midnight", "cyber", "minimal", "aurora"
	TileRadius       string        `json:"tileRadius"` // "rounded", "sharp", "soft"
	Layout           *LayoutTuning `json:"layout,omitempty"`
}

func (s DeckSettings) IsSmartPageEnabled() bool {
	if s.SmartPageEnabled == nil {
		return true
	}
	return *s.SmartPageEnabled
}

type DeckConfig struct {
	Version               int                       `json:"version"`
	ActivePageID          string                    `json:"activePageId"`
	Settings              DeckSettings              `json:"settings"`
	GlobalPhysicalButtons map[string]PhysicalButton `json:"globalPhysicalButtons"`
	GlobalDial            *DialConfig               `json:"globalDial,omitempty"`
	SmartPages            map[string]DeckPage       `json:"smartPages,omitempty"`
	Pages                 []DeckPage                `json:"pages"`
}

type ConfigStore struct {
	mu   sync.RWMutex
	path string
	cfg  DeckConfig
}

func defaultDial() *DialConfig {
	return &DialConfig{
		Label: "系统音量",
		CW:    Action{Type: "media", Command: "volume_up"},
		CCW:   Action{Type: "media", Command: "volume_down"},
		Press: Action{Type: "media", Command: "mute"},
	}
}

func defaultPhysicalButtons() map[string]PhysicalButton {
	return map[string]PhysicalButton{
		"1":    {Label: "桌面", Action: Action{Type: "switch_page", PageID: "page-dashboard"}},
		"2":    {Label: "快捷", Action: Action{Type: "switch_page", PageID: "page-general"}},
		"3":    {Label: "静音", Action: Action{Type: "media", Command: "mute"}},
		"4":    {Label: "锁屏", Action: Action{Type: "hotkey", Keys: []string{"ctrl", "cmd", "q"}}},
		"m":    {Label: "截图", Action: Action{Type: "hotkey", Keys: []string{"cmd", "shift", "4"}}},
		"back": {Label: "下一页", Action: Action{Type: "next_page"}},
	}
}

func defaultConfig() DeckConfig {
	return DeckConfig{
		Version:      3,
		ActivePageID: "page-dashboard",
		Settings: DeckSettings{
			Brightness:      85,
			AutoSwitchByApp: true,
			ShowHud:         true,
			Theme:           "midnight",
			TileRadius:      "rounded",
			Layout: &LayoutTuning{
				PadLeft:         20,
				PadRight:        16,
				PadTop:          0,
				PadBottom:       7,
				RightWidth:      51,
				TopBarHeight:    44,
				BottomBarHeight: 36,
				GridGap:         8,
				RailGap:         40,
				RailBottom:      38,
			},
		},
		GlobalPhysicalButtons: defaultPhysicalButtons(),
		GlobalDial:            defaultDial(),
		Pages: []DeckPage{
			{
				ID:   "page-dashboard",
				Name: "桌面仪表盘",
				Icon: "✨",
				Cols: 4,
				Rows: 2,
				Buttons: map[string]DeckButton{
					"0": {
						ID:      "w-clock",
						Label:   "时钟",
						Icon:    "🕒",
						Color:   "#1e293b",
						Widget:  "clock",
						ColSpan: 2,
						RowSpan: 1,
						Action:  Action{Type: "none"},
					},
					"2": {
						ID:      "w-cpu",
						Label:   "系统监控",
						Icon:    "📊",
						Color:   "#0f172a",
						Widget:  "cpu_mem",
						ColSpan: 2,
						RowSpan: 1,
						Action:  Action{Type: "open_app", App: "Activity Monitor"},
					},
					"4": {
						ID:               "w-pomo",
						Label:            "番茄钟",
						Icon:             "🍅",
						Color:            "#dc2626",
						Widget:           "pomodoro",
						ColSpan:          2,
						RowSpan:          1,
						PomodoroWorkMin:  25,
						PomodoroBreakMin: 5,
						Action:           Action{Type: "none"},
					},
					"6": {
						ID:      "w-media",
						Label:   "媒体控制",
						Icon:    "🎵",
						Color:   "#0d9488",
						Widget:  "media_bar",
						ColSpan: 2,
						RowSpan: 1,
						Action:  Action{Type: "none"},
					},
				},
				Dial: DialConfig{
					Label: "系统音量",
					CW:    Action{Type: "media", Command: "volume_up"},
					CCW:   Action{Type: "media", Command: "volume_down"},
					Press: Action{Type: "media", Command: "mute"},
				},
			},
			{
				ID:   "page-general",
				Name: "快捷操作",
				Icon: "⚡",
				Cols: 4,
				Rows: 2,
				Buttons: map[string]DeckButton{
					"0": {
						ID:       "btn-github",
						Label:    "GitHub",
						Subtitle: "打开网页",
						Icon:     "🐙",
						Color:    "#334155",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "open_url", URL: "https://github.com"},
					},
					"1": {
						ID:       "btn-chrome",
						Label:    "Chrome",
						Subtitle: "切换应用",
						Icon:     "🌐",
						Color:    "#0284c7",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "open_app", App: "Google Chrome"},
					},
					"2": {
						ID:       "btn-note",
						Label:    "今日备忘",
						Icon:     "📝",
						Color:    "#d97706",
						Widget:   "note",
						ColSpan:  2,
						RowSpan:  1,
						NoteText: "保持专注，一次只做一件事",
						Action:   Action{Type: "none"},
					},
					"4": {
						ID:       "btn-paste-hello",
						Label:    "预设文本",
						Subtitle: "自动输入",
						Icon:     "✍️",
						Color:    "#7c3aed",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "paste_text", Text: "收到，我马上处理！", PressEnter: false},
					},
					"5": {
						ID:       "btn-terminal",
						Label:    "Terminal",
						Subtitle: "打开终端",
						Icon:     "💻",
						Color:    "#1e293b",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "open_app", App: "Terminal"},
					},
					"6": {
						ID:       "btn-screenshot",
						Label:    "区域截图",
						Subtitle: "⌘⇧4",
						Icon:     "📸",
						Color:    "#2563eb",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "hotkey", Keys: []string{"cmd", "shift", "4"}},
					},
					"7": {
						ID:       "btn-finder",
						Label:    "Finder",
						Subtitle: "访达",
						Icon:     "📁",
						Color:    "#059669",
						ColSpan:  1,
						RowSpan:  1,
						Action:   Action{Type: "open_app", App: "Finder"},
					},
				},
				Dial: DialConfig{
					Label: "系统音量",
					CW:    Action{Type: "media", Command: "volume_up"},
					CCW:   Action{Type: "media", Command: "volume_down"},
					Press: Action{Type: "media", Command: "mute"},
				},
			},
		},
	}
}

func normalizeConfig(cfg *DeckConfig) {
	if cfg.Version < 3 {
		cfg.Version = 3
	}
	if cfg.Settings.Theme == "" {
		cfg.Settings.Theme = "midnight"
	}
	if cfg.Settings.TileRadius == "" {
		cfg.Settings.TileRadius = "rounded"
	}
	if len(cfg.GlobalPhysicalButtons) == 0 {
		cfg.GlobalPhysicalButtons = defaultPhysicalButtons()
	}
	if cfg.GlobalDial == nil {
		cfg.GlobalDial = defaultDial()
	}
	for k, def := range defaultPhysicalButtons() {
		if _, ok := cfg.GlobalPhysicalButtons[k]; !ok {
			cfg.GlobalPhysicalButtons[k] = def
		}
	}
	for i := range cfg.Pages {
		for k, b := range cfg.Pages[i].Buttons {
			if b.ColSpan < 1 {
				b.ColSpan = 1
			}
			if b.RowSpan < 1 {
				b.RowSpan = 1
			}
			cfg.Pages[i].Buttons[k] = b
		}
	}
}

func NewConfigStore(path string) (*ConfigStore, error) {
	store := &ConfigStore{
		path: path,
		cfg:  defaultConfig(),
	}
	data, err := os.ReadFile(path)
	if err == nil && len(data) > 0 {
		var loaded DeckConfig
		if err := json.Unmarshal(data, &loaded); err == nil && len(loaded.Pages) > 0 {
			normalizeConfig(&loaded)
			store.cfg = loaded
		}
	} else {
		_ = store.saveLocked()
	}
	return store, nil
}

func (s *ConfigStore) Get() DeckConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cfg
}

func (s *ConfigStore) Set(cfg DeckConfig) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(cfg.Pages) == 0 {
		cfg = defaultConfig()
	}
	normalizeConfig(&cfg)
	s.cfg = cfg
	return s.saveLocked()
}

func (s *ConfigStore) SetActivePage(pageID string) (DeckConfig, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.cfg.Pages {
		if p.ID == pageID {
			if s.cfg.ActivePageID == pageID {
				return s.cfg, false
			}
			s.cfg.ActivePageID = pageID
			_ = s.saveLocked()
			return s.cfg, true
		}
	}
	return s.cfg, false
}

func (s *ConfigStore) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(s.cfg, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
