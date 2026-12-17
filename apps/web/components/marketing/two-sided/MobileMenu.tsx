"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";

/*
 * Phone menu for the two-audience landing: the same links as the desktop nav (For sellers,
 * For buyers, Pricing) plus Log in. A disclosure button, not a modal: it closes when a link is
 * picked, on Escape (focus returns to the button) and on a tap outside.
 */
export function MobileMenu({ loginHref }: { loginHref: string }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const item = "flex min-h-12 items-center rounded-xl px-4 text-base font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const close = () => setOpen(false);

  return (
    <div className="md:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="landing-mobile-menu"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id="landing-mobile-menu"
          className="absolute inset-x-3 top-[76px] z-50 rounded-2xl border border-border bg-background p-2 shadow-[0_24px_48px_-24px_hsl(160_30%_8%/0.4)]"
        >
          <nav aria-label="Main">
            <a href="#sellers" onClick={close} className={item}>For sellers</a>
            <a href="#buyers" onClick={close} className={item}>For buyers</a>
            <Link href="/pricing" onClick={close} className={item}>Pricing</Link>
            <Link href={loginHref} onClick={close} className={item}>Log in</Link>
          </nav>
        </div>
      )}
    </div>
  );
}
