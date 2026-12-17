"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/*
 * One word swapping in place every few seconds. Adapted from Magic UI's Word Rotate
 * (via 21st.dev): renders a span so it can sit inside a heading, and holds still on the
 * first word when the phone asks for reduced motion. Screen readers get the full list
 * from the heading's own text, so this part is hidden from them.
 */
export function WordRotate({
  words,
  duration = 2600,
  className,
  wrapperClassName,
}: {
  words: string[];
  duration?: number;
  className?: string;
  wrapperClassName?: string;
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  // Ticks only while the word is on screen and the tab is in front.
  useEffect(() => {
    if (reduce || words.length < 2) return;
    let id: ReturnType<typeof setInterval> | null = null;
    let onScreen = true;
    const run = () => {
      const want = onScreen && !document.hidden;
      if (want && !id) id = setInterval(() => setIndex((i) => (i + 1) % words.length), duration);
      if (!want && id) {
        clearInterval(id);
        id = null;
      }
    };
    const io = ref.current
      ? new IntersectionObserver(([e]) => {
          onScreen = Boolean(e?.isIntersecting);
          run();
        })
      : null;
    if (io && ref.current) io.observe(ref.current);
    document.addEventListener("visibilitychange", run);
    run();
    return () => {
      if (id) clearInterval(id);
      io?.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, [words, duration, reduce]);

  return (
    <span
      ref={ref}
      aria-hidden
      className={cn("relative inline-flex overflow-hidden pb-[0.12em] align-bottom", wrapperClassName)}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={words[index]}
          className={cn("inline-block", className)}
          initial={{ opacity: 0, y: "-0.6em" }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: "0.6em" }}
          transition={{ duration: 0.28, ease: "easeOut" }}
        >
          {words[index]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
