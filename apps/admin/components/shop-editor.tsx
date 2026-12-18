"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, ExternalLink, Loader2, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { Card, fieldClassName } from "@gumakart/ui";
import { BRAND_PALETTES, hintBrandGuardCopy, type OrderedShopSection } from "@gumakart/storefront-themes";
import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { ShopBrandPhotos } from "@/components/shop-brand-photos";

type Look = {
  tagline: string;
  promoTitle: string;
  promoSubtitle: string;
  primaryColor: string;
  accentColor: string;
  paletteId: string | null;
  /** Null when this look's layout is fixed. */
  sections: OrderedShopSection[] | null;
};

type SaveState = "idle" | "waiting" | "saving" | "saved" | "error";
type Device = "phone" | "computer";

/** How long typing must pause before we save and reload the preview. */
const SAVE_DELAY_MS = 900;
/** Preview links last 2 hours; ask for a fresh one well before that. */
const PREVIEW_URL_MAX_AGE_MS = 90 * 60 * 1000;

const DEVICE_SIZE: Record<Device, { width: number; height: number }> = {
  phone: { width: 390, height: 780 },
  computer: { width: 1280, height: 820 },
};

const WORD_FIELDS = [
  { key: "tagline", label: "Tagline", hint: "One short line under your shop name.", max: 160, placeholder: "Fresh ube treats, baked daily" },
  { key: "promoTitle", label: "Promo headline", hint: "The big words on your shop banner.", max: 120, placeholder: "Free delivery this weekend" },
  { key: "promoSubtitle", label: "Promo details", hint: "A line under the headline.", max: 160, placeholder: "Orders ₱500 and up in Pampanga" },
] as const;

