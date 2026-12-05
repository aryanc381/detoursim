"use client";

import { type ReactNode, useCallback, useEffect, useSyncExternalStore } from "react";
import { LANGUAGES, type Language, type Values, isLanguage, translate } from "./languages";

// The language is picked once per browser and kept in localStorage. Pages are
// rendered in English on the server and switch as they hydrate; switching
// changes every label at once, without a reload, so edits are kept.

const KEY = "detoursim:language";
const listeners = new Set<() => void>();

function read(): Language {
  try {
    const stored = localStorage.getItem(KEY);
    return isLanguage(stored) ? stored : "en";
  } catch {
    return "en";
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function setLanguage(next: Language) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Private window: the choice lasts for this page only.
  }
  for (const listener of listeners) listener();
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, read, () => "en");
}

export type Translate = (text: string, values?: Values) => string;

/** `t("Save site")`: the text in the page's language. */
export function useT(): Translate {
  const language = useLanguage();
  return useCallback((text: string, values?: Values) => translate(language, text, values), [language]);
}

/** For server components: `<T>Sites</T>` shows the text in the page's language. */
export function T({ children, values }: { children: string; values?: Values }): ReactNode {
  return useT()(children, values);
}

/** Keeps <html lang> in step, so screen readers and fonts follow. */
export function LanguageSync() {
  const language = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return null;
}

/** English, हिन्दी, मराठी: picks the app's language. */
export function LanguageToggle({ className = "" }: { className?: string }) {
  const language = useLanguage();
  return (
    <div
      role="group"
      aria-label="Language / भाषा"
      className={`flex shrink-0 rounded-full border border-ink bg-card p-0.5 text-xs font-semibold ${className}`}
    >
      {LANGUAGES.map(({ code, label, short }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={language === code}
          aria-label={label}
          onClick={() => setLanguage(code)}
          className={`h-7! rounded-full! border-0! px-2.5! text-xs! shadow-none! hover:transform-none! hover:shadow-none! ${
            language === code ? "bg-ink! text-paper!" : "bg-transparent! text-ink-soft! hover:text-ink!"
          }`}
        >
          <span className="sm:hidden">{short}</span>
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
