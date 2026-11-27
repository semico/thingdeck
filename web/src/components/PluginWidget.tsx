import React, { useEffect, useRef, useState, useCallback } from "react";
import type {
  Action,
  CalendarEventInfo,
  DeckButton,
  NowPlayingInfo,
  PluginManifest,
  SystemStats,
  WeatherInfo,
} from "../types";

export interface RPCResponse {
  ok: boolean;
  status?: number;
  output?: string;
  error?: string;
}

export async function callMacRPC(payload: {
  kind: "shell" | "http";
  command?: string;
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<RPCResponse> {
  try {
    const res = await fetch("/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as RPCResponse;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "请求失败" };
  }
}

interface ParsedScriptData {
  title?: string;
  value: string;
  sub?: string;
  icon?: string;
  color?: string;
  progress?: number;
  error?: boolean;
}

function parseScriptOutput(res: RPCResponse, fallbackLabel: string): ParsedScriptData {
  if (!res.ok) {
    return {
      title: fallbackLabel,
      value: "--",
      sub: res.error || "执行失败",
      error: true,
    };
  }
  const raw = (res.output || "").trim();
  if (!raw) {
    return { title: fallbackLabel, value: "✓", sub: "无输出" };
  }
  if (raw.startsWith("{")) {
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      return {
        title: typeof obj.title === "string" && obj.title ? obj.title : fallbackLabel,
        value: obj.value !== undefined && obj.value !== null ? String(obj.value) : "--",
        sub: typeof obj.sub === "string" ? obj.sub : undefined,
        icon: typeof obj.icon === "string" ? obj.icon : undefined,
        color: typeof obj.color === "string" ? obj.color : undefined,
        progress: typeof obj.progress === "number" ? Math.max(0, Math.min(100, obj.progress)) : undefined,
      };
    } catch {
      // fall through to plain text
    }
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return {
    title: fallbackLabel,
    value: lines[0] || "--",
    sub: lines[1] || undefined,
  };
}

export const ScriptWidget: React.FC<{
  btn: DeckButton;
  posStyle: React.CSSProperties;
  isWide: boolean;
  isTall: boolean;
  onTrigger: (action: Action, label: string, key?: string) => void;
  slotKey: string;
}> = ({ btn, posStyle, isWide, isTall, onTrigger, slotKey }) => {
  const [data, setData] = useState<ParsedScriptData>({
    title: btn.label,
    value: "...",
    sub: "加载中",
  });

  const runFetch = useCallback(async () => {
    const cmd = (btn.scriptCommand || "").trim();
    if (!cmd) {
      setData({ title: btn.label, value: "--", sub: "未配置命令/URL" });
      return;
    }
    const mode = btn.scriptMode === "http" ? "http" : "shell";
    const res = await callMacRPC(
      mode === "http" ? { kind: "http", url: cmd, method: "GET" } : { kind: "shell", command: cmd },
    );
    setData(parseScriptOutput(res, btn.label));
  }, [btn.label, btn.scriptCommand, btn.scriptMode]);

  useEffect(() => {
    runFetch();
    const sec = Math.max(3, btn.scriptInterval || 15);
    const id = window.setInterval(runFetch, sec * 1000);
    return () => window.clearInterval(id);
  }, [runFetch, btn.scriptInterval]);

  const baseColor = data.color || btn.color || "#0f172a";
  const icon = data.icon || btn.icon || "⚡";

  return (
    <button
      className="deck-tile"
      style={
        {
          ...posStyle,
          background: `linear-gradient(155deg, ${baseColor}ee 0%, #090d16ee 100%)`,
          borderColor: data.error ? "rgba(248, 113, 113, 0.55)" : `${baseColor}cc`,
          "--tile-glow": `${baseColor}66`,
          alignItems: "flex-start",
          justifyContent: "space-between",
          padding: isWide ? "10px 14px" : "8px 10px",
          textAlign: "left",
        } as React.CSSProperties
      }
      onClick={() => {
        if (btn.action && btn.action.type !== "none") {
          onTrigger(btn.action, btn.label, slotKey);
        } else {
          runFetch();
        }
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", fontSize: 18, color: "rgba(255,255,255,0.85)", fontWeight: 700 }}>
        <span>{icon}</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {data.title || btn.label}
        </span>
      </div>
      <div
        style={{
          fontSize: isWide && isTall ? 54 : isWide ? 42 : 32,
          fontWeight: 800,
          color: data.error ? "#fca5a5" : "#fff",
          lineHeight: 1.1,
          width: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {data.value}
      </div>
      {typeof data.progress === "number" ? (
        <div className="widget-bar-bg" style={{ width: "100%", height: 7 }}>
          <div className="widget-bar-fill" style={{ width: `${data.progress}%`, background: "#fff" }} />
        </div>
      ) : (
        <div
          style={{
            fontSize: 16.5,
            color: data.error ? "#fca5a5" : "rgba(255,255,255,0.82)",
            width: "100%",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {data.sub || "点击刷新"}
        </div>
      )}
    </button>
  );
};

interface PluginMountHandle {
  update?: (ctx: Record<string, unknown>) => void;
  unmount?: () => void;
}

interface PluginModule {
  mount?: (el: HTMLElement, ctx: Record<string, unknown>) => void | (() => void) | PluginMountHandle;
  unmount?: () => void;
  default?: {
    mount?: (el: HTMLElement, ctx: Record<string, unknown>) => void | (() => void) | PluginMountHandle;
    unmount?: () => void;
  };
}

export const PluginWidget: React.FC<{
  btn: DeckButton;
  manifest?: PluginManifest;
  posStyle: React.CSSProperties;
  isWide: boolean;
  isTall: boolean;
  colSpan: number;
  rowSpan: number;
  stats: SystemStats | null;
  nowPlaying: NowPlayingInfo | null;
  weather: WeatherInfo | null;
  nextEvent: CalendarEventInfo | null;
  frontmostApp: string;
  onTrigger: (action: Action, label: string, key?: string) => void;
  slotKey: string;
}> = ({
  btn,
  manifest,
  posStyle,
  isWide,
  isTall,
  colSpan,
  rowSpan,
  stats,
  nowPlaying,
  weather,
  nextEvent,
  frontmostApp,
  onTrigger,
  slotKey,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<PluginMountHandle | null>(null);
  const [loadErr, setLoadErr] = useState<string>("");

  const buildCtx = useCallback(() => {
    const resolved: Record<string, unknown> = {};
    for (const f of manifest?.fields || []) {
      if (f.default !== undefined) resolved[f.key] = f.default;
    }
    Object.assign(resolved, btn.pluginConfig || {});

    return {
      config: resolved,
      label: btn.label,
      color: btn.color || manifest?.color || "#1e293b",
      isWide,
      isTall,
      colSpan,
      rowSpan,
      stats,
      nowPlaying,
      weather,
      nextEvent,
      frontmostApp,
      trigger: (action: Action, label?: string) => onTrigger(action, label || btn.label, slotKey),
      shell: (command: string) => callMacRPC({ kind: "shell", command }),
      fetch: (url: string, opts?: { method?: string; headers?: Record<string, string>; body?: string }) =>
        callMacRPC({ kind: "http", url, method: opts?.method || "GET", headers: opts?.headers, body: opts?.body }),
    };
  }, [
    manifest,
    btn.pluginConfig,
    btn.label,
    btn.color,
    isWide,
    isTall,
    colSpan,
    rowSpan,
    stats,
    nowPlaying,
    weather,
    nextEvent,
    frontmostApp,
    onTrigger,
    slotKey,
  ]);

  const ctxRef = useRef(buildCtx());
  ctxRef.current = buildCtx();

  const pluginId = btn.pluginId || "";
  const entry = manifest?.entry || "widget.js";
  const version = manifest?.version || "1";
  const cfgKey = JSON.stringify(btn.pluginConfig || {});

  useEffect(() => {
    let cancelled = false;
    let cleanupFn: (() => void) | null = null;
    handleRef.current = null;
    setLoadErr("");

    const el = hostRef.current;
    if (!el || !pluginId) return;
    el.innerHTML = "";

    const url = `/plugins/${encodeURIComponent(pluginId)}/${entry}?v=${encodeURIComponent(version)}`;
    (async () => {
      try {
        const mod = (await import(/* @vite-ignore */ url)) as PluginModule;
        if (cancelled || !hostRef.current) return;
        const target = mod.default?.mount ? mod.default : mod;
        if (typeof target.mount !== "function") {
          setLoadErr("插件缺少 mount(el, ctx)");
          return;
        }
        const ret = target.mount(hostRef.current, ctxRef.current);
        if (typeof ret === "function") {
          cleanupFn = ret;
        } else if (ret && typeof ret === "object") {
          handleRef.current = ret;
          if (typeof ret.unmount === "function") {
            cleanupFn = () => ret.unmount?.();
          }
        } else if (typeof target.unmount === "function") {
          cleanupFn = () => target.unmount?.();
        }
      } catch (err) {
        if (!cancelled) {
          setLoadErr(err instanceof Error ? err.message : "插件加载失败");
        }
      }
    })();

    return () => {
      cancelled = true;
      handleRef.current = null;
      if (cleanupFn) {
        try {
          cleanupFn();
        } catch {
          // ignore plugin unmount error
        }
      }
      if (el) el.innerHTML = "";
    };
  }, [pluginId, entry, version, cfgKey, isWide, isTall, colSpan, rowSpan]);

  useEffect(() => {
    if (handleRef.current?.update) {
      try {
        handleRef.current.update(ctxRef.current);
      } catch {
        // ignore plugin update error
      }
    }
  }, [stats, nowPlaying, weather, nextEvent, frontmostApp]);

  const baseColor = btn.color || manifest?.color || "#1e293b";

  return (
    <div
      className="deck-tile"
      style={
        {
          ...posStyle,
          background: `linear-gradient(155deg, ${baseColor}dd 0%, #090d16ee 100%)`,
          borderColor: `${baseColor}cc`,
          "--tile-glow": `${baseColor}66`,
          padding: 0,
          cursor: btn.action && btn.action.type !== "none" ? "pointer" : "default",
        } as React.CSSProperties
      }
      onClick={() => {
        if (btn.action && btn.action.type !== "none") {
          onTrigger(btn.action, btn.label, slotKey);
        }
      }}
    >
      {loadErr ? (
        <div style={{ padding: 10, textAlign: "center", fontSize: 12, color: "#fca5a5" }}>
          <div style={{ fontSize: 20, marginBottom: 4 }}>🧩</div>
          <div style={{ fontWeight: 700 }}>{btn.label || pluginId}</div>
          <div style={{ fontSize: 10, opacity: 0.85, marginTop: 2 }}>{loadErr}</div>
        </div>
      ) : (
        <div ref={hostRef} style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column" }} />
      )}
    </div>
  );
};