export function ShopEditor() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasTemplate, setHasTemplate] = useState(true);
  const [shopName, setShopName] = useState("");
  const [isLive, setIsLive] = useState(false);
  const [look, setLook] = useState<Look | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const dirty = useRef(false);
  const saveSeq = useRef(0);

  const preview = usePreviewFrames();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/shop/look")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (!data?.ok) {
          setLoadError(data?.error ?? "Couldn't open your shop. Try again.");
          return;
        }
        setShopName(data.name ?? "");
        setIsLive(data.status === "active");
        setHasTemplate(Boolean(data.hasTemplate));
        setLook({ ...data.look, sections: data.sections ?? null });
      })
      .catch(() => !cancelled && setLoadError("Couldn't open your shop. Check your connection."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // Save a moment after the seller stops changing things, then reload the preview.
  useEffect(() => {
    if (!look || !dirty.current) return;
    setSaveState("waiting");
    const timer = window.setTimeout(async () => {
      const seq = ++saveSeq.current;
      setSaveState("saving");
      try {
        const res = await fetch("/api/shop/look", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...look,
            paletteId: look.paletteId ?? undefined,
            sections: look.sections?.map((s) => (s.hidden ? { id: s.id, hidden: true } : { id: s.id })),
          }),
        });
        const data = await res.json().catch(() => null);
        if (seq !== saveSeq.current) return; // a newer save is on its way
        if (!data?.ok) throw new Error(data?.error ?? "Couldn't save. Try again.");
        dirty.current = false;
        setSaveError(null);
        setSaveState("saved");
        preview.reload();
      } catch (e) {
        if (seq !== saveSeq.current) return;
        setSaveError(e instanceof Error ? e.message : "Couldn't save. Try again.");
        setSaveState("error");
      }
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // preview.reload is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  function change(patch: Partial<Look>) {
    dirty.current = true;
    setLook((current) => (current ? { ...current, ...patch } : current));
  }

  function pickPalette(id: string) {
    const palette = BRAND_PALETTES.find((p) => p.id === id);
    if (palette) change({ paletteId: palette.id, primaryColor: palette.primary, accentColor: palette.accent });
  }

  if (loading) {
    return (
      <PatternAdminShell title="My shop">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Opening your shop…
        </p>
      </PatternAdminShell>
    );
  }

  if (loadError || !look) {
    return (
      <PatternAdminShell title="My shop">
        <Card className="mx-auto max-w-md space-y-3 p-6 text-center">
          <h1 className="text-lg font-semibold text-foreground">Your shop didn't open</h1>
          <p className="text-sm text-muted-foreground">{loadError ?? "Try again in a moment."}</p>
          <button type="button" onClick={() => window.location.reload()} className={primaryBtn}>
            Try again
          </button>
        </Card>
      </PatternAdminShell>
    );
  }

  if (!hasTemplate) {
    return (
      <PatternAdminShell title="My shop">
        <Card className="mx-auto max-w-md space-y-3 p-6 text-center">
          <h1 className="text-lg font-semibold text-foreground">Pick a look for your shop first</h1>
          <p className="text-sm text-muted-foreground">
            Choose a template in a few taps. Then come back here to add your photos, colors and words.
          </p>
          <Link href="/launch" className={primaryBtn}>
            Pick a look
          </Link>
        </Card>
      </PatternAdminShell>
    );
  }

  return (
    <PatternAdminShell
      title="My shop"
      description={`Change ${shopName || "your shop"}'s photos, colors and words. The preview updates as you go.`}
    >
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SaveStatus state={saveState} error={saveError} isLive={isLive} />
          <Link href="/launch?changeTemplate=1" className={secondaryBtn}>
            Change template
          </Link>
        </div>

        {/* Phones: one panel at a time */}
        <div
          role="tablist"
          aria-label="Edit or preview"
          className="sticky top-14 z-20 grid grid-cols-2 gap-1 rounded-full border border-border bg-background/95 p-1 backdrop-blur lg:hidden"
        >
          {(["edit", "preview"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={mobileTab === tab}
              onClick={() => setMobileTab(tab)}
              className={`min-h-[44px] rounded-full text-sm font-semibold transition ${
                mobileTab === tab ? "bg-emerald-600 text-white" : "text-muted-foreground"
              }`}
            >
              {tab === "edit" ? "Edit" : "Preview"}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
          <div className={`space-y-4 ${mobileTab === "edit" ? "" : "hidden"} lg:block`}>
            <Card className="space-y-3 p-5">
              <SectionTitle title="Photos" hint="Your logo and the big photo at the top. Saves right away." />
              <ShopBrandPhotos compact onSaved={preview.reload} />
            </Card>

            <Card className="space-y-4 p-5">
              <SectionTitle title="Colors" hint="Every set is easy to read on your shop." />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {BRAND_PALETTES.slice(0, 12).map((p) => {
                  const selected = look.paletteId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => pickPalette(p.id)}
                      className={`flex min-h-[44px] items-center gap-2 rounded-xl border p-2 text-left text-sm transition ${
                        selected ? "border-emerald-500 ring-2 ring-emerald-500" : "border-border hover:border-emerald-400"
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 overflow-hidden rounded-full" aria-hidden>
                        <span className="w-1/2" style={{ background: p.primary }} />
                        <span className="w-1/2" style={{ background: p.accent }} />
                      </span>
                      <span className="min-w-0 truncate text-foreground">{p.label}</span>
                    </button>
                  );
                })}
              </div>
              <details className="group rounded-xl border border-border">
                <summary className="flex min-h-[44px] cursor-pointer items-center px-3 text-sm font-medium text-foreground">
                  Use my own colors
                </summary>
                <div className="grid grid-cols-2 gap-3 px-3 pb-3">
                  <ColorField
                    label="Main color"
                    value={look.primaryColor}
                    onChange={(v) => change({ primaryColor: v, paletteId: null })}
                  />
                  <ColorField
                    label="Accent color"
                    value={look.accentColor}
                    onChange={(v) => change({ accentColor: v, paletteId: null })}
                  />
                </div>
              </details>
            </Card>

            <SectionsCard sections={look.sections} onChange={(sections) => change({ sections })} />

            <Card className="space-y-4 p-5">
              <SectionTitle
                title="Words"
                hint="What buyers read first on your shop. Some looks have no promo banner, so check the preview."
              />
              {WORD_FIELDS.map((field) => {
                const value = look[field.key];
                const id = `shop-${field.key}`;
                return (
                  <div key={field.key}>
                    <div className="flex items-baseline justify-between gap-2">
                      <label htmlFor={id} className="text-sm font-medium text-foreground">
                        {field.label}
                      </label>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {value.length}/{field.max}
                      </span>
                    </div>
                    <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                      {field.hint}
                    </p>
                    <input
                      id={id}
                      aria-describedby={`${id}-hint`}
                      className={`mt-1.5 ${fieldClassName}`}
                      value={value}
                      maxLength={field.max}
                      placeholder={field.placeholder}
                      onChange={(e) => change({ [field.key]: e.target.value } as Partial<Look>)}
                    />
                    {hintBrandGuardCopy(value).map((hint) => (
                      <p key={hint} className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                        {hint}
                      </p>
                    ))}
                  </div>
                );
              })}
            </Card>
          </div>

          <div className={`${mobileTab === "preview" ? "" : "hidden"} lg:sticky lg:top-20 lg:block`}>
            <PreviewPanel preview={preview} />
          </div>
        </div>
      </div>
    </PatternAdminShell>
  );
}

const primaryBtn =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700";
const secondaryBtn =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border px-4 text-sm font-medium text-foreground transition hover:border-emerald-400";

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

/**
 * The template's blocks, top to bottom. Up / Down buttons rather than dragging: they
 * work with a thumb on a small screen and with a keyboard or screen reader.
 */
function SectionsCard({
  sections,
  onChange,
}: {
  sections: OrderedShopSection[] | null;
  onChange: (next: OrderedShopSection[]) => void;
}) {
  const [moved, setMoved] = useState<string | null>(null);

  if (!sections) {
    return (
      <Card className="space-y-2 p-5">
        <SectionTitle title="Sections" hint="This look's layout is fixed, so its sections can't be moved yet." />
        <Link href="/launch?changeTemplate=1" className="inline-flex min-h-[44px] items-center text-sm font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
          Try another look
        </Link>
      </Card>
    );
  }

  const visibleProducts = sections.filter((s) => s.products && !s.hidden).length;

  function move(index: number, by: -1 | 1) {
    const target = index + by;
    if (target < 0 || target >= sections!.length) return;
    const next = [...sections!];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setMoved(next[target]!.id);
    onChange(next);
  }

  function toggle(index: number) {
    onChange(sections!.map((s, i) => (i === index ? { ...s, hidden: !s.hidden } : s)));
  }

  const iconBtn =
    "inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <Card className="space-y-3 p-5">
      <SectionTitle title="Sections" hint="Top to bottom, the way buyers scroll. Move a section or hide it." />
      <ol className="space-y-2">
        {sections.map((section, index) => {
          const lastProducts = section.products && !section.hidden && visibleProducts <= 1;
          return (
            <li
              key={section.id}
              className={`flex items-center gap-1 rounded-xl border px-3 py-1 transition ${
                section.hidden ? "border-dashed border-border bg-secondary/40" : "border-border"
              } ${moved === section.id ? "ring-2 ring-emerald-500/60" : ""}`}
            >
              <span className="w-5 text-sm tabular-nums text-muted-foreground" aria-hidden>
                {index + 1}
              </span>
              <span className={`min-w-0 flex-1 break-words py-2 text-sm font-medium leading-snug ${section.hidden ? "text-muted-foreground line-through" : "text-foreground"}`}>
                {section.label}
                {section.hidden && <span className="sr-only"> (hidden)</span>}
              </span>
              <button
                type="button"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                aria-label={`Move ${section.label} up`}
                className={iconBtn}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === sections.length - 1}
                aria-label={`Move ${section.label} down`}
                className={iconBtn}
              >
                <ArrowDown className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => toggle(index)}
                disabled={lastProducts}
                aria-pressed={!section.hidden}
                aria-label={section.hidden ? `Show ${section.label}` : `Hide ${section.label}`}
                title={lastProducts ? "Your shop needs one section with products" : undefined}
                className={iconBtn}
              >
                {section.hidden ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Your header and footer stay at the top and bottom.</p>
    </Card>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="text-sm font-medium text-foreground">
      {label}
      <span className="mt-1 flex items-center gap-2 rounded-xl border border-border p-1.5">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0"
        />
        <span className="font-mono text-xs uppercase text-muted-foreground">{value}</span>
      </span>
    </label>
  );
}

function SaveStatus({ state, error, isLive }: { state: SaveState; error: string | null; isLive: boolean }) {
  if (state === "error") {
    return (
      <span role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
        {error}
      </span>
    );
  }
  const text =
    state === "waiting" || state === "saving"
      ? "Saving…"
      : state === "saved"
        ? isLive
          ? "Saved. Buyers see it now."
          : "Saved"
        : isLive
          ? "Your shop is open. Changes go live as you edit."
          : "Your shop isn't open to buyers yet.";
  return (
    <span aria-live="polite" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      {state === "saving" || state === "waiting" ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      ) : state === "saved" ? (
        <Check className="h-4 w-4 text-emerald-600" aria-hidden />
      ) : null}
      {text}
    </span>
  );
}

type PreviewFrames = ReturnType<typeof usePreviewFrames>;

/**
 * The draft shop in a frame. A reload opens a second frame underneath and swaps it in
 * once it has loaded, so the seller never stares at a blank white box.
 */
function usePreviewFrames() {
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [frames, setFrames] = useState<{ id: number; loaded: boolean }[]>([{ id: 0, loaded: false }]);
  const fetchedAt = useRef(0);
  const nextId = useRef(1);

  const fetchUrl = useCallback(async () => {
    try {
      const res = await fetch("/api/storefront-preview?format=json", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!data?.ok || !data.url) throw new Error(data?.error ?? "Preview didn't load.");
      fetchedAt.current = Date.now();
      setUrlError(null);
      setBaseUrl(data.url);
    } catch (e) {
      setUrlError(e instanceof Error ? e.message : "Preview didn't load.");
    }
  }, []);

  useEffect(() => {
    void fetchUrl();
  }, [fetchUrl]);

  const reload = useCallback(() => {
    if (Date.now() - fetchedAt.current > PREVIEW_URL_MAX_AGE_MS) void fetchUrl();
    const id = nextId.current++;
    setFrames((current) => [...current.filter((f) => f.loaded).slice(-1), { id, loaded: false }]);
  }, [fetchUrl]);

  const markLoaded = useCallback((id: number) => {
    setFrames((current) => {
      const newest = current[current.length - 1];
      if (newest?.id === id) return [{ id, loaded: true }];
      return current.map((f) => (f.id === id ? { ...f, loaded: true } : f));
    });
  }, []);

  return { baseUrl, urlError, frames, reload, markLoaded, retry: fetchUrl };
}

function PreviewPanel({ preview }: { preview: PreviewFrames }) {
  const [device, setDevice] = useState<Device>("phone");
  const box = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const size = DEVICE_SIZE[device];
  const scale = boxWidth ? Math.min(1, boxWidth / size.width) : 1;
  const busy = preview.frames.some((f) => !f.loaded);

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div role="group" aria-label="Preview size" className="flex gap-1 rounded-full bg-secondary p-1">
          {(
            [
              ["phone", "Phone", Smartphone],
              ["computer", "Computer", Monitor],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={device === id}
              onClick={() => setDevice(id)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-sm font-medium transition ${
                device === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Draft</span>
          <button
            type="button"
            onClick={preview.reload}
            aria-label="Reload preview"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden />
          </button>
          <a
            href="/api/storefront-preview"
            target="_blank"
            rel="noreferrer"
            aria-label="Open preview in a new tab"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        </div>
      </div>

      <div ref={box} className="bg-secondary/40 p-3">
        {preview.urlError ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">{preview.urlError}</p>
            <button type="button" onClick={() => void preview.retry()} className={secondaryBtn}>
              Try again
            </button>
          </div>
        ) : (
          <div
            className="relative mx-auto overflow-hidden rounded-2xl border border-border bg-white shadow-sm"
            style={{ width: size.width * scale, height: size.height * scale }}
          >
            {preview.baseUrl &&
              preview.frames.map((frame, index) => {
                const newest = index === preview.frames.length - 1;
                const src = frame.id === 0 ? preview.baseUrl! : `${preview.baseUrl}&v=${frame.id}`;
                return (
                  <iframe
                    key={frame.id}
                    src={src}
                    title="Your shop preview"
                    onLoad={() => preview.markLoaded(frame.id)}
                    className="absolute left-0 top-0 origin-top-left border-0 transition-opacity duration-200"
                    style={{
                      width: size.width,
                      height: size.height,
                      transform: `scale(${scale})`,
                      opacity: newest && !frame.loaded && preview.frames.length > 1 ? 0 : 1,
                      zIndex: newest ? 1 : 0,
                    }}
                    tabIndex={newest ? 0 : -1}
                    aria-hidden={newest ? undefined : true}
                  />
                );
              })}
            {(!preview.baseUrl || (preview.frames.length === 1 && !preview.frames[0]!.loaded)) && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-white">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-600" aria-label="Loading preview" />
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
