export default {
  mount(el, ctx) {
    const cities = [
      { label: ctx.config.city1Label || "旧金山", tz: ctx.config.city1Tz || "America/Los_Angeles" },
      { label: ctx.config.city2Label || "东京", tz: ctx.config.city2Tz || "Asia/Tokyo" },
      ...(ctx.config.city3Label && ctx.config.city3Tz
        ? [{ label: ctx.config.city3Label, tz: ctx.config.city3Tz }]
        : []),
    ];

    const fmtCity = (tz) => {
      try {
        const now = new Date();
        const time = new Intl.DateTimeFormat("zh-CN", {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(now);
        const hour = Number(
          new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            hour: "2-digit",
            hour12: false,
          }).format(now),
        );
        const icon = hour >= 6 && hour < 19 ? "☀️" : "🌙";
        return { time, icon };
      } catch {
        return { time: "--:--", icon: "🌐" };
      }
    };

    const render = () => {
      const rows = cities
        .map((c) => {
          const { time, icon } = fmtCity(c.tz);
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%;padding:2px 0;">
              <span style="font-size:${ctx.isWide ? 13 : 11}px;color:rgba(255,255,255,0.85);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${icon} ${c.label}</span>
              <span style="font-size:${ctx.isWide ? 18 : 14}px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums;">${time}</span>
            </div>
          `;
        })
        .join("");

      el.innerHTML = `
        <div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;gap:${ctx.isTall ? 8 : 4}px;padding:${ctx.isWide ? "8px 14px" : "6px 10px"};box-sizing:border-box;">
          ${rows}
        </div>
      `;
    };

    render();
    const timer = setInterval(render, 5000);
    return () => clearInterval(timer);
  },
};
