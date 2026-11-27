export type ActionType =
  | "none"
  | "hotkey"
  | "hotkey_switch"
  | "open_url"
  | "open_app"
  | "open_path"
  | "paste_text"
  | "voice_input"
  | "shell"
  | "applescript"
  | "shortcut"
  | "media"
  | "mic_mute"
  | "system"
  | "window"
  | "http_request"
  | "sound"
  | "multi"
  | "notify"
  | "switch_page"
  | "next_page"
  | "prev_page";

export type WidgetType =
  | ""
  | "cpu_mem"
  | "pomodoro"
  | "clock"
  | "media_bar"
  | "note"
  | "now_playing"
  | "weather"
  | "net_battery"
  | "calendar"
  | "script"
  | "plugin";

export interface PluginFieldOption {
  label: string;
  value: string;
}

export interface PluginField {
  key: string;
  label: string;
  type: "text" | "number" | "textarea" | "checkbox" | "select" | "color";
  default?: string | number | boolean;
  placeholder?: string;
  options?: PluginFieldOption[];
}

export interface PluginManifest {
  id: string;
  name: string;
  version?: string;
  author?: string;
  description?: string;
  icon?: string;
  color?: string;
  defaultColSpan?: number;
  defaultRowSpan?: number;
  entry?: string;
  fields?: PluginField[];
}

export type ThemeId = "midnight" | "cyber" | "minimal" | "aurora";
export type TileRadius = "rounded" | "soft" | "sharp";

export interface MacroStep {
  action: Action;
  delayMs?: number;
}

export interface Action {
  type: ActionType;
  keys?: string[];
  keysB?: string[];
  url?: string;
  method?: string;
  app?: string;
  path?: string;
  text?: string;
  pressEnter?: boolean;
  command?: string;
  script?: string;
  sound?: string;
  name?: string;
  pageId?: string;
  title?: string;
  body?: string;
  locale?: string;
  steps?: MacroStep[];
}

export interface DeckButton {
  id: string;
  label: string;
  subtitle?: string;
  showLabel?: boolean;
  showSubtitle?: boolean;
  icon?: string;
  iconSvg?: string;
  iconImage?: string;
  color?: string;
  widget?: WidgetType;
  colSpan?: number;
  rowSpan?: number;
  noteText?: string;
  pomodoroWorkMin?: number;
  pomodoroBreakMin?: number;
  pluginId?: string;
  pluginConfig?: Record<string, unknown>;
  scriptMode?: "shell" | "http";
  scriptCommand?: string;
  scriptInterval?: number;
  action: Action;
}

export interface PhysicalButton {
  label: string;
  action: Action;
}

export interface DialConfig {
  label: string;
  cw: Action;
  ccw: Action;
  press: Action;
}

export interface DeckPage {
  id: string;
  name: string;
  icon?: string;
  appRule?: string;
  cols: number;
  rows: number;
  buttons: Record<string, DeckButton>;
  dial: DialConfig;
  physicalButtonOverrides?: Record<string, PhysicalButton>;
  dialOverride?: DialConfig;
}

export interface LayoutTuning {
  padLeft?: number;
  padRight?: number;
  padTop?: number;
  padBottom?: number;
  rightWidth?: number;
  topBarHeight?: number;
  bottomBarHeight?: number;
  gridGap?: number;
  railGap?: number;
  railBottom?: number;
}

export const DEFAULT_LAYOUT: Required<LayoutTuning> = {
  padLeft: 20,
  padRight: 16,
  padTop: 0,
  padBottom: 7,
  rightWidth: 51,
  topBarHeight: 44,
  bottomBarHeight: 36,
  gridGap: 8,
  railGap: 40,
  railBottom: 38,
};

export interface DeckSettings {
  brightness: number;
  autoSwitchByApp: boolean;
  smartPageEnabled?: boolean;
  weatherCity?: string;
  language?: string;
  showHud: boolean;
  showPageTitle?: boolean;
  showTopLabels?: boolean;
  showRightLabels?: boolean;
  showBottomStats?: boolean;
  theme: ThemeId;
  tileRadius: TileRadius;
  layout?: LayoutTuning;
}

export const DEFAULT_DIAL: DialConfig = {
  label: "系统音量",
  cw: { type: "media", command: "volume_up" },
  ccw: { type: "media", command: "volume_down" },
  press: { type: "media", command: "mute" },
};

