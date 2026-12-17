"use client";

import { useEffect, useState } from "react";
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

  useEffect(() => {
    if (reduce || words.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % words.length), duration);
    return () => clearInterval(id);
  }, [words, duration, reduce]);

  return (
    <span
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
