"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { dict, type DictKey, type Lang } from "./texts";

export type { DictKey, Lang };

export const LANGS: { code: Lang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "id", label: "Bahasa Indonesia" },
];

type Vars = Record<string, string | number>;

function interpolate(s: string, vars?: Vars) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: DictKey, vars?: Vars) => string;
}

const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    const saved = localStorage.getItem("gbv-lang") as Lang | null;
    if (saved === "en" || saved === "id") setLangState(saved);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (l: Lang) => {
    setLangState(l);
    localStorage.setItem("gbv-lang", l);
  };

  const t = (k: DictKey, vars?: Vars) => interpolate(dict[lang][k] ?? dict.en[k] ?? k, vars);

  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

/** Translated text island, usable from server components. */
export function T({ k, vars }: { k: DictKey; vars?: Vars }) {
  const { t } = useI18n();
  return <>{t(k, vars)}</>;
}