export interface DeckConfig {
  version: number;
  activePageId: string;
  settings: DeckSettings;
  globalPhysicalButtons: Record<string, PhysicalButton>;
  globalDial?: DialConfig;
  smartPages?: Record<string, DeckPage>;
  pages: DeckPage[];
}

export interface SystemStats {
  cpu: number;
  memPct: number;
  memUsedGb: number;
  memTotalGb: number;
  netUpKbps?: number;
  netDownKbps?: number;
  batteryPct?: number;
  batteryCharging?: boolean;
}

export interface NowPlayingInfo {
  title: string;
  artist: string;
  app: string;
  playing: boolean;
  artwork?: string;
  elapsed?: number;
  duration?: number;
}

export interface WeatherInfo {
  city: string;
  tempC: string;
  feelsLike: string;
  desc: string;
  icon: string;
}

export interface CalendarEventInfo {
  title: string;
  startUnix: number;
  location?: string;
}

export interface HudEvent {
  ok: boolean;
  label: string;
  message?: string;
  volume?: number;
  muted?: boolean;
}

export interface ActionPreset {
  id: string;
  category: string;
  type: ActionType;
  widget?: WidgetType;
  title: string;
  desc: string;
  icon: string;
  color: string;
  defaultAction: Action;
  defaultColSpan?: number;
  defaultRowSpan?: number;
  noteText?: string;
  pomodoroWorkMin?: number;
  pomodoroBreakMin?: number;
  scriptMode?: "shell" | "http";
  scriptCommand?: string;
  scriptInterval?: number;
}

export function computeCoveredSlots(page: DeckPage): Set<number> {
  const covered = new Set<number>();
  const { cols, rows, buttons } = page;
  for (const [slotStr, btn] of Object.entries(buttons || {})) {
    const idx = Number(slotStr);
    if (Number.isNaN(idx) || idx < 0 || idx >= cols * rows) continue;
    const c0 = idx % cols;
    const r0 = Math.floor(idx / cols);
    const cs = Math.max(1, Math.min(btn.colSpan || 1, cols - c0));
    const rs = Math.max(1, Math.min(btn.rowSpan || 1, rows - r0));
    for (let r = r0; r < r0 + rs; r++) {
      for (let c = c0; c < c0 + cs; c++) {
        const cell = r * cols + c;
        if (cell !== idx) covered.add(cell);
      }
    }
  }
  return covered;
}

export function canPlaceSpan(
  page: DeckPage,
  slot: number,
  colSpan: number,
  rowSpan: number,
): boolean {
  const { cols, rows, buttons } = page;
  const c0 = slot % cols;
  const r0 = Math.floor(slot / cols);
  if (c0 + colSpan > cols || r0 + rowSpan > rows) return false;

  const targetCells = new Set<number>();
  for (let r = r0; r < r0 + rowSpan; r++) {
    for (let c = c0; c < c0 + colSpan; c++) {
      targetCells.add(r * cols + c);
    }
  }

  for (const [otherStr, other] of Object.entries(buttons || {})) {
    const oIdx = Number(otherStr);
    if (oIdx === slot || Number.isNaN(oIdx)) continue;
    const oc0 = oIdx % cols;
    const or0 = Math.floor(oIdx / cols);
    const ocs = Math.max(1, Math.min(other.colSpan || 1, cols - oc0));
    const ors = Math.max(1, Math.min(other.rowSpan || 1, rows - or0));
    for (let r = or0; r < or0 + ors; r++) {
      for (let c = oc0; c < oc0 + ocs; c++) {
        if (targetCells.has(r * cols + c)) return false;
      }
    }
  }
  return true;
}

