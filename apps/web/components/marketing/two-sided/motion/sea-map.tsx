"use client";

import { useEffect, useRef } from "react";
import seaLand from "@/lib/sea-land.json";

/*
 * Southeast Asia as a faint silhouette filled with tiny stars: each star is a small business.
 * Stars drop in, settle on the land, twinkle, fade and reappear elsewhere; the six markets pulse at
 * their capitals, Manila strongest. Ported from guma.one's SeaMap (Guma One's own code) so the two
 * sites share one GUMA OS finale. Draws once and holds still for reduced motion, and pauses when off
 * screen or in a background tab.
 *
 * Coastlines: Natural Earth 1:50m land (public domain, naturalearthdata.com), simplified.
 */

const VIEW = { lon0: 91.5, lon1: 134, lat0: -11.5, lat1: 26.5 };
const LAND = (seaLand as { polygons: number[][][] }).polygons as Array<Array<[number, number]>>;
const HUBS = [
  { name: "Manila", lon: 121.0, lat: 14.6, home: true },
  { name: "Hanoi", lon: 105.85, lat: 21.03 },
  { name: "Bangkok", lon: 100.5, lat: 13.75 },
  { name: "Kuala Lumpur", lon: 101.7, lat: 3.14 },
  { name: "Singapore", lon: 103.82, lat: 1.35 },
  { name: "Jakarta", lon: 106.8, lat: -6.2 },
];
const STAR = ["#8DC63F", "#6EAE1E", "#2BA8E0", "#D9F0B8", "#FFFFFF"];

type Star = { x: number; y: number; c: string; r: number; born: number; life: number; drop: number; ph: number };

export function SeaMap({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let land: Path2D | null = null;
    let stars: Star[] = [];
    let spots: Array<[number, number]> = [];
    let raf = 0;
    let visible = false;
    let proj: (lon: number, lat: number) => [number, number] = () => [0, 0];

    const project = () => {
      // Fit the map's box in the canvas, anchored right on wide screens so the text on the left stays clear.
      const lonSpan = VIEW.lon1 - VIEW.lon0;
      const latSpan = VIEW.lat1 - VIEW.lat0;
      const s = Math.min(w / lonSpan, h / latSpan) * (w > 900 ? 1 : 1.05);
      const mw = lonSpan * s;
      const mh = latSpan * s;
      const ox = w > 900 ? w - mw - w * 0.02 : (w - mw) / 2;
      const oy = (h - mh) / 2;
      return (lon: number, lat: number): [number, number] => [ox + (lon - VIEW.lon0) * s, oy + (VIEW.lat1 - lat) * s];
    };

    const newStar = (): Star => {
      const [x, y] = spots[Math.floor(Math.random() * spots.length)] ?? [0, 0];
      const c = STAR[Math.random() < 0.1 ? 4 : Math.floor(Math.random() * 4)]!;
      return {
        x,
        y,
        c,
        r: 0.6 + Math.random() * 1.3,
        born: performance.now() - (reduce ? 99_999 : Math.random() * 12_000),
        life: 9000 + Math.random() * 9000,
        drop: 18 + Math.random() * 26,
        ph: Math.random() * Math.PI * 2,
      };
    };

    const seed = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      proj = project();
      land = new Path2D();
      for (const poly of LAND) {
        poly.forEach(([lon, lat], i) => {
          const [x, y] = proj(lon, lat);
          if (i) land!.lineTo(x, y);
          else land!.moveTo(x, y);
        });
        land.closePath();
      }
      // Candidate spots on land, on a loose jittered grid so coverage looks even.
      spots = [];
      const step = Math.max(4.5, Math.min(w, h) / 120);
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const jx = x + (Math.random() - 0.5) * step;
          const jy = y + (Math.random() - 0.5) * step;
          if (ctx.isPointInPath(land, jx * dpr, jy * dpr)) spots.push([jx, jy]);
        }
      }
      stars = Array.from({ length: Math.round(spots.length * 0.55) }, () => newStar());
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      if (!land) return;
      ctx.fillStyle = "rgba(255,255,255,0.045)";
      ctx.fill(land);
      ctx.strokeStyle = "rgba(141,198,63,0.18)";
      ctx.lineWidth = 1;
      ctx.stroke(land);

      for (let i = 0; i < stars.length; i++) {
        let s = stars[i]!;
        let age = t - s.born;
        if (!reduce && age > s.life) {
          s = stars[i] = newStar();
          s.born = t;
          age = 0;
        }
        const k = reduce ? 1 : Math.min(1, age / 900);
        const ease = 1 - (1 - k) ** 3;
        const fade = reduce ? 1 : Math.min(1, (s.life - age) / 1200);
        const tw = reduce ? 0.9 : 0.65 + 0.35 * Math.sin(t * 0.003 + s.ph);
        const y = s.y - (1 - ease) * s.drop;
        ctx.globalAlpha = Math.max(0, ease * fade * tw);
        ctx.fillStyle = s.c;
        ctx.beginPath();
        ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (!reduce && k < 1) {
          ctx.globalAlpha *= 0.35;
          ctx.fillRect(s.x - 0.4, y - 8 * (1 - ease), 0.8, 8 * (1 - ease));
        }
      }
      ctx.globalAlpha = 1;

      ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
      for (const hub of HUBS) {
        const [x, y] = proj(hub.lon, hub.lat);
        const p = reduce ? 0.5 : (t / (hub.home ? 1800 : 2600) + hub.lon) % 1;
        ctx.strokeStyle = hub.home ? "#8DC63F" : "#2BA8E0";
        ctx.globalAlpha = 1 - p;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 4 + p * (hub.home ? 26 : 16), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = hub.home ? "#8DC63F" : "#FFFFFF";
        ctx.beginPath();
        ctx.arc(x, y, hub.home ? 4 : 2.6, 0, Math.PI * 2);
        ctx.fill();
        if (w > 520) {
          ctx.fillStyle = "rgba(255,255,255,0.7)";
          ctx.fillText(hub.name, x + 8, y + 4);
        }
      }
    };

    const loop = (t: number) => {
      draw(t);
      if (visible && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      if (reduce) draw(performance.now());
      else raf = requestAnimationFrame(loop);
    };

    seed();
    draw(performance.now());
    const ro = new ResizeObserver(() => {
      seed();
      draw(performance.now());
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      if (visible) start();
      else cancelAnimationFrame(raf);
    });
    io.observe(canvas);
    const onVis = () => {
      if (visible && !document.hidden) start();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} />;
}
