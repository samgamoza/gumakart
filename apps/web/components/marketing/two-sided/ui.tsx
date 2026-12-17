/*
 * Shared pieces for the two-audience landing (frontend5), so every section draws the same
 * buttons and tags: pill links in four tones, the "Sample" tag on illustrations, and the
 * Works today / Rolling out / Coming soon tags.
 */

const pillBase =
  "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full px-6 text-[15px] font-semibold transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export const pill = {
  primary: `${pillBase} bg-primary text-primary-foreground shadow-[0_8px_24px_-8px_hsl(160_84%_32%/0.6)] hover:bg-primary/90`,
  dark: `${pillBase} bg-foreground text-background hover:bg-foreground/90`,
  outlineLight: `${pillBase} border border-foreground/80 text-foreground hover:bg-foreground/5`,
  outlineDark: `${pillBase} border border-white/40 text-white hover:bg-white/10 focus-visible:ring-offset-[hsl(160_30%_8%)]`,
  /** Primary on a dark section: the focus ring sits on the dark background. */
  primaryOnDark: `${pillBase} bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-offset-[hsl(160_30%_8%)]`,
} as const;

/** Small labels use emerald-700 (5.5:1 on white); brand emerald (3.8:1) is kept for large text only. */
export const label = "text-sm font-semibold text-emerald-700";
export const labelOnDark = "text-sm font-semibold text-emerald-300";

export function SampleTag({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${dark ? "bg-white/10 text-white/75" : "bg-foreground/5 text-foreground/70"}`}>
      Sample
    </span>
  );
}

export type Status = "today" | "rolling" | "soon";

const STATUS: Record<Status, { text: string; light: string; dark: string }> = {
  today: { text: "Works today", light: "bg-emerald-50 text-emerald-700", dark: "bg-emerald-400/15 text-emerald-300" },
  rolling: { text: "Rolling out", light: "bg-amber-50 text-amber-800", dark: "bg-amber-400/15 text-amber-300" },
  soon: { text: "Coming soon", light: "bg-slate-100 text-slate-700", dark: "bg-white/10 text-white/75" },
};

export function StatusTag({ status, dark = false, className = "" }: { status: Status; dark?: boolean; className?: string }) {
  const s = STATUS[status];
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${dark ? s.dark : s.light} ${className}`}>
      {s.text}
    </span>
  );
}