export const ACTION_PRESETS: ActionPreset[] = [
  // 1. 桌面组件 (Widgets)
  {
    id: "widget-clock",
    category: "桌面组件",
    type: "none",
    widget: "clock",
    title: "时钟日期组件",
    desc: "大号数字时钟与日期星期",
    icon: "🕒",
    color: "#1e293b",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
  },
  {
    id: "widget-cpu-mem",
    category: "桌面组件",
    type: "open_app",
    widget: "cpu_mem",
    title: "CPU / 内存仪表盘",
    desc: "实时监控，拉宽显示折线趋势图",
    icon: "📊",
    color: "#0f172a",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "open_app", app: "Activity Monitor" },
  },
  {
    id: "widget-pomodoro",
    category: "桌面组件",
    type: "none",
    widget: "pomodoro",
    title: "番茄钟倒计时",
    desc: "点击启停，结束提醒 Mac",
    icon: "🍅",
    color: "#dc2626",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
    pomodoroWorkMin: 25,
    pomodoroBreakMin: 5,
  },
  {
    id: "widget-now-playing",
    category: "桌面组件",
    type: "none",
    widget: "now_playing",
    title: "正在播放 (Now Playing)",
    desc: "显示 Mac 实时歌名/歌手 + 切歌控制",
    icon: "🎧",
    color: "#16a34a",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
  },
  {
    id: "widget-weather",
    category: "桌面组件",
    type: "none",
    widget: "weather",
    title: "实时天气卡片",
    desc: "由 Mac 拉取城市实时温度与天气",
    icon: "🌤️",
    color: "#0284c7",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
  },
  {
    id: "widget-net-battery",
    category: "桌面组件",
    type: "none",
    widget: "net_battery",
    title: "网速与电池电量",
    desc: "Mac 实时上传/下载网速与电池状态",
    icon: "🔋",
    color: "#0f172a",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
  },
  {
    id: "widget-calendar",
    category: "桌面组件",
    type: "none",
    widget: "calendar",
    title: "下一场会议倒计时",
    desc: "读取 macOS 日历即将开始的日程",
    icon: "🗓️",
    color: "#4f46e5",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "open_app", app: "Calendar" },
  },
  {
    id: "widget-media-bar",
    category: "桌面组件",
    type: "none",
    widget: "media_bar",
    title: "媒体控制条",
    desc: "上一首 / 播放暂停 / 下一首",
    icon: "🎵",
    color: "#0d9488",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    defaultAction: { type: "none" },
  },
  {
    id: "widget-note",
    category: "桌面组件",
    type: "none",
    widget: "note",
    title: "桌面便签",
    desc: "在屏幕上置顶待办或提醒文字",
    icon: "📝",
    color: "#d97706",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    noteText: "保持专注，一次只做一件事",
    defaultAction: { type: "none" },
  },
  {
    id: "widget-script",
    category: "桌面组件",
    type: "none",
    widget: "script",
    title: "脚本 / API 数据卡",
    desc: "执行 Mac 命令或拉取 API 自动渲染数据",
    icon: "⚡",
    color: "#0284c7",
    defaultColSpan: 2,
    defaultRowSpan: 1,
    scriptMode: "shell",
    scriptCommand: "uptime | awk -F'load averages:' '{print \"负载\\n\"$2}'",
    scriptInterval: 15,
    defaultAction: { type: "none" },
  },

  // 2. 键盘与文本
  {
    id: "act-hotkey",
    category: "键盘与文本",
    type: "hotkey",
    title: "热键 / 组合键",
    desc: "触发任意 macOS 快捷键",
    icon: "⌨️",
    color: "#2563eb",
    defaultAction: { type: "hotkey", keys: ["cmd", "shift", "4"] },
  },
  {
    id: "act-hotkey-switch",
    category: "键盘与文本",
    type: "hotkey_switch",
    title: "热键开关 (A/B 切换)",
    desc: "按一次发 A 键，再按发 B 键",
    icon: "🔀",
    color: "#4f46e5",
    defaultAction: { type: "hotkey_switch", keys: ["cmd", "shift", "m"], keysB: ["cmd", "shift", "m"] },
  },
  {
    id: "act-paste",
    category: "键盘与文本",
    type: "paste_text",
    title: "输入预制文本",
    desc: "支持中英文，自动粘贴输入",
    icon: "✍️",
    color: "#7c3aed",
    defaultAction: { type: "paste_text", text: "收到，马上处理！", pressEnter: false },
  },
  {
    id: "act-voice",
    category: "键盘与文本",
    type: "voice_input",
    title: "语音输入 (4麦)",
    desc: "用 Car Thing 麦克风说话，Mac 离线转文字输入",
    icon: "🎙️",
    color: "#e11d48",
    defaultAction: { type: "voice_input", locale: "zh-CN", pressEnter: false },
  },

  // 3. 系统与应用
  {
    id: "act-app",
    category: "系统与应用",
    type: "open_app",
    title: "打开 / 切换应用",
    desc: "启动或切到指定 Mac 应用",
    icon: "🚀",
    color: "#0284c7",
    defaultAction: { type: "open_app", app: "Google Chrome" },
  },
  {
    id: "act-url",
    category: "系统与应用",
    type: "open_url",
    title: "打开网址",
    desc: "在默认浏览器打开指定 URL",
    icon: "🌐",
    color: "#0ea5e9",
    defaultAction: { type: "open_url", url: "https://github.com" },
  },
  {
    id: "act-path",
    category: "系统与应用",
    type: "open_path",
    title: "打开文件 / 文件夹",
    desc: "在 Finder 中打开本地路径",
    icon: "📂",
    color: "#d97706",
    defaultAction: { type: "open_path", path: "~/Downloads" },
  },
  {
    id: "act-system",
    category: "系统与应用",
    type: "system",
    title: "系统控制",
    desc: "锁屏、息屏、深浅色、截图、清废纸篓",
    icon: "🍎",
    color: "#334155",
    defaultAction: { type: "system", command: "lock_screen" },
  },
  {
    id: "act-window",
    category: "系统与应用",
    type: "window",
    title: "窗口管理",
    desc: "左半屏、右半屏、最大化、居中、关闭",
    icon: "🪟",
    color: "#0891b2",
    defaultAction: { type: "window", command: "left_half" },
  },
  {
    id: "act-tab-prev",
    category: "系统与应用",
    type: "hotkey",
    title: "浏览器上一个标签页",
    desc: "切换浏览器/应用上一个 Tab (Ctrl+Shift+Tab)",
    icon: "⬅️",
    color: "#0284c7",
    defaultAction: { type: "hotkey", keys: ["ctrl", "shift", "tab"] },
  },
  {
    id: "act-tab-next",
    category: "系统与应用",
    type: "hotkey",
    title: "浏览器下一个标签页",
    desc: "切换浏览器/应用下一个 Tab (Ctrl+Tab)",
    icon: "➡️",
    color: "#0284c7",
    defaultAction: { type: "hotkey", keys: ["ctrl", "tab"] },
  },

  // 4. 媒体与音频
  {
    id: "act-media",
    category: "媒体与音频",
    type: "media",
    title: "媒体 / 音量 / 亮度",
    desc: "播放暂停、切歌、音量、静音、亮度",
    icon: "⏯️",
    color: "#16a34a",
    defaultAction: { type: "media", command: "play_pause" },
  },
  {
    id: "act-mic-mute",
    category: "媒体与音频",
    type: "mic_mute",
    title: "麦克风静音开关",
    desc: "一键静音/恢复系统麦克风（开会神器）",
    icon: "🎙️",
    color: "#e11d48",
    defaultAction: { type: "mic_mute" },
  },
  {
    id: "act-sound",
    category: "媒体与音频",
    type: "sound",
    title: "音效板 (Soundboard)",
    desc: "播放系统提示音或本地音频文件",
    icon: "🔊",
    color: "#9333ea",
    defaultAction: { type: "sound", sound: "Glass" },
  },

  // 5. 高级自动化
  {
    id: "act-multi",
    category: "高级自动化",
    type: "multi",
    title: "多操作 (Multi-Action)",
    desc: "一键按顺序执行多个动作与延迟",
    icon: "🔗",
    color: "#ea580c",
    defaultAction: {
      type: "multi",
      steps: [
        { action: { type: "open_app", app: "Google Chrome" }, delayMs: 300 },
        { action: { type: "open_url", url: "https://github.com" }, delayMs: 0 },
      ],
    },
  },
  {
    id: "act-http",
    category: "高级自动化",
    type: "http_request",
    title: "HTTP / Webhook 请求",
    desc: "静默调用 Home Assistant / 智能家居 / API",
    icon: "📡",
    color: "#0f766e",
    defaultAction: { type: "http_request", method: "POST", url: "http://127.0.0.1:8123/api/webhook/...", body: "{}" },
  },
  {
    id: "act-shell",
    category: "高级自动化",
    type: "shell",
    title: "Shell 脚本",
    desc: "在 Mac 执行任意终端命令",
    icon: "💻",
    color: "#1e293b",
    defaultAction: { type: "shell", command: "open ~/Downloads" },
  },
  {
    id: "act-applescript",
    category: "高级自动化",
    type: "applescript",
    title: "AppleScript 脚本",
    desc: "运行原生 macOS AppleScript",
    icon: "📜",
    color: "#475569",
    defaultAction: { type: "applescript", script: 'display notification "Hello CarDock"' },
  },
  {
    id: "act-shortcut",
    category: "高级自动化",
    type: "shortcut",
    title: "macOS 快捷指令",
    desc: "运行系统「快捷指令」App 流程",
    icon: "⚡",
    color: "#db2777",
    defaultAction: { type: "shortcut", name: "" },
  },

  // 6. 切屏
  {
    id: "act-prev-page",
    category: "切屏",
    type: "prev_page",
    title: "上一屏",
    desc: "切换到上一个场景屏（首页再往前进入 -1 屏）",
    icon: "⬅️",
    color: "#0284c7",
    defaultAction: { type: "prev_page" },
  },
  {
    id: "act-next-page",
    category: "切屏",
    type: "next_page",
    title: "下一屏",
    desc: "切换到下一个场景屏（循环翻页）",
    icon: "➡️",
    color: "#0284c7",
    defaultAction: { type: "next_page" },
  },
  {
    id: "act-page",
    category: "切屏",
    type: "switch_page",
    title: "切换到指定屏",
    desc: "直接跳转到 Car Thing 任意自定义场景屏",
    icon: "📑",
    color: "#0d9488",
    defaultAction: { type: "switch_page", pageId: "" },
  },
  {
    id: "act-home-page",
    category: "切屏",
    type: "switch_page",
    title: "切回主屏",
    desc: "一键返回第 1 个默认场景屏",
    icon: "🏠",
    color: "#2563eb",
    defaultAction: { type: "switch_page", pageId: "__home__" },
  },
  {
    id: "act-smart-page",
    category: "切屏",
    type: "switch_page",
    title: "切到智能 -1 屏",
    desc: "进入当前前台应用对应的智能场景屏",
    icon: "✨",
    color: "#7c3aed",
    defaultAction: { type: "switch_page", pageId: "__smart__" },
  },
];

