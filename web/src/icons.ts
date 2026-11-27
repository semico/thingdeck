export interface SvgIconDef {
  id: string;
  label: string;
  paths: string[];
}

export const SVG_ICONS: SvgIconDef[] = [
  { id: "play", label: "播放", paths: ["M6 4l14 8-14 8V4z"] },
  { id: "pause", label: "暂停", paths: ["M6 4h4v16H6z", "M14 4h4v16h-4z"] },
  { id: "next", label: "下一首", paths: ["M5 4l10 8-10 8V4z", "M19 5v14"] },
  { id: "prev", label: "上一首", paths: ["M19 4L9 12l10 8V4z", "M5 5v14"] },
  { id: "volume", label: "音量", paths: ["M11 5L6 9H2v6h4l5 4V5z", "M15.5 8.5a5 5 0 010 7", "M19 5a10 10 0 010 14"] },
  { id: "mute", label: "静音", paths: ["M11 5L6 9H2v6h4l5 4V5z", "M23 9l-6 6", "M17 9l6 6"] },
  { id: "mic", label: "麦克风", paths: ["M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3z", "M19 10v2a7 7 0 01-14 0v-2", "M12 19v3"] },
  { id: "camera", label: "截图", paths: ["M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z", "M12 17a4 4 0 100-8 4 4 0 000 8z"] },
  { id: "terminal", label: "终端", paths: ["M4 17l6-5-6-5", "M12 19h8"] },
  { id: "code", label: "代码", paths: ["M16 18l6-6-6-6", "M8 6l-6 6 6 6"] },
  { id: "git", label: "Git", paths: ["M6 3v12", "M18 9a3 3 0 100-6 3 3 0 000 6z", "M6 21a3 3 0 100-6 3 3 0 000 6z", "M18 9a9 9 0 01-9 9"] },
  { id: "globe", label: "网页", paths: ["M12 2a10 10 0 100 20 10 10 0 000-20z", "M2 12h20", "M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"] },
  { id: "mail", label: "邮件", paths: ["M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2z", "M22 6l-10 7L2 6"] },
  { id: "chat", label: "聊天", paths: ["M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"] },
  { id: "lock", label: "锁屏", paths: ["M5 11h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2z", "M7 11V7a5 5 0 0110 0v4"] },
  { id: "moon", label: "深色", paths: ["M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"] },
  { id: "sun", label: "亮度", paths: ["M12 17a5 5 0 100-10 5 5 0 000 10z", "M12 1v2", "M12 21v2", "M4.22 4.22l1.42 1.42", "M18.36 18.36l1.42 1.42", "M1 12h2", "M21 12h2", "M4.22 19.78l1.42-1.42", "M18.36 5.64l1.42-1.42"] },
  { id: "layout", label: "分屏", paths: ["M3 3h18v18H3z", "M12 3v18"] },
  { id: "zap", label: "快捷", paths: ["M13 2L3 14h9l-1 8 10-12h-9l1-8z"] },
  { id: "folder", label: "文件夹", paths: ["M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"] },
  { id: "search", label: "搜索", paths: ["M11 19a8 8 0 100-16 8 8 0 000 16z", "M21 21l-4.35-4.35"] },
  { id: "copy", label: "复制", paths: ["M9 9h11v11H9z", "M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"] },
  { id: "refresh", label: "刷新", paths: ["M23 4v6h-6", "M1 20v-6h6", "M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"] },
  { id: "home", label: "主页", paths: ["M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z", "M9 22V12h6v10"] },
  { id: "clock", label: "时钟", paths: ["M12 22a10 10 0 100-20 10 10 0 000 20z", "M12 6v6l4 2"] },
  { id: "calendar", label: "日历", paths: ["M3 4h18v18H3z", "M16 2v4", "M8 2v4", "M3 10h18"] },
  { id: "music", label: "音乐", paths: ["M9 18V5l12-2v13", "M6 21a3 3 0 100-6 3 3 0 000 6z", "M18 19a3 3 0 100-6 3 3 0 000 6z"] },
  { id: "cpu", label: "芯片", paths: ["M4 4h16v16H4z", "M9 9h6v6H9z", "M9 1v3", "M15 1v3", "M9 20v3", "M15 20v3", "M20 9h3", "M20 14h3", "M1 9h3", "M1 14h3"] },
  { id: "wifi", label: "网络", paths: ["M5 12.55a11 11 0 0114.08 0", "M1.42 9a16 16 0 0121.16 0", "M8.53 16.11a6 6 0 016.95 0", "M12 20h.01"] },
  { id: "sparkle", label: "AI", paths: ["M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"] },
  { id: "send", label: "发送", paths: ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"] },
  { id: "heart", label: "喜欢", paths: ["M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"] },
];

export const SVG_ICON_MAP: Record<string, SvgIconDef> = Object.fromEntries(
  SVG_ICONS.map((i) => [i.id, i]),
);
