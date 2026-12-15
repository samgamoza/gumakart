import { TL } from "./tl";

/**
 * Two languages for the seller console: English (the source) and Taglish.
 *
 * The English sentence is the key. `t("Orders")` returns the Taglish line when the dictionary
 * has one and the English sentence when it doesn't, so a screen that hasn't been translated yet
 * still reads correctly, just in English. Values go in with braces: t("{n} of {total} done", { n, total }).
 *
 * Taglish here means what a Filipino seller types: English for the commerce words (order,
 * checkout link, stock, COD), Tagalog for the verbs and the glue, casual "mo/ka", no "po" on buttons.
 */
export type Language = "en" | "tl";

/** Cookie that remembers the choice. Same name as guma.one's saved language. */
export const LANGUAGE_COOKIE = "guma-language";

export function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "tl";
}

export type Vars = Record<string, string | number>;

export function translate(language: Language, text: string, vars?: Vars): string {
  const line = language === "tl" ? (TL[text] ?? text) : text;
  if (!vars) return line;
  return line.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** True when Taglish has its own line for this sentence. */
export function hasTaglish(text: string): boolean {
  return Object.prototype.hasOwnProperty.call(TL, text);
}
