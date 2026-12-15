import { cookies } from "next/headers";
import { isLanguage, LANGUAGE_COOKIE, translate, type Language, type Vars } from "./dictionary";

/** The seller's saved language, for server components and API routes. English when unset. */
export async function getLanguage(): Promise<Language> {
  const saved = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  return isLanguage(saved) ? saved : "en";
}

/** A translator bound to the saved language: `const t = await getT();`. */
export async function getT(): Promise<(text: string, vars?: Vars) => string> {
  const language = await getLanguage();
  return (text, vars) => translate(language, text, vars);
}
