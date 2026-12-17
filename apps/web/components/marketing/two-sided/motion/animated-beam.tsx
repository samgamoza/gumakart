"use client";

import { useEffect, useId, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/*
 * A glowing pulse that travels along a line between two elements. Adapted from Magic
 * UI's Animated Beam (MIT, github.com/magicuidesign/magicui). With reduced motion only
 * the quiet line is drawn. The beam runs top-to-bottom when the ends are stacked.
 */
export function AnimatedBeam({
  className,
  containerRef,
  fromRef,
  toRef,
  curvature = 0,
  duration = 3,
  delay = 0,
  repeatDelay = 1.5,
  pathColor = "#ffffff",
  pathWidth = 2,
  pathOpacity = 0.15,
  gradientStartColor = "#6ee7b7",
  gradientStopColor = "#fcd34d",
}: {
  className?: string;
  containerRef: RefObject<HTMLElement | null>;
  fromRef: RefObject<HTMLElement | null>;
  toRef: RefObject<HTMLElement | null>;
  curvature?: number;
  duration?: number;
  delay?: number;
  repeatDelay?: number;
  pathColor?: string;
  pathWidth?: number;
  pathOpacity?: number;
  gradientStartColor?: string;
  gradientStopColor?: string;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const [pathD, setPathD] = useState("");
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const update = () => {
      const c = containerRef.current;
      const a = fromRef.current;
      const b = toRef.current;
      if (!c || !a || !b) return;
      const rc = c.getBoundingClientRect();
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      setBox({ width: rc.width, height: rc.height });
      const sx = ra.left - rc.left + ra.width / 2;
      const sy = ra.top - rc.top + ra.height / 2;
      const ex = rb.left - rc.left + rb.width / 2;
      const ey = rb.top - rc.top + rb.height / 2;
      setPathD(`M ${sx},${sy} Q ${(sx + ex) / 2 - curvature},${(sy + ey) / 2} ${ex},${ey}`);
    };
    const ro = new ResizeObserver(update);
    if (containerRef.current) ro.observe(containerRef.current);
    update();
    return () => ro.disconnect();
  }, [containerRef, fromRef, toRef, curvature]);

  return (
    <svg
      aria-hidden
      fill="none"
      width={box.width}
      height={box.height}
      viewBox={`0 0 ${box.width} ${box.height}`}
      className={cn("pointer-events-none absolute left-0 top-0 transform-gpu", className)}
    >
      <path d={pathD} stroke={pathColor} strokeWidth={pathWidth} strokeOpacity={pathOpacity} strokeLinecap="round" />
      {!reduce && (
        <>
          <path d={pathD} stroke={`url(#${id})`} strokeWidth={pathWidth} strokeLinecap="round" />
          <defs>
            <motion.linearGradient
              id={id}
              gradientUnits="userSpaceOnUse"
              initial={{ x1: "0%", x2: "0%", y1: "0%", y2: "0%" }}
              animate={{ x1: ["0%", "0%"], x2: ["0%", "0%"], y1: ["-10%", "110%"], y2: ["0%", "120%"] }}
              transition={{ delay, duration, ease: [0.16, 1, 0.3, 1], repeat: Infinity, repeatDelay }}
            >
              <stop stopColor={gradientStartColor} stopOpacity="0" />
              <stop stopColor={gradientStartColor} />
              <stop offset="32.5%" stopColor={gradientStopColor} />
              <stop offset="100%" stopColor={gradientStopColor} stopOpacity="0" />
            </motion.linearGradient>
          </defs>
        </>
      )}
    </svg>
  );
}
