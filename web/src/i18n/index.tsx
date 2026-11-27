import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { en } from "./locales/en";
import { zh, type MessageKey, type Messages } from "./locales/zh";
import { SUPPORTED_LOCALES, type Locale, type LocaleMeta } from "./types";

const LOCALE_STORAGE_KEY = "thingdeck.locale";

const DICTIONARIES: Record<Locale, Messages> = {
  zh,
  en,
};

export function normalizeLocale(raw?: string | null): Locale | null {
  if (!raw) return null;
  const lower = raw.toLowerCase().trim();
  if (lower.startsWith("zh")) return "zh";
  if (lower.startsWith("en")) return "en";
  return null;
}

function detectInitialLocale(): Locale {
  try {
    const saved = normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // ignore
  }
  const nav = normalizeLocale(typeof navigator !== "undefined" ? navigator.language : "");
  return nav || "zh";
}

interface I18nContextValue {
  locale: Locale;
  meta: LocaleMeta;
  locales: LocaleMeta[];
  setLocale: (next: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale());

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const meta = SUPPORTED_LOCALES.find((l) => l.code === locale) || SUPPORTED_LOCALES[0];
    document.documentElement.lang = meta.dateLocale;
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>): string => {
      const dict = DICTIONARIES[locale] || zh;
      let str = dict[key] ?? zh[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
        }
      }
      return str;
    },
    [locale],
  );

  const value = useMemo<I18nContextValue>(() => {
    const meta = SUPPORTED_LOCALES.find((l) => l.code === locale) || SUPPORTED_LOCALES[0];
    return { locale, meta, locales: SUPPORTED_LOCALES, setLocale, t };
  }, [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

export type { Locale, LocaleMeta, MessageKey };
