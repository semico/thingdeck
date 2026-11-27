export default {
  mount(el, ctx) {
    const render = () => {
      const title = ctx.config.eventTitle || ctx.label || "倒数日";
      const dateStr = ctx.config.targetDate || "2027-01-01";
      const accent = ctx.config.accent || "#c084fc";

      const target = new Date(`${dateStr}T00:00:00`);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diffMs = target.getTime() - today.getTime();
      const days = Number.isNaN(diffMs) ? 0 : Math.ceil(diffMs / 86400000);

      const prefix = days > 0 ? "还有" : days === 0 ? "就是" : "已过";
      const bigVal = days === 0 ? "今天" : `${Math.abs(days)}`;
      const unit = days === 0 ? "🎉" : "天";

      el.innerHTML = `
        <div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:space-between;padding:${ctx.isWide ? "10px 14px" : "8px 10px"};box-sizing:border-box;text-align:left;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:rgba(255,255,255,0.78);font-weight:700;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">⏳ ${title}</span>
            <span style="font-size:10px;opacity:0.75;">${dateStr}</span>
          </div>
          <div style="display:flex;align-items:baseline;gap:6px;">
            <span style="font-size:12px;color:rgba(255,255,255,0.72);font-weight:600;">${prefix}</span>
            <span style="font-size:${ctx.isWide && ctx.isTall ? 46 : ctx.isWide ? 36 : 28}px;font-weight:800;color:${accent};line-height:1;font-variant-numeric:tabular-nums;">${bigVal}</span>
            <span style="font-size:14px;color:#fff;font-weight:700;">${unit}</span>
          </div>
          <div style="font-size:10px;color:rgba(255,255,255,0.58);">Thing Deck 插件 · 每日自动更新</div>
        </div>
      `;
    };

    render();
    const timer = setInterval(render, 60000);
    return () => clearInterval(timer);
  },
};
