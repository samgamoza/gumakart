import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * A row that scrolls sideways forever. Adapted from Magic UI's Marquee (MIT,
 * github.com/magicuidesign/magicui). The animation is the prefixed .gk-marquee-track in
 * app/globals.css, so it never wakes up the older landing's unused "animate-marquee"
 * class. Pauses on hover or touch; still for reduced motion. Only the first copy is read
 * by screen readers.
 */
export function Marquee({
  children,
  className,
  reverse = false,
  repeat = 4,
  ...props
}: ComponentPropsWithoutRef<"div"> & { children: ReactNode; reverse?: boolean; repeat?: number }) {
  return (
    <div className={cn("gk-marquee group flex gap-(--gap) overflow-hidden [--gap:0.75rem]", className)} {...props}>
      {Array.from({ length: repeat }, (_, i) => (
        <div
          key={i}
          aria-hidden={i > 0 || undefined}
          className={cn("gk-marquee-track flex shrink-0 justify-around gap-(--gap)", reverse && "[animation-direction:reverse]")}
        >
          {children}
        </div>
      ))}
    </div>
  );
}