export const SYSTEM_COMMANDS: { value: string; label: string }[] = [
  { value: "lock_screen", label: "🔒 锁定屏幕" },
  { value: "sleep_display", label: "🌙 立即息屏" },
  { value: "dark_mode", label: "🌗 深色 / 浅色模式切换" },
  { value: "screenshot_area", label: "📸 区域截图" },
  { value: "screenshot_full", label: "🖼️ 全屏截图" },
  { value: "show_desktop", label: "🖥️ 显示桌面" },
  { value: "mission_control", label: "🧭 调度中心 (Mission Control)" },
  { value: "empty_trash", label: "🗑️ 清空废纸篓" },
];

export const WINDOW_COMMANDS: { value: string; label: string }[] = [
  { value: "left_half", label: "◧ 左半屏" },
  { value: "right_half", label: "◨ 右半屏" },
  { value: "maximize", label: "⬜ 最大化铺满" },
  { value: "center", label: "▣ 居中适中尺寸" },
  { value: "fullscreen", label: "⛶ 全屏切换" },
  { value: "minimize", label: "➖ 最小化窗口" },
  { value: "hide", label: "🙈 隐藏当前应用" },
  { value: "close", label: "✖️ 关闭当前窗口" },
];

export const SOUND_OPTIONS: string[] = [
  "Glass",
  "Hero",
  "Ping",
  "Pop",
  "Purr",
  "Submarine",
  "Funk",
  "Basso",
  "Tink",
  "Sosumi",
];

export const THEMES: { id: ThemeId; name: string; desc: string }[] = [
  { id: "midnight", name: "午夜深空", desc: "深蓝玻璃渐变（默认）" },
  { id: "cyber", name: "赛博霓虹", desc: "纯黑底色 + 霓虹发光描边" },
  { id: "minimal", name: "极简哑光", desc: "柔和纯黑低干扰，适合暗室" },
  { id: "aurora", name: "极光氛围", desc: "蓝紫青流体渐变背景" },
];

export const MEDIA_COMMANDS: { value: string; label: string }[] = [
  { value: "play_pause", label: "播放 / 暂停" },
  { value: "next", label: "下一首" },
  { value: "prev", label: "上一首" },
  { value: "volume_up", label: "音量 +" },
  { value: "volume_down", label: "音量 -" },
  { value: "mute", label: "静音切换" },
  { value: "brightness_up", label: "屏幕亮度 +" },
  { value: "brightness_down", label: "屏幕亮度 -" },
];

export const COLOR_PALETTE = [
  "#2563eb",
  "#0284c7",
  "#4f46e5",
  "#7c3aed",
  "#db2777",
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#16a34a",
  "#0d9488",
  "#334155",
  "#0f172a",
];
