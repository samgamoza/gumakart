"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { LANGUAGE_COOKIE, translate, type Language, type Vars } from "./dictionary";

interface LanguageValue {
  language: Language;
  setLanguage: (next: Language) => void;
  t: (text: string, vars?: Vars) => string;
}

const LanguageContext = createContext<LanguageValue>({
  language: "en",
  setLanguage: () => undefined,
  t: (text, vars) => translate("en", text, vars),
});

/**
 * Holds the console's language. The root layout reads the saved choice from the cookie and
 * passes it in, so the first paint is already in the right language.
 */
export function LanguageProvider({ initial, children }: { initial: Language; children: React.ReactNode }) {
  const router = useRouter();
  const [language, setState] = useState<Language>(initial);

  const setLanguage = useCallback(
    (next: Language) => {
      setState(next);
      try {
        // A year, on every page of the console. Not a secret, so the page may read it.
        document.cookie = `${LANGUAGE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
        document.documentElement.lang = next === "tl" ? "fil" : "en";
      } catch {
        /* cookies blocked: the choice still holds until the page is closed */
      }
      // Lets server-rendered parts and anything that reads the cookie catch up.
      router.refresh();
    },
    [router]
  );

  const value = useMemo<LanguageValue>(
    () => ({ language, setLanguage, t: (text, vars) => translate(language, text, vars) }),
    [language, setLanguage]
  );
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** For text in JSX: `<T>Continue</T>`. Use `useT()` for attributes such as placeholders. */
export function T({ children, vars }: { children: string; vars?: Vars }) {
  return <>{useContext(LanguageContext).t(children, vars)}</>;
}

/** `const t = useT();` then `t("Orders")`. */
export function useT() {
  return useContext(LanguageContext).t;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
