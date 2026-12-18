"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { shrinkImage } from "@gumakart/ui/shrink-image";
import { productImageSrc } from "@/lib/product-image";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const MAX_BYTES = 5 * 1024 * 1024;

type Slot = "logo" | "cover";

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase() || "S";
}

/**
 * Logo and cover photo for the seller's shop. Saves as soon as a photo is uploaded or removed,
 * so it works the same inside Settings and the Online store setup.
 */
export function ShopBrandPhotos({
  compact = false,
  onSaved,
}: {
  compact?: boolean;
  /** Called after a photo is saved or removed (the My shop editor reloads its preview). */
  onSaved?: () => void;
}) {
  const [name, setName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [accent, setAccent] = useState("#0d9669");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Slot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Slot | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/shop")
      .then((res) => res.json())
      .then((data) => {
        if (!data?.ok) return;
        setName(data.storefront?.name ?? data.shop?.tenant?.name ?? "");
        setLogoUrl(data.storefront?.logoUrl ?? null);
        setCoverUrl(data.storefront?.coverUrl ?? null);
        if (data.theme?.primaryColor) setAccent(data.theme.primaryColor);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function persist(slot: Slot, url: string | null) {
    const res = await fetch("/api/shop", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(slot === "logo" ? { logoUrl: url } : { coverUrl: url }),
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) throw new Error(data?.error ?? "Could not save. Try again.");
    if (slot === "logo") setLogoUrl(url);
    else setCoverUrl(url);
    setSaved(slot);
    onSaved?.();
    window.setTimeout(() => setSaved((s) => (s === slot ? null : s)), 2500);
  }

  async function upload(slot: Slot, picked: File) {
    if (!IMAGE_TYPES.has(picked.type) && !/\.avif$/i.test(picked.name)) {
      setError("Use a JPG, PNG, WebP, GIF or AVIF photo.");
      return;
    }
    setError(null);
    setBusy(slot);
    try {
      const file = await shrinkImage(picked);
      if (file.size > MAX_BYTES) throw new Error("Photo must be 5 MB or smaller.");
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/products/upload", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!data?.ok || !data.url) throw new Error(data?.error ?? "Could not upload the photo.");
      await persist(slot, data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the photo.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(slot: Slot) {
    setError(null);
    setBusy(slot);
    try {
      await persist(slot, null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the photo.");
    } finally {
      setBusy(null);
    }
  }

  function onPick(slot: Slot) {
    return (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void upload(slot, file);
    };
  }

  const btn =
    "inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition disabled:opacity-50";

  return (
    <div className="space-y-4">
      <input ref={logoInput} type="file" accept="image/*" className="hidden" onChange={onPick("logo")} />
      <input ref={coverInput} type="file" accept="image/*" className="hidden" onChange={onPick("cover")} />

      {/* Cover with the logo on top, the way buyers see the shop header */}
      <div className="overflow-hidden rounded-2xl border border-border">
        <button
          type="button"
          onClick={() => coverInput.current?.click()}
          disabled={loading || busy !== null}
          aria-label={coverUrl ? "Change cover photo" : "Add a cover photo"}
          className={`relative flex w-full items-center justify-center ${compact ? "h-28" : "h-36 sm:h-44"} bg-gradient-to-br from-emerald-50 to-amber-50 text-sm font-medium text-emerald-800`}
        >
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={productImageSrc(coverUrl)} alt="Shop cover" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <span className="flex items-center gap-1.5">
              {busy === "cover" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              Add a cover photo
            </span>
          )}
          {coverUrl && busy === "cover" ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/30">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
            </span>
          ) : null}
        </button>

        <div className="flex flex-wrap items-center gap-3 border-t border-border bg-card p-3 sm:p-4">
          <button
            type="button"
            onClick={() => logoInput.current?.click()}
            disabled={loading || busy !== null}
            aria-label={logoUrl ? "Change logo" : "Add your logo"}
            className="relative -mt-10 flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-card bg-card shadow-md sm:h-20 sm:w-20"
          >
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={productImageSrc(logoUrl)} alt="Shop logo" className="h-full w-full object-cover" />
            ) : (
              <span
                className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-white"
                style={{ backgroundColor: accent }}
              >
                {initialsOf(name)}
              </span>
            )}
            {busy === "logo" ? (
              <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              </span>
            ) : null}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-foreground">{name || "Your shop"}</p>
            <p className="text-xs text-muted-foreground">
              {logoUrl ? "Your logo shows on your shop and checkout links." : "No logo yet: buyers see your initials."}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => logoInput.current?.click()}
          disabled={loading || busy !== null}
          className={`${btn} bg-emerald-700 text-white hover:bg-emerald-800`}
        >
          <ImagePlus className="h-4 w-4" /> {logoUrl ? "Change logo" : "Add logo"}
        </button>
        <button
          type="button"
          onClick={() => coverInput.current?.click()}
          disabled={loading || busy !== null}
          className={`${btn} border border-border bg-background text-foreground hover:border-emerald-300`}
        >
          <ImagePlus className="h-4 w-4" /> {coverUrl ? "Change cover" : "Add cover"}
        </button>
        {logoUrl ? (
          <button type="button" onClick={() => void remove("logo")} disabled={busy !== null} className={`${btn} text-muted-foreground hover:text-red-600`}>
            <Trash2 className="h-4 w-4" /> Remove logo
          </button>
        ) : null}
        {coverUrl ? (
          <button type="button" onClick={() => void remove("cover")} disabled={busy !== null} className={`${btn} text-muted-foreground hover:text-red-600`}>
            <Trash2 className="h-4 w-4" /> Remove cover
          </button>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {error ? (
          <span className="text-red-600">{error}</span>
        ) : saved ? (
          <span className="text-emerald-700">Saved. Your shop shows it now.</span>
        ) : (
          "Square logo works best. Cover: a wide photo of your products or shop, at least 1200 px wide."
        )}
      </p>
    </div>
  );
}
