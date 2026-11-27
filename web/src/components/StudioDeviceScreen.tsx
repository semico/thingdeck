import React, { useEffect, useRef, useState } from "react";
import { SVG_ICON_MAP } from "../icons";
import { useI18n } from "../i18n";
import { PluginWidget, ScriptWidget } from "./PluginWidget";
import {
  DEFAULT_DIAL,
  DEFAULT_LAYOUT,
  computeCoveredSlots,
  type CalendarEventInfo,
  type DeckConfig,
  type DeckPage,
  type NowPlayingInfo,
  type PluginManifest,
  type SystemStats,
  type WeatherInfo,
} from "../types";

export interface StudioLiveFeeds {
  agentOnline: boolean;
  transport: string;
  frontmostApp: string;
  stats: SystemStats | null;
  nowPlaying: NowPlayingInfo | null;
  weather: WeatherInfo | null;
  nextEvent: CalendarEventInfo | null;
}

const noopTrigger = () => {};

const PreviewSparkline: React.FC<{ color: string; cpu: number }> = ({ color, cpu }) => {
  const base = Math.max(8, Math.min(92, cpu || 25));
  const pts = [base * 0.7, base * 0.85, base * 0.78, base * 0.95, base * 0.9, base * 1.05, base];
  const w = 160;
  const h = 40;
  const step = w / (pts.length - 1);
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

export const StudioDeviceScreen: React.FC<{
  config: DeckConfig;
  activePage: DeckPage;
  inSmartPage: boolean;
  selectedSlot: string | null;
  dragOverSlot: string | null;
  now: Date;
  feeds: StudioLiveFeeds;
  pluginsMap: Record<string, PluginManifest>;
  onSelectSlot: (slot: string) => void;
  onDragOverSlot: (slot: string | null) => void;
  onDropOnSlot: (slot: string, e: React.DragEvent) => void;
  onSelectPage: (pageId: string) => void;
  onSelectSmart: () => void;
}> = ({
  config,
  activePage,
  inSmartPage,
  selectedSlot,
  dragOverSlot,
  now,
  feeds,
  pluginsMap,
  onSelectSlot,
  onDragOverSlot,
  onDropOnSlot,
  onSelectPage,
  onSelectSmart,
}) => {
  const { t, meta } = useI18n();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState({ x: 0.475, y: 0.49 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setScale({ x: rect.width / 800, y: rect.height / 480 });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const totalSlots = activePage.cols * activePage.rows;
  const covered = computeCoveredSlots(activePage);
  const gpb = config.globalPhysicalButtons || {};
  const resolvePhys = (key: string) => activePage.physicalButtonOverrides?.[key] || gpb[key];
  const effectiveDial = activePage.dialOverride || config.globalDial || activePage.dial || DEFAULT_DIAL;
  const layout = { ...DEFAULT_LAYOUT, ...(config.settings.layout || {}) };
  const showPageTitle = config.settings.showPageTitle !== false;
  const showTopLabels = config.settings.showTopLabels !== false;
  const showRightLabels = config.settings.showRightLabels !== false;
  const showBottomStats = config.settings.showBottomStats !== false;
  const themeClass = `theme-${config.settings.theme || "midnight"}`;
  const radiusClass = `radius-${config.settings.tileRadius || "rounded"}`;

  const clockHM = now.toLocaleTimeString(meta.dateLocale, { hour: "2-digit", minute: "2-digit", hour12: false });
  const clockSec = String(now.getSeconds()).padStart(2, "0");
  const dateStr = now.toLocaleDateString(meta.dateLocale, { month: "long", day: "numeric", weekday: "short" });

  return (
    <div ref={wrapRef} style={{ width: "100%", height: "100%", position: "relative", overflow: "hidden" }}>
      <div
        className={`device-root ${themeClass} ${radiusClass}`}
        style={{
          width: 800,
          height: 480,
          position: "absolute",
          left: 0,
          top: 0,
          transformOrigin: "top left",
          transform: `scale(${scale.x}, ${scale.y})`,
          paddingTop: showTopLabels ? layout.padTop : Math.max(layout.padTop, 20),
          paddingBottom: layout.padBottom,
        }}
      >
        {/* Top 4 borderless labels (1:1 with Car Thing) */}
        {showTopLabels && (
          <div className="device-top-phys" style={{ height: layout.topBarHeight }}>
            {["1", "2", "3", "4"].map((k) => {
              const pb = resolvePhys(k);
              return (
                <div key={k} className="device-phys-pill">
                  <span>{pb?.label || ""}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Main body row: Left (Bento grid + Bottom bar) + Right vertical rail */}
        <div
          className="device-body-row"
          style={{
            gridTemplateColumns: `1fr ${layout.rightWidth}px`,
            paddingLeft: layout.padLeft,
            paddingRight: layout.padRight,
          }}
        >
          <div className="device-left-col">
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
                const slot = String(idx);
                const c0 = idx % activePage.cols;
                const r0 = Math.floor(idx / activePage.cols);
                const btn = activePage.buttons?.[slot];
                const cs = btn ? Math.max(1, Math.min(btn.colSpan || 1, activePage.cols - c0)) : 1;
                const rs = btn ? Math.max(1, Math.min(btn.rowSpan || 1, activePage.rows - r0)) : 1;
                const isWide = cs >= 2;
                const isTall = rs >= 2;
                const isSel = selectedSlot === slot;
                const isDrag = dragOverSlot === slot;
                const posStyle: React.CSSProperties = {
                  gridColumn: `${c0 + 1} / span ${cs}`,
                  gridRow: `${r0 + 1} / span ${rs}`,
                };

                const slotWrapClass = `studio-device-slot ${isSel ? "selected" : ""} ${isDrag ? "drag-over" : ""}`;

                if (!btn) {
                  return (
                    <div
                      key={slot}
                      className={`deck-tile empty ${slotWrapClass}`}
                      style={posStyle}
                      onClick={() => onSelectSlot(slot)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        onDragOverSlot(slot);
                      }}
                      onDragLeave={() => onDragOverSlot(null)}
                      onDrop={(e) => onDropOnSlot(slot, e)}
                    >
                      <span style={{ fontSize: 16, color: "#475569", fontWeight: 600 }}>{t("device.dropWidget")}</span>
                    </div>
                  );
                }

                const baseColor = btn.color || "#1e293b";

                const renderTileContent = () => {
                  // 1. Clock
                  if (btn.widget === "clock") {
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(145deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                            borderColor: "rgba(148, 163, 184, 0.25)",
                            "--tile-glow": "rgba(148, 163, 184, 0.3)",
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

                  // 2. CPU / RAM
                  if (btn.widget === "cpu_mem") {
                    const cpu = Math.round(feeds.stats?.cpu ?? 0);
                    const mem = Math.round(feeds.stats?.memPct ?? 0);
                    const cpuColor = cpu > 80 ? "#f87171" : cpu > 50 ? "#fbbf24" : "#38bdf8";
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                            borderColor: "rgba(56, 189, 248, 0.4)",
                            "--tile-glow": "rgba(56, 189, 248, 0.35)",
                            padding: isWide ? "10px 14px" : "8px",
                          } as React.CSSProperties
                        }
                      >
                        <div className="widget-stat-wrap" style={{ gap: isWide ? 5 : 7 }}>
                          <div className="widget-stat-row">
                            <div className="widget-stat-head" style={{ fontSize: isWide ? 19 : 17 }}>
                              <span>CPU</span>
                              <span style={{ color: cpuColor }}>{feeds.stats ? `${cpu}%` : "--"}</span>
                            </div>
                            {isWide ? (
                              <PreviewSparkline color={cpuColor} cpu={cpu} />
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
                                {feeds.stats ? `${feeds.stats.memUsedGb.toFixed(1)}/${feeds.stats.memTotalGb.toFixed(0)}G` : "--"}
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
                      </div>
                    );
                  }

                  // 3. Pomodoro
                  if (btn.widget === "pomodoro") {
                    const mins = btn.pomodoroWorkMin || 25;
                    const mmss = `${String(mins).padStart(2, "0")}:00`;
                    const pomoColor = btn.color || "#dc2626";
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${pomoColor}dd 0%, ${pomoColor}55 100%)`,
                            borderColor: `${pomoColor}ee`,
                            "--tile-glow": `${pomoColor}66`,
                            flexDirection: isWide ? "row" : "column",
                            justifyContent: isWide ? "space-between" : "center",
                            padding: isWide ? "12px 16px" : "8px",
                          } as React.CSSProperties
                        }
                      >
                        <div style={{ display: "flex", flexDirection: "column", alignItems: isWide ? "flex-start" : "center", gap: 5, flex: isWide ? 1 : undefined }}>
                          <div className="pomo-badge">{t("device.pomoFocus")} · {t("device.pomoPaused")}</div>
                          <div className="pomo-time" style={{ fontSize: isWide ? (isTall ? 48 : 38) : 34 }}>
                            {mmss}
                          </div>
                          {isWide && (
                            <div className="widget-bar-bg" style={{ width: "92%", height: 6 }}>
                              <div className="widget-bar-fill" style={{ width: "35%", background: "#fff" }} />
                            </div>
                          )}
                        </div>
                        {isWide && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ padding: "8px 13px", borderRadius: 10, background: "rgba(255,255,255,0.22)", color: "#fff", fontWeight: 700, fontSize: 13 }}>
                              {t("device.pomoStart")}
                            </div>
                            <div style={{ padding: "6px 13px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(0,0,0,0.22)", color: "#e2e8f0", fontWeight: 600, fontSize: 11 }}>
                              {t("device.pomoReset")}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }

                  // 4. Media bar
                  if (btn.widget === "media_bar") {
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}55 100%)`,
                            borderColor: `${baseColor}cc`,
                            "--tile-glow": `${baseColor}66`,
                            padding: "10px 14px",
                            gap: 10,
                          } as React.CSSProperties
                        }
                      >
                        <div style={{ fontSize: 14, fontWeight: 700, color: "rgba(255,255,255,0.88)" }}>
                          🎵 {btn.label || "媒体控制"}
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1fr", gap: 8, width: "100%" }}>
                          {["⏮️", "⏯️", "⏭️"].map((ic, i) => (
                            <div
                              key={i}
                              style={{
                                padding: "10px 0",
                                borderRadius: 12,
                                border: "1px solid rgba(255,255,255,0.18)",
                                background: "rgba(255,255,255,0.14)",
                                textAlign: "center",
                                fontSize: 22,
                              }}
                            >
                              {ic}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  // 5. Note
                  if (btn.widget === "note") {
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}66 100%)`,
                            borderColor: `${baseColor}cc`,
                            "--tile-glow": `${baseColor}66`,
                            alignItems: "flex-start",
                            justifyContent: "flex-start",
                            padding: "12px 14px",
                            textAlign: "left",
                          } as React.CSSProperties
                        }
                      >
                        <div style={{ fontSize: 14, fontWeight: 700, color: "rgba(255,255,255,0.85)" }}>
                          {btn.icon || "📝"} {btn.label || "便签"}
                        </div>
                        <div style={{ fontSize: isWide ? 18 : 15, color: "#fff", fontWeight: 600, lineHeight: 1.4, marginTop: 4 }}>
                          {btn.noteText || "点击右侧编辑便签内容..."}
                        </div>
                      </div>
                    );
                  }

                  // 6. Now Playing (1:1 Apple-style layout)
                  if (btn.widget === "now_playing") {
                    const np = feeds.nowPlaying;
                    const progressPct =
                      np?.duration && np.duration > 0
                        ? Math.max(0, Math.min(100, ((np.elapsed || 0) / np.duration) * 100))
                        : 48;
                    const isHorizontal = isWide && !isTall;
                    const iconSz = isTall ? 28 : 22;

                    const renderControls = () => (
                      <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", justifyContent: "space-around", width: "100%", padding: isTall ? "2px 8px 0" : "0 4px", color: "#fff" }}>
                        <svg width={iconSz} height={iconSz} viewBox="0 0 24 24" fill="currentColor">
                          <path d="M11.5 12L21 5.5v13L11.5 12zM2 12l9.5-6.5v13L2 12z" />
                        </svg>
                        {np?.playing ? (
                          <svg width={iconSz + 4} height={iconSz + 4} viewBox="0 0 24 24" fill="currentColor">
                            <rect x="6" y="4" width="4.5" height="16" rx="1.5" />
                            <rect x="13.5" y="4" width="4.5" height="16" rx="1.5" />
                          </svg>
                        ) : (
                          <svg width={iconSz + 4} height={iconSz + 4} viewBox="0 0 24 24" fill="currentColor">
                            <path d="M7 4.5v15l12.5-7.5L7 4.5z" />
                          </svg>
                        )}
                        <svg width={iconSz} height={iconSz} viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12.5 12L3 5.5v13L12.5 12zM22 12l-9.5-6.5v13L22 12z" />
                        </svg>
                      </div>
                    );

                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}ee 0%, #1e1b4bee 100%)`,
                            borderColor: "rgba(255, 255, 255, 0.14)",
                            "--tile-glow": `${baseColor}66`,
                            padding: isTall ? "14px 16px 12px" : "10px 14px",
                            justifyContent: "space-between",
                            alignItems: "center",
                            position: "relative",
                            overflow: "hidden",
                            gap: isTall ? 8 : 6,
                          } as React.CSSProperties
                        }
                      >
                        {np?.artwork && (
                          <div
                            style={{
                              position: "absolute",
                              inset: -16,
                              backgroundImage: `url(${np.artwork})`,
                              backgroundSize: "cover",
                              backgroundPosition: "center",
                              filter: "blur(26px) brightness(0.42) saturate(1.35)",
                              pointerEvents: "none",
                            }}
                          />
                        )}
                        {isHorizontal ? (
                          <div style={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: 14, width: "100%", height: "100%", minWidth: 0 }}>
                            {np?.artwork ? (
                              <img src={np.artwork} alt={np.title} style={{ height: "100%", aspectRatio: "1 / 1", maxHeight: 132, borderRadius: 14, objectFit: "cover", flexShrink: 0, boxShadow: "0 8px 20px rgba(0,0,0,0.4)" }} />
                            ) : (
                              <div style={{ height: "100%", aspectRatio: "1 / 1", maxHeight: 132, borderRadius: 14, background: "rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, flexShrink: 0 }}>
                                🎧
                              </div>
                            )}
                            <div style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "center" }}>
                              <div style={{ width: "100%", textAlign: "center", minWidth: 0 }}>
                                <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {np?.title || t("device.npWaiting")}
                                </div>
                                {np?.artist && (
                                  <div style={{ fontSize: 16, color: "rgba(255,255,255,0.75)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
                                    {np.artist}
                                  </div>
                                )}
                              </div>
                              <div style={{ width: "100%", height: 6, borderRadius: 999, background: "rgba(255,255,255,0.2)", overflow: "hidden" }}>
                                <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 999, background: "#ffffff" }} />
                              </div>
                              {renderControls()}
                            </div>
                          </div>
                        ) : (
                          <>
                            {isTall && (
                              <div style={{ position: "relative", zIndex: 1, flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", width: "100%" }}>
                                {np?.artwork ? (
                                  <img src={np.artwork} alt={np.title} style={{ height: "100%", maxHeight: 190, aspectRatio: "1 / 1", borderRadius: 16, objectFit: "cover", boxShadow: "0 10px 26px rgba(0,0,0,0.45)" }} />
                                ) : (
                                  <div style={{ height: "100%", maxHeight: 180, aspectRatio: "1 / 1", borderRadius: 16, background: "rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 48 }}>
                                    🎧
                                  </div>
                                )}
                              </div>
                            )}
                            <div style={{ position: "relative", zIndex: 1, width: "100%", textAlign: "center", minWidth: 0 }}>
                              <div style={{ fontSize: isTall ? 24 : 18, fontWeight: 800, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {np?.title || t("device.npWaiting")}
                              </div>
                              {np?.artist && (
                                <div style={{ fontSize: isTall ? 18 : 14, color: "rgba(255,255,255,0.78)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
                                  {np.artist}
                                </div>
                              )}
                            </div>
                            <div style={{ position: "relative", zIndex: 1, width: "100%", height: 7, borderRadius: 999, background: "rgba(255,255,255,0.22)", overflow: "hidden" }}>
                              <div style={{ width: `${progressPct}%`, height: "100%", borderRadius: 999, background: "#ffffff" }} />
                            </div>
                            {renderControls()}
                          </>
                        )}
                      </div>
                    );
                  }

                  // 7. Weather
                  if (btn.widget === "weather") {
                    const wx = feeds.weather;
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}dd 0%, #0c192cee 100%)`,
                            borderColor: "rgba(56, 189, 248, 0.4)",
                            "--tile-glow": "rgba(56, 189, 248, 0.35)",
                            flexDirection: isWide ? "row" : "column",
                            justifyContent: isWide ? "space-between" : "center",
                            padding: isWide ? "12px 18px" : "8px",
                          } as React.CSSProperties
                        }
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{ fontSize: isWide ? 42 : 30 }}>{wx?.icon || "🌤️"}</span>
                          <div style={{ textAlign: "left" }}>
                            <div style={{ fontSize: isWide ? 52 : 36, fontWeight: 800, lineHeight: 1 }}>
                              {wx ? `${wx.tempC}°` : "--°"}
                            </div>
                            <div style={{ fontSize: 17, color: "rgba(255,255,255,0.85)", marginTop: 3 }}>
                              {wx?.city || t("device.weatherLoading")}
                            </div>
                          </div>
                        </div>
                        {isWide && wx && (
                          <div style={{ textAlign: "right", fontSize: 18, color: "#e2e8f0" }}>
                            <div style={{ fontWeight: 700 }}>{wx.desc}</div>
                            <div style={{ fontSize: 16, color: "#94a3b8", marginTop: 2 }}>{t("device.weatherFeels", { t: wx.feelsLike })}</div>
                          </div>
                        )}
                      </div>
                    );
                  }

                  // 8. Net & Battery
                  if (btn.widget === "net_battery") {
                    const fmtRate = (kbps: number | undefined) => {
                      const v = kbps ?? 0;
                      return v >= 1024 ? `${(v / 1024).toFixed(1)} MB/s` : `${Math.round(v)} KB/s`;
                    };
                    const bat = feeds.stats?.batteryPct ?? -1;
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
                            borderColor: "rgba(56, 189, 248, 0.35)",
                            "--tile-glow": "rgba(56, 189, 248, 0.3)",
                            padding: "10px 14px",
                          } as React.CSSProperties
                        }
                      >
                        <div className="widget-stat-wrap" style={{ gap: 6 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: isWide ? 19 : 16.5, fontWeight: 700 }}>
                            <span style={{ color: "#38bdf8" }}>↓ {fmtRate(feeds.stats?.netDownKbps)}</span>
                            <span style={{ color: "#a78bfa" }}>↑ {fmtRate(feeds.stats?.netUpKbps)}</span>
                          </div>
                          <div className="widget-stat-row">
                            <div className="widget-stat-head" style={{ fontSize: 18 }}>
                              <span>{feeds.stats?.batteryCharging ? t("device.charging") : t("device.battery")}</span>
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

                  // 9. Calendar
                  if (btn.widget === "calendar") {
                    const ev = feeds.nextEvent;
                    let countdownText = t("device.calNoUpcoming");
                    let timeStr = "";
                    if (ev) {
                      const diffMin = Math.round((ev.startUnix - Math.floor(now.getTime() / 1000)) / 60);
                      if (diffMin <= 0) countdownText = t("device.calOngoing");
                      else if (diffMin < 60) countdownText = t("device.calInMin", { m: diffMin });
                      else countdownText = t("device.calInHourMin", { h: Math.floor(diffMin / 60), m: diffMin % 60 });
                      timeStr = new Date(ev.startUnix * 1000).toLocaleTimeString(meta.dateLocale, {
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      });
                    }
                    return (
                      <div
                        className="deck-tile"
                        style={
                          {
                            width: "100%",
                            height: "100%",
                            background: `linear-gradient(155deg, ${baseColor}dd 0%, #111827ee 100%)`,
                            borderColor: `${baseColor}cc`,
                            "--tile-glow": `${baseColor}66`,
                            alignItems: "flex-start",
                            justifyContent: "space-between",
                            padding: "12px 14px",
                            textAlign: "left",
                          } as React.CSSProperties
                        }
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 16.5, color: "#c7d2fe", fontWeight: 700 }}>
                          <span>{t("device.calNext")}</span>
                          <span>{timeStr}</span>
                        </div>
                        <div style={{ fontSize: isWide ? 25 : 19.5, fontWeight: 800, color: "#fff", width: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {ev?.title || t("device.calNone")}
                        </div>
                        <div style={{ fontSize: 18, color: "#93c5fd", fontWeight: 600 }}>{countdownText}</div>
                      </div>
                    );
                  }

                  // 10. Script / API Data Card (1:1 live)
                  if (btn.widget === "script") {
                    return (
                      <ScriptWidget
                        btn={btn}
                        posStyle={{ width: "100%", height: "100%" }}
                        isWide={isWide}
                        isTall={isTall}
                        onTrigger={noopTrigger}
                        slotKey={`studio-${btn.id}`}
                      />
                    );
                  }

                  // 11. Plugin Widget (1:1 live)
                  if (btn.widget === "plugin") {
                    return (
                      <PluginWidget
                        btn={btn}
                        manifest={btn.pluginId ? pluginsMap[btn.pluginId] : undefined}
                        posStyle={{ width: "100%", height: "100%" }}
                        isWide={isWide}
                        isTall={isTall}
                        colSpan={cs}
                        rowSpan={rs}
                        stats={feeds.stats}
                        nowPlaying={feeds.nowPlaying}
                        weather={feeds.weather}
                        nextEvent={feeds.nextEvent}
                        frontmostApp={feeds.frontmostApp}
                        onTrigger={noopTrigger}
                        slotKey={`studio-plugin-${btn.id}`}
                      />
                    );
                  }

                  // 12. Standard Action Tile (1:1 with DevicePanel, including Icon-Only mode)
                  const svgDef = btn.iconSvg ? SVG_ICON_MAP[btn.iconSvg] : undefined;
                  const showLabel = btn.showLabel !== false && Boolean(btn.label);
                  const showSub = btn.showSubtitle !== false && Boolean(btn.subtitle);
                  const isIconOnly = !showLabel && !showSub;
                  return (
                    <div
                      className="deck-tile"
                      style={
                        {
                          width: "100%",
                          height: "100%",
                          background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}77 100%)`,
                          borderColor: `${baseColor}cc`,
                          "--tile-glow": `${baseColor}66`,
                          flexDirection: !isIconOnly && isWide && !isTall ? "row" : "column",
                          gap: !isIconOnly && isWide && !isTall ? 12 : 5,
                          padding: isIconOnly ? 2 : undefined,
                        } as React.CSSProperties
                      }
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
                    </div>
                  );
                };

                return (
                  <div
                    key={slot}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("application/x-cardock-slot", slot)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      onDragOverSlot(slot);
                    }}
                    onDragLeave={() => onDragOverSlot(null)}
                    onDrop={(e) => onDropOnSlot(slot, e)}
                    onClick={() => onSelectSlot(slot)}
                    className={slotWrapClass}
                    style={{ ...posStyle, position: "relative", minWidth: 0, minHeight: 0, cursor: "pointer" }}
                  >
                    <div style={{ width: "100%", height: "100%", pointerEvents: "none" }}>{renderTileContent()}</div>
                    <span className="studio-span-badge" style={{ fontSize: 14, padding: "2px 8px" }}>
                      {cs}×{rs}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Bottom bar (1:1 with Car Thing) */}
            <div className="device-bottom-sys" style={{ height: layout.bottomBarHeight }}>
              <div className="sys-group" style={{ maxWidth: "33%", overflow: "hidden" }}>
                <span
                  className={`status-dot ${!feeds.agentOnline ? "offline" : feeds.transport === "bluetooth" ? "bt" : "online"}`}
                  style={{ flexShrink: 0 }}
                />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {!feeds.agentOnline
                    ? t("device.waitingMac")
                    : `${feeds.transport === "bluetooth" ? t("device.bt") : t("device.usb")}${feeds.frontmostApp ? ` · ${feeds.frontmostApp}` : ""}`}
                </span>
              </div>

              <div className="device-center-pager">
                {showPageTitle && (
                  <div className={`device-page-title ${inSmartPage ? "smart" : ""}`}>
                    {inSmartPage
                      ? `${activePage.icon || "✨"} ${activePage.name}`
                      : `${activePage.icon ? `${activePage.icon} ` : ""}${activePage.name}`}
                  </div>
                )}
                <div className="page-dots">
                  {config.settings.smartPageEnabled !== false && (
                    <div
                      className={`page-dot smart-dot ${inSmartPage ? "active" : ""}`}
                      onClick={onSelectSmart}
                    />
                  )}
                  {config.pages.map((p) => {
                    const isAct = !inSmartPage && p.id === activePage.id;
                    return (
                      <div
                        key={p.id}
                        className={`page-dot ${isAct ? "active" : ""}`}
                        onClick={() => onSelectPage(p.id)}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="sys-group">
                {showBottomStats && feeds.stats && (
                  <span style={{ color: "#94a3b8" }}>
                    CPU {Math.round(feeds.stats.cpu)}% · RAM {Math.round(feeds.stats.memPct)}%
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

          {/* Right vertical rail (1:1 with Car Thing) */}
          <div
            className="device-right-rail"
            style={{ gap: layout.railGap, paddingBottom: layout.railBottom }}
          >
            {showRightLabels && <div className="rail-tag">{effectiveDial?.label || ""}</div>}
            {showRightLabels && <div className="rail-tag">{resolvePhys("back")?.label || ""}</div>}
          </div>
        </div>
      </div>
    </div>
  );
};
