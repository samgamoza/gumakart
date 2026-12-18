"use client";

/**
 * Phase 36e: Settings → Payments → Scan to pay. The seller adds the QR Ph code from their own GCash,
 * Maya or bank app. Buyers then get a QR with the amount and order number already filled in, and the
 * money still goes straight to the seller. It stays off for buyers until a ₱1 test payment worked.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { SettingsCard } from "@/components/settings/settings-forms";

type Account = { key: "gcash" | "maya" | "bank"; label: string };
type Source = {
  id: string;
  accountKey: string;
  merchantName: string | null;
  kind: "p2m" | "p2p" | "unknown";
  verifiedAt: string | null;
  testPayload: string | null;
};

/** The browser's built-in QR reader (Chrome on Android and desktop; not Safari). */
type BarcodeDetectorLike = { detect: (source: ImageBitmap) => Promise<Array<{ rawValue: string }>> };
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

function detectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof ctor === "function" ? ctor : null;
}

async function readQrFromImage(file: File): Promise<string | null> {
  const Ctor = detectorCtor();
  if (!Ctor) throw new Error("no_detector");
  const bitmap = await createImageBitmap(file);
  try {
    const found = await new Ctor({ formats: ["qr_code"] }).detect(bitmap);
    return found[0]?.rawValue ?? null;
  } finally {
    bitmap.close();
  }
}

function TestQr({ payload, label }: { payload: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    void QRCode.toDataURL(payload, { margin: 2, width: 240, errorCorrectionLevel: "M" }).then(setSrc);
  }, [payload]);
  if (!src) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`₱1.00 test QR for ${label}`} width={180} height={180} className="rounded-lg border bg-white p-1" />
      <a href={src} download="gumapay-test-qr.png" className="text-xs underline">
        Save test QR
      </a>
    </div>
  );
}

function AccountRow({ account, source, onChanged }: { account: Account; source: Source | undefined; onChanged: () => Promise<void> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amountShown, setAmountShown] = useState(false);
  const [moneyArrived, setMoneyArrived] = useState(false);

  async function addFromImage(file: File) {
    setBusy(true);
    setError(null);
    try {
      let payload: string | null = null;
      try {
        payload = await readQrFromImage(file);
      } catch (e) {
        if (e instanceof Error && e.message === "no_detector") {
          setError("This browser can't read QR images. Open this page in Chrome (Android phone or computer) and try again.");
          return;
        }
        throw e;
      }
      if (!payload) {
        setError("No QR code found in that image. Use a clear screenshot of the QR only.");
        return;
      }
      const res = await fetch("/api/gumapay/qrph", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountKey: account.key, payload }),
      });
      const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "Could not save this QR code.");
        return;
      }
      setAmountShown(false);
      setMoneyArrived(false);
      await onChanged();
    } catch {
      setError("Could not read that image.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (!source) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/gumapay/qrph/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not update this QR code.");
      return;
    }
    await onChanged();
  }

  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{account.label}</p>
        {source?.verifiedAt ? (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">On for buyers</span>
        ) : source ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Needs a ₱1 test</span>
        ) : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Off</span>
        )}
      </div>

      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      {!source ? (
        <p className="text-sm text-muted-foreground">
          In your {account.key === "bank" ? "bank" : account.key === "maya" ? "Maya" : "GCash"} app, open your QR for receiving money, take a
          screenshot, and upload it here.
        </p>
      ) : source.verifiedAt ? (
        <p className="text-sm text-muted-foreground">
          Buyers who pick this account see a QR with the exact amount and order number filled in
          {source.merchantName ? ` (paying ${source.merchantName})` : ""}. The money goes straight to your account.
        </p>
      ) : source.testPayload ? (
        <div className="space-y-3">
          <p className="text-sm">
            Test it before buyers see it. From a <strong>different</strong> phone or account, scan this QR
            {source.merchantName ? ` (it pays ${source.merchantName})` : ""} and pay it.
          </p>
          <TestQr payload={source.testPayload} label={account.label} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={amountShown} onChange={(e) => setAmountShown(e.target.checked)} />
            The app showed <strong>₱1.00</strong> already filled in.
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={moneyArrived} onChange={(e) => setMoneyArrived(e.target.checked)} />
            The ₱1.00 arrived in this account.
          </label>
          <button
            type="button"
            disabled={busy || !amountShown || !moneyArrived}
            onClick={() => void patch({ action: "verify", amountWasFilledIn: amountShown, moneyArrived })}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Turn on for buyers
          </button>
          <p className="text-xs text-muted-foreground">
            If the amount wasn&apos;t filled in or the payment failed, leave it off. Buyers keep seeing your account number and the
            order number to put in the message.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void addFromImage(file);
          }}
        />
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">
          {busy ? "Working…" : source ? "Replace QR" : "Upload QR screenshot"}
        </button>
        {source ? (
          <button type="button" disabled={busy} onClick={() => void patch({ action: "remove" })} className="rounded-lg border px-3 py-2 text-sm text-red-700 disabled:opacity-50">
            Stop using
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ScanToPayCard() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/gumapay/qrph");
    const data = (await res.json().catch(() => null)) as { ok: boolean; accounts?: Account[]; sources?: Source[]; error?: string } | null;
    if (!res.ok || !data?.ok) setError(data?.error ?? "Could not load Scan to pay.");
    else {
      setAccounts(data.accounts ?? []);
      setSources(data.sources ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SettingsCard title="Scan to pay (QR Ph)">
      <p className="text-sm text-muted-foreground">
        Buyers who pay by direct transfer get a QR made from your own QR code, with the exact amount and order number already filled
        in. No typing, fewer wrong amounts, and the money goes straight to you.
      </p>
      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add your GCash, Maya or bank account above and save first.</p>
      ) : (
        <div className="space-y-3">
          {accounts.map((a) => (
            <AccountRow key={a.key} account={a} source={sources.find((s) => s.accountKey === a.key)} onChanged={load} />
          ))}
        </div>
      )}
    </SettingsCard>
  );
}
