"use client";

import { useLanguage } from "@/lib/i18n/client";

/**
 * Switches the console between English and Taglish. The button names the language you would
 * switch to, written in that language, so it reads right whichever one you are in.
 */
export function LanguageToggle({ onDark = false }: { onDark?: boolean }) {
  const { language, setLanguage } = useLanguage();
  const next = language === "tl" ? "en" : "tl";
  return (
    <button
      type="button"
      onClick={() => setLanguage(next)}
      lang={next === "tl" ? "fil" : "en"}
      aria-label={next === "tl" ? "Gamitin ang Taglish" : "Switch to English"}
      className={`inline-flex min-h-[44px] shrink-0 items-center rounded-xl px-3 text-xs font-semibold transition-colors sm:min-h-[34px] ${
        onDark
          ? "text-slate-300 hover:bg-white/10 hover:text-white"
          : "border border-slate-200 bg-white text-slate-600 hover:text-violet-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:text-white"
      }`}
      data-testid="language-toggle"
    >
      {next === "tl" ? "Taglish" : "English"}
    </button>
  );
}
