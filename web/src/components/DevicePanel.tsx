import React, { useEffect, useRef, useState, useCallback } from "react";
import { SVG_ICON_MAP } from "../icons";
import { normalizeLocale, useI18n } from "../i18n";
import { SMART_PAGES } from "../smartPages";
import { PluginWidget, ScriptWidget } from "./PluginWidget";
import {
  DEFAULT_LAYOUT,
  computeCoveredSlots,
  type Action,
  type CalendarEventInfo,
  type DeckButton,
  type DeckConfig,
  type DeckPage,
  type HudEvent,
  type NowPlayingInfo,
  type PluginManifest,
  type SystemStats,
  type WeatherInfo,
} from "../types";

interface PomodoroState {
  running: boolean;
  phase: "work" | "break";
  remainingSec: number;
}

const formatMMSS = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
};

const Sparkline: React.FC<{ values: number[]; color: string }> = ({ values, color }) => {
  const pts = values.length >= 2 ? values : [0, 0];
  const w = 160;
  const h = 40;
  const step = w / Math.max(1, pts.length - 1);
  const d = pts
    .map((v, i) => {
      const x = (i * step).toFixed(1);
      const y = (h - (Math.min(100, Math.max(0, v)) / 100) * (h - 6) - 3).toFixed(1);
      return `${i === 0 ? "M" : "L"}${x},${y}`;
    })
    .join(" ");
  const area = `${d} L${w},${h} L0,${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 38, display: "block" }} preserveAspectRatio="none">
      <path d={area} fill={color} fillOpacity={0.18} />
      <path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const DevicePanel: React.FC = () => {
  const { t, meta, setLocale } = useI18n();
  const [config, setConfig] = useState<DeckConfig | null>(null);
  const [agentOnline, setAgentOnline] = useState(false);
  const [transport, setTransport] = useState<string>("offline");
  const [frontmostApp, setFrontmostApp] = useState("");
  const [smartCategory, setSmartCategory] = useState("");
  const [inSmartPage, setInSmartPage] = useState(false);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [nowPlaying, setNowPlaying] = useState<NowPlayingInfo | null>(null);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [nextEvent, setNextEvent] = useState<CalendarEventInfo | null>(null);
  const [timezone, setTimezone] = useState<string>(() => {
    try {
      return localStorage.getItem("thingdeck.tz") || "";
    } catch {
      return "";
    }
  });
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [hud, setHud] = useState<HudEvent | null>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [pomodoros, setPomodoros] = useState<Record<string, PomodoroState>>({});
  const [plugins, setPlugins] = useState<Record<string, PluginManifest>>({});
  const [voiceState, setVoiceState] = useState<{
    state: "idle" | "recording" | "transcribing" | "done" | "error";
    level?: number;
    elapsedMs?: number;
    text?: string;
    error?: string;
    locale?: string;
  }>({ state: "idle" });
  const voiceHideTimerRef = useRef<number | null>(null);
  const [btModalOpen, setBtModalOpen] = useState(false);
  const [btLoading, setBtLoading] = useState(false);
  const [btStatus, setBtStatus] = useState<{
    powered: boolean;
    discoverable: boolean;
    pairable: boolean;
    alias: string;
    address: string;
    devices: { address: string; name: string; paired: boolean; trusted: boolean; connected: boolean }[];
  } | null>(null);
  const [otaProgress, setOtaProgress] = useState<{
    active: boolean;
    stage: string;
    pct: number;
    tag?: string;
    message?: string;
  } | null>(null);
  const hadOTARestartRef = useRef(false);
  const otaActiveRef = useRef(false);

  const loadBtStatus = useCallback(() => {
    setBtLoading(true);
    fetch("/api/bt/status")
      .then((r) => r.json())
      .then((d) => setBtStatus(d))
      .catch(() => {})
      .finally(() => setBtLoading(false));
  }, []);

  useEffect(() => {
    if (!btModalOpen) return;
    loadBtStatus();
    const id = window.setInterval(loadBtStatus, 3000);
    return () => window.clearInterval(id);
  }, [btModalOpen, loadBtStatus]);

  const loadPlugins = useCallback(() => {
    fetch("/api/plugins")
      .then((r) => r.json())
      .then((list: PluginManifest[]) => {
        if (!Array.isArray(list)) return;
        const map: Record<string, PluginManifest> = {};
        for (const p of list) map[p.id] = p;
        setPlugins(map);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPlugins();
  }, [loadPlugins]);

  const wsRef = useRef<WebSocket | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const lastWheelRef = useRef<number>(0);
  const touchStartX = useRef<number | null>(null);
  const pomoLongPressRef = useRef<number | null>(null);
  const pomoDidLongPressRef = useRef(false);

  const showHud = useCallback((ev: HudEvent) => {
    setHud(ev);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHud(null), 1900);
  }, []);

  useEffect(() => {
    const lang = normalizeLocale(config?.settings.language);
    if (lang) setLocale(lang);
  }, [config?.settings.language, setLocale]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let closed = false;
    let retryTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws/device`);
      wsRef.current = ws;

      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "init") {
            if (hadOTARestartRef.current) {
              window.location.reload();
              return;
            }
            setConfig(msg.config);
            setAgentOnline(Boolean(msg.agentOnline));
            setTransport(msg.transport || (msg.agentOnline ? "usb" : "offline"));
            setFrontmostApp(msg.frontmostApp || "");
            setSmartCategory(msg.smartCategory || "");
            setInSmartPage(Boolean(msg.inSmartPage));
            if (msg.stats) {
              setStats(msg.stats);
              setCpuHistory((h) => [...h.slice(-23), msg.stats.cpu ?? 0]);
            }
            if (msg.nowPlaying !== undefined) setNowPlaying(msg.nowPlaying || null);
            if (msg.weather) setWeather(msg.weather);
            if (msg.nextEvent !== undefined) setNextEvent(msg.nextEvent || null);
            if (typeof msg.timezone === "string" && msg.timezone) {
              setTimezone(msg.timezone);
              try { localStorage.setItem("thingdeck.tz", msg.timezone); } catch {}
            }
          } else if (msg.type === "config_updated") {
            setConfig(msg.config);
          } else if (msg.type === "status") {
            setAgentOnline(Boolean(msg.agentOnline));
            setTransport(msg.transport || (msg.agentOnline ? "usb" : "offline"));
            setFrontmostApp(msg.frontmostApp || "");
            if (typeof msg.smartCategory === "string") setSmartCategory(msg.smartCategory);
            if (typeof msg.inSmartPage === "boolean") setInSmartPage(msg.inSmartPage);
            if (msg.stats) setStats(msg.stats);
            if (typeof msg.timezone === "string" && msg.timezone) {
              setTimezone(msg.timezone);
              try { localStorage.setItem("thingdeck.tz", msg.timezone); } catch {}
              setNow(new Date());
            }
          } else if (msg.type === "system_stats" && msg.stats) {
            setStats(msg.stats);
            setCpuHistory((h) => [...h.slice(-23), msg.stats.cpu ?? 0]);
          } else if (msg.type === "now_playing") {
            setNowPlaying(msg.nowPlaying || null);
          } else if (msg.type === "weather" && msg.weather) {
            setWeather(msg.weather);
          } else if (msg.type === "next_event") {
            setNextEvent(msg.nextEvent || null);
          } else if (msg.type === "ota_progress" && msg.ota) {
            otaActiveRef.current = Boolean(msg.ota.active);
            setOtaProgress(msg.ota.active || msg.ota.stage === "error" ? msg.ota : null);
            if (msg.ota.stage === "restarting") {
              hadOTARestartRef.current = true;
            }
            if (msg.ota.stage === "error") {
              window.setTimeout(() => setOtaProgress(null), 4000);
            }
          } else if (msg.type === "plugins_updated") {
            loadPlugins();
          } else if (msg.type === "voice_state") {
            if (voiceHideTimerRef.current) {
              window.clearTimeout(voiceHideTimerRef.current);
              voiceHideTimerRef.current = null;
            }
            const nextState = msg.state || "idle";
            setVoiceState({
              state: nextState,
              level: typeof msg.level === "number" ? msg.level : 0,
              elapsedMs: typeof msg.elapsedMs === "number" ? msg.elapsedMs : 0,
              text: msg.text || "",
              error: msg.error || "",
              locale: msg.locale || "zh-CN",
            });
            if (nextState === "done" || nextState === "error") {
              voiceHideTimerRef.current = window.setTimeout(() => {
                setVoiceState({ state: "idle" });
              }, 2600);
            }
          } else if (msg.type === "hud") {
            showHud({
              ok: msg.ok !== false,
              label: msg.label || "",
              message: msg.message || "",
              volume: typeof msg.volume === "number" ? msg.volume : undefined,
              muted: typeof msg.muted === "boolean" ? msg.muted : undefined,
            });
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!closed) {
          retryTimer = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, [showHud]);

  const smartPage: DeckPage | undefined = smartCategory
    ? config?.smartPages?.[smartCategory] || SMART_PAGES[smartCategory]
    : undefined;
  const activePage: DeckPage | undefined =
    inSmartPage && smartPage
      ? smartPage
      : config
        ? config.pages.find((p) => p.id === config.activePageId) || config.pages[0]
        : undefined;

  const triggerAction = useCallback(
    (action: Action | undefined, label: string, source: string) => {
      if (otaActiveRef.current) return;
      if (!action || action.type === "none") return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "trigger",
            action,
            label,
            source,
          }),
        );
      }
      if (
        config?.settings.showHud !== false &&
        action.type !== "switch_page" &&
        action.type !== "next_page" &&
        action.type !== "prev_page" &&
        action.type !== "notify"
      ) {
        showHud({ ok: true, label, message: agentOnline ? "已触发" : "Mac 代理未连接" });
      }
    },
    [agentOnline, config?.settings.showHud, showHud],
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setPomodoros((prev) => {
        let changed = false;
        const next: Record<string, PomodoroState> = { ...prev };
        for (const [btnId, st] of Object.entries(prev)) {
          if (!st.running) continue;
          changed = true;
          if (st.remainingSec > 1) {
            next[btnId] = { ...st, remainingSec: st.remainingSec - 1 };
          } else {
            let workMin = 25;
            let breakMin = 5;
            for (const p of config?.pages || []) {
              for (const b of Object.values(p.buttons || {})) {
                if (b.id === btnId) {
                  workMin = b.pomodoroWorkMin || 25;
                  breakMin = b.pomodoroBreakMin || 5;
                }
              }
            }
            const nextPhase = st.phase === "work" ? "break" : "work";
            next[btnId] = {
              running: false,
              phase: nextPhase,
              remainingSec: (nextPhase === "work" ? workMin : breakMin) * 60,
            };
            const title = st.phase === "work" ? "🍅 专注结束！" : "⚡ 休息结束！";
            const body =
              st.phase === "work"
                ? `已完成 ${workMin} 分钟专注，休息 ${breakMin} 分钟吧`
                : "准备开始下一轮专注";
            showHud({ ok: true, label: title, message: body });
            triggerAction({ type: "notify", title, body }, title, "pomodoro");
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [config?.pages, showHud, triggerAction]);

  useEffect(() => {
    if (!config || !activePage) return;
    const gpb = config.globalPhysicalButtons || {};
    const resolvePhys = (key: string) => activePage.physicalButtonOverrides?.[key] || gpb[key];
    const effectiveDial = activePage.dialOverride || config.globalDial || activePage.dial;

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        setPressedKey(e.key);
        window.setTimeout(() => setPressedKey(null), 180);
        const pb = resolvePhys(e.key);
        if (pb) triggerAction(pb.action, pb.label, `phys:${e.key}`);
      } else if (k === "m") {
        e.preventDefault();
        setPressedKey("m");
        window.setTimeout(() => setPressedKey(null), 180);
        const pb = resolvePhys("m");
        if (pb) triggerAction(pb.action, pb.label, "phys:m");
      } else if (e.key === "Escape") {
        e.preventDefault();
        setPressedKey("back");
        window.setTimeout(() => setPressedKey(null), 180);
        const pb = resolvePhys("back");
        if (pb) triggerAction(pb.action, pb.label, "phys:back");
      } else if (e.key === "Enter") {
        e.preventDefault();
        triggerAction(effectiveDial?.press, effectiveDial?.label || "旋钮按下", "dial:press");
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const nowMs = Date.now();
      if (nowMs - lastWheelRef.current < 90) return;
      lastWheelRef.current = nowMs;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta > 0) {
        triggerAction(effectiveDial?.cw, effectiveDial?.label || "旋钮 +", "dial:cw");
      } else if (delta < 0) {
        triggerAction(effectiveDial?.ccw, effectiveDial?.label || "旋钮 -", "dial:ccw");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [config, activePage, triggerAction]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 90) {
      triggerAction({ type: dx < 0 ? "next_page" : "prev_page" }, "切页", "swipe");
    }
  };

  const getPomoState = (btn: DeckButton): PomodoroState =>
    pomodoros[btn.id] || {
      running: false,
      phase: "work",
      remainingSec: (btn.pomodoroWorkMin || 25) * 60,
    };

  const togglePomodoro = (btn: DeckButton) => {
    setPomodoros((prev) => {
      const cur = prev[btn.id] || {
        running: false,
        phase: "work" as const,
        remainingSec: (btn.pomodoroWorkMin || 25) * 60,
      };
      return { ...prev, [btn.id]: { ...cur, running: !cur.running } };
    });
  };

  const resetPomodoro = (btn: DeckButton) => {
    setPomodoros((prev) => ({
      ...prev,
      [btn.id]: {
        running: false,
        phase: "work",
        remainingSec: (btn.pomodoroWorkMin || 25) * 60,
      },
    }));
    showHud({ ok: true, label: "🍅 番茄钟已重置", message: `${btn.pomodoroWorkMin || 25}:00` });
  };

  if (!config || !activePage) {
    return (
      <div className="device-root theme-midnight" style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>Thing Deck 正在启动...</div>
        <div style={{ color: "#94a3b8", fontSize: 14 }}>正在连接本地守护进程</div>
      </div>
    );
  }

  const totalSlots = activePage.cols * activePage.rows;
  const covered = computeCoveredSlots(activePage);
  const gpb = config.globalPhysicalButtons || {};
  const resolvePhys = (key: string) => activePage.physicalButtonOverrides?.[key] || gpb[key];
  const effectiveDial = activePage.dialOverride || config.globalDial || activePage.dial;
  const layout = { ...DEFAULT_LAYOUT, ...(config.settings.layout || {}) };
  const showPageTitle = config.settings.showPageTitle !== false;
  const showTopLabels = config.settings.showTopLabels !== false;
  const showRightLabels = config.settings.showRightLabels !== false;
  const showBottomStats = config.settings.showBottomStats !== false;
  const themeClass = `theme-${config.settings.theme || "midnight"}`;
  const radiusClass = `radius-${config.settings.tileRadius || "rounded"}`;

  const tzOpt = timezone ? { timeZone: timezone } : {};
  const clockHM = now.toLocaleTimeString(meta.dateLocale, { hour: "2-digit", minute: "2-digit", hour12: false, ...tzOpt });
  const clockSec = String(now.getSeconds()).padStart(2, "0");
  const dateStr = now.toLocaleDateString(meta.dateLocale, { month: "long", day: "numeric", weekday: "short", ...tzOpt });

  return (
    <div
      className={`device-root ${themeClass} ${radiusClass}`}
      style={{
        paddingTop: showTopLabels ? layout.padTop : Math.max(layout.padTop, 20),
        paddingBottom: layout.padBottom,
      }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top full-width blue zone: 4 borderless, non-clickable 200px labels */}
      {showTopLabels && (
        <div className="device-top-phys" style={{ height: layout.topBarHeight }}>
          {["1", "2", "3", "4"].map((k) => {
            const pb = resolvePhys(k);
            return (
              <div key={k} className={`device-phys-pill ${pressedKey === k ? "active" : ""}`}>
                <span>{pb?.label || ""}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main row below top bar: Left (Red safe-area Bento grid + Bottom yellow system bar) + Right green rail */}
      <div
        className="device-body-row"
        style={{
          gridTemplateColumns: `1fr ${layout.rightWidth}px`,
          paddingLeft: layout.padLeft,
          paddingRight: layout.padRight,
        }}
      >
        <div className="device-left-col">
          {/* Red safe-area: Main Bento Grid (clear of the right rotary dial) */}
        <div
          className={`device-grid ${activePage.rows >= 3 || activePage.cols >= 5 ? "compact" : ""}`}
          style={{
            gridTemplateColumns: `repeat(${activePage.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${activePage.rows}, minmax(0, 1fr))`,
            gap: layout.gridGap,
          }}
        >
          {Array.from({ length: totalSlots }).map((_, idx) => {
            if (covered.has(idx)) return null;
            const c0 = idx % activePage.cols;
            const r0 = Math.floor(idx / activePage.cols);
            const btn = activePage.buttons?.[String(idx)];

            if (!btn) {
              return (
                <div
                  key={idx}
                  className="deck-tile empty"
                  style={{ gridColumn: `${c0 + 1} / span 1`, gridRow: `${r0 + 1} / span 1` }}
                />
              );
            }

            const cs = Math.max(1, Math.min(btn.colSpan || 1, activePage.cols - c0));
            const rs = Math.max(1, Math.min(btn.rowSpan || 1, activePage.rows - r0));
            const isWide = cs >= 2;
            const isTall = rs >= 2;
            const baseColor = btn.color || "#1e293b";
            const posStyle: React.CSSProperties = {
              gridColumn: `${c0 + 1} / span ${cs}`,
              gridRow: `${r0 + 1} / span ${rs}`,
            };

            // 1. Clock Widget
            if (btn.widget === "clock") {
              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(145deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                      borderColor: "rgba(148, 163, 184, 0.25)",
                      "--tile-glow": "rgba(148, 163, 184, 0.3)",
                      cursor: "default",
                    } as React.CSSProperties
                  }
                >
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <span
                      style={{
                        fontSize: isWide && isTall ? 92 : isWide ? 72 : 48,
                        fontWeight: 800,
                        letterSpacing: 1,
                        fontVariantNumeric: "tabular-nums",
                        lineHeight: 1,
                      }}
                    >
                      {clockHM}
                    </span>
                    {isWide && (
                      <span style={{ fontSize: isTall ? 36 : 26, color: "#60a5fa", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                        :{clockSec}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: isWide ? 20 : 17, color: "#cbd5e1", marginTop: 4 }}>{dateStr}</div>
                </div>
              );
            }

            // 2. CPU / RAM Monitor Widget
            if (btn.widget === "cpu_mem") {
              const cpu = Math.round(stats?.cpu ?? 0);
              const mem = Math.round(stats?.memPct ?? 0);
              const cpuColor = cpu > 80 ? "#f87171" : "#38bdf8";
              return (
                <button
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                      borderColor: "rgba(56, 189, 248, 0.4)",
                      "--tile-glow": "rgba(56, 189, 248, 0.35)",
                      padding: isWide ? "10px 14px" : "8px",
                    } as React.CSSProperties
                  }
                  onClick={() => triggerAction(btn.action, btn.label, `tile:${idx}`)}
                >
                  <div className="widget-stat-wrap" style={{ gap: isWide ? 5 : 7 }}>
                    <div className="widget-stat-row">
                      <div className="widget-stat-head" style={{ fontSize: isWide ? 19 : 17 }}>
                        <span>CPU</span>
                        <span style={{ color: cpuColor }}>{stats ? `${cpu}%` : "--"}</span>
                      </div>
                      {isWide ? (
                        <Sparkline values={cpuHistory} color={cpuColor} />
                      ) : (
                        <div className="widget-bar-bg">
                          <div className="widget-bar-fill" style={{ width: `${Math.min(100, cpu)}%`, background: cpuColor }} />
                        </div>
                      )}
                    </div>
                    <div className="widget-stat-row">
                      <div className="widget-stat-head" style={{ fontSize: isWide ? 18 : 17 }}>
                        <span>RAM</span>
                        <span style={{ color: mem > 85 ? "#fb923c" : "#a78bfa" }}>
                          {stats ? `${stats.memUsedGb.toFixed(1)}/${stats.memTotalGb.toFixed(0)}G` : "--"}
                        </span>
                      </div>
                      <div className="widget-bar-bg">
                        <div
                          className="widget-bar-fill"
                          style={{
                            width: `${Math.min(100, mem)}%`,
                            background: mem > 85 ? "#f97316" : "linear-gradient(90deg, #8b5cf6, #c084fc)",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              );
            }

            // 3. Pomodoro Widget
            if (btn.widget === "pomodoro") {
              const st = getPomoState(btn);
              const total = (st.phase === "work" ? btn.pomodoroWorkMin || 25 : btn.pomodoroBreakMin || 5) * 60;
              const pct = Math.max(0, Math.min(100, ((total - st.remainingSec) / total) * 100));
              const pomoColor = st.phase === "work" ? btn.color || "#dc2626" : "#059669";

              if (isWide) {
                return (
                  <div
                    key={idx}
                    className="deck-tile"
                    style={
                      {
                        ...posStyle,
                        background: `linear-gradient(155deg, ${pomoColor}dd 0%, ${pomoColor}55 100%)`,
                        borderColor: `${pomoColor}ee`,
                        "--tile-glow": `${pomoColor}66`,
                        flexDirection: "row",
                        justifyContent: "space-between",
                        padding: "12px 16px",
                        cursor: "default",
                      } as React.CSSProperties
                    }
                  >
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 5, flex: 1 }}>
                      <div className="pomo-badge">
                        {st.phase === "work" ? t("device.pomoFocus") : t("device.pomoBreak")} · {st.running ? t("device.pomoRunning") : t("device.pomoPaused")}
                      </div>
                      <div className="pomo-time" style={{ fontSize: isTall ? 48 : 38 }}>
                        {formatMMSS(st.remainingSec)}
                      </div>
                      <div className="widget-bar-bg" style={{ width: "92%", height: 6 }}>
                        <div className="widget-bar-fill" style={{ width: `${pct}%`, background: "#fff" }} />
                      </div>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => togglePomodoro(btn)}
                        style={{
                          padding: "8px 13px",
                          borderRadius: 10,
                          border: "none",
                          background: "rgba(255,255,255,0.22)",
                          color: "#fff",
                          fontWeight: 700,
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        {st.running ? t("device.pomoPause") : t("device.pomoStart")}
                      </button>
                      <button
                        type="button"
                        onClick={() => resetPomodoro(btn)}
                        style={{
                          padding: "6px 13px",
                          borderRadius: 10,
                          border: "1px solid rgba(255,255,255,0.2)",
                          background: "rgba(0,0,0,0.22)",
                          color: "#e2e8f0",
                          fontWeight: 600,
                          fontSize: 11,
                          cursor: "pointer",
                        }}
                      >
                        {t("device.pomoReset")}
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <button
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${pomoColor}dd 0%, ${pomoColor}66 100%)`,
                      borderColor: `${pomoColor}ee`,
                      "--tile-glow": `${pomoColor}66`,
                    } as React.CSSProperties
                  }
                  onPointerDown={() => {
                    pomoDidLongPressRef.current = false;
                    pomoLongPressRef.current = window.setTimeout(() => {
                      pomoDidLongPressRef.current = true;
                      resetPomodoro(btn);
                    }, 600);
                  }}
                  onPointerUp={() => {
                    if (pomoLongPressRef.current) window.clearTimeout(pomoLongPressRef.current);
                    if (!pomoDidLongPressRef.current) togglePomodoro(btn);
                  }}
                  onPointerLeave={() => {
                    if (pomoLongPressRef.current) window.clearTimeout(pomoLongPressRef.current);
                  }}
                >
                  <div className="pomo-badge">{st.phase === "work" ? "🍅 专注" : "☕ 休息"}</div>
                  <div className="pomo-time" style={{ fontSize: 26 }}>{formatMMSS(st.remainingSec)}</div>
                  <div className="widget-bar-bg" style={{ width: "86%", height: 5 }}>
                    <div className="widget-bar-fill" style={{ width: `${pct}%`, background: "#fff" }} />
                  </div>
                </button>
              );
            }

            // 4. Media Bar Widget
            if (btn.widget === "media_bar") {
              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}55 100%)`,
                      borderColor: `${baseColor}cc`,
                      "--tile-glow": `${baseColor}66`,
                      padding: "10px 14px",
                      justifyContent: "space-between",
                      cursor: "default",
                    } as React.CSSProperties
                  }
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: "rgba(255,255,255,0.85)", alignSelf: "flex-start" }}>
                    🎵 {btn.label || "媒体控制"}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1fr", gap: 8, width: "100%", flex: 1, marginTop: 6 }}>
                    {[
                      { cmd: "prev", icon: "⏮️", name: "上一首" },
                      { cmd: "play_pause", icon: "⏯️", name: "播放/暂停" },
                      { cmd: "next", icon: "⏭️", name: "下一首" },
                    ].map((m) => (
                      <button
                        key={m.cmd}
                        type="button"
                        onClick={() => triggerAction({ type: "media", command: m.cmd }, m.name, `media:${m.cmd}`)}
                        style={{
                          borderRadius: 12,
                          border: "1px solid rgba(255,255,255,0.18)",
                          background: "rgba(255,255,255,0.14)",
                          color: "#fff",
                          fontSize: isWide ? 24 : 18,
                          cursor: "pointer",
                        }}
                      >
                        {m.icon}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }

            // 5. Sticky Note Widget
            if (btn.widget === "note") {
              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}55 100%)`,
                      borderColor: `${baseColor}cc`,
                      "--tile-glow": `${baseColor}66`,
                      alignItems: "flex-start",
                      justifyContent: "flex-start",
                      padding: "12px 14px",
                      textAlign: "left",
                      cursor: btn.action.type !== "none" ? "pointer" : "default",
                    } as React.CSSProperties
                  }
                  onClick={() => triggerAction(btn.action, btn.label, `tile:${idx}`)}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: "rgba(255,255,255,0.8)", marginBottom: 4 }}>
                    {btn.icon || "📝"} {btn.label}
                  </div>
                  <div
                    style={{
                      fontSize: isWide ? 16 : 13,
                      fontWeight: 600,
                      color: "#fff",
                      lineHeight: 1.4,
                      whiteSpace: "pre-wrap",
                      overflow: "hidden",
                    }}
                  >
                    {btn.noteText || "在 Studio 中编辑便签内容"}
                  </div>
                </div>
              );
            }

            // 6. Now Playing Widget (Apple-style centered artwork + title/artist + progress bar + clean SVG controls)
            if (btn.widget === "now_playing") {
              const progressPct =
                nowPlaying?.duration && nowPlaying.duration > 0
                  ? Math.max(0, Math.min(100, ((nowPlaying.elapsed || 0) / nowPlaying.duration) * 100))
                  : 0;
              const isHorizontal = isWide && !isTall;
              const iconSz = isTall ? 28 : 22;

              const renderControls = () => (
                <div
                  style={{
                    position: "relative",
                    zIndex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-around",
                    width: "100%",
                    padding: isTall ? "2px 8px 0" : "0 4px",
                  }}
                >
                  <button
                    type="button"
                    aria-label="Previous"
                    onClick={() => triggerAction({ type: "media", command: "prev" }, "上一首", "np:prev")}
                    style={{ background: "transparent", border: "none", color: "#fff", cursor: "pointer", padding: 6, display: "flex", alignItems: "center" }}
                  >
                    <svg width={iconSz} height={iconSz} viewBox="0 0 24 24" fill="currentColor">
                      <path d="M11.5 12L21 5.5v13L11.5 12zM2 12l9.5-6.5v13L2 12z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    aria-label="Play/Pause"
                    onClick={() => triggerAction({ type: "media", command: "play_pause" }, "播放/暂停", "np:play_pause")}
                    style={{ background: "transparent", border: "none", color: "#fff", cursor: "pointer", padding: 6, display: "flex", alignItems: "center" }}
                  >
                    {nowPlaying?.playing ? (
                      <svg width={iconSz + 4} height={iconSz + 4} viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4" width="4.5" height="16" rx="1.5" />
                        <rect x="13.5" y="4" width="4.5" height="16" rx="1.5" />
                      </svg>
                    ) : (
                      <svg width={iconSz + 4} height={iconSz + 4} viewBox="0 0 24 24" fill="currentColor">
                        <path d="M7 4.5v15l12.5-7.5L7 4.5z" />
                      </svg>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Next"
                    onClick={() => triggerAction({ type: "media", command: "next" }, "下一首", "np:next")}
                    style={{ background: "transparent", border: "none", color: "#fff", cursor: "pointer", padding: 6, display: "flex", alignItems: "center" }}
                  >
                    <svg width={iconSz} height={iconSz} viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12.5 12L3 5.5v13L12.5 12zM22 12l-9.5-6.5v13L22 12z" />
                    </svg>
                  </button>
                </div>
              );

              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}ee 0%, #1e1b4bee 100%)`,
                      borderColor: "rgba(255, 255, 255, 0.14)",
                      "--tile-glow": `${baseColor}66`,
                      padding: isTall ? "14px 16px 12px" : "10px 14px",
                      justifyContent: "space-between",
                      alignItems: "center",
                      cursor: "default",
                      position: "relative",
                      overflow: "hidden",
                      gap: isTall ? 8 : 6,
                    } as React.CSSProperties
                  }
                >
                  {nowPlaying?.artwork && (
                    <div
                      style={{
                        position: "absolute",
                        inset: -16,
                        backgroundImage: `url(${nowPlaying.artwork})`,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                        filter: "blur(26px) brightness(0.42) saturate(1.35)",
                        pointerEvents: "none",
                      }}
                    />
                  )}

                  {isHorizontal ? (
                    <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: 14, width: "100%", height: "100%", minWidth: 0 }}>
                      {nowPlaying?.artwork ? (
                        <img
                          src={nowPlaying.artwork}
                          alt={nowPlaying.title}
                          style={{
                            height: "100%",
                            aspectRatio: "1 / 1",
                            maxHeight: 132,
                            borderRadius: 14,
                            objectFit: "cover",
                            flexShrink: 0,
                            boxShadow: "0 8px 20px rgba(0,0,0,0.4)",
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            height: "100%",
                            aspectRatio: "1 / 1",
                            maxHeight: 132,
                            borderRadius: 14,
                            background: "rgba(255,255,255,0.1)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 36,
                            flexShrink: 0,
                          }}
                        >
                          🎧
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ width: "100%", textAlign: "center", minWidth: 0 }}>
                          <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {nowPlaying?.title || t("device.npWaiting")}
                          </div>
                          {nowPlaying?.artist && (
                            <div style={{ fontSize: 16, color: "rgba(255,255,255,0.75)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
                              {nowPlaying.artist}
                            </div>
                          )}
                        </div>
                        <div style={{ width: "100%", height: 6, borderRadius: 999, background: "rgba(255,255,255,0.2)", overflow: "hidden" }}>
                          <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 999, background: "#ffffff", transition: "width 0.8s linear" }} />
                        </div>
                        {renderControls()}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Tall / Square centered vertical layout (matches reference image) */}
                      {isTall && (
                        <div style={{ position: "relative", zIndex: 1, flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", width: "100%" }}>
                          {nowPlaying?.artwork ? (
                            <img
                              src={nowPlaying.artwork}
                              alt={nowPlaying.title}
                              style={{
                                height: "100%",
                                maxHeight: 190,
                                aspectRatio: "1 / 1",
                                borderRadius: 16,
                                objectFit: "cover",
                                boxShadow: "0 10px 26px rgba(0,0,0,0.45)",
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                height: "100%",
                                maxHeight: 180,
                                aspectRatio: "1 / 1",
                                borderRadius: 16,
                                background: "rgba(255,255,255,0.1)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: 48,
                              }}
                            >
                              🎧
                            </div>
                          )}
                        </div>
                      )}
                      <div style={{ position: "relative", zIndex: 1, width: "100%", textAlign: "center", minWidth: 0 }}>
                        <div style={{ fontSize: isTall ? 24 : 18, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {nowPlaying?.title || t("device.npWaiting")}
                        </div>
                        {nowPlaying?.artist && (
                          <div style={{ fontSize: isTall ? 18 : 14, color: "rgba(255,255,255,0.78)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
                            {nowPlaying.artist}
                          </div>
                        )}
                      </div>
                      <div style={{ position: "relative", zIndex: 1, width: "100%", height: 7, borderRadius: 999, background: "rgba(255,255,255,0.22)", overflow: "hidden" }}>
                        <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 999, background: "#ffffff", transition: "width 0.8s linear" }} />
                      </div>
                      {renderControls()}
                    </>
                  )}
                </div>
              );
            }

            // 7. Weather Widget
            if (btn.widget === "weather") {
              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}dd 0%, #0c192cee 100%)`,
                      borderColor: "rgba(56, 189, 248, 0.4)",
                      "--tile-glow": "rgba(56, 189, 248, 0.35)",
                      flexDirection: isWide ? "row" : "column",
                      justifyContent: isWide ? "space-between" : "center",
                      padding: isWide ? "12px 18px" : "8px",
                      cursor: "default",
                    } as React.CSSProperties
                  }
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ fontSize: isWide ? 42 : 30 }}>{weather?.icon || "🌤️"}</span>
                    <div style={{ textAlign: "left" }}>
                      <div style={{ fontSize: isWide ? 52 : 36, fontWeight: 800, lineHeight: 1 }}>
                        {weather ? `${weather.tempC}°` : "--°"}
                      </div>
                      <div style={{ fontSize: 17, color: "rgba(255,255,255,0.85)", marginTop: 3 }}>
                        {weather?.city || t("device.weatherLoading")}
                      </div>
                    </div>
                  </div>
                  {isWide && weather && (
                    <div style={{ textAlign: "right", fontSize: 18, color: "#e2e8f0" }}>
                      <div style={{ fontWeight: 700 }}>{weather.desc}</div>
                      <div style={{ fontSize: 16, color: "#94a3b8", marginTop: 2 }}>{t("device.weatherFeels", { t: weather.feelsLike })}</div>
                    </div>
                  )}
                </div>
              );
            }

            // 8. Network Speed & Battery Widget
            if (btn.widget === "net_battery") {
              const fmtRate = (kbps: number | undefined) => {
                const v = kbps ?? 0;
                return v >= 1024 ? `${(v / 1024).toFixed(1)} MB/s` : `${Math.round(v)} KB/s`;
              };
              const bat = stats?.batteryPct ?? -1;
              return (
                <div
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                      borderColor: "rgba(74, 222, 128, 0.35)",
                      "--tile-glow": "rgba(74, 222, 128, 0.3)",
                      padding: isWide ? "10px 14px" : "8px",
                      cursor: "default",
                    } as React.CSSProperties
                  }
                >
                  <div className="widget-stat-wrap" style={{ gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: isWide ? 19 : 16.5, fontWeight: 700 }}>
                      <span style={{ color: "#38bdf8" }}>↓ {fmtRate(stats?.netDownKbps)}</span>
                      <span style={{ color: "#a78bfa" }}>↑ {fmtRate(stats?.netUpKbps)}</span>
                    </div>
                    <div className="widget-stat-row">
                      <div className="widget-stat-head" style={{ fontSize: 18 }}>
                        <span>{stats?.batteryCharging ? t("device.charging") : t("device.battery")}</span>
                        <span style={{ color: bat >= 0 && bat <= 20 ? "#f87171" : "#4ade80" }}>
                          {bat >= 0 ? `${bat}%` : t("device.acPower")}
                        </span>
                      </div>
                      <div className="widget-bar-bg">
                        <div
                          className="widget-bar-fill"
                          style={{
                            width: `${bat >= 0 ? bat : 100}%`,
                            background: bat >= 0 && bat <= 20 ? "#ef4444" : "linear-gradient(90deg, #16a34a, #4ade80)",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            // 9. Next Calendar Meeting Countdown Widget
            if (btn.widget === "calendar") {
              const nowSec = Math.floor(now.getTime() / 1000);
              let countdownText = t("device.calNoUpcoming");
              let timeStr = "";
              if (nextEvent) {
                const diffMin = Math.round((nextEvent.startUnix - nowSec) / 60);
                if (diffMin <= 0) countdownText = t("device.calOngoing");
                else if (diffMin < 60) countdownText = t("device.calInMin", { m: diffMin });
                else countdownText = t("device.calInHourMin", { h: Math.floor(diffMin / 60), m: diffMin % 60 });
                timeStr = new Date(nextEvent.startUnix * 1000).toLocaleTimeString(meta.dateLocale, {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                  ...tzOpt,
                });
              }
              return (
                <button
                  key={idx}
                  className="deck-tile"
                  style={
                    {
                      ...posStyle,
                      background: `linear-gradient(155deg, ${baseColor}dd 0%, #111827ee 100%)`,
                      borderColor: `${baseColor}cc`,
                      "--tile-glow": `${baseColor}66`,
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      textAlign: "left",
                    } as React.CSSProperties
                  }
                  onClick={() => triggerAction(btn.action, btn.label, `tile:${idx}`)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 16.5, color: "#c7d2fe", fontWeight: 700 }}>
                    <span>{t("device.calNext")}</span>
                    <span>{timeStr}</span>
                  </div>
                  <div
                    style={{
                      fontSize: isWide ? 25 : 19.5,
                      fontWeight: 800,
                      color: "#fff",
                      width: "100%",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {nextEvent?.title || t("device.calNone")}
                  </div>
                  <div style={{ fontSize: 18, color: "#93c5fd", fontWeight: 600 }}>{countdownText}</div>
                </button>
              );
            }

            // 10. Zero-code Script / API Data Card
            if (btn.widget === "script") {
              return (
                <ScriptWidget
                  key={idx}
                  btn={btn}
                  posStyle={posStyle}
                  isWide={isWide}
                  isTall={isTall}
                  onTrigger={(a, l, k) => triggerAction(a, l, k || `tile:${idx}`)}
                  slotKey={`tile:${idx}`}
                />
              );
            }

            // 11. Dynamic Third-party / Custom Plugin Widget
            if (btn.widget === "plugin") {
              return (
                <PluginWidget
                  key={`${idx}-${btn.pluginId || ""}`}
                  btn={btn}
                  manifest={btn.pluginId ? plugins[btn.pluginId] : undefined}
                  posStyle={posStyle}
                  isWide={isWide}
                  isTall={isTall}
                  colSpan={cs}
                  rowSpan={rs}
                  stats={stats}
                  nowPlaying={nowPlaying}
                  weather={weather}
                  nextEvent={nextEvent}
                  frontmostApp={frontmostApp}
                  onTrigger={(a, l, k) => triggerAction(a, l, k || `tile:${idx}`)}
                  slotKey={`tile:${idx}`}
                />
              );
            }

            // 12. Standard Action Tile (supports SVG icon, image, or Emoji, plus Icon-Only mode)
            const svgDef = btn.iconSvg ? SVG_ICON_MAP[btn.iconSvg] : undefined;
            const showLabel = btn.showLabel !== false && Boolean(btn.label);
            const showSub = btn.showSubtitle !== false && Boolean(btn.subtitle);
            const isIconOnly = !showLabel && !showSub;
            return (
              <button
                key={idx}
                className="deck-tile"
                style={
                  {
                    ...posStyle,
                    background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}77 100%)`,
                    borderColor: `${baseColor}cc`,
                    "--tile-glow": `${baseColor}66`,
                    flexDirection: !isIconOnly && isWide && !isTall ? "row" : "column",
                    gap: !isIconOnly && isWide && !isTall ? 12 : 5,
                    padding: isIconOnly ? 2 : undefined,
                  } as React.CSSProperties
                }
                onClick={() => triggerAction(btn.action, btn.label, `tile:${idx}`)}
              >
                {btn.iconImage ? (
                  <img
                    className="deck-tile-img"
                    src={btn.iconImage}
                    alt={btn.label}
                    style={
                      isIconOnly
                        ? {
                            width: "95%",
                            height: "95%",
                            borderRadius: 12,
                            objectFit: "contain",
                          }
                        : undefined
                    }
                  />
                ) : svgDef ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={isIconOnly ? "1.8" : "2"}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{
                      width: isIconOnly ? (isWide && isTall ? 88 : isWide || isTall ? 64 : 54) : isWide && isTall ? 46 : 32,
                      height: isIconOnly ? (isWide && isTall ? 88 : isWide || isTall ? 64 : 54) : isWide && isTall ? 46 : 32,
                      color: "#fff",
                    }}
                  >
                    {svgDef.paths.map((d, pi) => (
                      <path key={pi} d={d} />
                    ))}
                  </svg>
                ) : (
                  <div
                    className="deck-tile-icon"
                    style={{
                      fontSize: isIconOnly ? (isWide && isTall ? 92 : isWide || isTall ? 68 : 56) : isWide && isTall ? 48 : 32,
                    }}
                  >
                    {btn.icon || "🔘"}
                  </div>
                )}
                {!isIconOnly && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: isWide && !isTall ? "flex-start" : "center",
                      textAlign: isWide && !isTall ? "left" : "center",
                      width: isWide && !isTall ? undefined : "100%",
                      flex: isWide && !isTall ? 1 : undefined,
                      minWidth: 0,
                    }}
                  >
                    {showLabel && (
                      <div className="deck-tile-label" style={isWide ? { fontSize: 25 } : undefined}>
                        {btn.label}
                      </div>
                    )}
                    {showSub && <div className="deck-tile-sub">{btn.subtitle}</div>}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Bottom yellow zone: System info (left: connection + app, center: fixed-center title + dots, right: CPU/RAM + time) */}
        <div className="device-bottom-sys" style={{ height: layout.bottomBarHeight }}>
          <button
            type="button"
            className="sys-group"
            onClick={() => setBtModalOpen(true)}
            style={{
              maxWidth: "35%",
              overflow: "hidden",
              background: "transparent",
              border: "none",
              padding: "4px 6px",
              borderRadius: 8,
              cursor: "pointer",
              color: "inherit",
              font: "inherit",
            }}
          >
            <span
              className={`status-dot ${!agentOnline ? "offline" : transport === "bluetooth" ? "bt" : "online"}`}
              style={{ flexShrink: 0 }}
            />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {!agentOnline
                ? t("device.waitingMac")
                : `${transport === "bluetooth" ? t("device.bt") : t("device.usb")}${frontmostApp ? ` · ${frontmostApp}` : ""}`}
            </span>
          </button>

          <div className="device-center-pager">
            {showPageTitle && (
              <div className={`device-page-title ${inSmartPage ? "smart" : ""}`}>
                {inSmartPage
                  ? `${activePage.icon || "✨"} ${activePage.name}`
                  : `${activePage.icon ? `${activePage.icon} ` : ""}${activePage.name}`}
              </div>
            )}
            <div className="page-dots">
              {smartPage && (
                <div
                  className={`page-dot smart-dot ${inSmartPage ? "active" : ""}`}
                  onClick={() => triggerAction({ type: "switch_page", pageId: "__smart__" }, smartPage.name, "dot")}
                />
              )}
              {config.pages.map((p) => {
                const isActive = !inSmartPage && p.id === activePage.id;
                return (
                  <div
                    key={p.id}
                    className={`page-dot ${isActive ? "active" : ""}`}
                    onClick={() => triggerAction({ type: "switch_page", pageId: p.id }, p.name, "dot")}
                  />
                );
              })}
            </div>
          </div>

          <div className="sys-group">
            {showBottomStats && stats && (
              <span style={{ color: "#94a3b8" }}>
                CPU {Math.round(stats.cpu)}% · RAM {Math.round(stats.memPct)}%
              </span>
            )}
            {showBottomStats && (
              <span style={{ color: "#f1f5f9", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {clockHM}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right green zone: 2 vertical borderless non-clickable labels */}
      <div
        className="device-right-rail"
        style={{ gap: layout.railGap, paddingBottom: layout.railBottom }}
      >
        {showRightLabels && <div className="rail-tag">{effectiveDial?.label || ""}</div>}
        {showRightLabels && (
          <div className={`rail-tag ${pressedKey === "back" ? "active" : ""}`}>
            {resolvePhys("back")?.label || ""}
          </div>
        )}
      </div>
      </div>

      {otaProgress && (
        <div
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 200,
            background: "rgba(5, 8, 15, 0.92)",
            backdropFilter: "blur(12px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            userSelect: "none",
          }}
        >
          <div
            style={{
              width: 480,
              maxWidth: "88%",
              borderRadius: 22,
              background: "linear-gradient(155deg, rgba(22, 30, 48, 0.98), rgba(11, 15, 25, 0.99))",
              border: `1.5px solid ${otaProgress.stage === "error" ? "rgba(248,113,113,0.65)" : "rgba(56,189,248,0.6)"}`,
              boxShadow: "0 24px 64px rgba(0,0,0,0.8)",
              padding: "24px 28px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
              color: "#f1f5f9",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: 18, fontWeight: 800 }}>
                {otaProgress.stage === "error" ? "⚠️ 热更新失败" : `⚡ 正在热更新 ${otaProgress.tag || ""}`}
              </div>
              {otaProgress.stage !== "error" && (
                <div style={{ fontSize: 18, fontWeight: 800, color: "#38bdf8", fontVariantNumeric: "tabular-nums" }}>
                  {otaProgress.pct}%
                </div>
              )}
            </div>
            {otaProgress.stage !== "error" && (
              <div style={{ width: "100%", height: 10, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
                <div
                  style={{
                    width: `${Math.max(5, Math.min(100, otaProgress.pct))}%`,
                    height: "100%",
                    borderRadius: 99,
                    background: "linear-gradient(90deg, #2563eb, #38bdf8)",
                    transition: "width 350ms ease",
                  }}
                />
              </div>
            )}
            <div style={{ fontSize: 14, color: otaProgress.stage === "error" ? "#fca5a5" : "#cbd5e1" }}>
              {otaProgress.message || "正在准备更新..."}
            </div>
            {otaProgress.stage !== "error" && (
              <div style={{ fontSize: 12, color: "#64748b" }}>
                更新期间已锁定屏幕与按键，请勿断开电源或操作设备
              </div>
            )}
          </div>
        </div>
      )}

      {btModalOpen && (
        <div
          onClick={() => setBtModalOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 95,
            background: "rgba(5, 8, 14, 0.82)",
            backdropFilter: "blur(10px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 610,
              maxWidth: "94%",
              maxHeight: "90%",
              overflowY: "auto",
              borderRadius: 20,
              background: "linear-gradient(160deg, rgba(22, 29, 44, 0.98), rgba(11, 15, 24, 0.99))",
              border: "1px solid rgba(148, 163, 184, 0.25)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.78)",
              padding: "18px 20px",
              color: "#f1f5f9",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 20 }}>📶</span>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>蓝牙连接与配对管理</div>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>
                    广播名：{btStatus?.alias || "Thing Deck"} · {btStatus?.address || "正在读取..."} · RFCOMM Ch 4
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  onClick={loadBtStatus}
                  style={{
                    background: "rgba(255,255,255,0.08)",
                    border: "1px solid rgba(255,255,255,0.14)",
                    color: "#e2e8f0",
                    borderRadius: 10,
                    padding: "6px 12px",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {btLoading ? "刷新中..." : "刷新"}
                </button>
                <button
                  type="button"
                  onClick={() => setBtModalOpen(false)}
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    border: "none",
                    color: "#e2e8f0",
                    borderRadius: 10,
                    width: 34,
                    height: 32,
                    fontSize: 15,
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 14px",
                borderRadius: 12,
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.08)",
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>可被发现 / 配对模式</div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>
                  开启后在 Mac「系统设置 → 蓝牙」中搜索 “{btStatus?.alias || "Thing Deck"}” 配对
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !btStatus?.discoverable;
                  fetch("/api/bt/discoverable", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ enabled: next }),
                  })
                    .then((r) => r.json())
                    .then((d) => d.status && setBtStatus(d.status))
                    .catch(() => {});
                }}
                style={{
                  background: btStatus?.discoverable ? "#2563eb" : "rgba(148,163,184,0.22)",
                  border: "none",
                  color: "#fff",
                  borderRadius: 999,
                  padding: "7px 16px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {btStatus?.discoverable ? "已开启" : "已关闭"}
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8" }}>
                已配对设备 ({btStatus?.devices?.length || 0})
              </div>
              {(!btStatus?.devices || btStatus.devices.length === 0) ? (
                <div style={{ fontSize: 12, color: "#64748b", padding: "12px 0", textAlign: "center" }}>
                  暂无已配对设备，请在 Mac 蓝牙设置中搜索 “{btStatus?.alias || "Thing Deck"}”
                </div>
              ) : (
                btStatus.devices.map((dev) => (
                  <div
                    key={dev.address}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: dev.connected ? "rgba(37, 99, 235, 0.16)" : "rgba(255,255,255,0.04)",
                      border: `1px solid ${dev.connected ? "rgba(96, 165, 250, 0.45)" : "rgba(255,255,255,0.08)"}`,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                        <span>{dev.name}</span>
                        {dev.connected && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, background: "#16a34a", color: "#fff" }}>
                            已连接
                          </span>
                        )}
                        {dev.trusted && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, background: "rgba(56,189,248,0.2)", color: "#7dd3fc" }}>
                            已信任
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace" }}>{dev.address}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      {!dev.trusted && (
                        <button
                          type="button"
                          onClick={() =>
                            fetch("/api/bt/trust", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ address: dev.address, trusted: true }),
                            })
                              .then((r) => r.json())
                              .then((d) => d.status && setBtStatus(d.status))
                          }
                          style={{
                            background: "#0284c7",
                            border: "none",
                            color: "#fff",
                            borderRadius: 8,
                            padding: "6px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          信任
                        </button>
                      )}
                      {dev.connected && (
                        <button
                          type="button"
                          onClick={() =>
                            fetch("/api/bt/disconnect", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ address: dev.address }),
                            })
                              .then((r) => r.json())
                              .then((d) => d.status && setBtStatus(d.status))
                          }
                          style={{
                            background: "rgba(255,255,255,0.1)",
                            border: "none",
                            color: "#e2e8f0",
                            borderRadius: 8,
                            padding: "6px 10px",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          断开
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          fetch("/api/bt/forget", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ address: dev.address }),
                          })
                            .then((r) => r.json())
                            .then((d) => d.status && setBtStatus(d.status))
                        }
                        style={{
                          background: "rgba(239, 68, 68, 0.2)",
                          border: "1px solid rgba(239, 68, 68, 0.35)",
                          color: "#fca5a5",
                          borderRadius: 8,
                          padding: "6px 10px",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {voiceState.state !== "idle" && (
        <div
          onClick={() => {
            if (voiceState.state === "recording") {
              fetch("/api/voice/stop", { method: "POST" }).catch(() => {});
            } else if (voiceState.state === "done" || voiceState.state === "error") {
              setVoiceState({ state: "idle" });
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "rgba(6, 9, 15, 0.78)",
            backdropFilter: "blur(10px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <div
            style={{
              width: 440,
              maxWidth: "85%",
              borderRadius: 22,
              background: "linear-gradient(155deg, rgba(24, 31, 46, 0.96), rgba(12, 16, 26, 0.98))",
              border: `1.5px solid ${voiceState.state === "recording" ? "rgba(244, 63, 94, 0.7)" : voiceState.state === "done" ? "rgba(52, 211, 153, 0.65)" : voiceState.state === "error" ? "rgba(248, 113, 113, 0.65)" : "rgba(56, 189, 248, 0.65)"}`,
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.72)",
              padding: "22px 24px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 14,
              textAlign: "center",
              position: "relative",
            }}
          >
            {voiceState.state === "recording" && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fetch("/api/voice/cancel", { method: "POST" }).catch(() => {});
                }}
                style={{
                  position: "absolute",
                  top: 12,
                  right: 14,
                  background: "rgba(255,255,255,0.1)",
                  border: "none",
                  color: "#cbd5e1",
                  borderRadius: 999,
                  width: 30,
                  height: 30,
                  fontSize: 15,
                  cursor: "pointer",
                }}
              >
                ✕
              </button>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  background:
                    voiceState.state === "recording"
                      ? "#f43f5e"
                      : voiceState.state === "transcribing"
                        ? "#38bdf8"
                        : voiceState.state === "done"
                          ? "#34d399"
                          : "#f87171",
                  boxShadow:
                    voiceState.state === "recording" ? "0 0 14px #f43f5e" : "none",
                }}
              />
              <span style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>
                {voiceState.state === "recording"
                  ? `正在聆听 · ${((voiceState.elapsedMs || 0) / 1000).toFixed(1)}s`
                  : voiceState.state === "transcribing"
                    ? "正在离线识别..."
                    : voiceState.state === "done"
                      ? "已输入到 Mac"
                      : "语音输入失败"}
              </span>
            </div>

            {voiceState.state === "recording" && (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, height: 48 }}>
                  {[0.45, 0.72, 0.95, 0.82, 1.0, 0.85, 0.92, 0.68, 0.42].map((w, i) => {
                    const lv = Math.max(8, Math.min(100, (voiceState.level || 0) * w + 10));
                    return (
                      <div
                        key={i}
                        style={{
                          width: 7,
                          height: `${Math.round((lv / 100) * 44)}px`,
                          borderRadius: 99,
                          background: "linear-gradient(180deg, #fb7185, #e11d48)",
                          transition: "height 75ms ease-out",
                        }}
                      />
                    );
                  })}
                </div>
                <div style={{ fontSize: 13, color: "#94a3b8" }}>
                  点击屏幕或再按一次按钮结束并转文字（{voiceState.locale || "zh-CN"}）
                </div>
              </>
            )}

            {voiceState.state === "transcribing" && (
              <div style={{ fontSize: 14, color: "#94a3b8" }}>
                正在通过 Mac 语音识别转为文字并自动上屏...
              </div>
            )}

            {voiceState.state === "done" && (
              <div style={{ fontSize: 16, fontWeight: 600, color: "#e2e8f0", lineHeight: 1.45, maxHeight: 90, overflow: "hidden" }}>
                “{voiceState.text}”
              </div>
            )}

            {voiceState.state === "error" && (
              <div style={{ fontSize: 13, color: "#fca5a5" }}>
                {voiceState.error || "识别失败"}
              </div>
            )}
          </div>
        </div>
      )}

      {hud && (
        <div className="hud-overlay">
          <div style={{ fontSize: 18 }}>{hud.ok ? (hud.muted ? "🔇" : "✨") : "⚠️"}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>
              {hud.label || hud.message}
            </div>
            {typeof hud.volume === "number" && hud.volume >= 0 ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div className="hud-bar-track">
                  <div
                    className="hud-bar-fill"
                    style={{ width: `${hud.muted ? 0 : Math.min(100, Math.max(0, hud.volume))}%` }}
                  />
                </div>
                <span style={{ fontSize: 12, color: "#94a3b8" }}>
                  {hud.muted ? "静音" : `${hud.volume}%`}
                </span>
              </div>
            ) : (
              hud.message &&
              hud.message !== hud.label && (
                <div style={{ fontSize: 12, color: hud.ok ? "#94a3b8" : "#f87171" }}>
                  {hud.message}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
};
