"use client";

import React, { useEffect, useMemo, useState, type ComponentPropsWithoutRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/*
 * Items arrive one at a time, newest on top. Adapted from Magic UI's Animated List
 * (MIT, github.com/magicuidesign/magicui). It plays once and stops on the full list;
 * with reduced motion every item shows at once.
 */
function AnimatedListItem({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      layout
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1, originY: 0 }}
      exit={{ scale: 0.6, opacity: 0 }}
      transition={{ type: "spring", stiffness: 350, damping: 40 }}
      className="w-full"
    >
      {children}
    </motion.div>
  );
}

export function AnimatedList({
  children,
  className,
  delay = 1400,
  ...props
}: ComponentPropsWithoutRef<"div"> & { delay?: number }) {
  const reduce = useReducedMotion();
  const items = useMemo(() => React.Children.toArray(children), [children]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduce || index >= items.length - 1) return;
    const t = setTimeout(() => setIndex((i) => i + 1), delay);
    return () => clearTimeout(t);
  }, [index, delay, items.length, reduce]);

  const shown = (reduce ? items : items.slice(0, index + 1)).slice().reverse();

  return (
    <div className={cn("flex flex-col gap-2", className)} {...props}>
      <AnimatePresence initial={false}>
        {shown.map((item) => (
          <AnimatedListItem key={(item as React.ReactElement).key}>{item}</AnimatedListItem>
        ))}
      </AnimatePresence>
    </div>
  );
}
