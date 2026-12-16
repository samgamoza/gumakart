"use client";

import { useT } from "@/lib/i18n/client";

const STOREFRONT = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3010").replace(/\/$/, "");

/** "917 123 4567", "+63 917…" or "0917…" → "0917 123 4567" (the format the business screen checks); else unchanged. */
export function toLocalPhMobile(raw: string): string {
  const d = raw.replace(/\D/g, "");
  const local = /^9\d{9}$/.test(d) ? `0${d}` : /^639\d{9}$/.test(d) ? `0${d.slice(2)}` : /^09\d{9}$/.test(d) ? d : null;
  return local ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : raw;
}

/** PH mobile field with a fixed +63 in front. Takes 0917…, 917… or +63917…; the server normalizes it. */
export function PhMobileInput({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex h-12 w-full items-center overflow-hidden rounded-xl border border-white/10 bg-guma-navy/60 focus-within:border-guma-purple/50 focus-within:ring-2 focus-within:ring-guma-purple/20">
      <span className="flex h-full items-center border-r border-white/10 px-3.5 text-[15px] font-medium text-slate-300" aria-hidden>
        +63
      </span>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        required
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // The outer box draws the border and focus ring; the input inside is bare.
        className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-slate-900 caret-slate-900 outline-none placeholder:text-slate-500 dark:text-white dark:caret-white"
        placeholder="917 123 4567"
        aria-describedby={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="sr-only">
        Philippine mobile number, starting with 9
      </span>
    </div>
  );
}

/** "By creating an account, you agree to the Terms and Privacy Policy." — under the sign-up button. */
export function TermsNote({ action }: { action: "creating an account" | "signing in" }) {
  const t = useT();
  return (
    <p className="mt-4 text-center text-xs leading-relaxed text-slate-400">
      {action === "creating an account" ? t("By creating an account, you agree to the") : t("By signing in, you agree to the")}{" "}
      <a href={`${STOREFRONT}/terms`} target="_blank" rel="noreferrer" className="font-medium text-slate-200 underline underline-offset-2">
        {t("Terms")}
      </a>{" "}
      {t("and")}{" "}
      <a href={`${STOREFRONT}/privacy`} target="_blank" rel="noreferrer" className="font-medium text-slate-200 underline underline-offset-2">
        {t("Privacy Policy")}
      </a>
      .
    </p>
  );
}
