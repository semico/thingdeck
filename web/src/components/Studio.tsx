import React, { useEffect, useState, useCallback, useMemo } from "react";
import { SVG_ICONS, SVG_ICON_MAP } from "../icons";
import { normalizeLocale, useI18n, type Locale, type MessageKey } from "../i18n";
import { SMART_PAGES } from "../smartPages";
import { callMacRPC } from "./PluginWidget";
import { StudioDeviceScreen, type StudioLiveFeeds } from "./StudioDeviceScreen";
import {
  ACTION_PRESETS,
  COLOR_PALETTE,
  DEFAULT_DIAL,
  MEDIA_COMMANDS,
  SOUND_OPTIONS,
  SYSTEM_COMMANDS,
  THEMES,
  WINDOW_COMMANDS,
  canPlaceSpan,
  computeCoveredSlots,
  type Action,
  type ActionPreset,
  type DeckButton,
  type DeckConfig,
  type DeckPage,
  type PhysicalButton,
  type PluginManifest,
  type ThemeId,
  type TileRadius,
} from "../types";

type Selection =
  | { kind: "tile"; slot: string }
  | { kind: "phys"; key: string }
  | { kind: "dial" }
  | null;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const STUDIO_UI_STORAGE_KEY = "thingdeck.studio.ui.v1";

interface StudioUiPrefs {
  libHeight: number;
  inspectorWidth: number;
  smartGroupOpen: boolean;
  libTab: string;
}

const DEFAULT_STUDIO_UI_PREFS: StudioUiPrefs = {
  libHeight: 240,
  inspectorWidth: 345,
  smartGroupOpen: false,
  libTab: "全部",
};

