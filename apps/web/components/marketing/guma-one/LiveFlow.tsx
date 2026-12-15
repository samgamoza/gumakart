"use client";

import { useEffect, useState } from "react";
import { Check, MapPin, Package, ShieldCheck, Sparkles, Wallet } from "lucide-react";

/**
 * The hero "product shot": one buyer conversation played as a loop —
 * chat → AI checks stock → checkout link → paid → parcel on the way.
 * Illustrative demo data only (no real shop, no real figures).
 */

type Step =
  | { kind: "buyer"; text: string }
  | { kind: "ai"; text: string }
  | { kind: "check"; text: string }
  | { kind: "link" }
  | { kind: "paid" }
  | { kind: "track" };

const SCRIPT: Step[] = [
  { kind: "buyer", text: "Pabili po ng tote, yung olive. Magkano?" },
  { kind: "check", text: "Stock check · Olive: 4 left" },
  { kind: "ai", text: "Meron pa po! ₱590 ang Olive Tote. Eto po ang link, GCash, Maya o COD 👇" },
  { kind: "link" },
  { kind: "paid" },
  { kind: "track" },
];

const STEP_MS = 1500;

// Rail under the phone: lights up as the script reaches each stage.
const RAIL = [
  { label: "Chat", at: 1 },
  { label: "Stock", at: 2 },
  { label: "Paid", at: 5 },
  { label: "Shipped", at: 6 },
];

export function LiveFlow() {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(SCRIPT.length);
      return;
    }
    const id = window.setInterval(() => {
      setShown((n) => (n >= SCRIPT.length + 2 ? 0 : n + 1));
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="relative mx-auto w-full max-w-[340px]">
      <style>{`
        @keyframes g1-pop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
        .g1-pop { animation: g1-pop .45s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes g1-dots { 0%,80%,100% { opacity: .25 } 40% { opacity: 1 } }
        .g1-dot { animation: g1-dots 1.2s infinite; }
      `}</style>

      <div className="rounded-[2.6rem] border border-white/15 bg-[#0b0f0d] p-2.5 shadow-[0_40px_120px_-20px_rgba(16,185,129,.45)]">
        <div className="flex h-[540px] flex-col overflow-hidden rounded-[2.1rem] bg-[#f4f6f5]">
          {/* Chat header */}
          <div className="flex items-center gap-2.5 border-b border-black/5 bg-white px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
              LT
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-neutral-900">Luntian Totes</p>
              <p className="flex items-center gap-1 text-[10px] text-emerald-700">
                <Sparkles className="h-3 w-3" /> Guma One AI is replying · you can take over
              </p>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-end gap-2.5 overflow-hidden p-3.5">
            {SCRIPT.slice(0, Math.min(shown, SCRIPT.length)).map((step, i) => (
              <Bubble key={`${i}-${step.kind}`} step={step} />
            ))}
            {shown < SCRIPT.length && shown > 0 && SCRIPT[shown]?.kind === "ai" && (
              <div className="g1-pop flex w-14 gap-1 rounded-2xl rounded-bl-md bg-white px-3 py-2.5 shadow-sm">
                {[0, 1, 2].map((d) => (
                  <span
                    key={d}
                    className="g1-dot h-1.5 w-1.5 rounded-full bg-neutral-500"
                    style={{ animationDelay: `${d * 0.15}s` }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="What just happened">
        {RAIL.map((r) => {
          const on = shown >= r.at;
          return (
            <li key={r.label} className="text-center">
              <span className={`block h-[3px] rounded-full transition-colors duration-500 ${on ? "bg-emerald-400" : "bg-white/15"}`} />
              <span className={`mt-2 block font-mono text-[10px] uppercase tracking-[0.18em] transition-colors duration-500 ${on ? "text-white" : "text-white/35"}`}>
                {r.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Bubble({ step }: { step: Step }) {
  switch (step.kind) {
    case "buyer":
      return (
        <p className="g1-pop ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-emerald-600 px-3.5 py-2 text-[13px] leading-snug text-white">
          {step.text}
        </p>
      );
    case "ai":
      return (
        <p className="g1-pop max-w-[85%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-[13px] leading-snug text-neutral-800 shadow-sm">
          {step.text}
        </p>
      );
    case "check":
      return (
        <p className="g1-pop mx-auto flex items-center gap-1.5 rounded-full border border-emerald-600/20 bg-emerald-50 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-emerald-800">
          <ShieldCheck className="h-3 w-3" /> {step.text}
        </p>
      );
    case "link":
      return (
        <div className="g1-pop max-w-[85%] overflow-hidden rounded-2xl rounded-bl-md bg-white shadow-sm">
          <div className="flex items-center gap-3 p-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#5b6b3a] text-xl">👜</span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-neutral-900">Olive Tote × 1</p>
              <p className="text-[13px] font-bold text-emerald-700">₱590</p>
            </div>
          </div>
          <p className="border-t border-black/5 bg-neutral-900 py-2 text-center text-[12px] font-semibold text-white">
            Checkout · GCash / Maya / COD
          </p>
        </div>
      );
    case "paid":
      return (
        <Event icon={<Wallet className="h-3.5 w-3.5" />} title="Paid via GCash · ₱590" sub="Receipt pre-checked · you confirm in one tap" />
      );
    case "track":
      return (
        <Event icon={<Package className="h-3.5 w-3.5" />} title="Parcel on the way" sub={<span className="flex items-center gap-1"><MapPin className="h-3 w-3" /> Tracking link sent to buyer</span>} />
      );
  }
}

function Event({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: React.ReactNode }) {
  return (
    <div className="g1-pop flex items-center gap-2.5 rounded-xl border border-black/5 bg-white/80 px-3 py-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">{icon}</span>
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-[12px] font-semibold text-neutral-900">
          {title} <Check className="h-3 w-3 text-emerald-600" />
        </p>
        <p className="text-[10px] text-neutral-500">{sub}</p>
      </div>
    </div>
  );
}
