"use client";

import type { CSSProperties } from "react";
import { motion, useReducedMotion, type MotionStyle } from "framer-motion";
import { cn } from "@/lib/utils";

/*
 * A small light that runs around the edge of its parent. Adapted from Magic UI's Border
 * Beam (MIT, github.com/magicuidesign/magicui). The parent needs `relative` and a radius.
 * Not drawn at all for reduced motion.
 */
export function BorderBeam({
  className,
  size = 48,
  duration = 5,
  colorFrom = "#fcd34d",
  colorTo = "#6ee7b7",
  borderWidth = 2,
}: {
  className?: string;
  size?: number;
  duration?: number;
  colorFrom?: string;
  colorTo?: string;
  borderWidth?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[inherit] border-(length:--border-beam-width) border-transparent mask-[linear-gradient(transparent,transparent),linear-gradient(#000,#000)] mask-intersect [mask-clip:padding-box,border-box]"
      style={{ "--border-beam-width": `${borderWidth}px` } as CSSProperties}
    >
      <motion.div
        className={cn("absolute aspect-square bg-linear-to-l from-(--color-from) via-(--color-to) to-transparent", className)}
        style={
          {
            width: size,
            offsetPath: `rect(0 auto auto 0 round ${size}px)`,
            "--color-from": colorFrom,
            "--color-to": colorTo,
          } as MotionStyle
        }
        initial={{ offsetDistance: "0%" }}
        animate={{ offsetDistance: ["0%", "100%"] }}
        transition={{ repeat: Infinity, ease: "linear", duration }}
      />
    </div>
  );
}
