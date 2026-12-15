import {
  AlertTriangle,
  Banknote,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Package,
  Printer,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { LiveFlow } from "@/components/marketing/guma-one/LiveFlow";
import type { ToolSlug } from "@/components/marketing/guma-one/tools";

/**
 * One product shot per tool page. Illustrative demo data only — "Luntian Totes" is a made-up shop.
 * Built from real UI patterns in the app, simplified for a marketing page.
 */

function Frame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="relative mx-auto w-full max-w-[460px]">
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b1611] shadow-[0_40px_120px_-30px_rgba(16,185,129,.45)]">
        <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <span className="ml-3 font-mono text-[10px] uppercase tracking-[0.2em] text-white/40">{label}</span>
        </div>
        <div className="bg-[#f4f6f5] p-4 text-neutral-900 sm:p-5">{children}</div>
      </div>
    </div>
  );
}

const pop = (i: number) => ({ animationDelay: `${300 + i * 140}ms` });

function KartDemo() {
  return (
    <Frame label="luntian.guma.one">
      <div className="g1-demo flex items-center gap-3 rounded-xl bg-emerald-700 p-3 text-white" style={pop(0)}>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-sm font-bold">LT</span>
        <div>
          <p className="text-sm font-semibold">Luntian Totes</p>
          <p className="text-[11px] opacity-80">Handmade in Marikina · Ships nationwide</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {[
          { e: "👜", n: "Olive Tote", p: "₱590", s: "4 left", c: "bg-[#5b6b3a]" },
          { e: "🎒", n: "Canvas Pack", p: "₱890", s: "In stock", c: "bg-[#a16207]" },
          { e: "👝", n: "Mini Pouch", p: "₱290", s: "In stock", c: "bg-[#9f1239]" },
          { e: "🛍️", n: "Market Bag", p: "₱450", s: "Sold out", c: "bg-[#334155]" },
        ].map((p, i) => (
          <div key={p.n} className="g1-demo overflow-hidden rounded-xl bg-white shadow-sm" style={pop(i + 1)}>
            <div className={`flex h-20 items-center justify-center text-3xl ${p.c}`}>{p.e}</div>
            <div className="p-2.5">
              <p className="text-[13px] font-semibold">{p.n}</p>
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-bold text-emerald-700">{p.p}</p>
                <p className={`text-[10px] ${p.s === "Sold out" ? "text-rose-600" : "text-neutral-500"}`}>{p.s}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="g1-demo mt-3 flex items-center justify-between rounded-xl bg-neutral-900 px-4 py-3 text-white" style={pop(5)}>
        <span className="text-[12px]">Checkout link copied</span>
        <span className="font-mono text-[11px] text-emerald-400">guma.one/c/OLV-1</span>
      </div>
    </Frame>
  );
}

function PayDemo() {
  return (
    <Frame label="orders / #1042 / payment">
      <div className="g1-demo flex items-center justify-between" style={pop(0)}>
        <div>
          <p className="text-[11px] uppercase tracking-wider text-neutral-500">Order #1042</p>
          <p className="text-lg font-semibold">₱590.00 · GCash</p>
        </div>
        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">Awaiting confirm</span>
      </div>
      <div className="mt-4 grid grid-cols-[110px_1fr] gap-4">
        <div className="g1-demo rounded-xl bg-[#0a63d1] p-3 text-white" style={pop(1)}>
          <p className="text-[10px] opacity-80">GCash receipt</p>
          <p className="mt-6 text-lg font-bold">₱590.00</p>
          <p className="text-[9px] opacity-80">Ref 4021 •••• 77</p>
        </div>
        <div className="space-y-2">
          {[
            { ok: true, t: "Amount matches the order" },
            { ok: true, t: "Paid to your GCash name" },
            { ok: true, t: "Date is today" },
            { ok: true, t: "Reference not used on another order" },
          ].map((c, i) => (
            <p key={c.t} className="g1-demo flex items-center gap-2 text-[12.5px]" style={pop(i + 2)}>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> {c.t}
            </p>
          ))}
        </div>
      </div>
      <p className="g1-demo mt-4 flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-[12px] text-emerald-900" style={pop(6)}>
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> AI pre-check: looks genuine. You make the final call.
      </p>
      <div className="g1-demo mt-3 grid grid-cols-2 gap-2" style={pop(7)}>
        <span className="rounded-lg border border-black/10 bg-white py-2.5 text-center text-[13px] font-semibold">Reject</span>
        <span className="rounded-lg bg-emerald-600 py-2.5 text-center text-[13px] font-semibold text-white">Confirm payment</span>
      </div>
    </Frame>
  );
}

function ShipDemo() {
  const steps = [
    { icon: CheckCircle2, t: "Order confirmed", s: "Today, 9:12 AM", done: true },
    { icon: Package, t: "Packed · waybill added", s: "Today, 11:40 AM", done: true },
    { icon: Bike, t: "Rider picked up", s: "Today, 1:05 PM", done: true },
    { icon: Clock, t: "Out for delivery", s: "Arriving this afternoon", done: false },
  ];
  return (
    <Frame label="guma.one/t/OLV1042">
      <div className="g1-demo rounded-xl bg-white p-4 shadow-sm" style={pop(0)}>
        <p className="text-[11px] uppercase tracking-wider text-neutral-500">Tracking · Luntian Totes</p>
        <p className="mt-1 text-lg font-semibold">Your parcel is on the way</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-200">
          <div className="g1-bar h-full w-3/4 rounded-full bg-emerald-600" />
        </div>
      </div>
      <ol className="mt-4 space-y-0">
        {steps.map((s, i) => (
          <li key={s.t} className="g1-demo flex gap-3" style={pop(i + 1)}>
            <div className="flex flex-col items-center">
              <span className={`flex h-8 w-8 items-center justify-center rounded-full ${s.done ? "bg-emerald-600 text-white" : "border-2 border-emerald-600 bg-white text-emerald-700"}`}>
                <s.icon className="h-4 w-4" />
              </span>
              {i < steps.length - 1 && <span className="h-6 w-px bg-emerald-600/40" />}
            </div>
            <div className="pb-2">
              <p className="text-[13px] font-semibold">{s.t}</p>
              <p className="text-[11px] text-neutral-500">{s.s}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="g1-demo mt-2 text-center text-[11px] text-neutral-500" style={pop(6)}>
        No login needed · shared automatically with the buyer
      </p>
    </Frame>
  );
}

function StoreDemo() {
  return (
    <Frame label="pos · shift 2 · counter 1">
      <div className="grid grid-cols-[1.2fr_1fr] gap-3">
        <div>
          <div className="g1-demo flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-[12px] text-neutral-500 shadow-sm" style={pop(0)}>
            <Search className="h-3.5 w-3.5" /> Search or scan
            <ScanLine className="ml-auto h-3.5 w-3.5 text-emerald-700" />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {["👜 Olive Tote", "🎒 Canvas Pack", "👝 Mini Pouch", "🧴 Leather Care"].map((p, i) => (
              <div key={p} className="g1-demo rounded-lg bg-white p-2.5 text-[11.5px] font-medium shadow-sm" style={pop(i + 1)}>
                {p}
              </div>
            ))}
          </div>
          <p className="g1-demo mt-3 flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800" style={pop(5)}>
            <WifiOff className="h-3.5 w-3.5" /> Offline · 3 sales will sync
          </p>
        </div>
        <div className="g1-demo rounded-lg bg-white p-3 font-mono text-[11px] shadow-sm" style={pop(2)}>
          <p className="text-center font-semibold">LUNTIAN TOTES</p>
          <div className="my-2 border-t border-dashed border-black/20" />
          <p className="flex justify-between"><span>Olive Tote</span><span>590.00</span></p>
          <p className="flex justify-between"><span>Mini Pouch</span><span>290.00</span></p>
          <p className="flex justify-between text-emerald-700"><span>Senior 20%</span><span>-58.00</span></p>
          <div className="my-2 border-t border-dashed border-black/20" />
          <p className="flex justify-between font-semibold"><span>TOTAL</span><span>822.00</span></p>
          <p className="flex justify-between text-neutral-500"><span>Cash</span><span>500.00</span></p>
          <p className="flex justify-between text-neutral-500"><span>GCash</span><span>322.00</span></p>
          <p className="mt-2 flex items-center justify-center gap-1 text-neutral-500"><Printer className="h-3 w-3" /> 58 mm</p>
        </div>
      </div>
      <div className="g1-demo mt-3 flex items-center justify-between rounded-lg bg-neutral-900 px-4 py-2.5 text-[12px] text-white" style={pop(6)}>
        <span className="flex items-center gap-1.5"><Banknote className="h-4 w-4" /> Split payment</span>
        <span className="flex items-center gap-1 text-emerald-400"><Wifi className="h-3.5 w-3.5" /> Stock shared with online</span>
      </div>
    </Frame>
  );
}

function GrowDemo() {
  return (
    <Frame label="grow / broadcasts / new">
      <div className="g1-demo flex items-center justify-between rounded-xl bg-white p-3 shadow-sm" style={pop(0)}>
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"><Users className="h-4 w-4" /></span>
          <div>
            <p className="text-[13px] font-semibold">Bought twice or more</p>
            <p className="text-[11px] text-neutral-500">Segment · updated today</p>
          </div>
        </div>
        <span className="font-mono text-[11px] text-neutral-500">Payday · 15th</span>
      </div>
      <div className="g1-demo mt-3 rounded-xl bg-white p-4 shadow-sm" style={pop(1)}>
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
          <Sparkles className="h-3.5 w-3.5" /> AI draft · edit before sending
        </p>
        <p className="mt-2 text-[13.5px] leading-relaxed">
          Hi suki! Sweldo na 🎉 May 10% off ka sa lahat ng totes hanggang Linggo, salamat sa pagbalik-balik. Eto ang link mo 👇
        </p>
        <p className="mt-2 font-mono text-[11px] text-emerald-700">guma.one/c/PAYDAY</p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { i: Send, t: "Scheduled", s: "15th, 6 PM" },
          { i: Star, t: "Review asks", s: "After delivery" },
          { i: AlertTriangle, t: "Opt-out", s: "Always on" },
        ].map((x, k) => (
          <div key={x.t} className="g1-demo rounded-lg bg-white p-2.5 text-center shadow-sm" style={pop(k + 2)}>
            <x.i className="mx-auto h-4 w-4 text-emerald-700" />
            <p className="mt-1 text-[11.5px] font-semibold">{x.t}</p>
            <p className="text-[10px] text-neutral-500">{x.s}</p>
          </div>
        ))}
      </div>
      <div className="g1-demo mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2.5 text-[13px] font-semibold text-white" style={pop(5)}>
        <Check className="h-4 w-4" /> Approve & schedule
      </div>
    </Frame>
  );
}

export function ToolDemo({ slug }: { slug: ToolSlug }) {
  switch (slug) {
    case "kart":
      return <KartDemo />;
    case "chat":
      return <LiveFlow />;
    case "pay":
      return <PayDemo />;
    case "ship":
      return <ShipDemo />;
    case "store":
      return <StoreDemo />;
    case "grow":
      return <GrowDemo />;
  }
}

/** CSS the demos rely on (put once on the page). */
export const TOOL_DEMO_CSS = `
  @keyframes g1-demo-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
  .g1-demo { animation: g1-demo-in .6s cubic-bezier(.16,1,.3,1) both; }
  @keyframes g1-bar { from { width: 0; } }
  .g1-bar { animation: g1-bar 1.6s cubic-bezier(.16,1,.3,1) .6s both; }
  @media (prefers-reduced-motion: reduce) { .g1-demo, .g1-bar { animation: none; } }
`;
