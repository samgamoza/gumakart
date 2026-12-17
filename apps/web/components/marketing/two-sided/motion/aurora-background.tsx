import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * Slow light bands drifting behind content. Adapted from Aceternity UI's Aurora Background
 * (via 21st.dev), recoloured to GumaKart emerald and amber. The drift lives in the
 * .gk-aurora rules in app/globals.css and stops when the phone asks for reduced motion.
 */
export function AuroraBackground({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative isolate", className)}>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="gk-aurora" />
      </div>
      {children}
    </div>
  );
}
