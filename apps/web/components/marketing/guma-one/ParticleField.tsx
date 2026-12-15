"use client";

import { useEffect, useRef } from "react";

/**
 * A field of fine dust: thousands of tiny dots clustered along two slow, flowing bands (like a
 * galaxy arm), drifting and twinkling, with a gentle parallax toward the pointer.
 * Canvas only, paused when off-screen, a still frame for reduced motion.
 */
export function ParticleField({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0;
    let h = 0;
    let dpr = 1;
    type P = { u: number; band: number; off: number; depth: number; size: number; phase: number; speed: number };
    let parts: P[] = [];
    let mx = 0;
    let my = 0;
    let tx = 0;
    let ty = 0;

    const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

    const build = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width;
      h = r.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(3200, (w * h) / 260));
      parts = Array.from({ length: count }, () => {
        const scatter = Math.random() < 0.18; // some dust outside the bands
        return {
          u: Math.random(),
          band: Math.random() < 0.55 ? 0 : 1,
          off: scatter ? (Math.random() - 0.5) * 2.2 : gauss() * Math.pow(Math.random(), 1.6),
          depth: 0.3 + Math.random() * 0.7,
          size: Math.random() < 0.06 ? 1.6 : Math.random() < 0.4 ? 1 : 0.6,
          phase: Math.random() * Math.PI * 2,
          speed: 0.00002 + Math.random() * 0.00005,
        };
      });
    };

    // Two curved bands sweeping across the section.
    const bandPoint = (band: number, u: number, t: number): [number, number, number] => {
      if (band === 0) {
        const x = w * (0.35 + u * 0.8);
        const y = h * (0.05 + u * 0.45) + Math.sin(u * 5 + t * 0.00015) * h * 0.05;
        return [x, y, h * 0.16];
      }
      const x = w * (-0.1 + u * 0.75);
      const y = h * (0.6 + u * 0.35) + Math.sin(u * 4 + 1 + t * 0.00012) * h * 0.05;
      return [x, y, h * 0.14];
    };

    let raf = 0;
    let visible = true;
    const draw = (t: number) => {
      tx += (mx - tx) * 0.04;
      ty += (my - ty) * 0.04;
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        const u = (p.u + t * p.speed) % 1;
        const [bx, by, spread] = bandPoint(p.band, u, t);
        const x = bx + p.off * spread * 0.6 + tx * 18 * p.depth;
        const y = by + p.off * spread + ty * 12 * p.depth;
        if (x < -4 || x > w + 4 || y < -4 || y > h + 4) continue;
        const tw = 0.55 + 0.45 * Math.sin(t * 0.002 + p.phase);
        ctx.globalAlpha = Math.max(0.08, p.depth * tw * 0.9);
        ctx.fillStyle = p.size > 1.2 ? "#a7f3d0" : "#ffffff";
        ctx.fillRect(x, y, p.size, p.size);
      }
      ctx.globalAlpha = 1;
      if (!reduce && visible) raf = requestAnimationFrame(draw);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };

    build();
    start();

    const ro = new ResizeObserver(() => {
      build();
      if (reduce) start();
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible && !reduce) start();
    });
    io.observe(canvas);
    const onMove = (e: PointerEvent) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className={`pointer-events-none block h-full w-full ${className}`} />;
}
