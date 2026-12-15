"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Marks its block as seen the first time it scrolls into view. The block fades and lifts in, and
 * the CSS in Frontend4Landing animates children inside it (.g1-line masks, .g1-stagger cards).
 * Respects reduced motion.
 */
export function Reveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      data-seen={seen ? "" : undefined}
      className={`g1-reveal transition-[opacity,transform] duration-700 ease-[cubic-bezier(.2,.8,.2,1)] ${
        seen ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
      } ${className}`}
    >
      {children}
    </div>
  );
}
