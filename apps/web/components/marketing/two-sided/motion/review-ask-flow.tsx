"use client";

import { useRef } from "react";
import { Check, Mail, Star } from "lucide-react";
import { AnimatedBeam } from "./animated-beam";

/* The three steps of a review ask, joined by a glowing line that runs down through them. */
export function ReviewAskFlow() {
  const containerRef = useRef<HTMLOListElement>(null);
  const deliveredRef = useRef<HTMLSpanElement>(null);
  const emailRef = useRef<HTMLSpanElement>(null);
  const starRef = useRef<HTMLSpanElement>(null);

  const dot = "relative z-10 mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ring-4 ring-[hsl(160_30%_8%)]";

  return (
    <ol ref={containerRef} className="relative mt-6 space-y-7 text-sm">
      <AnimatedBeam containerRef={containerRef} fromRef={deliveredRef} toRef={emailRef} duration={2.4} repeatDelay={2.2} />
      <AnimatedBeam
        containerRef={containerRef}
        fromRef={emailRef}
        toRef={starRef}
        duration={2.4}
        delay={1.2}
        repeatDelay={2.2}
      />
      <li className="flex items-start gap-4">
        <span ref={deliveredRef} className={`${dot} bg-emerald-950 text-emerald-300`}>
          <Check className="h-4 w-4" aria-hidden />
        </span>
        <div className="pt-1">
          <p className="font-semibold">Delivered</p>
          <p className="text-white/55">Marked delivered by the seller</p>
        </div>
      </li>
      <li className="flex items-start gap-4">
        <span ref={emailRef} className={`${dot} bg-emerald-950 text-emerald-300`}>
          <Mail className="h-4 w-4" aria-hidden />
        </span>
        <div className="pt-1">
          <p className="font-semibold">&ldquo;Kumusta ang order mo?&rdquo;</p>
          <p className="text-white/55">Sent to the buyer&apos;s email, once</p>
        </div>
      </li>
      <li className="flex items-start gap-4">
        <span ref={starRef} className={`${dot} bg-amber-950 text-amber-300`}>
          <Star className="h-4 w-4" aria-hidden />
        </span>
        <div className="pt-1">
          <p className="font-semibold">Rated 5 stars</p>
          <p className="text-white/55">Now showing on the product page</p>
        </div>
      </li>
    </ol>
  );
}
