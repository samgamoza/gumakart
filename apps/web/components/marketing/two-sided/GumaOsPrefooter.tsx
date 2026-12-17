/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { adminUrl } from "@/lib/utils";
import { SeaMap } from "./motion/sea-map";

/*
 * The GUMA OS finale before the footer, shared with guma.one (its BrandPrefooter): Southeast Asia
 * as a field of small businesses, then the GUMA OS wordmark across a green band. On GumaKart the
 * invitation says what this site is in that picture: the way in. Colours are guma.one's own
 * (night #0F2F51, band #0F5E48, leaf #6EAE1E) so the two sites read as one family.
 */

const GUMA_OS_URL = "https://guma.one";

export function GumaOsPrefooter() {
  return (
    <div>
      <section aria-labelledby="guma-os-join" className="relative overflow-hidden bg-[#0F2F51] text-white">
        <div className="absolute inset-0 opacity-90 lg:left-[30%] lg:opacity-100">
          <SeaMap />
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[#0F2F51]/55 lg:bg-transparent lg:bg-gradient-to-r lg:from-[#0F2F51] lg:via-[#0F2F51]/40 lg:to-transparent"
        />
        <div className="relative mx-auto flex max-w-6xl flex-col justify-center px-5 py-24 sm:px-6 md:py-32 lg:min-h-[600px]">
          <p className="font-display text-base font-bold text-[#D9F0B8]">GumaKart, the gateway to GUMA OS</p>
          <h2 id="guma-os-join" className="mt-4 max-w-[14ch] font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Join the loop.
          </h2>
          <p className="mt-5 max-w-[48ch] text-lg leading-relaxed text-[#B5CBDD]">
            Your shop link is the first step. GUMA OS connects every sale, payment, delivery and customer for Philippine
            small businesses in one place. Your customer list stays yours.
          </p>
          <p className="mt-6 flex max-w-[42ch] items-center gap-2 text-sm text-[#B5CBDD]">
            <span aria-hidden className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#8DC63F]" />
            Start with GumaKart free, grow into the whole OS
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={`${adminUrl}/signup`}
              className="group inline-flex min-h-12 items-center gap-2 rounded-full bg-[#6EAE1E] px-6 font-semibold text-[#0F2F51] transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F2F51] active:scale-[0.97] motion-reduce:hover:translate-y-0"
            >
              Start with GumaKart free
              <ArrowRight className="h-[18px] w-[18px] transition-transform duration-200 group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0" aria-hidden />
            </Link>
            <a
              href={GUMA_OS_URL}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-12 items-center gap-2 rounded-full px-6 font-semibold ring-1 ring-white/30 transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[0.97] motion-reduce:hover:translate-y-0"
            >
              Explore GUMA OS
              <ArrowUpRight className="h-[18px] w-[18px]" aria-hidden />
              <span className="sr-only"> (opens guma.one in a new tab)</span>
            </a>
          </div>
        </div>
      </section>

      <section aria-label="GUMA OS" className="bg-[#0F5E48] text-white">
        <div className="mx-auto max-w-6xl px-5 pb-20 pt-16 sm:px-6 md:pt-24">
          <a href={GUMA_OS_URL} target="_blank" rel="noopener" className="block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <img src="/brand/guma-os-wordmark-dark.svg" alt="GUMA OS (opens guma.one)" className="block h-auto w-full select-none" draggable={false} />
          </a>
          <p className="mt-6 max-w-[60ch] font-display text-[clamp(1.25rem,0.9rem+1.4vw,2rem)] font-bold leading-tight tracking-[-0.01em] md:mt-8">
            <span className="text-white/70">The operating system for the whole business:</span>{" "}
            <span className="text-white">All-in-one.</span> <span className="text-[#D9F0B8]">AI-powered.</span>{" "}
            <span className="text-white">Human-led.</span>
          </p>
          <p className="mt-4 text-[#D9F0B8]">GumaKart is where it starts.</p>
        </div>
      </section>
    </div>
  );
}
