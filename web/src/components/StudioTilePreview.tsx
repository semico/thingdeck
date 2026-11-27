import React from "react";
import { SVG_ICON_MAP } from "../icons";
import { PluginWidget, ScriptWidget } from "./PluginWidget";
import type {
  CalendarEventInfo,
  DeckButton,
  NowPlayingInfo,
  PluginManifest,
  SystemStats,
  WeatherInfo,
} from "../types";

export interface StudioLiveFeeds {
  stats: SystemStats | null;
  nowPlaying: NowPlayingInfo | null;
  weather: WeatherInfo | null;
  nextEvent: CalendarEventInfo | null;
  frontmostApp: string;
}

const noopTrigger = () => {};

export const StudioTilePreview: React.FC<{
  btn: DeckButton;
  cs: number;
  rs: number;
  now: Date;
  feeds: StudioLiveFeeds;
  pluginsMap: Record<string, PluginManifest>;
}> = ({ btn, cs, rs, now, feeds, pluginsMap }) => {
  const isWide = cs >= 2;
  const isTall = rs >= 2;
  const baseColor = btn.color || "#1e293b";

  // 1. Clock
  if (btn.widget === "clock") {
    const hm = now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
    const sec = String(now.getSeconds()).padStart(2, "0");
    const dateStr = now.toLocaleDateString("zh-CN", { month: "short", day: "numeric", weekday: "short" });
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: `linear-gradient(145deg, ${baseColor}ee 0%, #090d16ee 100%)`,
          padding: 6,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 3 }}>
          <span
            style={{
              fontSize: isWide && isTall ? 44 : isWide ? 34 : 22,
              fontWeight: 800,
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
              color: "#fff",
            }}
          >
            {hm}
          </span>
          {isWide && (
            <span style={{ fontSize: isTall ? 18 : 13, color: "#60a5fa", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              :{sec}
            </span>
          )}
        </div>
        <div style={{ fontSize: isWide ? 11 : 9, color: "#94a3b8", marginTop: 3 }}>{dateStr}</div>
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
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 6,
          padding: isWide ? "6px 10px" : "6px 7px",
          background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, color: "#e2e8f0" }}>
            <span>CPU</span>
            <span style={{ color: cpuColor }}>{feeds.stats ? `${cpu}%` : "--"}</span>
          </div>
          <div style={{ width: "100%", height: 5, borderRadius: 99, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, cpu)}%`, height: "100%", background: cpuColor }} />
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, color: "#e2e8f0" }}>
            <span>RAM</span>
            <span style={{ color: mem > 85 ? "#fb923c" : "#a78bfa" }}>
              {feeds.stats ? `${feeds.stats.memUsedGb.toFixed(1)}/${feeds.stats.memTotalGb.toFixed(0)}G` : "--"}
            </span>
          </div>
          <div style={{ width: "100%", height: 5, borderRadius: 99, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
            <div style={{ width: `${Math.min(100, mem)}%`, height: "100%", background: "linear-gradient(90deg, #8b5cf6, #c084fc)" }} />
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
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: isWide ? "row" : "column",
          alignItems: "center",
          justifyContent: isWide ? "space-between" : "center",
          gap: 4,
          padding: isWide ? "6px 10px" : "6px",
          background: `linear-gradient(155deg, ${pomoColor}dd 0%, ${pomoColor}55 100%)`,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: isWide ? "flex-start" : "center", gap: 2 }}>
          <span style={{ fontSize: 9, fontWeight: 700, padding: "1px 6px", borderRadius: 99, background: "rgba(255,255,255,0.2)", color: "#fff" }}>
            🍅 专注
          </span>
          <span style={{ fontSize: isWide && isTall ? 30 : isWide ? 24 : 18, fontWeight: 800, color: "#fff", fontVariantNumeric: "tabular-nums" }}>
            {mmss}
          </span>
        </div>
        {isWide && (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 9, padding: "3px 7px", borderRadius: 6, background: "rgba(255,255,255,0.22)", color: "#fff", fontWeight: 700 }}>
              ▶ 开始
            </span>
            <span style={{ fontSize: 8, padding: "2px 7px", borderRadius: 6, background: "rgba(0,0,0,0.22)", color: "#e2e8f0" }}>
              ↺ 重置
            </span>
          </div>
        )}
      </div>
    );
  }

  // 4. Media bar
  if (btn.widget === "media_bar") {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          padding: 6,
          background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}55 100%)`,
          pointerEvents: "none",
        }}
      >
        <span style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.85)" }}>🎵 {btn.label || "媒体控制"}</span>
        <div style={{ display: "flex", gap: 5, width: "100%", justifyContent: "center" }}>
          {["⏮️", "⏯️", "⏭️"].map((ic, i) => (
            <span
              key={i}
              style={{
                flex: i === 1 ? 1.2 : 1,
                maxWidth: 44,
                padding: "4px 0",
                borderRadius: 7,
                background: "rgba(255,255,255,0.16)",
                textAlign: "center",
                fontSize: 13,
              }}
            >
              {ic}
            </span>
          ))}
        </div>
      </div>
    );
  }

  // 5. Note
  if (btn.widget === "note") {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "flex-start",
          gap: 3,
          padding: "7px 9px",
          background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}66 100%)`,
          textAlign: "left",
          pointerEvents: "none",
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.85)" }}>
          {btn.icon || "📝"} {btn.label || "便签"}
        </div>
        <div
          style={{
            fontSize: 11,
            color: "#fff",
            fontWeight: 600,
            lineHeight: 1.3,
            overflow: "hidden",
            display: "-webkit-box",
            WebkitLineClamp: isTall ? 4 : 2,
            WebkitBoxOrient: "vertical",
          }}
        >
          {btn.noteText || "点击右侧编辑便签内容..."}
        </div>
      </div>
    );
  }

  // 6. Now Playing
  if (btn.widget === "now_playing") {
    const np = feeds.nowPlaying;
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "6px 8px",
          background: `linear-gradient(155deg, ${baseColor}dd 0%, #090d16ee 100%)`,
          textAlign: "left",
          pointerEvents: "none",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 9, color: "#86efac", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {np ? `${np.playing ? "▶ 正在播放" : "⏸ 已暂停"} · ${np.app}` : "🎧 未在播放"}
          </div>
          <div style={{ fontSize: isWide ? 12 : 10, fontWeight: 800, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {np?.title || "等待音乐播放"}
          </div>
          {np?.artist && (
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.7)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {np.artist}
            </div>
          )}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1fr", gap: 4 }}>
          {["⏮️", np?.playing ? "⏸️" : "▶️", "⏭️"].map((ic, i) => (
            <span key={i} style={{ padding: "2px 0", borderRadius: 5, background: "rgba(255,255,255,0.14)", textAlign: "center", fontSize: 10 }}>
              {ic}
            </span>
          ))}
        </div>
      </div>
    );
  }

  // 7. Weather
  if (btn.widget === "weather") {
    const wx = feeds.weather;
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: isWide ? "row" : "column",
          alignItems: "center",
          justifyContent: isWide ? "space-between" : "center",
          padding: isWide ? "6px 12px" : "6px",
          background: `linear-gradient(155deg, ${baseColor}dd 0%, #0c192cee 100%)`,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: isWide ? 26 : 20 }}>{wx?.icon || "🌤️"}</span>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: isWide ? 22 : 16, fontWeight: 800, lineHeight: 1, color: "#fff" }}>
              {wx ? `${wx.tempC}°` : "--°"}
            </div>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.75)", marginTop: 2 }}>{wx?.city || "获取天气..."}</div>
          </div>
        </div>
        {isWide && wx && (
          <div style={{ textAlign: "right", fontSize: 10, color: "#cbd5e1" }}>
            <div style={{ fontWeight: 700 }}>{wx.desc}</div>
            <div style={{ fontSize: 9, color: "#94a3b8" }}>体感 {wx.feelsLike}°C</div>
          </div>
        )}
      </div>
    );
  }

  // 8. Net & Battery
  if (btn.widget === "net_battery") {
    const fmtRate = (kbps: number | undefined) => {
      const v = kbps ?? 0;
      return v >= 1024 ? `${(v / 1024).toFixed(1)}M/s` : `${Math.round(v)}K/s`;
    };
    const bat = feeds.stats?.batteryPct ?? -1;
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 5,
          padding: "6px 9px",
          background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700 }}>
          <span style={{ color: "#38bdf8" }}>↓ {fmtRate(feeds.stats?.netDownKbps)}</span>
          <span style={{ color: "#a78bfa" }}>↑ {fmtRate(feeds.stats?.netUpKbps)}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontWeight: 700, color: "#e2e8f0" }}>
            <span>{feeds.stats?.batteryCharging ? "⚡ 充电" : "🔋 电池"}</span>
            <span style={{ color: "#4ade80" }}>{bat >= 0 ? `${bat}%` : "电源"}</span>
          </div>
          <div style={{ width: "100%", height: 5, borderRadius: 99, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
            <div style={{ width: `${bat >= 0 ? bat : 100}%`, height: "100%", background: "linear-gradient(90deg, #16a34a, #4ade80)" }} />
          </div>
        </div>
      </div>
    );
  }

  // 9. Calendar
  if (btn.widget === "calendar") {
    const ev = feeds.nextEvent;
    let sub = "今日暂无日程";
    if (ev) {
      const diffMin = Math.round((ev.startUnix - Math.floor(now.getTime() / 1000)) / 60);
      sub = diffMin <= 0 ? "正在进行中" : diffMin < 60 ? `${diffMin} 分钟后` : `${Math.floor(diffMin / 60)}h ${diffMin % 60}m 后`;
    }
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "7px 9px",
          background: `linear-gradient(155deg, ${baseColor}dd 0%, #111827ee 100%)`,
          textAlign: "left",
          pointerEvents: "none",
        }}
      >
        <div style={{ fontSize: 9, color: "#c7d2fe", fontWeight: 700 }}>🗓️ 下一场日程</div>
        <div style={{ fontSize: isWide ? 12 : 10, fontWeight: 800, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {ev?.title || "暂无日程"}
        </div>
        <div style={{ fontSize: 10, color: "#93c5fd", fontWeight: 600 }}>{sub}</div>
      </div>
    );
  }

  // 10. Live Script / API Data Card
  if (btn.widget === "script") {
    return (
      <div style={{ width: "100%", height: "100%", pointerEvents: "none", overflow: "hidden", position: "relative" }}>
        <div style={{ width: "145%", height: "145%", transform: "scale(0.69)", transformOrigin: "top left", display: "flex" }}>
          <ScriptWidget
            btn={btn}
            posStyle={{ flex: 1, borderRadius: 0, border: "none" }}
            isWide={isWide}
            isTall={isTall}
            onTrigger={noopTrigger}
            slotKey={`studio-${btn.id}`}
          />
        </div>
      </div>
    );
  }

  // 11. Live Plugin Widget
  if (btn.widget === "plugin") {
    return (
      <div style={{ width: "100%", height: "100%", pointerEvents: "none", overflow: "hidden", position: "relative" }}>
        <div style={{ width: "135%", height: "135%", transform: "scale(0.74)", transformOrigin: "top left", display: "flex" }}>
          <PluginWidget
            btn={btn}
            manifest={btn.pluginId ? pluginsMap[btn.pluginId] : undefined}
            posStyle={{ flex: 1, borderRadius: 0, border: "none" }}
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
        </div>
      </div>
    );
  }

  // 12. Standard Action Tile
  const svgDef = btn.iconSvg ? SVG_ICON_MAP[btn.iconSvg] : undefined;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: isWide && !isTall ? "row" : "column",
        alignItems: "center",
        justifyContent: "center",
        gap: isWide && !isTall ? 8 : 3,
        padding: "4px 5px",
        background: `linear-gradient(155deg, ${baseColor}dd 0%, ${baseColor}77 100%)`,
        pointerEvents: "none",
      }}
    >
      {btn.iconImage ? (
        <img src={btn.iconImage} alt={btn.label} style={{ width: 28, height: 28, borderRadius: 7, objectFit: "contain" }} />
      ) : svgDef ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ width: isWide && isTall ? 32 : 22, height: isWide && isTall ? 32 : 22, color: "#fff", flexShrink: 0 }}
        >
          {svgDef.paths.map((d, pi) => (
            <path key={pi} d={d} />
          ))}
        </svg>
      ) : (
        <span style={{ fontSize: isWide && isTall ? 32 : 22, lineHeight: 1 }}>{btn.icon || "🔘"}</span>
      )}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: isWide && !isTall ? "flex-start" : "center",
          textAlign: isWide && !isTall ? "left" : "center",
          minWidth: 0,
          width: isWide && !isTall ? undefined : "100%",
        }}
      >
        <span
          style={{
            fontSize: isWide ? 14 : 12,
            fontWeight: 700,
            color: "#fff",
            width: "100%",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {btn.label}
        </span>
        {btn.subtitle && (
          <span
            style={{
              fontSize: 9.5,
              color: "rgba(255,255,255,0.78)",
              width: "100%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {btn.subtitle}
          </span>
        )}
      </div>
    </div>
  );
};
