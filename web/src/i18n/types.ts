export type Locale = "zh" | "en";

export interface LocaleMeta {
  code: Locale;
  label: string;
  nativeLabel: string;
  dateLocale: string;
}

export const SUPPORTED_LOCALES: LocaleMeta[] = [
  { code: "zh", label: "Chinese", nativeLabel: "中文", dateLocale: "zh-CN" },
  { code: "en", label: "English", nativeLabel: "English", dateLocale: "en-US" },
];
