import type { Metadata } from "next";
import { DELIVERY_STATUS_LABEL, DELIVERY_STATUS_LABEL_TL, getPublicShipmentByToken, type PublicShipmentView } from "@gumakart/db";
import { CopyWaybillButton } from "./copy-waybill-button";

/**
 * Parcel tracking Phase 1: the buyer's tracking link (/t/<opaque token>). Shows the courier, status, last
 * scan and the scan timeline. Never the buyer's address or phone, the order, or the seller's notes.
 */
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ token: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const view = await getPublicShipmentByToken(token).catch(() => null);
  return {
    title: view ? `${view.courierName} parcel from ${view.shopName}` : "Parcel tracking",
    robots: { index: false, follow: false },
  };
}

function manila(d: Date): string {
  return d.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const TONE: Record<PublicShipmentView["status"], string> = {
  awaiting_first_scan: "bg-slate-100 text-slate-700",
  in_transit: "bg-sky-100 text-sky-800",
  out_for_delivery: "bg-violet-100 text-violet-800",
  delivered: "bg-emerald-100 text-emerald-800",
  failed_attempt: "bg-amber-100 text-amber-900",
  returned: "bg-rose-100 text-rose-800",
  unknown: "bg-slate-100 text-slate-700",
};

export default async function TrackingPage({ params }: PageProps) {
  const { token } = await params;
  const view = await getPublicShipmentByToken(token).catch(() => null);

  if (!view) {
    return (
      <main className="min-h-screen bg-gray-50 px-4 py-10">
        <div className="mx-auto max-w-md rounded-2xl bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-gray-900">Tracking link not found</h1>
          <p className="mt-2 text-sm text-gray-600">Check the link from the shop, or ask them for a new one.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-6">
      <div className="mx-auto max-w-md space-y-4">
        <section className="rounded-2xl bg-white p-5 shadow-sm" aria-labelledby="parcel-title">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Parcel from {view.shopName}</p>
          <h1 id="parcel-title" className="mt-1 text-xl font-bold text-gray-900">
            {view.courierName}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <span>
              Tracking no. <span className="font-mono font-semibold">{view.trackingNumber}</span>
            </span>
            <CopyWaybillButton value={view.trackingNumber} />
          </div>

          <p className={`mt-4 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${TONE[view.status]}`} data-testid="tracking-status">
            {DELIVERY_STATUS_LABEL[view.status]}
          </p>
          <p className="mt-1 text-sm text-gray-500">{DELIVERY_STATUS_LABEL_TL[view.status]}</p>
          <p className="mt-2 text-sm text-gray-600">
            {view.lastScanAt ? <>Last courier update: {manila(view.lastScanAt)}</> : view.automatic ? "No courier scan yet. It usually appears within a day of drop-off." : null}
          </p>

          {view.replaced ? <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">The shop corrected the tracking number. This page shows the new one.</p> : null}

          {!view.automatic || view.trackingPending || view.trackingFailed ? (
            <div className="mt-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
              {!view.automatic || view.trackingFailed ? "Updates for this parcel aren't shown here." : "Automatic updates are still being set up."}{" "}
              {view.courierWebsite ? (
                <>
                  Copy the tracking number and check it on the{" "}
                  <a href={view.courierWebsite} target="_blank" rel="noopener noreferrer" className="font-semibold text-violet-700 underline underline-offset-2">
                    {view.courierName} website
                  </a>
                  .
                </>
              ) : (
                "Ask the shop for the courier's tracking page."
              )}
            </div>
          ) : null}
        </section>

        {view.events.length > 0 ? (
          <section className="rounded-2xl bg-white p-5 shadow-sm" aria-labelledby="timeline-title">
            <h2 id="timeline-title" className="text-sm font-semibold text-gray-900">
              Courier updates
            </h2>
            <ol className="mt-3 space-y-4 border-l-2 border-gray-200 pl-4">
              {view.events.map((e, i) => (
                <li key={`${e.occurredAt.toISOString()}-${i}`} className="relative">
                  <span className={`absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-violet-600" : "bg-gray-300"}`} aria-hidden />
                  <p className={`text-sm ${i === 0 ? "font-semibold text-gray-900" : "text-gray-800"}`}>{e.text}</p>
                  <p className="text-xs text-gray-500">
                    {manila(e.occurredAt)}
                    {e.location ? ` · ${e.location}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <p className="text-center text-xs text-gray-400">Times are Philippine time. Updates come from the courier.</p>
      </div>
    </main>
  );
}
