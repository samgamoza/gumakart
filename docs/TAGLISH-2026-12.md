# Taglish in the seller console — December 2026

The console now has two languages, English and Taglish, with a switch on every screen. English stays the default. This note covers how it works, what is translated so far, and how to translate the next screen.

## How it works

- **The English sentence is the key.** `t("Orders")` returns the Taglish line when the dictionary has one and the English sentence when it doesn't. A screen nobody has translated yet still reads correctly, in English.
- **Dictionary:** `apps/admin/lib/i18n/tl.ts`. One object, English → Taglish.
- **In a client component:** `const t = useT();` then `t("Sign in")`, or `<T>Continue</T>` for plain text in JSX. Values go in with braces: `t("{done} of {total} done", { done, total })`.
- **On the server** (API routes, server components): `const t = await getT();` from `lib/i18n/server.ts`. The GUMA modules endpoint uses this, so its sentences arrive already in the seller's language.
- **The choice is a cookie**, `guma-language` (`en` or `tl`), set by the switch for a year. The root layout reads it, so the first paint is already in the right language and there is no flash or hydration mismatch. `<html lang>` is `fil` in Taglish.
- **The switch** is `components/language-toggle.tsx`: in the sidebar footer on desktop, in the top bar on phones, and in the corner of the sign-in and setup screens.
- **Shared pieces translate what they are given**, so most pages need no change to get a Taglish title: the console shell translates the page title, description, menu, tabs and search; `AuthLayout` translates its title and subtitle; `AuthField` its label; `AuthError` its message; the settings layout its introduction.

## What is in Taglish

- The frame of every page: sidebar, tab rows, settings list, bottom bar, top bar, search, page titles, settings introductions.
- Sign in, sign up, and the four-step setup wizard, including their error messages.
- Home, including the checklist and the to-do tiles.
- The GUMA modules page.

Everything else (Orders, Checkout links, Products, Chats, Customers, Marketing, POS, the settings forms) still has an English body under a Taglish frame.

## Voice

Write what a Filipino online seller types.

- English for the commerce words everyone already uses: order, checkout link, stock, COD, rider, buyer.
- Tagalog for the verbs and the glue, with the right affix: **I-save**, **Mag-sign in**, **Buksan**, **Isara**, **Maghanap** (not "I-search").
- Casual "mo/ka". No "po" on buttons.
- Loading lines use the ongoing form: "Naglo-load…", "Ginagawa ang link mo…".
- No "mga" after a number ("5 order"), and none in empty lines ("Wala pang order").
- Errors don't blame: "Hindi na-save." rather than "Mali ang ginawa mo."

## Translating the next screen

1. Wrap its text: `t("…")` or `<T>…</T>`. If the component already uses a variable called `t`, name the translator `tr`.
2. Add each sentence to `lib/i18n/tl.ts`. If the line is the same in both languages, list it anyway.
3. Add the file to `TRANSLATED` in `lib/i18n.test.ts`. The test then fails on any sentence in that file without a Taglish line, and on any Taglish line that drops a `{value}`.
4. Sentences with a count need both forms: `n === 1 ? t("1 order …") : t("{n} orders …", { n })`.

## Tests

- `pnpm --filter @gumakart/admin test` runs `lib/i18n.test.ts`: fallback and values, `{value}` parity, the whole menu covered, every sentence on the translated screens covered.
- `cd e2e && npm run language` switches to Taglish on the sign-in page, reloads, signs in, checks the menu, and switches back. It also fails on a hydration error.

## Not done here

- A native speaker has not reviewed the Taglish lines.
- Messages that come from API routes other than the modules endpoint are still English and fall back as written.
- Buyer-facing texts and emails are separate and untouched.
