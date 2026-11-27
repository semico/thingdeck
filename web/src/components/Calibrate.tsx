import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { DEFAULT_LAYOUT, type DeckConfig, type LayoutTuning } from "../types";

const SLIDERS: { key: keyof Required<LayoutTuning>; label: string; min: number; max: number }[] = [
  { key: "rightWidth", label: "右侧安全栏宽度 (避开大旋钮)", min: 16, max: 140 },
  { key: "padLeft", label: "内容区左边距", min: 0, max: 40 },
  { key: "padRight", label: "屏幕最右外边距", min: 0, max: 30 },
  { key: "padTop", label: "屏幕顶边距", min: 0, max: 24 },
  { key: "padBottom", label: "屏幕底边距", min: 0, max: 24 },
  { key: "topBarHeight", label: "顶部 4 键标注高度", min: 16, max: 48 },
  { key: "bottomBarHeight", label: "底部系统栏高度", min: 16, max: 48 },
  { key: "gridGap", label: "网格格子间距", min: 2, max: 20 },
  { key: "railGap", label: "右侧竖排两标签间距", min: 4, max: 80 },
  { key: "railBottom", label: "右侧竖排标签距底部", min: 0, max: 80 },
];

export const Calibrate: React.FC = () => {
  const { t } = useI18n();
  const [config, setConfig] = useState<DeckConfig | null>(null);
  const [layout, setLayout] = useState<Required<LayoutTuning>>(DEFAULT_LAYOUT);
  const [status, setStatus] = useState("已连接，拖动滑块即可实时在 Car Thing 屏幕上生效");
  const [copied, setCopied] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((cfg: DeckConfig) => {
        setConfig(cfg);
        setLayout({ ...DEFAULT_LAYOUT, ...(cfg.settings.layout || {}) });
      })
      .catch(() => setStatus("❌ 无法加载 Car Thing 配置"));
  }, []);

  const pushLayout = (nextLayout: Required<LayoutTuning>) => {
    setLayout(nextLayout);
    if (!config) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setStatus("同步中...");
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const updated: DeckConfig = {
          ...config,
          settings: { ...config.settings, layout: nextLayout },
        };
        const res = await fetch("/api/config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updated),
        });
        if (!res.ok) throw new Error();
        const saved: DeckConfig = await res.json();
        setConfig(saved);
        setStatus("✅ 已实时同步到 Car Thing 屏幕");
      } catch {
        setStatus("❌ 同步失败");
      }
    }, 120);
  };

  // Real-time 5x3 cell dimension calculator (800x480 screen)
  const gridW = 800 - layout.padLeft - layout.padRight - layout.rightWidth - 6;
  const gridH = 480 - layout.padTop - layout.padBottom - layout.topBarHeight - layout.bottomBarHeight - 14;
  const cell5x3W = (gridW - layout.gridGap * 4) / 5;
  const cell5x3H = (gridH - layout.gridGap * 2) / 3;
  const ratio = cell5x3H > 0 ? cell5x3W / cell5x3H : 1;

  const copyValues = () => {
    const text = JSON.stringify(layout, null, 2);
    navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div style={{ minHeight: "100vh", background: "#0b0e14", color: "#f1f5f9", padding: "24px 28px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800 }}>{t("cal.title")}</h1>
            <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{status}</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <a href="/studio" className="btn" style={{ textDecoration: "none" }}>
              {t("cal.backStudio")}
            </a>
            <button className="btn" onClick={() => pushLayout(DEFAULT_LAYOUT)}>
              {t("cal.reset")}
            </button>
            <button className="btn btn-primary" onClick={copyValues}>
              {copied ? t("cal.copied") : t("cal.copyJson")}
            </button>
          </div>
        </div>

        {/* Live 5x3 metric banner */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 12,
            background: "#131823",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 14,
            padding: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>内容区可用尺寸</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {Math.round(gridW)} × {Math.round(gridH)} px
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>5×3 单格尺寸</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2, color: "#38bdf8" }}>
              {cell5x3W.toFixed(1)} × {cell5x3H.toFixed(1)} px
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>5×3 宽高比（1.00 = 正方形）</div>
            <div
              style={{
                fontSize: 18,
                fontWeight: 700,
                marginTop: 2,
                color: Math.abs(ratio - 1) < 0.05 ? "#4ade80" : "#fbbf24",
              }}
            >
              {ratio.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Sliders */}
        <div
          style={{
            background: "#131823",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 14,
            padding: 18,
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "14px 24px",
          }}
        >
          {SLIDERS.map((s) => (
            <div key={s.key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span style={{ color: "#cbd5e1", fontWeight: 600 }}>{s.label}</span>
                <span style={{ color: "#60a5fa", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                  {layout[s.key]} px
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={layout[s.key]}
                  style={{ flex: 1 }}
                  onChange={(e) => pushLayout({ ...layout, [s.key]: Number(e.target.value) })}
                />
                <input
                  type="number"
                  min={s.min}
                  max={s.max}
                  value={layout[s.key]}
                  style={{
                    width: 56,
                    background: "#0d111a",
                    border: "1px solid rgba(255,255,255,0.14)",
                    borderRadius: 6,
                    color: "#fff",
                    padding: "3px 6px",
                    fontSize: 12,
                  }}
                  onChange={(e) => pushLayout({ ...layout, [s.key]: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
          ))}
        </div>

        <pre
          style={{
            background: "#0d111a",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 12,
            padding: 14,
            fontSize: 12,
            color: "#94a3b8",
            overflowX: "auto",
          }}
        >
          {JSON.stringify(layout, null, 2)}
        </pre>
      </div>
    </div>
  );
};
