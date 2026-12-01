"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@gumakart/ui";

/**
 * COD follow-up: the buyer confirms their cash-on-delivery order with one tap, so the shop can pack it.
 * Shown only while the order still needs a confirmation (open, COD due, not packed yet).
 */
export function CodConfirmCard({
  tenantSlug,
  orderNumber,
  accessToken,
  shopName,
  totalLabel,
  address,
  lang = "en",
}: {
  tenantSlug: string;
  orderNumber: string;
  accessToken: string;
  shopName: string;
  totalLabel: string;
  address: string | null;
  lang?: "en" | "tl";
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const tx = (en: string, tl: string) => (lang === "tl" ? tl : en);

  async function confirm() {
    setState("busy");
    setError(null);
    try {
      const res = await fetch("/api/orders/cod-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantSlug, orderNumber, accessToken }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        setState("error");
        setError(data.error ?? tx("Couldn't confirm. Try again.", "Hindi na-confirm. Subukan ulit."));
        return;
      }
      setState("done");
      router.refresh();
    } catch {
      setState("error");
      setError(tx("No connection. Try again.", "Walang internet. Subukan ulit."));
    }
  }

  if (state === "done") {
    return (
      <Card className="border-emerald-200 bg-emerald-50/70" data-testid="cod-confirmed">
        <p className="font-semibold text-emerald-800">{tx("Thanks! Your order is confirmed.", "Salamat! Confirmed na ang order mo.")}</p>
        <p className="mt-1 text-sm text-emerald-800/80">
          {tx(`${shopName} will pack it now. Please have ${totalLabel} ready for the rider.`, `Ipa-pack na ito ng ${shopName}. Ihanda lang po ang ${totalLabel} para sa rider.`)}
        </p>
      </Card>
    );
  }

  return (
    <Card className="border-amber-200 bg-amber-50/70" data-testid="cod-confirm-card">
      <h2 className="font-semibold">{tx("Please confirm your cash-on-delivery order", "I-confirm po ang COD order mo")}</h2>
      <p className="mt-1 text-sm text-neutral-700">
        {tx(
          `${shopName} packs COD orders once you confirm. You'll pay ${totalLabel} when it arrives.`,
          `Ipa-pack ng ${shopName} ang order kapag na-confirm mo. Babayaran mo ang ${totalLabel} pagdating nito.`
        )}
      </p>
      {address ? (
        <p className="mt-2 rounded-lg bg-white/80 px-3 py-2 text-sm text-neutral-800">
          <span className="block text-xs font-medium text-neutral-500">{tx("Deliver to", "Ihahatid sa")}</span>
          {address}
        </p>
      ) : null}
      <Button className="mt-3 w-full" onClick={() => void confirm()} disabled={state === "busy"} data-testid="cod-confirm-button">
        {state === "busy" ? tx("Confirming…", "Kinukumpirma…") : tx("Yes, confirm my order", "Oo, i-confirm ang order ko")}
      </Button>
      <p className="mt-2 text-xs text-neutral-500">
        {tx("Wrong address or changed your mind? Message the shop instead.", "Mali ang address o ayaw na? I-message na lang po ang shop.")}
      </p>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </Card>
  );
}