function loadStudioUiPrefs(): StudioUiPrefs {
  try {
    const raw = window.localStorage.getItem(STUDIO_UI_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<StudioUiPrefs>;
    return {
      libHeight:
        typeof parsed.libHeight === "number" && Number.isFinite(parsed.libHeight)
          ? Math.max(120, Math.min(700, parsed.libHeight))
          : DEFAULT_STUDIO_UI_PREFS.libHeight,
      inspectorWidth:
        typeof parsed.inspectorWidth === "number" && Number.isFinite(parsed.inspectorWidth)
          ? Math.max(260, Math.min(560, parsed.inspectorWidth))
          : DEFAULT_STUDIO_UI_PREFS.inspectorWidth,
      smartGroupOpen:
        typeof parsed.smartGroupOpen === "boolean"
          ? parsed.smartGroupOpen
          : DEFAULT_STUDIO_UI_PREFS.smartGroupOpen,
      libTab: typeof parsed.libTab === "string" && parsed.libTab ? parsed.libTab : DEFAULT_STUDIO_UI_PREFS.libTab,
    };
  } catch {
    return DEFAULT_STUDIO_UI_PREFS;
  }
}

const PHYS_KEY_NAMES: Record<string, string> = {
  "1": "顶部实体键 1（全局固定）",
  "2": "顶部实体键 2（全局固定）",
  "3": "顶部实体键 3（全局固定）",
  "4": "顶部实体键 4（全局固定）",
  m: "顶部最右小键（全局固定）",
  back: "旋钮下方小实体键（全局固定）",
};

const WIDGET_LABELS: Record<string, string> = {
  clock: "时钟",
  cpu_mem: "CPU/内存",
  pomodoro: "番茄钟",
  media_bar: "媒体条",
  note: "便签",
  now_playing: "正在播放",
  weather: "天气",
  net_battery: "网速/电量",
  calendar: "日程",
  script: "脚本/API",
  plugin: "插件",
};

const CAT_I18N_MAP: Record<string, MessageKey> = {
  桌面组件: "lib.cat.widgets",
  键盘与文本: "lib.cat.keyboard",
  系统与应用: "lib.cat.system",
  媒体与音频: "lib.cat.media",
  高级自动化: "lib.cat.automation",
  切屏: "lib.cat.pages",
};

const PRESET_I18N_MAP: Record<string, { title: MessageKey; desc: MessageKey }> = {
  "widget-clock": { title: "preset.clock.title", desc: "preset.clock.desc" },
  "widget-cpu": { title: "preset.cpu.title", desc: "preset.cpu.desc" },
  "widget-pomodoro": { title: "preset.pomo.title", desc: "preset.pomo.desc" },
  "widget-now-playing": { title: "preset.np.title", desc: "preset.np.desc" },
  "widget-weather": { title: "preset.weather.title", desc: "preset.weather.desc" },
  "widget-net-battery": { title: "preset.netbat.title", desc: "preset.netbat.desc" },
  "widget-calendar": { title: "preset.cal.title", desc: "preset.cal.desc" },
  "widget-media-bar": { title: "preset.mediabar.title", desc: "preset.mediabar.desc" },
  "widget-note": { title: "preset.note.title", desc: "preset.note.desc" },
  "widget-script": { title: "preset.script.title", desc: "preset.script.desc" },
  "act-hotkey": { title: "preset.hotkey.title", desc: "preset.hotkey.desc" },
  "act-hotkey-switch": { title: "preset.hotkeySwitch.title", desc: "preset.hotkeySwitch.desc" },
  "act-paste": { title: "preset.paste.title", desc: "preset.paste.desc" },
  "act-app": { title: "preset.app.title", desc: "preset.app.desc" },
  "act-url": { title: "preset.url.title", desc: "preset.url.desc" },
  "act-path": { title: "preset.path.title", desc: "preset.path.desc" },
  "act-system": { title: "preset.system.title", desc: "preset.system.desc" },
  "act-window": { title: "preset.window.title", desc: "preset.window.desc" },
  "act-tab-prev": { title: "preset.tabPrev.title", desc: "preset.tabPrev.desc" },
  "act-tab-next": { title: "preset.tabNext.title", desc: "preset.tabNext.desc" },
  "act-media": { title: "preset.media.title", desc: "preset.media.desc" },
  "act-mic-mute": { title: "preset.mic.title", desc: "preset.mic.desc" },
  "act-sound": { title: "preset.sound.title", desc: "preset.sound.desc" },
  "act-multi": { title: "preset.multi.title", desc: "preset.multi.desc" },
  "act-http": { title: "preset.http.title", desc: "preset.http.desc" },
  "act-shell": { title: "preset.shell.title", desc: "preset.shell.desc" },
  "act-applescript": { title: "preset.applescript.title", desc: "preset.applescript.desc" },
  "act-shortcut": { title: "preset.shortcut.title", desc: "preset.shortcut.desc" },
  "act-prev-page": { title: "preset.prevPage.title", desc: "preset.prevPage.desc" },
  "act-next-page": { title: "preset.nextPage.title", desc: "preset.nextPage.desc" },
  "act-page": { title: "preset.switchPage.title", desc: "preset.switchPage.desc" },
  "act-home-page": { title: "preset.homePage.title", desc: "preset.homePage.desc" },
  "act-smart-page": { title: "preset.smartPage.title", desc: "preset.smartPage.desc" },
};

const SPAN_OPTIONS: { labelKey: MessageKey; cs: number; rs: number }[] = [
  { labelKey: "inspector.span.1x1", cs: 1, rs: 1 },
  { labelKey: "inspector.span.2x1", cs: 2, rs: 1 },
  { labelKey: "inspector.span.1x2", cs: 1, rs: 2 },
  { labelKey: "inspector.span.2x2", cs: 2, rs: 2 },
  { labelKey: "inspector.span.3x1", cs: 3, rs: 1 },
  { labelKey: "inspector.span.3x2", cs: 3, rs: 2 },
  { labelKey: "inspector.span.4x1", cs: 4, rs: 1 },
  { labelKey: "inspector.span.5x1", cs: 5, rs: 1 },
];

const ActionFields: React.FC<{
  action: Action;
  pages: DeckPage[];
  onChange: (next: Action) => void;
}> = ({ action, pages, onChange }) => {
  const { t } = useI18n();
  const [recordingHotkey, setRecordingHotkey] = useState(false);

  const handleHotkeyCapture = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!recordingHotkey) return;
    e.preventDefault();
    const keys: string[] = [];
    if (e.ctrlKey) keys.push("ctrl");
    if (e.altKey) keys.push("alt");
    if (e.shiftKey) keys.push("shift");
    if (e.metaKey) keys.push("cmd");
    const k = e.key.toLowerCase();
    if (!["control", "alt", "shift", "meta"].includes(k)) {
      const normalized =
        k === " "
          ? "space"
          : k === "escape"
            ? "esc"
            : k === "arrowup"
              ? "up"
              : k === "arrowdown"
                ? "down"
                : k === "arrowleft"
                  ? "left"
                  : k === "arrowright"
                    ? "right"
                    : k;
      keys.push(normalized);
      onChange({ ...action, type: "hotkey", keys });
      setRecordingHotkey(false);
    }
  };

  return (
    <div>
      <div className="field">
        <label>{t("action.type")}</label>
        <select
          value={
            action.type === "hotkey" && (action.keys || []).join("+") === "ctrl+shift+tab"
              ? "__tab_prev__"
              : action.type === "hotkey" && (action.keys || []).join("+") === "ctrl+tab"
                ? "__tab_next__"
                : action.type
          }
          onChange={(e) => {
            const val = e.target.value;
            if (val === "__tab_prev__") {
              onChange({ type: "hotkey", keys: ["ctrl", "shift", "tab"] });
              return;
            }
            if (val === "__tab_next__") {
              onChange({ type: "hotkey", keys: ["ctrl", "tab"] });
              return;
            }
            const nextType = val as Action["type"];
            const preset = ACTION_PRESETS.find((p) => !p.widget && p.type === nextType);
            onChange(preset ? clone(preset.defaultAction) : { type: nextType });
          }}
        >
          <option value="none">{t("action.none")}</option>
          <option value="__tab_prev__">⬅️ {t("preset.tabPrev.title")}</option>
          <option value="__tab_next__">➡️ {t("preset.tabNext.title")}</option>
          {ACTION_PRESETS.filter(
            (p, idx, arr) => !p.widget && arr.findIndex((x) => !x.widget && x.type === p.type) === idx,
          ).map((p) => {
            const lk = PRESET_I18N_MAP[p.id];
            return (
              <option key={p.id} value={p.type}>
                {p.icon} {lk ? t(lk.title) : p.title}
              </option>
            );
          })}
        </select>
      </div>

      {action.type === "hotkey" && (
        <div className="field">
          <label>{t("action.hotkeyLabel")}</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              value={recordingHotkey ? t("action.hotkeyPrompt") : (action.keys || []).join("+")}
              onKeyDown={handleHotkeyCapture}
              onChange={(e) =>
                onChange({
                  ...action,
                  keys: e.target.value
                    .split("+")
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
            />
            <button
              type="button"
              className={`btn ${recordingHotkey ? "btn-primary" : ""}`}
              onClick={() => setRecordingHotkey(!recordingHotkey)}
            >
              {recordingHotkey ? t("action.cancel") : t("action.record")}
            </button>
          </div>
        </div>
      )}

      {action.type === "hotkey_switch" && (
        <>
          <div className="field">
            <label>状态 A 快捷键（奇数次按下）</label>
            <input
              type="text"
              placeholder="cmd+shift+m"
              value={(action.keys || []).join("+")}
              onChange={(e) =>
                onChange({
                  ...action,
                  keys: e.target.value.split("+").map((s) => s.trim().toLowerCase()).filter(Boolean),
                })
              }
            />
          </div>
          <div className="field">
            <label>状态 B 快捷键（偶数次按下）</label>
            <input
              type="text"
              placeholder="cmd+shift+m"
              value={(action.keysB || []).join("+")}
              onChange={(e) =>
                onChange({
                  ...action,
                  keysB: e.target.value.split("+").map((s) => s.trim().toLowerCase()).filter(Boolean),
                })
              }
            />
          </div>
        </>
      )}

      {action.type === "open_url" && (
        <div className="field">
          <label>网址 URL</label>
          <input
            type="text"
            placeholder="https://github.com"
            value={action.url || ""}
            onChange={(e) => onChange({ ...action, url: e.target.value })}
          />
        </div>
      )}

      {action.type === "open_path" && (
        <div className="field">
          <label>本地文件或文件夹路径（支持 ~）</label>
          <input
            type="text"
            placeholder="~/Downloads"
            value={action.path || ""}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </div>
      )}

      {action.type === "system" && (
        <div className="field">
          <label>系统控制指令</label>
          <select
            value={action.command || "lock_screen"}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          >
            {SYSTEM_COMMANDS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {action.type === "window" && (
        <div className="field">
          <label>前台窗口操作</label>
          <select
            value={action.command || "left_half"}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          >
            {WINDOW_COMMANDS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {action.type === "mic_mute" && (
        <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 12 }}>
          按下后自动在静音（0%）和恢复原麦克风音量之间切换。
        </div>
      )}

      {action.type === "sound" && (
        <div className="field">
          <label>音效名称（系统内置或填本地音频路径）</label>
          <select
            value={SOUND_OPTIONS.includes(action.sound || "") ? action.sound : "Glass"}
            onChange={(e) => onChange({ ...action, sound: e.target.value })}
            style={{ marginBottom: 6 }}
          >
            {SOUND_OPTIONS.map((s) => (
              <option key={s} value={s}>
                🔊 {s}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="或输入自定义音频路径，如 ~/Music/ding.mp3"
            value={action.sound || ""}
            onChange={(e) => onChange({ ...action, sound: e.target.value })}
          />
        </div>
      )}

      {action.type === "http_request" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 8 }}>
            <div className="field">
              <label>方法</label>
              <select
                value={action.method || "POST"}
                onChange={(e) => onChange({ ...action, method: e.target.value })}
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
              </select>
            </div>
            <div className="field">
              <label>Webhook / API URL</label>
              <input
                type="text"
                placeholder="http://127.0.0.1:8123/api/..."
                value={action.url || ""}
                onChange={(e) => onChange({ ...action, url: e.target.value })}
              />
            </div>
          </div>
          {(action.method || "POST") !== "GET" && (
            <div className="field">
              <label>JSON Body（可选）</label>
              <textarea
                rows={2}
                placeholder='{"entity_id": "light.desk"}'
                value={action.body || ""}
                onChange={(e) => onChange({ ...action, body: e.target.value })}
              />
            </div>
          )}
        </>
      )}

      {action.type === "applescript" && (
        <div className="field">
          <label>AppleScript 代码</label>
          <textarea
            rows={4}
            placeholder='display notification "Hello"'
            value={action.script || ""}
            onChange={(e) => onChange({ ...action, script: e.target.value })}
          />
        </div>
      )}

      {action.type === "open_app" && (
        <div className="field">
          <label>Mac 应用名称（如 Google Chrome、Cursor、WeChat、Finder）</label>
          <input
            type="text"
            placeholder="Google Chrome"
            value={action.app || ""}
            onChange={(e) => onChange({ ...action, app: e.target.value })}
          />
        </div>
      )}

      {action.type === "voice_input" && (
        <>
          <div className="field">
            <label>识别语言（Car Thing 4 麦阵列 → Mac 离线语音转文字）</label>
            <select
              value={action.locale || "zh-CN"}
              onChange={(e) => onChange({ ...action, locale: e.target.value })}
            >
              <option value="zh-CN">中文（普通话 · zh-CN）</option>
              <option value="en-US">English (US · en-US)</option>
              <option value="zh-TW">中文（繁體 · zh-TW）</option>
              <option value="ja-JP">日本語 (ja-JP)</option>
            </select>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#cbd5e1", marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={Boolean(action.pressEnter)}
              onChange={(e) => onChange({ ...action, pressEnter: e.target.checked })}
            />
            识别并粘贴后自动按回车发送
          </label>
        </>
      )}

      {action.type === "paste_text" && (
        <>
          <div className="field">
            <label>预制输入内容（支持中英文、多行文本）</label>
            <textarea
              rows={3}
              placeholder="输入你想一键发出的文本..."
              value={action.text || ""}
              onChange={(e) => onChange({ ...action, text: e.target.value })}
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={Boolean(action.pressEnter)}
              onChange={(e) => onChange({ ...action, pressEnter: e.target.checked })}
            />
            粘贴后自动按回车发送
          </label>
        </>
      )}

      {action.type === "media" && (
        <div className="field">
          <label>媒体 / 系统指令</label>
          <select
            value={action.command || "play_pause"}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          >
            {MEDIA_COMMANDS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {action.type === "shell" && (
        <div className="field">
          <label>Shell 命令（在 Mac 上以 zsh 执行）</label>
          <textarea
            rows={3}
            placeholder="open ~/Downloads"
            value={action.command || ""}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          />
        </div>
      )}

      {action.type === "shortcut" && (
        <div className="field">
          <label>macOS「快捷指令」名称</label>
          <input
            type="text"
            placeholder="例如：工作模式"
            value={action.name || ""}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </div>
      )}

      {action.type === "switch_page" && (
        <div className="field">
          <label>{t("action.targetPage")}</label>
          <select
            value={action.pageId || ""}
            onChange={(e) => onChange({ ...action, pageId: e.target.value })}
          >
            <option value="">{t("action.selectPage")}</option>
            <option value="__home__">{t("action.homePage")}</option>
            <option value="__smart__">{t("action.smartPage")}</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.icon} {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {action.type === "multi" && (
        <div className="field">
          <label>多操作步骤（按顺序依次执行）</label>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(action.steps || []).map((step, i) => (
              <div
                key={i}
                style={{
                  background: "#0d111a",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 10,
                  padding: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#60a5fa" }}>步骤 {i + 1}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>后延迟(ms)</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step={100}
                      style={{ width: 64, padding: "3px 6px", fontSize: 11 }}
                      value={step.delayMs || 0}
                      onChange={(e) => {
                        const steps = clone(action.steps || []);
                        steps[i].delayMs = Number(e.target.value) || 0;
                        onChange({ ...action, steps });
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ padding: "2px 6px", fontSize: 11 }}
                      onClick={() => {
                        const steps = (action.steps || []).filter((_, idx) => idx !== i);
                        onChange({ ...action, steps });
                      }}
                    >
                      删
                    </button>
                  </div>
                </div>
                <ActionFields
                  action={step.action}
                  pages={pages}
                  onChange={(nextStepAction) => {
                    const steps = clone(action.steps || []);
                    steps[i].action = nextStepAction;
                    onChange({ ...action, steps });
                  }}
                />
              </div>
            ))}
            <button
              type="button"
              className="btn"
              style={{ width: "100%", fontSize: 12 }}
              onClick={() => {
                const steps = clone(action.steps || []);
                steps.push({ action: { type: "hotkey", keys: ["cmd", "c"] }, delayMs: 200 });
                onChange({ ...action, steps });
              }}
            >
              + 添加执行步骤
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const Studio: React.FC = () => {
  const { t, locale, locales, setLocale } = useI18n();
  const [initialUiPrefs] = useState<StudioUiPrefs>(() => loadStudioUiPrefs());
  const [config, setConfig] = useState<DeckConfig | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [editingSmartKey, setEditingSmartKey] = useState<string>("");
  const [smartGroupOpen, setSmartGroupOpen] = useState<boolean>(initialUiPrefs.smartGroupOpen);
  const [confirmDeletePage, setConfirmDeletePage] = useState<DeckPage | null>(null);
  const [selection, setSelection] = useState<Selection>({ kind: "tile", slot: "0" });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string>("");
  const [status, setStatus] = useState<{
    agentOnline: boolean;
    transport: string;
    frontmostApp: string;
    stats: StudioLiveFeeds["stats"];
    nowPlaying: StudioLiveFeeds["nowPlaying"];
    weather: StudioLiveFeeds["weather"];
    nextEvent: StudioLiveFeeds["nextEvent"];
  }>({
    agentOnline: false,
    transport: "offline",
    frontmostApp: "",
    stats: null,
    nowPlaying: null,
    weather: null,
    nextEvent: null,
  });
  const [now, setNow] = useState(() => new Date());
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [draggingPageId, setDraggingPageId] = useState<string | null>(null);
  const [dragOverPage, setDragOverPage] = useState<{ id: string; side: "left" | "right" } | null>(null);
  const [libSearch, setLibSearch] = useState("");
  const [libTab, setLibTab] = useState(initialUiPrefs.libTab);
  const [libHeight, setLibHeight] = useState<number>(initialUiPrefs.libHeight);
  const [inspectorWidth, setInspectorWidth] = useState<number>(initialUiPrefs.inspectorWidth);
  const [resizingPane, setResizingPane] = useState<"lib" | "inspector" | null>(null);
  const [plugins, setPlugins] = useState<PluginManifest[]>([]);
  const [scriptTestOut, setScriptTestOut] = useState<string>("");
  const [testingScript, setTestingScript] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [appVersion, setAppVersion] = useState("0.3.4");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingOTA, setUpdatingOTA] = useState(false);
  const [otaOverlay, setOtaOverlay] = useState<{ pct: number; message: string; tag: string } | null>(null);
  const [updateMsg, setUpdateMsg] = useState<{ text: string; url?: string; tag?: string; isLatest?: boolean } | null>(null);

  const runOTAUpdate = async (tag: string) => {
    setUpdatingOTA(true);
    setOtaOverlay({ pct: 3, message: "正在通知设备启动热更新...", tag });
    const pollId = window.setInterval(() => {
      fetch("/api/status")
        .then((r) => r.json())
        .then((d: { ota?: { active?: boolean; pct?: number; message?: string } }) => {
          if (d?.ota?.active && typeof d.ota.pct === "number") {
            setOtaOverlay({
              pct: d.ota.pct,
              message: d.ota.message || "正在更新...",
              tag,
            });
          }
        })
        .catch(() => {});
    }, 1500);
    try {
      const r = await fetch("/api/ota/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tag }),
      });
      const res = (await r.json()) as { ok?: boolean; message?: string; error?: string };
      window.clearInterval(pollId);
      if (res.ok) {
        setOtaOverlay({ pct: 100, message: "更新完成，设备端正在重启，即将自动刷新...", tag });
        setUpdateMsg({ text: res.message || `已更新到 ${tag}，设备端正在重启...` });
        window.setTimeout(() => window.location.reload(), 3200);
      } else {
        setOtaOverlay(null);
        setUpdateMsg({ text: `热更新失败：${res.error || "未知错误"}`, tag });
      }
    } catch (err) {
      window.clearInterval(pollId);
      setOtaOverlay(null);
      setUpdateMsg({ text: `热更新异常：${String(err)}`, tag });
    } finally {
      setUpdatingOTA(false);
    }
  };

  const checkUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateMsg({ text: t("about.checking") });
    const res = await callMacRPC({
      kind: "http",
      url: "https://api.github.com/repos/semico/thingdeck/releases/latest",
      method: "GET",
    });
    if (res.ok && res.output) {
      try {
        const data = JSON.parse(res.output) as { tag_name?: string; html_url?: string };
        const latest = (data.tag_name || "").replace(/^v/i, "");
        if (latest && latest !== appVersion) {
          setUpdateMsg({
            text: t("about.newVersion", { tag: data.tag_name || latest }),
            url: data.html_url || "https://github.com/semico/thingdeck/releases",
            tag: data.tag_name || `v${latest}`,
          });
        } else if (latest) {
          setUpdateMsg({
            text: t("about.upToDate", { v: appVersion }),
            tag: data.tag_name || `v${latest}`,
            isLatest: true,
          });
        } else {
          setUpdateMsg({ text: t("about.checkFallback", { v: appVersion }) });
        }
      } catch {
        setUpdateMsg({ text: t("about.checkFallback", { v: appVersion }) });
      }
    } else {
      setUpdateMsg({ text: t("about.checkFallback", { v: appVersion }) });
    }
    setCheckingUpdate(false);
  };

  const loadPlugins = useCallback(() => {
    fetch("/api/plugins")
      .then((r) => r.json())
      .then((list: PluginManifest[]) => {
        if (Array.isArray(list)) setPlugins(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPlugins();
  }, [loadPlugins]);

  const installPluginFile = async (file: File | null) => {
    if (!file) return;
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/plugins/install", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        flashToast(`❌ 安装失败：${data.error || "无效插件包"}`);
        return;
      }
      loadPlugins();
      flashToast(`✅ 已安装插件「${data.plugin?.name || data.plugin?.id}」`);
    } catch {
      flashToast("❌ 上传插件包失败");
    }
  };

  const uninstallPlugin = async (plugin: PluginManifest) => {
    try {
      const res = await fetch(`/api/plugins/${encodeURIComponent(plugin.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      loadPlugins();
      flashToast(`🗑️ 已卸载插件「${plugin.name}」`);
    } catch {
      flashToast("❌ 卸载插件失败");
    }
  };

  useEffect(() => {
    try {
      const prefs: StudioUiPrefs = {
        libHeight,
        inspectorWidth,
        smartGroupOpen,
        libTab,
      };
      window.localStorage.setItem(STUDIO_UI_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [libHeight, inspectorWidth, smartGroupOpen, libTab]);

  const startResizeLib = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = libHeight;
    setResizingPane("lib");
    document.body.style.userSelect = "none";
    document.body.style.cursor = "row-resize";

    const onMove = (ev: MouseEvent) => {
      const maxH = Math.max(220, window.innerHeight - 260);
      const next = Math.max(120, Math.min(maxH, startH + (startY - ev.clientY)));
      setLibHeight(Math.round(next));
    };
    const onUp = () => {
      setResizingPane(null);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startResizeInspector = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    setResizingPane("inspector");
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: MouseEvent) => {
      const maxW = Math.max(320, Math.min(560, window.innerWidth - 520));
      const next = Math.max(260, Math.min(maxW, startW + (startX - ev.clientX)));
      setInspectorWidth(Math.round(next));
    };
    const onUp = () => {
      setResizingPane(null);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const flashToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 2400);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    const loadConfig = () => {
      fetch("/api/config")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((cfg: DeckConfig) => {
          if (cancelled) return;
          if (!cfg || !Array.isArray(cfg.pages)) {
            retryTimer = window.setTimeout(loadConfig, 1800);
            return;
          }
          setConfig(cfg);
          setSelectedPageId(cfg.activePageId || cfg.pages[0]?.id || "");
          const lang = normalizeLocale(cfg.settings?.language);
          if (lang) setLocale(lang);
        })
        .catch(() => {
          if (!cancelled) {
            retryTimer = window.setTimeout(loadConfig, 1800);
          }
        });
    };
    loadConfig();

    const pollStatus = () => {
      fetch("/api/status")
        .then((r) => r.json())
        .then((s) => {
          if (typeof s.version === "string" && s.version) setAppVersion(s.version);
          setStatus({
            agentOnline: Boolean(s.agentOnline),
            transport: s.transport || "offline",
            frontmostApp: s.frontmostApp || "",
            stats: s.stats || null,
            nowPlaying: s.nowPlaying || null,
            weather: s.weather || null,
            nextEvent: s.nextEvent || null,
          });
        })
        .catch(() => {});
    };
    pollStatus();
    const id = window.setInterval(pollStatus, 2500);
    const clk = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(id);
      window.clearInterval(clk);
    };
  }, [flashToast]);

  const pluginsMap = useMemo(() => {
    const map: Record<string, PluginManifest> = {};
    for (const p of plugins) map[p.id] = p;
    return map;
  }, [plugins]);

  const activePage: DeckPage | undefined = editingSmartKey
    ? config?.smartPages?.[editingSmartKey] || SMART_PAGES[editingSmartKey]
    : config?.pages.find((p) => p.id === selectedPageId) || config?.pages[0];

  const getMutPage = (draft: DeckConfig): DeckPage | undefined => {
    if (editingSmartKey) {
      if (!draft.smartPages) draft.smartPages = {};
      if (!draft.smartPages[editingSmartKey]) {
        draft.smartPages[editingSmartKey] = clone(SMART_PAGES[editingSmartKey]);
      }
      return draft.smartPages[editingSmartKey];
    }
    return activePage ? draft.pages.find((x) => x.id === activePage.id) : undefined;
  };

  const mutateActivePage = (draft: DeckConfig, fn: (page: DeckPage) => void) => {
    if (editingSmartKey) {
      if (!draft.smartPages) draft.smartPages = {};
      if (!draft.smartPages[editingSmartKey]) {
        draft.smartPages[editingSmartKey] = clone(SMART_PAGES[editingSmartKey]);
      }
      fn(draft.smartPages[editingSmartKey]);
    } else if (activePage) {
      const p = draft.pages.find((x) => x.id === activePage.id);
      if (p) fn(p);
    }
  };

  const exportConfigJson = () => {
    if (!config) return;
    const jsonText = JSON.stringify(config, null, 2);
    const wkSave = (window as unknown as {
      webkit?: { messageHandlers?: { saveFile?: { postMessage: (msg: unknown) => void } } };
    }).webkit?.messageHandlers?.saveFile;
    if (wkSave) {
      wkSave.postMessage({ filename: "thingdeck-config.json", content: jsonText });
      flashToast("📦 请在弹出窗口选择保存位置");
      return;
    }
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "thingdeck-config.json";
    a.click();
    URL.revokeObjectURL(url);
    flashToast("📦 已导出 thingdeck-config.json 到下载目录");
  };

  const importConfigJson = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as DeckConfig;
        if (!parsed || !Array.isArray(parsed.pages) || parsed.pages.length === 0) {
          throw new Error("invalid");
        }
        setConfig(parsed);
        setEditingSmartKey("");
        setSelectedPageId(parsed.activePageId || parsed.pages[0].id);
        setDirty(true);
        flashToast("✅ 已导入配置，点右上角「同步」即可生效");
      } catch {
        flashToast("❌ 配置文件格式无效");
      }
    };
    reader.readAsText(file);
  };

  const updateConfig = (updater: (draft: DeckConfig) => void) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = clone(prev);
      updater(next);
      return next;
    });
    setDirty(true);
  };

  const syncToCarThing = async (cfgOverride?: DeckConfig) => {
    const payload = cfgOverride || config;
    if (!payload) return;
    setSaving(true);
    try {
      const res = await fetch("/api/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("save failed");
      const saved: DeckConfig = await res.json();
      setConfig(saved);
      setDirty(false);
      flashToast("✅ 已同步到 Car Thing 屏幕");
    } catch {
      flashToast("❌ 同步失败，请检查 Car Thing 连接");
    } finally {
      setSaving(false);
    }
  };

  const testTrigger = async (action: Action, label: string) => {
    try {
      const res = await fetch("/api/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, label, source: "studio-test" }),
      });
      const data = await res.json();
      flashToast(data.ok ? `▶ 已触发：${label}` : `⚠️ ${data.message}`);
    } catch {
      flashToast("❌ 触发请求失败");
    }
  };

  const applyPresetToSlot = (slot: string, preset: ActionPreset) => {
    if (!activePage) return;
    const slotNum = Number(slot);
    const wantCs = preset.defaultColSpan || 1;
    const wantRs = preset.defaultRowSpan || 1;
    const fitsDefault = canPlaceSpan(activePage, slotNum, wantCs, wantRs);

    updateConfig((d) => {
      mutateActivePage(d, (page) => {
        page.buttons[slot] = {
          id: `btn-${Date.now()}`,
          label: preset.title.split(" ")[0],
          subtitle: preset.widget === "cpu_mem" ? "CPU / RAM" : "",
          icon: preset.icon,
          color: preset.color,
          widget: preset.widget || "",
          colSpan: fitsDefault ? wantCs : 1,
          rowSpan: fitsDefault ? wantRs : 1,
          noteText: preset.noteText,
          pomodoroWorkMin: preset.pomodoroWorkMin,
          pomodoroBreakMin: preset.pomodoroBreakMin,
          scriptMode: preset.scriptMode,
          scriptCommand: preset.scriptCommand,
          scriptInterval: preset.scriptInterval,
          action: clone(preset.defaultAction),
        };
      });
    });
    setSelection({ kind: "tile", slot });
  };

  const applyPluginToSlot = (slot: string, plugin: PluginManifest) => {
    if (!activePage) return;
    const slotNum = Number(slot);
    const wantCs = plugin.defaultColSpan || 1;
    const wantRs = plugin.defaultRowSpan || 1;
    const fitsDefault = canPlaceSpan(activePage, slotNum, wantCs, wantRs);

    const defaults: Record<string, unknown> = {};
    for (const f of plugin.fields || []) {
      if (f.default !== undefined) defaults[f.key] = f.default;
    }

    updateConfig((d) => {
      mutateActivePage(d, (page) => {
        page.buttons[slot] = {
          id: `btn-${Date.now()}`,
          label: plugin.name,
          subtitle: plugin.description || "",
          icon: plugin.icon || "🧩",
          color: plugin.color || "#334155",
          widget: "plugin",
          colSpan: fitsDefault ? wantCs : 1,
          rowSpan: fitsDefault ? wantRs : 1,
          pluginId: plugin.id,
          pluginConfig: defaults,
          action: { type: "none" },
        };
      });
    });
    setSelection({ kind: "tile", slot });
  };

  const handleDropOnTile = (slot: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverSlot(null);
    if (!activePage) return;

    const presetJson = e.dataTransfer.getData("application/x-cardock-preset");
    const pluginJson = e.dataTransfer.getData("application/x-thingdeck-plugin");
    const fromSlot = e.dataTransfer.getData("application/x-cardock-slot");

    if (pluginJson) {
      applyPluginToSlot(slot, JSON.parse(pluginJson));
    } else if (presetJson) {
      applyPresetToSlot(slot, JSON.parse(presetJson));
    } else if (fromSlot && fromSlot !== slot) {
      const moving = activePage.buttons[fromSlot];
      if (!moving) return;
      const targetBtn = activePage.buttons[slot];
      const cs = moving.colSpan || 1;
      const rs = moving.rowSpan || 1;

      updateConfig((d) => {
        mutateActivePage(d, (page) => {
          const a = clone(page.buttons[fromSlot]);
          const b = targetBtn ? clone(page.buttons[slot]) : undefined;
          delete page.buttons[fromSlot];
          delete page.buttons[slot];
          if (!canPlaceSpan(page, Number(slot), cs, rs)) {
            a.colSpan = 1;
            a.rowSpan = 1;
          }
          page.buttons[slot] = a;
          if (b) {
            if (!canPlaceSpan(page, Number(fromSlot), b.colSpan || 1, b.rowSpan || 1)) {
              b.colSpan = 1;
              b.rowSpan = 1;
            }
            page.buttons[fromSlot] = b;
          }
        });
      });
      setSelection({ kind: "tile", slot });
    }
  };

  const applyTemplate = (tpl: "bento" | "clock_focus" | "classic8") => {
    if (!activePage) return;
    updateConfig((d) => {
      const p = getMutPage(d);
      if (!p) return;
      p.cols = 4;
      p.rows = 2;
      if (tpl === "bento") {
        p.buttons = {
          "0": { id: `w-${Date.now()}-1`, label: "时钟", icon: "🕒", color: "#1e293b", widget: "clock", colSpan: 2, rowSpan: 1, action: { type: "none" } },
          "2": { id: `w-${Date.now()}-2`, label: "系统监控", icon: "📊", color: "#0f172a", widget: "cpu_mem", colSpan: 2, rowSpan: 1, action: { type: "open_app", app: "Activity Monitor" } },
          "4": { id: `w-${Date.now()}-3`, label: "番茄钟", icon: "🍅", color: "#dc2626", widget: "pomodoro", colSpan: 2, rowSpan: 1, pomodoroWorkMin: 25, pomodoroBreakMin: 5, action: { type: "none" } },
          "6": { id: `w-${Date.now()}-4`, label: "媒体控制", icon: "🎵", color: "#0d9488", widget: "media_bar", colSpan: 2, rowSpan: 1, action: { type: "none" } },
        };
      } else if (tpl === "clock_focus") {
        p.buttons = {
          "0": { id: `w-${Date.now()}-1`, label: "大时钟", icon: "🕒", color: "#1e293b", widget: "clock", colSpan: 2, rowSpan: 2, action: { type: "none" } },
          "2": { id: `w-${Date.now()}-2`, label: "系统监控", icon: "📊", color: "#0f172a", widget: "cpu_mem", colSpan: 2, rowSpan: 1, action: { type: "open_app", app: "Activity Monitor" } },
          "6": { id: `w-${Date.now()}-3`, label: "番茄钟", icon: "🍅", color: "#dc2626", widget: "pomodoro", colSpan: 1, rowSpan: 1, pomodoroWorkMin: 25, pomodoroBreakMin: 5, action: { type: "none" } },
          "7": { id: `w-${Date.now()}-4`, label: "截图", subtitle: "⌘⇧4", icon: "📸", color: "#2563eb", colSpan: 1, rowSpan: 1, action: { type: "hotkey", keys: ["cmd", "shift", "4"] } },
        };
      } else {
        p.buttons = {
          "0": { id: `w-${Date.now()}-1`, label: "截图", subtitle: "⌘⇧4", icon: "📸", color: "#2563eb", colSpan: 1, rowSpan: 1, action: { type: "hotkey", keys: ["cmd", "shift", "4"] } },
          "1": { id: `w-${Date.now()}-2`, label: "GitHub", icon: "🐙", color: "#334155", colSpan: 1, rowSpan: 1, action: { type: "open_url", url: "https://github.com" } },
          "2": { id: `w-${Date.now()}-3`, label: "Chrome", icon: "🌐", color: "#0284c7", colSpan: 1, rowSpan: 1, action: { type: "open_app", app: "Google Chrome" } },
          "3": { id: `w-${Date.now()}-4`, label: "Terminal", icon: "💻", color: "#1e293b", colSpan: 1, rowSpan: 1, action: { type: "open_app", app: "Terminal" } },
          "4": { id: `w-${Date.now()}-5`, label: "预设文本", icon: "✍️", color: "#7c3aed", colSpan: 1, rowSpan: 1, action: { type: "paste_text", text: "收到，我马上处理！" } },
          "5": { id: `w-${Date.now()}-6`, label: "播放/暂停", icon: "⏯️", color: "#16a34a", colSpan: 1, rowSpan: 1, action: { type: "media", command: "play_pause" } },
          "6": { id: `w-${Date.now()}-7`, label: "下一首", icon: "⏭️", color: "#0d9488", colSpan: 1, rowSpan: 1, action: { type: "media", command: "next" } },
          "7": { id: `w-${Date.now()}-8`, label: "锁屏", icon: "🔒", color: "#dc2626", colSpan: 1, rowSpan: 1, action: { type: "hotkey", keys: ["ctrl", "cmd", "q"] } },
        };
      }
    });
    setSelection({ kind: "tile", slot: "0" });
    flashToast("已套用布局模板，记得点右上角同步");
  };

  const handleImageUpload = (slot: string, file: File | null) => {
    if (!file || !activePage) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const size = 128;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, size, size);
        const dataUrl = canvas.toDataURL("image/png");
        updateConfig((d) => {
          const page = getMutPage(d);
          if (page && page.buttons[slot]) {
            page.buttons[slot].iconImage = dataUrl;
          }
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  if (!config || !activePage) {
    return (
      <div className="studio-root" style={{ alignItems: "center", justifyContent: "center" }}>
        <div>{t("header.loading")}</div>
      </div>
    );
  }

  const gpb = config.globalPhysicalButtons || {};
  const selectedButton: DeckButton | undefined =
    selection?.kind === "tile" ? activePage.buttons[selection.slot] : undefined;
  const selectedPhys: PhysicalButton | undefined =
    selection?.kind === "phys" ? gpb[selection.key] : undefined;

  return (
    <div className="studio-root">
      <header className="studio-header">
        <div
          className="studio-brand"
          style={{ cursor: "pointer" }}
          title={t("about.title")}
          onClick={() => {
            setUpdateMsg(null);
            setAboutOpen(true);
          }}
        >
          <img
            src="/logo.png"
            alt="Thing Deck"
            style={{ width: 26, height: 26, borderRadius: 6, objectFit: "cover", border: "1px solid rgba(255,255,255,0.14)" }}
          />
          <span>Thing Deck Studio</span>
          <span style={{ fontSize: 11, color: "#64748b", fontWeight: 600 }}>v{appVersion}</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <select
            aria-label={t("global.language")}
            value={locale}
            onChange={(e) => {
              const next = e.target.value as Locale;
              setLocale(next);
              updateConfig((d) => {
                d.settings.language = next;
              });
            }}
            style={{
              background: "#171d2b",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: 8,
              padding: "5px 8px",
              color: "#e2e8f0",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              outline: "none",
            }}
          >
            {locales.map((l) => (
              <option key={l.code} value={l.code}>
                🌐 {l.nativeLabel}
              </option>
            ))}
          </select>

          <button className="btn" style={{ padding: "6px 10px", fontSize: 12 }} onClick={exportConfigJson}>
            {t("header.export")}
          </button>
          <label className="btn" style={{ padding: "6px 10px", fontSize: 12 }}>
            {t("header.import")}
            <input
              type="file"
              accept="application/json"
              style={{ display: "none" }}
              onChange={(e) => importConfigJson(e.target.files?.[0] || null)}
            />
          </label>
          <a href="/calibrate" className="btn" style={{ textDecoration: "none", padding: "6px 10px", fontSize: 12 }}>
            {t("header.calibrate")}
          </a>
          <button
            type="button"
            className="btn"
            style={{ padding: "6px 10px", fontSize: 12 }}
            onClick={() => {
              setUpdateMsg(null);
              setAboutOpen(true);
            }}
          >
            ℹ️ {t("about.btn")}
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#94a3b8" }}>
            <span
              className={`status-dot ${!status.agentOnline ? "offline" : status.transport === "bluetooth" ? "bt" : "online"}`}
            />
            <span>
              {status.agentOnline
                ? `${t("header.agentOnline")} (${status.transport === "bluetooth" ? t("device.bt") : t("device.usb")}${status.frontmostApp ? ` · ${status.frontmostApp}` : ""})`
                : t("header.agentOffline")}
            </span>
          </div>

          <button className="btn btn-primary" disabled={saving} onClick={() => syncToCarThing()}>
            {saving ? t("header.syncing") : dirty ? `💾 ${t("header.syncDirty")}` : t("header.synced")}
          </button>
        </div>
      </header>

      {/* Global Settings Ribbon (above Chrome-style Tab Strip) */}
      <div className="studio-global-bar">
        <div className="studio-global-item">
          <span style={{ color: "#94a3b8" }}>{t("global.theme")}</span>
          <select
            value={config.settings.theme || "midnight"}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.theme = e.target.value as ThemeId;
              })
            }
          >
            {THEMES.map((th) => (
              <option key={th.id} value={th.id}>
                {t(`theme.${th.id}` as MessageKey)}
              </option>
            ))}
          </select>
        </div>

        <div className="studio-global-item">
          <span style={{ color: "#94a3b8" }}>{t("global.radius")}</span>
          <select
            value={config.settings.tileRadius || "rounded"}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.tileRadius = e.target.value as TileRadius;
              })
            }
          >
            <option value="rounded">{t("global.radius.rounded")}</option>
            <option value="soft">{t("global.radius.soft")}</option>
            <option value="sharp">{t("global.radius.sharp")}</option>
          </select>
        </div>

        <div className="studio-global-item">
          <span style={{ color: "#94a3b8" }}>{t("global.weatherCity")}</span>
          <input
            type="text"
            placeholder={t("global.weatherPlaceholder")}
            style={{ width: 115 }}
            value={config.settings.weatherCity || ""}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.weatherCity = e.target.value;
              })
            }
          />
        </div>

        <div className="studio-global-item">
          <span style={{ color: "#94a3b8" }}>{t("global.brightness")} {config.settings.brightness}%</span>
          <input
            type="range"
            min={10}
            max={100}
            style={{ width: 84 }}
            value={config.settings.brightness}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.brightness = Number(e.target.value);
              })
            }
          />
        </div>

        <label className="studio-global-item" style={{ cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={config.settings.autoSwitchByApp}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.autoSwitchByApp = e.target.checked;
              })
            }
          />
          <span>{t("global.autoSwitch")}</span>
        </label>

        <label className="studio-global-item" style={{ cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={config.settings.smartPageEnabled !== false}
            onChange={(e) =>
              updateConfig((d) => {
                d.settings.smartPageEnabled = e.target.checked;
              })
            }
          />
          <span>{t("global.smartPage")}</span>
        </label>

        <div style={{ position: "relative" }}>
          <button
            type="button"
            className="btn"
            style={{ padding: "4px 10px", fontSize: 12 }}
            onClick={() => setDisplayMenuOpen((v) => !v)}
          >
            {t("global.displayBtn")} {displayMenuOpen ? "▴" : "▾"}
          </button>
          {displayMenuOpen && (
            <div
              style={{
                position: "absolute",
                top: "calc(100% + 6px)",
                right: 0,
                zIndex: 60,
                background: "#131823",
                border: "1px solid rgba(255,255,255,0.14)",
                borderRadius: 12,
                padding: "10px 14px",
                minWidth: 215,
                boxShadow: "0 16px 40px rgba(0,0,0,0.65)",
                display: "flex",
                flexDirection: "column",
                gap: 9,
                fontSize: 12,
                color: "#e2e8f0",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.settings.showPageTitle !== false}
                  onChange={(e) =>
                    updateConfig((d) => {
                      d.settings.showPageTitle = e.target.checked;
                    })
                  }
                />
                <span>{t("global.showPageTitle")}</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.settings.showTopLabels !== false}
                  onChange={(e) =>
                    updateConfig((d) => {
                      d.settings.showTopLabels = e.target.checked;
                    })
                  }
                />
                <span>{t("global.showTopLabels")}</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.settings.showRightLabels !== false}
                  onChange={(e) =>
                    updateConfig((d) => {
                      d.settings.showRightLabels = e.target.checked;
                    })
                  }
                />
                <span>{t("global.showRightLabels")}</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.settings.showBottomStats !== false}
                  onChange={(e) =>
                    updateConfig((d) => {
                      d.settings.showBottomStats = e.target.checked;
                    })
                  }
                />
                <span>{t("global.showBottomStats")}</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config.settings.showHud !== false}
                  onChange={(e) =>
                    updateConfig((d) => {
                      d.settings.showHud = e.target.checked;
                    })
                  }
                />
                <span>{t("global.showHud")}</span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Chrome-style Top Tab Strip (Smart -1 Group + User Pages) */}
      <div
        className="chrome-tabstrip"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        <button
          type="button"
          className="chrome-group-pill"
          title={t("tabs.smartGroupTip")}
          onClick={() => setSmartGroupOpen((v) => !v)}
        >
          <span>{t("tabs.smartGroup")}</span>
          <span style={{ fontSize: 10, opacity: 0.8 }}>{smartGroupOpen ? "▾" : "▸"}</span>
        </button>

        {smartGroupOpen &&
          Object.entries(SMART_PAGES).map(([catKey, defPage]) => {
            const sp = config.smartPages?.[catKey] || defPage;
            const isSel = editingSmartKey === catKey;
            return (
              <div
                key={catKey}
                className={`chrome-tab smart-tab ${isSel ? "active" : ""}`}
                onClick={() => setEditingSmartKey(catKey)}
              >
                <span>{sp.icon}</span>
                <span>{sp.name}</span>
              </div>
            );
          })}

        {config.pages.map((p) => {
          const isActive = !editingSmartKey && p.id === activePage.id;
          const isDragging = draggingPageId === p.id;
          const isOverLeft = dragOverPage?.id === p.id && dragOverPage.side === "left" && draggingPageId !== p.id;
          const isOverRight = dragOverPage?.id === p.id && dragOverPage.side === "right" && draggingPageId !== p.id;
          return (
            <div
              key={p.id}
              draggable
              onDragStart={(e) => {
                setDraggingPageId(p.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("application/x-thingdeck-page", p.id);
              }}
              onDragOver={(e) => {
                if (!draggingPageId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (draggingPageId === p.id) {
                  setDragOverPage(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const side: "left" | "right" = e.clientX < rect.left + rect.width / 2 ? "left" : "right";
                setDragOverPage((prev) => (prev?.id === p.id && prev.side === side ? prev : { id: p.id, side }));
              }}
              onDragLeave={() => {
                setDragOverPage((prev) => (prev?.id === p.id ? null : prev));
              }}
              onDrop={(e) => {
                const fromId = e.dataTransfer.getData("application/x-thingdeck-page") || draggingPageId;
                if (!fromId || fromId === p.id) {
                  setDraggingPageId(null);
                  setDragOverPage(null);
                  return;
                }
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const side: "left" | "right" = e.clientX < rect.left + rect.width / 2 ? "left" : "right";
                updateConfig((d) => {
                  const fromIdx = d.pages.findIndex((x) => x.id === fromId);
                  const toIdx = d.pages.findIndex((x) => x.id === p.id);
                  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
                  const [moved] = d.pages.splice(fromIdx, 1);
                  let insertIdx = d.pages.findIndex((x) => x.id === p.id);
                  if (side === "right") insertIdx += 1;
                  d.pages.splice(insertIdx, 0, moved);
                });
                setDraggingPageId(null);
                setDragOverPage(null);
              }}
              onDragEnd={() => {
                setDraggingPageId(null);
                setDragOverPage(null);
              }}
              className={`chrome-tab ${isActive ? "active" : ""} ${isDragging ? "dragging" : ""} ${isOverLeft ? "drag-over-left" : ""} ${isOverRight ? "drag-over-right" : ""}`}
              title="点击切换，拖动可调整顺序"
              onClick={() => {
                setEditingSmartKey("");
                setSelectedPageId(p.id);
                updateConfig((d) => {
                  d.activePageId = p.id;
                });
              }}
            >
              <span>{p.icon || "📄"}</span>
              <span>{p.name}</span>
              {p.appRule && (
                <span style={{ fontSize: 10, color: "#60a5fa", opacity: 0.9 }}>({p.appRule})</span>
              )}
              {config.pages.length > 1 && (
                <button
                  type="button"
                  className="chrome-tab-close"
                  title="删除页面"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeletePage(p);
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          className="chrome-tab-add"
          title="新建场景页面"
          onClick={() => {
            const id = `page-${Date.now()}`;
            setEditingSmartKey("");
            updateConfig((d) => {
              d.pages.push({
                id,
                name: `自定义屏 ${d.pages.length + 1}`,
                icon: "✨",
                cols: 4,
                rows: 2,
                buttons: {},
                dial: clone(activePage.dial),
              });
              d.activePageId = id;
            });
            setSelectedPageId(id);
          }}
        >
          +
        </button>
      </div>

      <div className="studio-body" style={{ gridTemplateColumns: `1fr 6px ${inspectorWidth}px` }}>
        {/* Center: Split Stage (Docked top page bar + Fixed center canvas + Tabbed bottom library) */}
        <main className="studio-stage">
          {/* Top docked full-width page settings bar */}
          <div
            style={{
              width: "100%",
              flexShrink: 0,
              background: "var(--surface)",
              borderBottom: "1px solid var(--border)",
              padding: "10px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "68px 1fr 1.3fr 1fr", gap: 10, alignItems: "end" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>{t("page.icon")}</label>
                <input
                  type="text"
                  placeholder="✨"
                  style={{ textAlign: "center", fontSize: 16, padding: "6px 4px" }}
                  value={activePage.icon || ""}
                  onChange={(e) =>
                    updateConfig((d) => {
                      const p = getMutPage(d);
                      if (p) p.icon = e.target.value;
                    })
                  }
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>{editingSmartKey ? t("page.smartName") : t("page.name")}</label>
                <input
                  type="text"
                  value={activePage.name}
                  onChange={(e) =>
                    updateConfig((d) => {
                      const p = getMutPage(d);
                      if (p) p.name = e.target.value;
                    })
                  }
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>{t("page.appRule")}</label>
                <input
                  type="text"
                  disabled={Boolean(editingSmartKey)}
                  placeholder={editingSmartKey ? t("page.appRuleSmart") : t("page.appRulePlaceholder")}
                  value={activePage.appRule || ""}
                  onChange={(e) =>
                    updateConfig((d) => {
                      const p = getMutPage(d);
                      if (p) p.appRule = e.target.value;
                    })
                  }
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>{t("page.gridDensity")}</label>
                <select
                  value={`${activePage.cols}x${activePage.rows}`}
                  onChange={(e) => {
                    const [c, r] = e.target.value.split("x").map(Number);
                    updateConfig((d) => {
                      const p = getMutPage(d);
                      if (p) {
                        p.cols = c;
                        p.rows = r;
                      }
                    });
                  }}
                >
                  <option value="3x2">{t("page.grid.3x2")}</option>
                  <option value="4x2">{t("page.grid.4x2")}</option>
                  <option value="5x2">{t("page.grid.5x2")}</option>
                  <option value="4x3">{t("page.grid.4x3")}</option>
                  <option value="5x3">{t("page.grid.5x3")}</option>
                </select>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 6, borderTop: "1px solid var(--border)", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 11, color: "#94a3b8" }}>{t("page.batchDisplay")}</span>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "3px 9px", fontSize: 11 }}
                  onClick={() => {
                    updateConfig((d) => {
                      mutateActivePage(d, (p) => {
                        Object.values(p.buttons || {}).forEach((b) => {
                          if (!b.widget) {
                            b.showLabel = true;
                            b.showSubtitle = true;
                          }
                        });
                      });
                    });
                    flashToast(t("toast.batchUpdated"));
                  }}
                >
                  {t("page.batchFull")}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "3px 9px", fontSize: 11 }}
                  onClick={() => {
                    updateConfig((d) => {
                      mutateActivePage(d, (p) => {
                        Object.values(p.buttons || {}).forEach((b) => {
                          if (!b.widget) {
                            b.showLabel = true;
                            b.showSubtitle = false;
                          }
                        });
                      });
                    });
                    flashToast(t("toast.batchUpdated"));
                  }}
                >
                  {t("page.batchTitleOnly")}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "3px 9px", fontSize: 11 }}
                  onClick={() => {
                    updateConfig((d) => {
                      mutateActivePage(d, (p) => {
                        Object.values(p.buttons || {}).forEach((b) => {
                          if (!b.widget) {
                            b.showLabel = false;
                            b.showSubtitle = false;
                          }
                        });
                      });
                    });
                    flashToast(t("toast.batchUpdated"));
                  }}
                >
                  {t("page.batchIconOnly")}
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 11, color: "#94a3b8" }}>{t("page.templates")}</span>
                <button className="btn" style={{ padding: "3px 9px", fontSize: 11 }} onClick={() => applyTemplate("bento")}>
                  {t("page.tpl.bento")}
                </button>
                <button className="btn" style={{ padding: "3px 9px", fontSize: 11 }} onClick={() => applyTemplate("clock_focus")}>
                  {t("page.tpl.clockFocus")}
                </button>
                <button className="btn" style={{ padding: "3px 9px", fontSize: 11 }} onClick={() => applyTemplate("classic8")}>
                  {t("page.tpl.classic8")}
                </button>
              </div>
            </div>
          </div>

          <div className="studio-stage-top">

          <div className="ct-hardware-stage">
            <div className="ct-frame-col">
              {/* Top 5 hardware button callouts with dashed lines aligned to physical buttons */}
              <div className="ct-top-callouts">
                {[
                  { k: "1", left: "16.03%", fallback: "键 1" },
                  { k: "2", left: "33.46%", fallback: "键 2" },
                  { k: "3", left: "50.79%", fallback: "键 3" },
                  { k: "4", left: "68.19%", fallback: "键 4" },
                  { k: "m", left: "86.0%", fallback: "小键" },
                ].map(({ k, left, fallback }) => {
                  const isOverridden = Boolean(activePage.physicalButtonOverrides?.[k]);
                  const pb = activePage.physicalButtonOverrides?.[k] || gpb[k];
                  const isSel = selection?.kind === "phys" && selection.key === k;
                  return (
                    <div
                      key={k}
                      className={`ct-callout-top ${isSel ? "selected" : ""} ${isOverridden ? "overridden" : ""}`}
                      style={{ left }}
                      onClick={() => setSelection({ kind: "phys", key: k })}
                    >
                      <div className="ct-callout-pill">
                        <span className="ct-callout-key">{k}</span>
                        <span className="ct-callout-label">{pb?.label || fallback}</span>
                        {isOverridden && <span className="ct-override-dot" title="本页单独覆盖">●</span>}
                      </div>
                      <div className="ct-dash-v" />
                    </div>
                  );
                })}
              </div>

              {/* Photorealistic Car Thing Frame + True 1:1 800x480 Live Screen Inside */}
              <div className="ct-frame-box">
                <div className="ct-screen-cutout">
                  <StudioDeviceScreen
                    config={config}
                    activePage={activePage}
                    inSmartPage={Boolean(editingSmartKey)}
                    selectedSlot={selection?.kind === "tile" ? selection.slot : null}
                    dragOverSlot={dragOverSlot}
                    now={now}
                    feeds={status}
                    pluginsMap={pluginsMap}
                    onSelectSlot={(slot) => setSelection({ kind: "tile", slot })}
                    onDragOverSlot={setDragOverSlot}
                    onDropOnSlot={handleDropOnTile}
                    onSelectPage={(pageId) => {
                      setEditingSmartKey("");
                      setSelectedPageId(pageId);
                    }}
                    onSelectSmart={() => {
                      setSmartGroupOpen(true);
                      if (!editingSmartKey) setEditingSmartKey("browser");
                    }}
                  />
                </div>

                {/* Car Thing Real Hardware Frame Overlay */}
                <img src="/car-thing-frame.webp" alt="Car Thing" className="ct-frame-img" draggable={false} />

                {/* Invisible Hit Targets (no circle outline) + Center-anchored Dashed Callouts */}
                {(() => {
                  const dialOverridden = Boolean(activePage.dialOverride);
                  const effDial = activePage.dialOverride || config.globalDial || activePage.dial || DEFAULT_DIAL;
                  const backOverridden = Boolean(activePage.physicalButtonOverrides?.back);
                  const effBack = activePage.physicalButtonOverrides?.back || gpb.back;
                  return (
                    <>
                      <button
                        type="button"
                        aria-label="大旋钮"
                        className="ct-hit-dial"
                        onClick={() => setSelection({ kind: "dial" })}
                      />
                      <button
                        type="button"
                        aria-label="返回小实体键"
                        className="ct-hit-back"
                        onClick={() => setSelection({ kind: "phys", key: "back" })}
                      />

                      <div
                        className={`ct-callout-center-right ${selection?.kind === "dial" ? "selected" : ""} ${dialOverridden ? "overridden" : ""}`}
                        style={{ left: "86.1%", top: "36.83%" }}
                        onClick={() => setSelection({ kind: "dial" })}
                      >
                        <span className="ct-center-dot" />
                        <div className="ct-dash-h" />
                        <div className="ct-callout-pill">
                          <span className="ct-callout-key">🎛️</span>
                          <span className="ct-callout-label">{effDial?.label || "大旋钮"}</span>
                          {dialOverridden && <span className="ct-override-dot" title="本页单独覆盖">●</span>}
                        </div>
                      </div>

                      <div
                        className={`ct-callout-center-right ${selection?.kind === "phys" && selection.key === "back" ? "selected" : ""} ${backOverridden ? "overridden" : ""}`}
                        style={{ left: "86.12%", top: "80.67%" }}
                        onClick={() => setSelection({ kind: "phys", key: "back" })}
                      >
                        <span className="ct-center-dot" />
                        <div className="ct-dash-h" />
                        <div className="ct-callout-pill">
                          <span className="ct-callout-key">esc</span>
                          <span className="ct-callout-label">{effBack?.label || "小实体键"}</span>
                          {backOverridden && <span className="ct-override-dot" title="本页单独覆盖">●</span>}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          {toast && (
            <div
              style={{
                background: "rgba(30, 41, 59, 0.95)",
                border: "1px solid rgba(96, 165, 250, 0.4)",
                padding: "8px 16px",
                borderRadius: 10,
                fontSize: 13,
              }}
            >
              {toast}
            </div>
          )}

          </div>

          {/* Draggable Horizontal Splitter */}
          <div
            className={`studio-splitter-h ${resizingPane === "lib" ? "active" : ""}`}
            title="上下拖动调整 Widget 区高度（双击恢复默认）"
            onMouseDown={startResizeLib}
            onDoubleClick={() => setLibHeight(DEFAULT_STUDIO_UI_PREFS.libHeight)}
          >
            <span className="studio-splitter-grip-h" />
          </div>

          {/* Bottom Split Pane: Tabbed Widget & Action Library */}
          <div className="studio-stage-bottom" style={{ height: libHeight }}>
            <div className="lib-tab-bar">
              <div className="lib-tabs">
                {["全部", ...Array.from(new Set(ACTION_PRESETS.map((p) => p.category))), "🧩 插件"].map((cat) => {
                  const label =
                    cat === "全部"
                      ? t("lib.all")
                      : cat === "🧩 插件"
                        ? t("lib.plugins")
                        : CAT_I18N_MAP[cat]
                          ? t(CAT_I18N_MAP[cat])
                          : cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`lib-tab ${libTab === cat ? "active" : ""}`}
                      onClick={() => setLibTab(cat)}
                    >
                      {label}
                      {cat === "🧩 插件" && plugins.length > 0 ? ` (${plugins.length})` : ""}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                {libTab === "🧩 插件" && (
                  <label className="btn btn-primary" style={{ padding: "4px 10px", fontSize: 12 }}>
                    {t("lib.installPlugin")}
                    <input
                      type="file"
                      accept=".zip,application/zip"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        installPluginFile(e.target.files?.[0] || null);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                <input
                  type="text"
                  placeholder={t("lib.searchPlaceholder")}
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  style={{
                    width: 170,
                    background: "#0d111a",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 7,
                    padding: "5px 9px",
                    color: "#f1f5f9",
                    fontSize: 12,
                    outline: "none",
                    flexShrink: 0,
                  }}
                />
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px" }}>
              {libTab === "🧩 插件" && !libSearch.trim() ? (
                plugins.length === 0 ? (
                  <div style={{ color: "#94a3b8", fontSize: 12, textAlign: "center", padding: "24px 0" }}>
                    {t("lib.noPlugins")}
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                    {plugins.map((plugin) => (
                      <div
                        key={plugin.id}
                        className="preset-card"
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData("application/x-thingdeck-plugin", JSON.stringify(plugin))
                        }
                        onClick={() => {
                          if (selection?.kind === "tile") {
                            applyPluginToSlot(selection.slot, plugin);
                          }
                        }}
                      >
                        <span style={{ fontSize: 20 }}>{plugin.icon || "🧩"}</span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {plugin.name}
                            {plugin.version && (
                              <span style={{ fontSize: 10, color: "#64748b", marginLeft: 5 }}>v{plugin.version}</span>
                            )}
                          </div>
                          <div style={{ fontSize: 10, color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {plugin.description || plugin.id}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="chrome-tab-close"
                          title={t("lib.uninstallPlugin")}
                          onClick={(e) => {
                            e.stopPropagation();
                            uninstallPlugin(plugin);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                  {ACTION_PRESETS.filter((preset) => {
                    const q = libSearch.trim().toLowerCase();
                    if (q) {
                      const lk = PRESET_I18N_MAP[preset.id];
                      const pTitle = lk ? t(lk.title) : preset.title;
                      const pDesc = lk ? t(lk.desc) : preset.desc;
                      return (
                        pTitle.toLowerCase().includes(q) ||
                        pDesc.toLowerCase().includes(q) ||
                        preset.title.toLowerCase().includes(q) ||
                        preset.category.includes(q)
                      );
                    }
                    return libTab === "全部" || preset.category === libTab;
                  }).map((preset) => {
                    const lk = PRESET_I18N_MAP[preset.id];
                    const pTitle = lk ? t(lk.title) : preset.title;
                    const pDesc = lk ? t(lk.desc) : preset.desc;
                    return (
                      <div
                        key={preset.id}
                        className="preset-card"
                        draggable
                        onDragStart={(e) =>
                          e.dataTransfer.setData("application/x-cardock-preset", JSON.stringify(preset))
                        }
                        onClick={() => {
                          if (selection?.kind === "tile") {
                            applyPresetToSlot(selection.slot, preset);
                          }
                        }}
                      >
                        <span style={{ fontSize: 20 }}>{preset.icon}</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {pTitle}
                          </div>
                          <div style={{ fontSize: 10, color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {pDesc}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </main>

        {/* Draggable Vertical Splitter */}
        <div
          className={`studio-splitter-v ${resizingPane === "inspector" ? "active" : ""}`}
          title="左右拖动调整属性栏宽度（双击恢复默认）"
          onMouseDown={startResizeInspector}
          onDoubleClick={() => setInspectorWidth(DEFAULT_STUDIO_UI_PREFS.inspectorWidth)}
        >
          <span className="studio-splitter-grip-v" />
        </div>

        {/* Right: Always-visible Property Inspector */}
        <aside className="studio-sidebar-right">
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--border)", fontSize: 13, fontWeight: 700, background: "var(--surface-2)" }}>
            {t("inspector.title")}
          </div>
          <div style={{ padding: 14, flex: 1, overflowY: "auto" }}>
            {selection?.kind === "tile" ? (
              selectedButton ? (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <div className="section-title" style={{ margin: 0 }}>
                      {t("inspector.tile", { n: Number(selection.slot) + 1 })}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      {selectedButton.action.type !== "none" && (
                        <button
                          className="btn"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() => testTrigger(selectedButton.action, selectedButton.label)}
                        >
                          {t("inspector.test")}
                        </button>
                      )}
                      <button
                        className="btn btn-danger"
                        style={{ padding: "4px 10px", fontSize: 12 }}
                        onClick={() =>
                          updateConfig((d) => {
                            const p = getMutPage(d);
                            if (p) delete p.buttons[selection.slot];
                          })
                        }
                      >
                        {t("inspector.delete")}
                      </button>
                    </div>
                  </div>

                  {/* Free Widget Sizing */}
                  <div className="field">
                    <label>{t("inspector.size")}</label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                      {SPAN_OPTIONS.filter((o) => o.cs <= activePage.cols && o.rs <= activePage.rows).map((opt) => {
                        const curCs = selectedButton.colSpan || 1;
                        const curRs = selectedButton.rowSpan || 1;
                        const active = curCs === opt.cs && curRs === opt.rs;
                        const allowed = active || canPlaceSpan(activePage, Number(selection.slot), opt.cs, opt.rs);
                        return (
                          <button
                            key={opt.labelKey}
                            type="button"
                            disabled={!allowed}
                            className={`btn ${active ? "btn-primary" : ""}`}
                            style={{
                              padding: "6px 4px",
                              fontSize: 11,
                              opacity: allowed ? 1 : 0.35,
                              cursor: allowed ? "pointer" : "not-allowed",
                            }}
                            onClick={() =>
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) {
                                  p.buttons[selection.slot].colSpan = opt.cs;
                                  p.buttons[selection.slot].rowSpan = opt.rs;
                                }
                              })
                            }
                          >
                            {t(opt.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field">
                    <label>{t("inspector.widgetType")}</label>
                    <select
                      value={selectedButton.widget || ""}
                      onChange={(e) =>
                        updateConfig((d) => {
                          const p = getMutPage(d);
                          if (p?.buttons[selection.slot]) {
                            p.buttons[selection.slot].widget = e.target.value as DeckButton["widget"];
                          }
                        })
                      }
                    >
                      <option value="">{t("inspector.widget.none")}</option>
                      <option value="clock">{t("inspector.widget.clock")}</option>
                      <option value="cpu_mem">{t("inspector.widget.cpu_mem")}</option>
                      <option value="now_playing">{t("inspector.widget.now_playing")}</option>
                      <option value="weather">{t("inspector.widget.weather")}</option>
                      <option value="net_battery">{t("inspector.widget.net_battery")}</option>
                      <option value="calendar">{t("inspector.widget.calendar")}</option>
                      <option value="pomodoro">{t("inspector.widget.pomodoro")}</option>
                      <option value="media_bar">{t("inspector.widget.media_bar")}</option>
                      <option value="note">{t("inspector.widget.note")}</option>
                      <option value="script">{t("inspector.widget.script")}</option>
                      <option value="plugin">{t("inspector.widget.plugin")}</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>{t("inspector.label")}</label>
                    <input
                      type="text"
                      value={selectedButton.label}
                      onChange={(e) =>
                        updateConfig((d) => {
                          const p = getMutPage(d);
                          if (p?.buttons[selection.slot]) p.buttons[selection.slot].label = e.target.value;
                        })
                      }
                    />
                  </div>

                  {!selectedButton.widget && (() => {
                    const showLbl = selectedButton.showLabel !== false;
                    const showSub = selectedButton.showSubtitle !== false;
                    const iconOnly = !showLbl && !showSub;
                    return (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "#cbd5e1", cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={showLbl}
                            onChange={(e) =>
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) p.buttons[selection.slot].showLabel = e.target.checked;
                              })
                            }
                          />
                          <span>{t("inspector.showLabel")}</span>
                        </label>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "#cbd5e1", cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={showSub}
                            onChange={(e) =>
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) p.buttons[selection.slot].showSubtitle = e.target.checked;
                              })
                            }
                          />
                          <span>{t("inspector.showSubtitle")}</span>
                        </label>
                        <button
                          type="button"
                          className={`btn ${iconOnly ? "btn-primary" : ""}`}
                          style={{ padding: "3px 9px", fontSize: 11 }}
                          onClick={() =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) {
                                const nextShow = iconOnly;
                                p.buttons[selection.slot].showLabel = nextShow;
                                p.buttons[selection.slot].showSubtitle = nextShow;
                              }
                            })
                          }
                        >
                          {t("inspector.iconOnly")}
                        </button>
                      </div>
                    );
                  })()}

                  {selectedButton.widget === "note" && (
                    <div className="field">
                      <label>便签内容</label>
                      <textarea
                        rows={3}
                        value={selectedButton.noteText || ""}
                        onChange={(e) =>
                          updateConfig((d) => {
                            const p = getMutPage(d);
                            if (p?.buttons[selection.slot]) p.buttons[selection.slot].noteText = e.target.value;
                          })
                        }
                      />
                    </div>
                  )}

                  {selectedButton.widget === "script" && (
                    <div style={{ background: "#0d111a", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
                      <div className="field">
                        <label>数据源模式</label>
                        <select
                          value={selectedButton.scriptMode || "shell"}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) {
                                p.buttons[selection.slot].scriptMode = e.target.value as "shell" | "http";
                              }
                            })
                          }
                        >
                          <option value="shell">Mac Shell 命令 (zsh)</option>
                          <option value="http">HTTP API (经 Mac 代理拉取)</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>
                          {selectedButton.scriptMode === "http"
                            ? "API URL（返回纯文本或 JSON）"
                            : "Shell 命令（输出纯文本或 JSON）"}
                        </label>
                        <textarea
                          rows={3}
                          placeholder={
                            selectedButton.scriptMode === "http"
                              ? "https://api.example.com/status"
                              : 'echo \'{"value":"24.5°C","sub":"客厅温度","progress":65}\''
                          }
                          value={selectedButton.scriptCommand || ""}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) p.buttons[selection.slot].scriptCommand = e.target.value;
                            })
                          }
                        />
                        <div style={{ fontSize: 10, color: "#64748b", marginTop: 2 }}>
                          支持 JSON: <code>{"{title, value, sub, icon, color, progress}"}</code> 或纯文本（第1行主值、第2行副文）
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
                        <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                          <label>刷新间隔（秒）</label>
                          <input
                            type="number"
                            min={3}
                            max={3600}
                            value={selectedButton.scriptInterval || 15}
                            onChange={(e) =>
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) {
                                  p.buttons[selection.slot].scriptInterval = Math.max(3, Number(e.target.value) || 15);
                                }
                              })
                            }
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={testingScript}
                          style={{ padding: "7px 12px", fontSize: 12 }}
                          onClick={async () => {
                            setTestingScript(true);
                            setScriptTestOut("执行中...");
                            const mode = selectedButton.scriptMode === "http" ? "http" : "shell";
                            const cmd = (selectedButton.scriptCommand || "").trim();
                            const res = await callMacRPC(
                              mode === "http" ? { kind: "http", url: cmd, method: "GET" } : { kind: "shell", command: cmd },
                            );
                            setScriptTestOut(res.ok ? res.output || "(空输出)" : `错误: ${res.error || "执行失败"}`);
                            setTestingScript(false);
                          }}
                        >
                          {testingScript ? "运行中..." : "▶ 测试输出"}
                        </button>
                      </div>
                      {scriptTestOut && (
                        <pre
                          style={{
                            marginTop: 8,
                            padding: 8,
                            borderRadius: 6,
                            background: "#07090e",
                            color: "#93c5fd",
                            fontSize: 11,
                            maxHeight: 90,
                            overflow: "auto",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-all",
                          }}
                        >
                          {scriptTestOut}
                        </pre>
                      )}
                    </div>
                  )}

                  {selectedButton.widget === "plugin" && (() => {
                    const activePlugin = plugins.find((pl) => pl.id === selectedButton.pluginId);
                    return (
                      <div style={{ background: "#0d111a", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, padding: 10, marginBottom: 12 }}>
                        <div className="field">
                          <label>选择已安装插件</label>
                          <select
                            value={selectedButton.pluginId || ""}
                            onChange={(e) => {
                              const pid = e.target.value;
                              const pl = plugins.find((x) => x.id === pid);
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) {
                                  p.buttons[selection.slot].pluginId = pid;
                                  const defs: Record<string, unknown> = {};
                                  for (const f of pl?.fields || []) {
                                    if (f.default !== undefined) defs[f.key] = f.default;
                                  }
                                  p.buttons[selection.slot].pluginConfig = defs;
                                }
                              });
                            }}
                          >
                            <option value="">-- 请选择插件 --</option>
                            {plugins.map((pl) => (
                              <option key={pl.id} value={pl.id}>
                                {pl.icon || "🧩"} {pl.name} ({pl.id})
                              </option>
                            ))}
                          </select>
                        </div>

                        {activePlugin?.fields?.map((field) => {
                          const curVal =
                            selectedButton.pluginConfig?.[field.key] !== undefined
                              ? selectedButton.pluginConfig[field.key]
                              : field.default ?? "";
                          const setFieldVal = (val: unknown) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) {
                                if (!p.buttons[selection.slot].pluginConfig) {
                                  p.buttons[selection.slot].pluginConfig = {};
                                }
                                p.buttons[selection.slot].pluginConfig![field.key] = val;
                              }
                            });

                          if (field.type === "checkbox") {
                            return (
                              <label key={field.key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 10, cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(curVal)}
                                  onChange={(e) => setFieldVal(e.target.checked)}
                                />
                                <span>{field.label}</span>
                              </label>
                            );
                          }
                          if (field.type === "select") {
                            return (
                              <div className="field" key={field.key}>
                                <label>{field.label}</label>
                                <select value={String(curVal)} onChange={(e) => setFieldVal(e.target.value)}>
                                  {(field.options || []).map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          }
                          if (field.type === "textarea") {
                            return (
                              <div className="field" key={field.key}>
                                <label>{field.label}</label>
                                <textarea
                                  rows={3}
                                  placeholder={field.placeholder}
                                  value={String(curVal)}
                                  onChange={(e) => setFieldVal(e.target.value)}
                                />
                              </div>
                            );
                          }
                          if (field.type === "color") {
                            return (
                              <div className="field" key={field.key}>
                                <label>{field.label}</label>
                                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                  <input
                                    type="color"
                                    value={String(curVal || "#3b82f6")}
                                    onChange={(e) => setFieldVal(e.target.value)}
                                    style={{ width: 38, height: 30, padding: 2, background: "transparent", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 6 }}
                                  />
                                  <input
                                    type="text"
                                    value={String(curVal)}
                                    onChange={(e) => setFieldVal(e.target.value)}
                                  />
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div className="field" key={field.key}>
                              <label>{field.label}</label>
                              <input
                                type={field.type === "number" ? "number" : "text"}
                                placeholder={field.placeholder}
                                value={String(curVal)}
                                onChange={(e) =>
                                  setFieldVal(field.type === "number" ? Number(e.target.value) : e.target.value)
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {selectedButton.widget === "pomodoro" && (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <div className="field">
                        <label>专注时长（分钟）</label>
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={selectedButton.pomodoroWorkMin || 25}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) {
                                p.buttons[selection.slot].pomodoroWorkMin = Number(e.target.value) || 25;
                              }
                            })
                          }
                        />
                      </div>
                      <div className="field">
                        <label>休息时长（分钟）</label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={selectedButton.pomodoroBreakMin || 5}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) {
                                p.buttons[selection.slot].pomodoroBreakMin = Number(e.target.value) || 5;
                              }
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {!selectedButton.widget && (
                    <>
                      <div className="field">
                        <label>副标题（可选）</label>
                        <input
                          type="text"
                          value={selectedButton.subtitle || ""}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) p.buttons[selection.slot].subtitle = e.target.value;
                            })
                          }
                        />
                      </div>

                      <div className="field">
                        <label>内置矢量图标（点击选用，再次点击取消）</label>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 4 }}>
                          {SVG_ICONS.map((ic) => {
                            const active = selectedButton.iconSvg === ic.id;
                            return (
                              <button
                                key={ic.id}
                                type="button"
                                title={ic.label}
                                onClick={() =>
                                  updateConfig((d) => {
                                    mutateActivePage(d, (p) => {
                                      if (p.buttons[selection.slot]) {
                                        p.buttons[selection.slot].iconSvg = active ? "" : ic.id;
                                        if (!active) p.buttons[selection.slot].iconImage = "";
                                      }
                                    });
                                  })
                                }
                                style={{
                                  height: 30,
                                  borderRadius: 7,
                                  border: active ? "1.5px solid #60a5fa" : "1px solid rgba(255,255,255,0.1)",
                                  background: active ? "rgba(59,130,246,0.28)" : "#0d111a",
                                  color: "#f1f5f9",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  cursor: "pointer",
                                }}
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 16, height: 16 }}>
                                  {ic.paths.map((d, pi) => (
                                    <path key={pi} d={d} />
                                  ))}
                                </svg>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 10 }}>
                        <div className="field">
                          <label>Emoji</label>
                          <input
                            type="text"
                            value={selectedButton.icon || ""}
                            onChange={(e) =>
                              updateConfig((d) => {
                                const p = getMutPage(d);
                                if (p?.buttons[selection.slot]) p.buttons[selection.slot].icon = e.target.value;
                              })
                            }
                          />
                        </div>
                        <div className="field">
                          <label>{t("inspector.customImage")}</label>
                          <div style={{ display: "flex", gap: 6 }}>
                            <label className="btn" style={{ padding: "6px 10px", fontSize: 12, flex: 1 }}>
                              {t("inspector.uploadImage")}
                              <input
                                type="file"
                                accept="image/*"
                                style={{ display: "none" }}
                                onChange={(e) => handleImageUpload(selection.slot, e.target.files?.[0] || null)}
                              />
                            </label>
                            {selectedButton.iconImage && (
                              <button
                                className="btn btn-danger"
                                style={{ padding: "6px 8px", fontSize: 12 }}
                                onClick={() =>
                                  updateConfig((d) => {
                                    const p = getMutPage(d);
                                    if (p?.buttons[selection.slot]) p.buttons[selection.slot].iconImage = "";
                                  })
                                }
                              >
                                {t("inspector.clearImage")}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  <div className="field">
                    <label>{t("inspector.tileColor")}</label>
                    <div className="color-swatches">
                      {COLOR_PALETTE.map((c) => (
                        <div
                          key={c}
                          className={`color-swatch ${selectedButton.color === c ? "active" : ""}`}
                          style={{ background: c }}
                          onClick={() =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.buttons[selection.slot]) p.buttons[selection.slot].color = c;
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  {(!selectedButton.widget || selectedButton.widget === "cpu_mem" || selectedButton.widget === "note") && (
                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 8 }}>
                      <ActionFields
                        action={selectedButton.action}
                        pages={config.pages}
                        onChange={(nextAction) =>
                          updateConfig((d) => {
                            const p = getMutPage(d);
                            if (p?.buttons[selection.slot]) p.buttons[selection.slot].action = nextAction;
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "32px 12px", color: "#94a3b8" }}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>➕</div>
                  <div style={{ marginBottom: 14, fontSize: 13 }}>{t("inspector.emptySlot")}</div>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      updateConfig((d) => {
                        const p = getMutPage(d);
                        if (!p) return;
                        p.buttons[selection.slot] = {
                          id: `btn-${Date.now()}`,
                          label: t("inspector.createTile"),
                          icon: "⚡",
                          color: "#2563eb",
                          colSpan: 1,
                          rowSpan: 1,
                          action: { type: "hotkey", keys: ["cmd", "c"] },
                        };
                      });
                    }}
                  >
                    {t("inspector.createTile")}
                  </button>
                  <div style={{ marginTop: 12, fontSize: 12 }}>{t("inspector.emptyHint")}</div>
                </div>
              )
            ) : selection?.kind === "phys" ? (() => {
              const pageOverride = activePage.physicalButtonOverrides?.[selection.key];
              const isOverridden = Boolean(pageOverride);
              return (
                <div>
                  <div className="section-title">{PHYS_KEY_NAMES[selection.key] || selection.key}</div>

                  {/* Global Setting Block (greyed out & disabled when overridden on this page) */}
                  <div
                    style={{
                      background: "#0d111a",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: 10,
                      padding: 10,
                      marginBottom: 12,
                      opacity: isOverridden ? 0.42 : 1,
                      pointerEvents: isOverridden ? "none" : "auto",
                      filter: isOverridden ? "grayscale(0.65)" : "none",
                      transition: "opacity 0.15s",
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#60a5fa", marginBottom: 8 }}>
                      {t("override.globalTitle")}
                      {isOverridden ? t("override.overriddenSuffix") : t("override.sharedSuffix")}
                    </div>
                    <div className="field">
                      <label>{t("override.displayName")}</label>
                      <input
                        type="text"
                        disabled={isOverridden}
                        value={selectedPhys?.label || ""}
                        onChange={(e) =>
                          updateConfig((d) => {
                            if (!d.globalPhysicalButtons) d.globalPhysicalButtons = {};
                            if (!d.globalPhysicalButtons[selection.key]) {
                              d.globalPhysicalButtons[selection.key] = { label: "", action: { type: "none" } };
                            }
                            d.globalPhysicalButtons[selection.key].label = e.target.value;
                          })
                        }
                      />
                    </div>
                    <ActionFields
                      action={selectedPhys?.action || { type: "none" }}
                      pages={config.pages}
                      onChange={(nextAction) =>
                        updateConfig((d) => {
                          if (!d.globalPhysicalButtons) d.globalPhysicalButtons = {};
                          if (!d.globalPhysicalButtons[selection.key]) {
                            d.globalPhysicalButtons[selection.key] = { label: selection.key, action: nextAction };
                          } else {
                            d.globalPhysicalButtons[selection.key].action = nextAction;
                          }
                        })
                      }
                    />
                  </div>

                  {/* Per-page Override Toggle */}
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "9px 11px",
                      borderRadius: 10,
                      border: isOverridden ? "1px solid rgba(192, 132, 252, 0.55)" : "1px solid var(--border)",
                      background: isOverridden ? "rgba(168, 85, 247, 0.14)" : "var(--surface-2)",
                      fontSize: 12,
                      fontWeight: 600,
                      color: isOverridden ? "#e9d5ff" : "#cbd5e1",
                      cursor: "pointer",
                      marginBottom: 12,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isOverridden}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateConfig((d) => {
                          const p = getMutPage(d);
                          if (!p) return;
                          if (checked) {
                            if (!p.physicalButtonOverrides) p.physicalButtonOverrides = {};
                            p.physicalButtonOverrides[selection.key] = clone(
                              selectedPhys || { label: selection.key, action: { type: "none" } },
                            );
                          } else if (p.physicalButtonOverrides) {
                            delete p.physicalButtonOverrides[selection.key];
                            if (Object.keys(p.physicalButtonOverrides).length === 0) {
                              delete p.physicalButtonOverrides;
                            }
                          }
                        });
                      }}
                    />
                    <span>{t("override.checkbox", { page: activePage.name })}</span>
                  </label>

                  {/* Page-specific Override Editor */}
                  {isOverridden && pageOverride && (
                    <div
                      style={{
                        background: "rgba(168, 85, 247, 0.08)",
                        border: "1px solid rgba(192, 132, 252, 0.35)",
                        borderRadius: 10,
                        padding: 10,
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#c084fc", marginBottom: 8 }}>
                        {t("override.pageTitle")}
                      </div>
                      <div className="field">
                        <label>{t("override.displayName")}</label>
                        <input
                          type="text"
                          value={pageOverride.label || ""}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.physicalButtonOverrides?.[selection.key]) {
                                p.physicalButtonOverrides[selection.key].label = e.target.value;
                              }
                            })
                          }
                        />
                      </div>
                      <ActionFields
                        action={pageOverride.action || { type: "none" }}
                        pages={config.pages}
                        onChange={(nextAction) =>
                          updateConfig((d) => {
                            const p = getMutPage(d);
                            if (p?.physicalButtonOverrides?.[selection.key]) {
                              p.physicalButtonOverrides[selection.key].action = nextAction;
                            }
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })() : selection?.kind === "dial" ? (() => {
              const globalDial = config.globalDial || DEFAULT_DIAL;
              const pageDialOverride = activePage.dialOverride;
              const isOverridden = Boolean(pageDialOverride);
              return (
                <div>
                  <div className="section-title">{t("override.dialHeader")}</div>

                  {/* Global Dial Block */}
                  <div
                    style={{
                      background: "#0d111a",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: 10,
                      padding: 10,
                      marginBottom: 12,
                      opacity: isOverridden ? 0.42 : 1,
                      pointerEvents: isOverridden ? "none" : "auto",
                      filter: isOverridden ? "grayscale(0.65)" : "none",
                      transition: "opacity 0.15s",
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#60a5fa", marginBottom: 8 }}>
                      {t("override.globalDialTitle")}
                      {isOverridden ? t("override.overriddenSuffix") : t("override.sharedSuffix")}
                    </div>
                    <div className="field">
                      <label>{t("override.dialName")}</label>
                      <input
                        type="text"
                        disabled={isOverridden}
                        value={globalDial.label || ""}
                        onChange={(e) =>
                          updateConfig((d) => {
                            if (!d.globalDial) d.globalDial = clone(DEFAULT_DIAL);
                            d.globalDial.label = e.target.value;
                          })
                        }
                      />
                    </div>
                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                      <div className="section-title">↻ 顺时针旋转</div>
                      <ActionFields
                        action={globalDial.cw || { type: "media", command: "volume_up" }}
                        pages={config.pages}
                        onChange={(a) =>
                          updateConfig((d) => {
                            if (!d.globalDial) d.globalDial = clone(DEFAULT_DIAL);
                            d.globalDial.cw = a;
                          })
                        }
                      />
                    </div>
                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                      <div className="section-title">↺ 逆时针旋转</div>
                      <ActionFields
                        action={globalDial.ccw || { type: "media", command: "volume_down" }}
                        pages={config.pages}
                        onChange={(a) =>
                          updateConfig((d) => {
                            if (!d.globalDial) d.globalDial = clone(DEFAULT_DIAL);
                            d.globalDial.ccw = a;
                          })
                        }
                      />
                    </div>
                    <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                      <div className="section-title">🔘 按下旋钮</div>
                      <ActionFields
                        action={globalDial.press || { type: "media", command: "mute" }}
                        pages={config.pages}
                        onChange={(a) =>
                          updateConfig((d) => {
                            if (!d.globalDial) d.globalDial = clone(DEFAULT_DIAL);
                            d.globalDial.press = a;
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Per-page Dial Override Toggle */}
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "9px 11px",
                      borderRadius: 10,
                      border: isOverridden ? "1px solid rgba(192, 132, 252, 0.55)" : "1px solid var(--border)",
                      background: isOverridden ? "rgba(168, 85, 247, 0.14)" : "var(--surface-2)",
                      fontSize: 12,
                      fontWeight: 600,
                      color: isOverridden ? "#e9d5ff" : "#cbd5e1",
                      cursor: "pointer",
                      marginBottom: 12,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isOverridden}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateConfig((d) => {
                          const p = getMutPage(d);
                          if (!p) return;
                          if (checked) {
                            p.dialOverride = clone(d.globalDial || DEFAULT_DIAL);
                          } else {
                            delete p.dialOverride;
                          }
                        });
                      }}
                    />
                    <span>{t("override.checkbox", { page: activePage.name })}</span>
                  </label>

                  {/* Page-specific Dial Override Editor */}
                  {isOverridden && pageDialOverride && (
                    <div
                      style={{
                        background: "rgba(168, 85, 247, 0.08)",
                        border: "1px solid rgba(192, 132, 252, 0.35)",
                        borderRadius: 10,
                        padding: 10,
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 700, color: "#c084fc", marginBottom: 8 }}>
                        {t("override.pageDialTitle")}
                      </div>
                      <div className="field">
                        <label>{t("override.dialName")}</label>
                        <input
                          type="text"
                          value={pageDialOverride.label || ""}
                          onChange={(e) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.dialOverride) p.dialOverride.label = e.target.value;
                            })
                          }
                        />
                      </div>
                      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                        <div className="section-title">↻ 顺时针旋转</div>
                        <ActionFields
                          action={pageDialOverride.cw || { type: "media", command: "volume_up" }}
                          pages={config.pages}
                          onChange={(a) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.dialOverride) p.dialOverride.cw = a;
                            })
                          }
                        />
                      </div>
                      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                        <div className="section-title">↺ 逆时针旋转</div>
                        <ActionFields
                          action={pageDialOverride.ccw || { type: "media", command: "volume_down" }}
                          pages={config.pages}
                          onChange={(a) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.dialOverride) p.dialOverride.ccw = a;
                            })
                          }
                        />
                      </div>
                      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 8 }}>
                        <div className="section-title">🔘 按下旋钮</div>
                        <ActionFields
                          action={pageDialOverride.press || { type: "media", command: "mute" }}
                          pages={config.pages}
                          onChange={(a) =>
                            updateConfig((d) => {
                              const p = getMutPage(d);
                              if (p?.dialOverride) p.dialOverride.press = a;
                            })
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })() : null}
          </div>
        </aside>
      </div>

      {otaOverlay && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(6, 10, 18, 0.84)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "wait",
            userSelect: "none",
          }}
        >
          <div
            style={{
              width: 440,
              maxWidth: "90vw",
              borderRadius: 18,
              background: "#0f172a",
              border: "1px solid rgba(56, 189, 248, 0.45)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
              padding: "24px 26px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#f8fafc" }}>
                ⚡ 正在热更新设备端 ({otaOverlay.tag})
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#38bdf8", fontVariantNumeric: "tabular-nums" }}>
                {otaOverlay.pct}%
              </div>
            </div>
            <div style={{ width: "100%", height: 10, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${Math.max(5, Math.min(100, otaOverlay.pct))}%`,
                  height: "100%",
                  borderRadius: 99,
                  background: "linear-gradient(90deg, #2563eb, #38bdf8)",
                  transition: "width 350ms ease",
                }}
              />
            </div>
            <div style={{ fontSize: 13, color: "#cbd5e1" }}>{otaOverlay.message}</div>
            <div style={{ fontSize: 11.5, color: "#64748b", lineHeight: 1.5 }}>
              更新期间已锁定操作，请勿关闭 Studio 或给 Car Thing 断电。
              {window.location.protocol === "thingdeck:" && " 蓝牙传输较慢（约 2–4 分钟），插上 USB 线更新仅需 3 秒。"}
            </div>
          </div>
        </div>
      )}

      {aboutOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 110,
          }}
          onClick={() => setAboutOpen(false)}
        >
          <div
            style={{
              background: "#111622",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: 18,
              padding: "22px 24px",
              width: 400,
              maxWidth: "92vw",
              boxShadow: "0 24px 60px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ borderRadius: 12, overflow: "hidden", background: "#000", border: "1px solid rgba(255,255,255,0.1)" }}>
              <img src="/logo-wide.png" alt="Thing Deck" style={{ width: "100%", height: 128, objectFit: "cover", display: "block" }} />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: "#fff" }}>{t("about.title")}</div>
              <span style={{ fontSize: 12, color: "#60a5fa", fontWeight: 700, background: "rgba(59,130,246,0.15)", padding: "2px 9px", borderRadius: 99 }}>
                v{appVersion}
              </span>
            </div>

            <div style={{ fontSize: 12.5, color: "#94a3b8", lineHeight: 1.55 }}>{t("about.desc")}</div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
                background: "#0b0e14",
                borderRadius: 10,
                padding: "10px 12px",
                fontSize: 12,
              }}
            >
              <div>
                <div style={{ color: "#64748b", fontSize: 11 }}>{t("about.version")}</div>
                <div style={{ fontWeight: 700, color: "#e2e8f0", marginTop: 2 }}>v{appVersion}</div>
              </div>
              <div>
                <div style={{ color: "#64748b", fontSize: 11 }}>{t("about.license")}</div>
                <div style={{ fontWeight: 700, color: "#e2e8f0", marginTop: 2 }}>MIT Open Source</div>
              </div>
            </div>

            {updateMsg && (
              <div
                style={{
                  fontSize: 12,
                  padding: "8px 11px",
                  borderRadius: 8,
                  background: "rgba(59,130,246,0.12)",
                  border: "1px solid rgba(59,130,246,0.3)",
                  color: "#bfdbfe",
                }}
              >
                {updateMsg.url ? (
                  <a href={updateMsg.url} target="_blank" rel="noreferrer" style={{ color: "#93c5fd", textDecoration: "underline" }}>
                    {updateMsg.text}
                  </a>
                ) : (
                  updateMsg.text
                )}
                {updateMsg.tag && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className={updateMsg.isLatest ? "btn" : "btn btn-primary"}
                      disabled={updatingOTA}
                      onClick={() => runOTAUpdate(updateMsg.tag!)}
                      style={{ width: "100%" }}
                    >
                      {updatingOTA
                        ? "正在热更新..."
                        : updateMsg.isLatest
                          ? `🔄 强制重新安装 / 修复设备端 (${updateMsg.tag})`
                          : `⚡ 一键热更新设备端到 ${updateMsg.tag} (OTA)`}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={checkingUpdate}
                onClick={checkUpdates}
              >
                {checkingUpdate ? t("about.checking") : t("about.checkUpdate")}
              </button>
              <button type="button" className="btn" onClick={() => setAboutOpen(false)}>
                {t("about.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeletePage && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
          }}
          onClick={() => setConfirmDeletePage(null)}
        >
          <div
            style={{
              background: "#131823",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: 16,
              padding: "20px 24px",
              width: 340,
              boxShadow: "0 20px 50px rgba(0,0,0,0.6)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>{t("modal.deleteTitle")}</div>
            <div style={{ fontSize: 13, color: "#94a3b8", marginBottom: 18 }}>
              {t("modal.deleteDesc", { name: confirmDeletePage.name })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn" onClick={() => setConfirmDeletePage(null)}>
                取消
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  const targetId = confirmDeletePage.id;
                  const rest = config.pages.filter((p) => p.id !== targetId);
                  if (rest.length > 0) {
                    updateConfig((d) => {
                      d.pages = d.pages.filter((p) => p.id !== targetId);
                      d.activePageId = rest[0].id;
                    });
                    setSelectedPageId(rest[0].id);
                  }
                  setConfirmDeletePage(null);
                }}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
