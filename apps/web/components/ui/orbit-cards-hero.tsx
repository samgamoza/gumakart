"use client";

import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { Inter, Newsreader } from "next/font/google";

/*
 * Orbit Hero, adapted from 21st.dev (@floodesign/orbit-cards-hero): a serif headline over a portrait
 * wrapped in a slowly turning ring of curved glass cards.
 *
 * Changes from the original:
 *  - No built-in nav, avatar stacks or user counts. Every word on it is passed in by the page.
 *  - Fonts come from next/font and pictures from /public, instead of ~150 KB inlined in the script.
 *  - Buttons are real links. The ring stops when it is off screen, hidden, or motion is reduced.
 *
 * It is a fixed 1440px stage scaled to its width, so text gets too small below about 1024px:
 * show a normal hero on phones and this one from `lg` up.
 */

const sans = Inter({ subsets: ["latin"], variable: "--oh-sans", display: "swap" });
const serif = Newsreader({ subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"], variable: "--oh-serif", display: "swap" });

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// The design is a fixed 1440x981 stage; it is scaled to the section's width.
const CSS = `
:where(.oh *){box-sizing:border-box;margin:0;padding:0}
.oh{position:relative;width:100%;height:calc(981px * var(--oh-s,1));overflow:hidden;background:#fbfaf7}
.oh .oh-stage{position:absolute;left:0;top:0;width:1440px;height:981px;transform:scale(var(--oh-s,1));transform-origin:0 0;font-family:var(--oh-sans),Inter,system-ui,sans-serif;color:#111;-webkit-font-smoothing:antialiased;line-height:normal;letter-spacing:normal;text-align:left;font-weight:400}
.oh a{color:inherit;text-decoration:none}
.oh .abs{position:absolute}

/* headline */
.oh .btn svg{width:12px;height:12px;transition:transform .3s cubic-bezier(.3,1.4,.5,1)}
.oh .h1{left:0;right:0;top:131px;text-align:center;font-family:var(--oh-serif),Newsreader,serif;color:#121212}
.oh .h1 .l1{display:block;font-weight:500;font-size:101.8px;line-height:88px;font-variation-settings:'opsz' 72;letter-spacing:-.077em;word-spacing:.09em;transform:translateX(-4.5px) scaleX(.935)}
.oh .h1 .l2{display:block;font-style:italic;font-weight:400;font-size:98.4px;line-height:88px;font-variation-settings:'opsz' 72;letter-spacing:-.072em;word-spacing:.09em;transform:translateX(2.5px) scaleX(.987)}
.oh .sub{left:0;right:0;top:325px;text-align:center;font-size:16.5px;line-height:21.5px;color:#8b8a87;letter-spacing:-.01em}
.oh .btn{top:392px;height:48px;border-radius:24px;display:flex;align-items:center;justify-content:center;gap:10px;font-size:15.5px;font-weight:500;letter-spacing:-.015em;cursor:pointer}
.oh .go{left:541px;width:180px;background:#141414;color:#fff;box-shadow:0 10px 24px -12px rgba(0,0,0,.5)}
.oh .go:hover svg{transform:translateX(3px)}
.oh .watch{left:736px;width:160px;background:#fdfcfa;box-shadow:inset 0 0 0 1px #ecebe7,0 6px 18px -12px rgba(0,0,0,.18)}

/* centre: the head in its orbit of cards */
.oh .scene{left:0;top:0;width:1440px;height:981px;perspective:1980px;perspective-origin:907px 747px;pointer-events:none}
.oh .world{position:absolute;inset:0;transform-style:preserve-3d}
.oh .man{position:absolute;left:359px;top:462px;width:720px;height:537px;max-width:none;transform:translateZ(0)}
.oh .ringwrap{position:absolute;left:729px;top:689px;width:0;height:0;transform-style:preserve-3d}
.oh .orb{position:absolute;left:0;top:0;transform-style:preserve-3d;transform:rotateX(15.7deg) rotateZ(-2.8deg)}
.oh .spin,.oh .pnl{position:absolute;left:0;top:0;transform-style:preserve-3d}
.oh .path{position:absolute;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(30,30,30,.15);clip-path:inset(0 0 50% 0)}
.oh .st{position:absolute;overflow:hidden;transition:opacity .5s}
.oh .pn{position:absolute;left:0;top:0;border-radius:14px;overflow:hidden}
.oh .pn.glass{background:linear-gradient(100deg,#efefed,#f8f8f7 42%,#e3e3e1);box-shadow:inset 0 0 0 1px #fff,inset 0 -14px 24px rgba(0,0,0,.04)}
.oh .pn.tile{background:#ccc center/cover no-repeat;box-shadow:inset 0 0 0 2px rgba(255,255,255,.6)}
.oh .pn.drk{background:linear-gradient(90deg,#2c2c2c,#8d8d8d 65%,#d9d9d7)}
.oh .pn .ct{position:absolute;inset:0;transition:opacity .35s}
.oh .bk .pn .ct{opacity:0}
.oh .bk .pn,.oh .bk .pn.tile,.oh .bk .pn.drk{background:#ebebe9!important;box-shadow:none}
.oh .pn i{position:absolute;left:20px;top:50%;width:27px;height:27px;margin-top:-13.5px;border-radius:8px;display:grid;place-items:center;box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
.oh .pn i svg{width:13px;height:13px}
.oh .pn b{position:absolute;left:58px;font-size:19.5px;font-weight:500;letter-spacing:-.025em;color:#191919;line-height:20px}
.oh .pn small{position:absolute;left:58px;font-size:10.4px;color:#7d7c79;letter-spacing:-.005em;white-space:nowrap}
.oh .ic-g{background:linear-gradient(150deg,#e2fc94,#acdf40)}.oh .ic-p{background:linear-gradient(150deg,#d2c3ff,#9c84f4)}.oh .ic-o{background:linear-gradient(150deg,#ffc996,#ff964a)}.oh .ic-b{background:linear-gradient(150deg,#b9d4ff,#5e8ff0)}.oh .ic-k{background:linear-gradient(150deg,#ffc0d2,#ef6f98)}.oh .ic-t{background:linear-gradient(150deg,#a8f0de,#38c4a2)}
.oh .lines{left:0;top:0;width:1440px;height:981px;pointer-events:none;overflow:visible}
.oh .lines path{fill:none;stroke:#cfcdc8;stroke-width:1.1}
.oh .lines .pulse{stroke:#8f8d88;stroke-width:1.4;stroke-linecap:round;stroke-dasharray:26 600;animation:oh-pulse 5.5s cubic-bezier(.45,0,.3,1) 2.6s infinite both}
.oh .lines .pulse.r{animation-delay:4.4s}

/* floating cards */
.oh .card{position:absolute;border-radius:24px;background:#fdfdfc;box-shadow:0 1px 0 rgba(255,255,255,.9) inset,0 0 0 1px rgba(0,0,0,.035),0 22px 40px -22px rgba(40,35,25,.28)}
.oh .cardL{left:110px;top:264px;width:201px;height:197px;transform:rotate(-6deg)}
.oh .cardR{left:1137px;top:366px;width:187px;height:185px;transform:rotate(8deg);border-radius:22px}
.oh .cardL .wave{position:absolute;left:30px;top:31px;width:33px;height:33px;border-radius:50%;background:#f0efec;display:flex;align-items:center;justify-content:center;gap:2.4px}
.oh .wave b{width:2px;border-radius:2px;background:#151515;animation:oh-eq 1.2s ease-in-out infinite}
.oh .wave b:nth-child(1){height:5px;animation-delay:-.2s}.oh .wave b:nth-child(2){height:11px;animation-delay:-.5s}.oh .wave b:nth-child(3){height:16px;animation-delay:-.1s}.oh .wave b:nth-child(4){height:11px;animation-delay:-.7s}.oh .wave b:nth-child(5){height:5px;animation-delay:-.35s}
.oh .card h4{position:absolute;font-size:17px;line-height:20px;font-weight:500;letter-spacing:-.025em;color:#151515}
.oh .card p{position:absolute;font-size:13.5px;line-height:17px;color:#8c8b88;letter-spacing:-.01em}
.oh .cardL h4{left:31px;top:83px;font-size:17.5px;line-height:20.5px}.oh .cardL p{left:31px;top:128px}
.oh .cardR h4{left:27px;top:81px;font-size:17.5px;line-height:20.5px}.oh .cardR p{left:25px;top:129px}

/* badge */
.oh .badge{left:1265px;top:165px;width:90px;height:90px}
.oh .badge .orb{width:90px;height:90px;animation:oh-spin 22s linear infinite}
.oh .badge text{font-family:var(--oh-sans),Inter,sans-serif;font-size:8.6px;font-weight:600;letter-spacing:.2em;fill:#232323}
.oh .badge .star{position:absolute;left:30.5px;top:30.5px;width:29px;height:29px}

/* corners */
.oh .tl-line{left:84px;top:731px;width:29px;height:2px;background:#d9d7d2;border-radius:1px}
.oh .trusted{left:84px;top:747px;font-size:15.5px;line-height:19.5px;color:#8b8a87;letter-spacing:-.01em}
.oh .br-star{left:1271px;top:771px;width:22px;height:24px}
.oh .br-line{left:1224px;top:814px;width:28px;height:2px;background:#d9d7d2;border-radius:1px}
.oh .calm{left:1270px;top:810px;font-size:16.2px;line-height:18.5px;color:#8b8a87;letter-spacing:-.01em}

/* motion */
@keyframes oh-rise{from{opacity:0;translate:0 18px;filter:blur(12px)}to{opacity:1;translate:0 0;filter:blur(0)}}
@keyframes oh-drop{from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:none}}
@keyframes oh-head{from{opacity:0;transform:translateY(70px) scale(.96);filter:blur(14px)}to{opacity:1;transform:none;filter:none}}
@keyframes oh-popL{from{opacity:0;transform:rotate(-16deg) translate(-30px,20px) scale(.86);filter:blur(8px)}to{opacity:1;transform:rotate(-6deg);filter:none}}
@keyframes oh-popR{from{opacity:0;transform:rotate(18deg) translate(30px,20px) scale(.86);filter:blur(8px)}to{opacity:1;transform:rotate(8deg);filter:none}}
@keyframes oh-floatA{0%,100%{translate:0 0;rotate:0deg}50%{translate:0 -9px;rotate:-1.2deg}}
@keyframes oh-floatB{0%,100%{translate:0 0;rotate:0deg}50%{translate:0 -8px;rotate:1.4deg}}
@keyframes oh-draw{from{stroke-dashoffset:var(--len)}to{stroke-dashoffset:0}}
@keyframes oh-pulse{0%{stroke-dashoffset:26;opacity:0}8%{opacity:1}55%{opacity:1}70%,100%{stroke-dashoffset:-330;opacity:0}}
@keyframes oh-spin{to{transform:rotate(360deg)}}
@keyframes oh-twinkle{0%,100%{transform:scale(1) rotate(0)}50%{transform:scale(.78) rotate(45deg)}}
@keyframes oh-eq{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.45)}}
@keyframes oh-pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
@keyframes oh-ringin{from{transform:translateY(60px) scale(.72)}to{transform:none}}
@keyframes oh-facein{from{opacity:0}to{opacity:1}}

.oh .h1 .l1{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) .25s both}
.oh .h1 .l2{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) .42s both}
.oh .sub{animation:oh-rise .9s cubic-bezier(.2,.8,.2,1) .62s both}
.oh .go{animation:oh-rise .8s cubic-bezier(.2,.8,.2,1) .78s both}
.oh .watch{animation:oh-rise .8s cubic-bezier(.2,.8,.2,1) .86s both}
.oh .man{animation:oh-head 1.5s cubic-bezier(.2,.8,.2,1) .45s both}
.oh .ringwrap{animation:oh-ringin 1.8s cubic-bezier(.2,.8,.2,1) .7s both}
.oh .st,.oh .path{animation:oh-facein 1.2s ease .9s both}
.oh .cardL{animation:oh-popL 1.1s cubic-bezier(.2,1.25,.35,1) 1.05s both}
.oh .cardR{animation:oh-popR 1.1s cubic-bezier(.2,1.25,.35,1) 1.2s both}
.oh .cardL .float{animation:oh-floatA 6s ease-in-out 2.2s infinite}
.oh .cardR .float{animation:oh-floatB 6.8s ease-in-out 2.6s infinite}
.oh .float{position:absolute;inset:0;border-radius:inherit}
.oh .lines .base{stroke-dasharray:var(--len);animation:oh-draw 1.3s cubic-bezier(.5,0,.2,1) 1.5s both}
.oh .badge{animation:oh-pop .9s cubic-bezier(.2,1.3,.4,1) 1s both}
.oh .badge .star,.oh .br-star{animation:oh-twinkle 4s ease-in-out 2s infinite}
.oh .corner{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) 1.25s both}

/* screenshots and ?still: show the settled design */
.oh.still *,.oh.still *::before{animation:none!important}
.oh.still .lines .pulse{display:none}

/* adaptation: no built-in nav, so the stage starts 76px higher; scale is right before JS runs */
.oh{--oh-s:tan(atan2(min(100vw,1520px),1440px));height:calc(905px * var(--oh-s,1))}
.oh .oh-stage{top:calc(-76px * var(--oh-s,1))}
.oh .h1 .l2{color:var(--oh-accent,#121212)}
.oh .btn:focus-visible{outline:2px solid var(--oh-accent,#141414);outline-offset:3px}
.oh .watch:hover svg{transform:translateX(3px)}
.oh .pills{position:absolute;left:26px;top:28px;display:flex;gap:5px}
.oh .pills span{height:24px;padding:0 9px;border-radius:12px;background:#f0efec;font-size:10.5px;font-weight:600;letter-spacing:-.01em;color:#1b1b1b;display:grid;place-items:center}
`;

const CHAT = '<svg viewBox="0 0 12 12"><path d="M6 1.3C3.2 1.3 1.2 3.1 1.2 5.4c0 1.2.6 2.3 1.6 3l-.4 2 2.1-1.1c.5.1 1 .2 1.5.2 2.8 0 4.8-1.8 4.8-4.1S8.8 1.3 6 1.3z" fill="#fff"/></svg>';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const cssUrl = (s: string) => "url('" + s.replace(/['\\\n]/g, "") + "')";

type Kind = "card" | "tile" | "glass" | "drk";
// [angle, arc, y, height, kind, card index or tile index, icon colour, haze background]
type Panel = [number, number, number, number, Kind, number?, string?, boolean?];
const P: Panel[] = [
  [-18.1, 33.5, -34.3, 84.2, "card", 0, "ic-g", true],
  [-4.9, 29.2, 102, 74.5, "card", 1, "ic-p"],
  [47.3, 38.9, 43.6, 74.1, "card", 2, "ic-o"],
  [-41.5, 29.6, 86.4, 89.7, "tile", 0],
  [44.3, 29, 157.6, 75.6, "tile", 1],
  [-103.8, 24, -30, 92, "card", 3, "ic-b"],
  [112.6, 20.8, -22, 90, "drk"],
  [-105.2, 21, 90.9, 73, "tile", 2],
  [-127.3, 16, 72.5, 78, "glass"],
  [115.5, 25, 120, 70, "card", 4, "ic-k"],
  [150, 22, -30, 92, "card", 5, "ic-t"],
  [178, 26, 70, 84, "tile", 0],
  [-150, 22, -25, 100, "glass"],
  [-175, 18, 150, 50, "glass"],
];

export interface OrbitCard { title: string; note: string }
export interface OrbitNote { title: [string, string]; body: [string, string] }

export interface OrbitHeroProps {
  titleLine1: string;
  titleLine2: string;
  /** One or two lines. */
  subtitle: string[];
  primary: { label: string; href: string };
  secondary: { label: string; href: string };
  /** Six small cards on the ring, at most about 9 letters in a title and 20 in a note. */
  cards: OrbitCard[];
  /** The two floating notes, left and right. */
  noteLeft: OrbitNote;
  noteRight: OrbitNote & { chips: string[] };
  /** Text around the turning badge, about 30 capital letters. */
  badge: string;
  cornerLeft: [string, string];
  cornerRight: [string, string];
  /** Cut-out portrait in the middle (transparent background, about 4:3). */
  portrait: string;
  /** Up to three pictures for the photo tiles on the ring. */
  tiles: string[];
  /** Soft texture behind the first card. */
  haze?: string;
  /** Colour of the italic line and focus rings. */
  accent?: string;
  /** Seconds for one full turn of the card ring. */
  ringSeconds?: number;
  className?: string;
}

const Arrow = ({ d }: { d: string }) => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const Lines = ({ lines }: { lines: string[] }) => <>{lines.map((l, i) => (<span key={i}>{i > 0 && <br />}{l}</span>))}</>;

export function OrbitHero({
  titleLine1, titleLine2, subtitle, primary, secondary, cards, noteLeft, noteRight, badge, cornerLeft, cornerRight,
  portrait, tiles, haze, accent, ringSeconds = 46, className,
}: OrbitHeroProps) {
  const root = useRef<HTMLElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const cardsKey = JSON.stringify([cards, tiles, haze]);

  // Scale the 1440px stage to the section's width (CSS already does this from the viewport before JS runs).
  useIsoLayoutEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) el.style.setProperty("--oh-s", String(e.contentRect.width / 1440)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A ring of curved glass panels around the head. Each panel is cut into thin vertical strips placed on a
  // cylinder (R), so it bends. The ring is tilted (pitch/roll on .orb) and seen from below.
  useIsoLayoutEffect(() => {
    const rootEl = root.current!, spin = spinRef.current!;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const still = navigator.webdriver || /[?&]still/.test(location.search) || calm.matches;
    rootEl.classList.toggle("still", still);
    const R = 339, MAXSTEP = 3.4, SPEED = 360 / ringSeconds;
    const inner = (p: Panel, W: string, H: number) => {
      const size = "width:" + W + "px;height:" + H + "px";
      if (p[4] === "card") {
        const c = cards[p[5]!] ?? { title: "", note: "" };
        const hz = p[7] && haze ? ";background:linear-gradient(90deg,rgba(251,251,250,.96) 38%,rgba(251,251,250,.3))," + cssUrl(haze) + " center/cover" : "";
        return '<div class="pn glass" style="' + size + hz + '"><div class="ct"><i class="' + p[6] + '">' + CHAT + '</i><b style="top:' + (H / 2 - 21) + 'px">' + esc(c.title) + '</b><small style="top:' + (H / 2 + 4) + 'px">' + esc(c.note) + "</small></div></div>";
      }
      if (p[4] === "tile") {
        const src = tiles[p[5]! % Math.max(tiles.length, 1)];
        return '<div class="pn tile" style="' + size + (src ? ";background-image:" + cssUrl(src) : "") + '"></div>';
      }
      return '<div class="pn ' + p[4] + '" style="' + size + '"></div>';
    };
    spin.innerHTML = "";
    const path = document.createElement("div"); path.className = "path";
    path.style.cssText = "width:" + 2 * (R + 3) + "px;height:" + 2 * (R + 3) + "px;left:" + -(R + 3) + "px;top:" + -(R + 3) + "px;transform:translateY(-52px) rotateX(90deg)";
    spin.parentNode!.insertBefore(path, spin);
    const panels = P.map((p) => {
      const phi = p[0], arc = p[1], y = p[2], H = p[3], n = Math.ceil(arc / MAXSTEP), d = arc / n, rad = Math.PI / 180,
        W = R * arc * rad, slice = W / n, chord = 2 * R * Math.sin(d * rad / 2) + 1.2, el = document.createElement("div");
      let html = "";
      el.className = "pnl";
      for (let i = 0; i < n; i++) {
        const a = phi - arc / 2 + d * (i + .5);
        html += '<div class="st" style="width:' + chord.toFixed(2) + "px;height:" + H + "px;left:" + (-chord / 2).toFixed(2) + "px;top:" + (y - H / 2) + "px;transform:rotateY(" + a.toFixed(3) + "deg) translateZ(" + (R * Math.cos(d * rad / 2)).toFixed(2) + 'px)"><div style="position:absolute;top:0;left:' + (-(i * slice) - (chord - slice) / 2).toFixed(2) + 'px">' + inner(p, W.toFixed(1), H) + "</div></div>";
      }
      el.innerHTML = html; spin.appendChild(el);
      return { el, phi, back: null as boolean | null };
    });
    const place = (a: number) => {
      spin.style.transform = "rotateY(" + a.toFixed(2) + "deg)";
      panels.forEach((p) => { const b = Math.cos((p.phi + a) * Math.PI / 180) < 0.02; if (b !== p.back) { p.back = b; p.el.classList.toggle("bk", b); } });
    };
    place(0);
    if (still) return () => path.remove();

    // Turn only while the hero is on screen and the tab is in front.
    let raf = 0, angle = 0, last = 0, seen = false;
    const frame = (now: number) => { angle += Math.min(now - last, 100) / 1000 * SPEED; last = now; place(angle); raf = requestAnimationFrame(frame); };
    const sync = () => {
      const run = seen && !document.hidden;
      if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
      if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
    };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); });
    io.observe(rootEl);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); cancelAnimationFrame(raf); path.remove(); };
  }, [ringSeconds, cardsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section ref={root} className={["oh", sans.variable, serif.variable, className].filter(Boolean).join(" ")} style={accent ? ({ "--oh-accent": accent } as CSSProperties) : undefined}>
      <style>{CSS}</style>
      <div className="oh-stage">
        <h1 className="abs h1"><span className="l1">{titleLine1}</span> <span className="l2">{titleLine2}</span></h1>
        <p className="abs sub"><Lines lines={subtitle} /></p>
        <a className="abs btn go" href={primary.href}>{primary.label} <Arrow d="M1.5 6h9M7 2.5L10.5 6 7 9.5" /></a>
        <a className="abs btn watch" href={secondary.href}>{secondary.label} <Arrow d="M1.5 6h9M7 2.5L10.5 6 7 9.5" /></a>

        <svg className="abs lines" viewBox="0 0 1440 981" aria-hidden>
          <path className="base" style={{ "--len": "240" } as CSSProperties} d="M219 446C219 520 262 598 420 612" />
          <path className="base" style={{ "--len": "230" } as CSSProperties} d="M1216 548C1214 604 1176 646 1016 662" />
          <path className="pulse" d="M219 446C219 520 262 598 420 612" />
          <path className="pulse r" d="M1216 548C1214 604 1176 646 1016 662" />
        </svg>
        <div className="abs scene" aria-hidden><div className="world">
          {/* Lazy, so a phone that never shows this hero never fetches the portrait. It stays a direct child of
              .world: the ring is sorted in 3D against it. */}
          <img className="man" src={portrait} alt="" width={720} height={537} loading="lazy" decoding="async" />
          <div className="ringwrap"><div className="orb"><div className="spin" ref={spinRef} /></div></div>
        </div></div>

        <div className="card cardL"><div className="float card" style={{ position: "absolute", inset: 0, boxShadow: "none", background: "transparent" }}>
          <span className="wave" aria-hidden><b /><b /><b /><b /><b /></span>
          <h4><Lines lines={noteLeft.title} /></h4>
          <p><Lines lines={noteLeft.body} /></p>
        </div></div>
        <div className="card cardR"><div className="float card" style={{ position: "absolute", inset: 0, boxShadow: "none", background: "transparent" }}>
          <span className="pills">{noteRight.chips.map((c) => <span key={c}>{c}</span>)}</span>
          <h4><Lines lines={noteRight.title} /></h4>
          <p><Lines lines={noteRight.body} /></p>
        </div></div>

        <div className="abs badge" aria-hidden>
          <svg className="orb" viewBox="0 0 90 90"><defs><path id="oh-circ" d="M45 45m-36 0a36 36 0 1 1 72 0a36 36 0 1 1 -72 0" /></defs>
            <text><textPath href="#oh-circ" startOffset="0" textLength="222">{badge}</textPath></text></svg>
          <svg className="star" viewBox="-15 -15 30 30"><path d="M0-15C1-4 3-1.6 13 0C3 1.6 1 4 0 15C-1 4-3 1.6-13 0C-3-1.6-1-4 0-15Z" fill="#141414" /></svg>
        </div>

        <span className="abs tl-line corner" aria-hidden />
        <p className="abs trusted corner"><Lines lines={cornerLeft} /></p>

        <svg className="abs br-star" viewBox="-11 -12 22 24" aria-hidden><path d="M0-12C.8-3.2 2.4-1.2 10 0C2.4 1.2.8 3.2 0 12C-.8 3.2-2.4 1.2-10 0C-2.4-1.2-.8-3.2 0-12Z" fill="#141414" /></svg>
        <span className="abs br-line corner" aria-hidden />
        <p className="abs calm corner"><Lines lines={cornerRight} /></p>
      </div>
    </section>
  );
}

export default OrbitHero;
