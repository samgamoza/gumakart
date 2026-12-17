"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";

/*
 * Pause / play for the moving name rows (WCAG 2.2.2: anything moving for more than 5 seconds can
 * be paused). It toggles `gk-marquee-paused` on the nearest section, which stops every row in it.
 * Hidden when the phone or computer already asks for reduced motion, since the rows don't move then.
 */
export function MarqueePause() {
  const [paused, setPaused] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={paused}
      onClick={(e) => {
        const section = e.currentTarget.closest("section");
        section?.classList.toggle("gk-marquee-paused", !paused);
        setPaused(!paused);
      }}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-border bg-background px-3 text-sm font-medium text-foreground/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hidden"
    >
      {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
      <span>{paused ? "Play" : "Pause"}</span>
      <span className="sr-only"> the moving lists</span>
    </button>
  );
}
