"use client";

import { useEffect, useRef, useState } from "react";
import { Clapperboard, MoreHorizontal, Pencil, Share2, Sparkles, Star, Trash2, Layers } from "lucide-react";
import { CaptionsDialog } from "@/components/ai/captions-dialog";
import { gumaflexAdUrl } from "@/lib/utils";

/**
 * One clear main action per product (Share link, or Edit when hidden), Edit next to it,
 * and everything else in a "More" menu so a phone row isn't six equal buttons.
 */
export function ProductRowActions({
  product,
  isMain,
  canEdit,
  canMarket,
  showSizes,
  deleting,
  onEdit,
  onSetMain,
  onSizes,
  onDelete,
}: {
  product: { id: string; title: string; status: string; hasOptions?: boolean; imageUrl?: string | null };
  isMain: boolean;
  canEdit: boolean;
  canMarket: boolean;
  showSizes: boolean;
  deleting: boolean;
  onEdit: () => void;
  onSetMain: () => void;
  onSizes: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const live = product.status === "active";

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent | TouchEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items: Array<{ key: string; label: string; icon: typeof Star; onClick: () => void; danger?: boolean; disabled?: boolean }> = [];
  if (canEdit && !isMain) items.push({ key: "main", label: "Set as main product", icon: Star, onClick: onSetMain });
  if (canEdit && showSizes) items.push({ key: "sizes", label: product.hasOptions ? "Sizes & colours" : "Add sizes or colours", icon: Layers, onClick: onSizes });
  if (canMarket && live) items.push({ key: "captions", label: "Write captions with AI", icon: Sparkles, onClick: () => setCaptionsOpen(true) });
  // GumaFlex only sees products on sale, and needs the photo to make an ad from.
  if (canMarket && live && product.imageUrl) {
    items.push({ key: "ad", label: "Make an ad in GumaFlex", icon: Clapperboard, onClick: () => window.open(gumaflexAdUrl(product.id), "_blank", "noopener") });
  }
  if (canEdit && !isMain) items.push({ key: "delete", label: deleting ? "Deleting…" : "Delete", icon: Trash2, onClick: onDelete, danger: true, disabled: deleting });

  const pill = "inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition";

  return (
    <div ref={wrapRef} className="relative flex w-full items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
      {live ? (
        <a
          href={`/checkout-links?product=${product.id}`}
          aria-label={`Make a checkout link for ${product.title}`}
          className={`${pill} flex-1 justify-center bg-emerald-700 text-white hover:bg-emerald-800 sm:flex-none`}
        >
          <Share2 className="h-4 w-4" /> Share link
        </a>
      ) : null}
      {canEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${product.title}`}
          className={`${pill} ${live ? "" : "flex-1 justify-center sm:flex-none"} border border-border bg-background text-foreground hover:border-emerald-300`}
        >
          <Pencil className="h-4 w-4" /> Edit
        </button>
      ) : null}
      {items.length > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`More actions for ${product.title}`}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground transition hover:border-emerald-300"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      ) : null}

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-30 mt-2 w-60 overflow-hidden rounded-2xl border border-border bg-card py-1 shadow-xl"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-sm transition hover:bg-muted disabled:opacity-50 ${
                item.danger ? "text-red-600 dark:text-red-400" : "text-foreground"
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {captionsOpen ? (
        <CaptionsDialog productId={product.id} title={product.title} onClose={() => setCaptionsOpen(false)} />
      ) : null}
    </div>
  );
}

/** "No photo" becomes a button that opens the product so the seller can add one. */
export function AddPhotoTile({ size, onClick, disabled }: { size: "lg" | "md"; onClick: () => void; disabled?: boolean }) {
  const box = size === "lg" ? "h-20 w-20" : "h-16 w-16";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex ${box} shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50 text-[11px] font-semibold text-emerald-800 transition hover:border-emerald-500 disabled:cursor-default disabled:border-border disabled:bg-muted disabled:text-muted-foreground dark:bg-emerald-500/10 dark:text-emerald-200`}
    >
      <span aria-hidden className="text-lg leading-none">+</span>
      Add photo
    </button>
  );
}
