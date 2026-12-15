"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarClock, Camera, Check, ExternalLink, Loader2, Pencil, Plus, Send, ThumbsUp, Trash2, X } from "lucide-react";
import { Card } from "@gumakart/ui";
import { productImageSrc } from "@/lib/product-image";
import { ImageUploader, Notice, StudioShell, postJson, useProducts, useStudioJobs } from "@/components/marketing-studio/studio-common";

/**
 * Studio auto-posting, phase 1: compose a post, approve it (now or at a time), and Guma One publishes it
 * to the shop's Facebook Page or Instagram. Human-led: nothing goes out until someone from the shop
 * approves that exact post, and any edit removes the approval.
 */

type Kind = "text" | "photo" | "carousel" | "video" | "reel";
type State = "approved" | "scheduled" | "publishing" | "published" | "failed" | "cancelled" | null;

interface Post {
  id: string;
  socialAccountId: string | null;
  accountName: string | null;
  platform: "facebook" | "instagram";
  kind: Kind;
  caption: string;
  mediaUrls: string[];
  linkUrl: string | null;
  productIds: string[];
  state: State;
  scheduledFor: string | null;
  approvedAt: string | null;
  lastError: string | null;
  permalink: string | null;
  postedAt: string | null;
  createdAt: string;
}
interface Account {
  id: string;
  name: string;
  platform: string;
  status: string;
}

const STATE_LABEL: Record<NonNullable<State> | "draft", { text: string; cls: string }> = {
  draft: { text: "Needs approval", cls: "bg-white/10 text-muted-foreground" },
  approved: { text: "Approved · no time", cls: "bg-sky-500/15 text-sky-300" },
  scheduled: { text: "Scheduled", cls: "bg-violet-500/15 text-violet-300" },
  publishing: { text: "Publishing…", cls: "bg-amber-500/15 text-amber-300" },
  published: { text: "Live", cls: "bg-emerald-500/15 text-emerald-300" },
  failed: { text: "Didn't post", cls: "bg-red-500/15 text-red-300" },
  cancelled: { text: "Cancelled", cls: "bg-white/10 text-muted-foreground" },
};

const KINDS: Array<{ id: Kind; label: string }> = [
  { id: "photo", label: "Photo" },
  { id: "carousel", label: "Carousel" },
  { id: "video", label: "Video" },
  { id: "reel", label: "Reel" },
  { id: "text", label: "Text only" },
];

/** datetime-local value (local time) for a date. */
function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

const emptyDraft = { socialAccountId: "", platform: "facebook" as "facebook" | "instagram", kind: "photo" as Kind, caption: "", mediaUrls: [] as string[], linkUrl: "", productId: "" };

export function PostsStudio() {
  const { state: studioState } = useStudioJobs();
  const products = useProducts();
  const search = useSearchParams();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [mode, setMode] = useState<"live" | "demo" | "off">("off");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [busy, setBusy] = useState<string | null>(null);
  const [scheduleFor, setScheduleFor] = useState<Record<string, string>>({});
  const focus = search.get("post");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/social-posts", { cache: "no-store" });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "Couldn't load posts.");
      setPosts(json.posts);
      setAccounts(json.accounts);
      setMode(json.mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load posts.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // Finished Studio photos and videos can be picked as media.
  const studioMedia = useMemo(
    () =>
      (studioState?.jobs ?? [])
        .filter((j) => j.status === "completed")
        .flatMap((j) => j.outputs.filter((o) => o.kind === "image" || o.kind === "video").map((o) => ({ url: o.url, kind: o.kind }))),
    [studioState]
  );

  const accountOptions = accounts.filter((a) => (draft.platform === "facebook" ? a.platform === "messenger" : a.platform === "instagram" || a.platform === "messenger"));

  function startNew() {
    setDraft({ ...emptyDraft, socialAccountId: accounts.find((a) => a.platform === "messenger")?.id ?? "" });
    setEditing("new");
    setError(null);
  }
  function startEdit(p: Post) {
    setDraft({
      socialAccountId: p.socialAccountId ?? "",
      platform: p.platform,
      kind: p.kind,
      caption: p.caption,
      mediaUrls: p.mediaUrls,
      linkUrl: p.linkUrl ?? "",
      productId: p.productIds[0] ?? "",
    });
    setEditing(p.id);
    setError(null);
  }

  async function saveDraft() {
    setBusy("save");
    setError(null);
    const body = {
      socialAccountId: draft.socialAccountId,
      platform: draft.platform,
      kind: draft.kind,
      caption: draft.caption,
      mediaUrls: draft.kind === "text" ? [] : draft.mediaUrls,
      linkUrl: draft.linkUrl.trim() || null,
      productIds: draft.productId ? [draft.productId] : [],
    };
    const res = editing === "new" ? await postJson("/api/social-posts", body) : await postJson(`/api/social-posts/${editing}`, body, "PATCH");
    setBusy(null);
    if (!res.ok) return setError(res.error ?? "Couldn't save the post.");
    setEditing(null);
    await load();
  }

  async function approve(p: Post, scheduled: boolean) {
    const local = scheduleFor[p.id];
    if (scheduled && !local) return setError("Pick a date and time first.");
    setBusy(p.id);
    setError(null);
    const res = await postJson(`/api/social-posts/${p.id}/approve`, { at: scheduled ? new Date(local!).toISOString() : null });
    setBusy(null);
    if (!res.ok) return setError(res.error ?? "Couldn't approve the post.");
    await load();
  }

  async function cancel(p: Post) {
    setBusy(p.id);
    const res = await postJson(`/api/social-posts/${p.id}/cancel`, {});
    setBusy(null);
    if (!res.ok) return setError(res.error ?? "Couldn't cancel the post.");
    await load();
  }

  const mediaKind = draft.kind === "video" || draft.kind === "reel" ? "video" : "image";
  const maxMedia = draft.kind === "carousel" ? 10 : draft.kind === "text" ? 0 : 1;

  return (
    <StudioShell state={studioState}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Posts</h2>
          <p className="text-sm text-muted-foreground">
            Write a post, approve it, and Guma One publishes it to your Page or Instagram at the time you pick. Nothing goes out until you approve it.
          </p>
        </div>
        {editing === null ? (
          <button
            type="button"
            onClick={startNew}
            disabled={accounts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> New post
          </button>
        ) : null}
      </div>

      {mode === "demo" ? <Notice tone="warn">Demo mode: posts are recorded here but nothing is sent to Facebook or Instagram.</Notice> : null}
      {mode === "off" ? (
        <Notice tone="warn">Posting to Facebook and Instagram is being switched on. You can write and approve posts now; they publish once it&apos;s live.</Notice>
      ) : null}
      {posts && accounts.length === 0 ? (
        <Notice>
          Connect your Facebook Page (and Instagram) in <a href="/channels" className="underline underline-offset-2">Channels</a> to post from here.
        </Notice>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}

      {editing !== null ? (
        <Card className="space-y-4 p-5" data-testid="post-composer">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{editing === "new" ? "New post" : "Edit post"}</h3>
            <button type="button" onClick={() => setEditing(null)} aria-label="Close" className="text-muted-foreground hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          </div>
          {editing !== "new" ? <Notice tone="warn">Saving changes removes the approval. Approve it again after.</Notice> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 text-sm">
              <span className="text-muted-foreground">Post to</span>
              <div className="flex gap-2">
                {(["facebook", "instagram"] as const).map((pf) => (
                  <button
                    key={pf}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, platform: pf, kind: pf === "instagram" && d.kind === "text" ? "photo" : d.kind }))}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 ${draft.platform === pf ? "border-violet-500 bg-violet-500/10" : "border-white/10"}`}
                  >
                    {pf === "facebook" ? <ThumbsUp className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                    {pf === "facebook" ? "Facebook" : "Instagram"}
                  </button>
                ))}
              </div>
            </div>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Account</span>
              <select
                value={draft.socialAccountId}
                onChange={(e) => setDraft((d) => ({ ...d, socialAccountId: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2"
              >
                <option value="">Choose…</option>
                {accountOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.platform === "messenger" ? "(Page)" : "(Instagram)"}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Post type">
            {KINDS.filter((k) => !(draft.platform === "instagram" && k.id === "text")).map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={draft.kind === k.id}
                onClick={() => setDraft((d) => ({ ...d, kind: k.id, mediaUrls: d.mediaUrls.slice(0, k.id === "carousel" ? 10 : k.id === "text" ? 0 : 1) }))}
                className={`rounded-full px-3 py-1.5 text-sm ${draft.kind === k.id ? "bg-violet-600 text-white" : "bg-white/5 text-muted-foreground"}`}
              >
                {k.label}
              </button>
            ))}
          </div>

          <label className="block space-y-1 text-sm">
            <span className="text-muted-foreground">Caption</span>
            <textarea
              value={draft.caption}
              onChange={(e) => setDraft((d) => ({ ...d, caption: e.target.value }))}
              rows={5}
              maxLength={draft.platform === "instagram" ? 2200 : 5000}
              placeholder="Tip: write it in the Taglish copywriter tab, then paste it here."
              className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2"
            />
            <span className="block text-right text-xs text-muted-foreground">
              {draft.caption.length} / {draft.platform === "instagram" ? 2200 : 5000}
            </span>
          </label>

          {maxMedia > 0 ? (
            <div className="space-y-2 text-sm">
              <span className="text-muted-foreground">
                {mediaKind === "video" ? "Video" : draft.kind === "carousel" ? "Photos (2–10)" : "Photo"} · {draft.mediaUrls.length}/{maxMedia}
              </span>
              <div className="flex flex-wrap gap-2">
                {draft.mediaUrls.map((u) => (
                  <div key={u} className="relative">
                    {mediaKind === "video" ? (
                      <video src={u} className="h-24 w-24 rounded-lg object-cover" muted />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={productImageSrc(u)} alt="" className="h-24 w-24 rounded-lg object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, mediaUrls: d.mediaUrls.filter((x) => x !== u) }))}
                      className="absolute -right-2 -top-2 rounded-full bg-black/80 p-1"
                      aria-label="Remove"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
              {draft.mediaUrls.length < maxMedia ? (
                <>
                  {mediaKind === "image" ? (
                    <ImageUploader value="" label="Upload a photo" onChange={(url) => setDraft((d) => ({ ...d, mediaUrls: [...d.mediaUrls, url].slice(0, maxMedia) }))} />
                  ) : null}
                  {studioMedia.filter((m) => m.kind === mediaKind).length > 0 ? (
                    <div className="space-y-1">
                      <span className="text-xs text-muted-foreground">From your Studio</span>
                      <div className="flex flex-wrap gap-2">
                        {studioMedia
                          .filter((m) => m.kind === mediaKind && !draft.mediaUrls.includes(m.url))
                          .slice(0, 12)
                          .map((m) => (
                            <button
                              key={m.url}
                              type="button"
                              onClick={() => setDraft((d) => ({ ...d, mediaUrls: [...d.mediaUrls, m.url].slice(0, maxMedia) }))}
                              className="overflow-hidden rounded-lg border border-white/10 hover:border-violet-500"
                            >
                              {m.kind === "video" ? (
                                <video src={m.url} className="h-16 w-16 object-cover" muted />
                              ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={productImageSrc(m.url)} alt="" className="h-16 w-16 object-cover" />
                              )}
                            </button>
                          ))}
                      </div>
                    </div>
                  ) : mediaKind === "video" ? (
                    <p className="text-xs text-muted-foreground">Make a video in the Video ads tab first; finished videos show up here.</p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Product (checked again right before posting)</span>
              <select
                value={draft.productId}
                onChange={(e) => setDraft((d) => ({ ...d, productId: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2"
              >
                <option value="">None</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Link (optional, e.g. a checkout link)</span>
              <input
                value={draft.linkUrl}
                onChange={(e) => setDraft((d) => ({ ...d, linkUrl: e.target.value }))}
                placeholder="https://"
                className="w-full rounded-xl border border-white/10 bg-transparent px-3 py-2"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="rounded-xl px-4 py-2 text-sm text-muted-foreground">
              Cancel
            </button>
            <button
              type="button"
              onClick={saveDraft}
              disabled={busy === "save"}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save draft
            </button>
          </div>
        </Card>
      ) : null}

      {posts === null ? (
        <div className="flex justify-center p-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : posts.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">No posts yet. Start one with “New post”.</Card>
      ) : (
        <div className="space-y-3" data-testid="post-list">
          {posts.map((p) => {
            const label = STATE_LABEL[p.state ?? "draft"];
            const canApprove = p.state === null || p.state === "failed" || p.state === "cancelled" || p.state === "approved";
            const canEdit = p.state !== "publishing" && p.state !== "published";
            const canCancel = p.state === null || p.state === "approved" || p.state === "scheduled" || p.state === "failed";
            const min = toLocalInput(new Date(Date.now() + 3 * 60_000));
            return (
              <Card key={p.id} className={`p-4 ${focus === p.id ? "ring-2 ring-violet-500" : ""}`}>
                <div className="flex gap-4">
                  {p.mediaUrls[0] ? (
                    p.kind === "video" || p.kind === "reel" ? (
                      <video src={p.mediaUrls[0]} className="h-20 w-20 shrink-0 rounded-lg object-cover" muted />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={productImageSrc(p.mediaUrls[0])} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
                    )
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded-full px-2 py-0.5 font-medium ${label.cls}`}>{label.text}</span>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        {p.platform === "facebook" ? <ThumbsUp className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                        {p.accountName ?? "No account"} · {KINDS.find((k) => k.id === p.kind)?.label}
                      </span>
                      {p.state === "scheduled" && p.scheduledFor ? (
                        <span className="inline-flex items-center gap-1 text-violet-300">
                          <CalendarClock className="h-3.5 w-3.5" /> {when(p.scheduledFor)}
                        </span>
                      ) : null}
                      {p.state === "published" && p.postedAt ? <span className="text-muted-foreground">Posted {when(p.postedAt)}</span> : null}
                    </div>
                    <p className="line-clamp-3 whitespace-pre-line text-sm">{p.caption || <em className="text-muted-foreground">No caption</em>}</p>
                    {p.lastError && (p.state === "failed" || p.state === "scheduled") ? (
                      <p className="text-xs text-red-300">{p.state === "scheduled" ? "Last try: " : ""}{p.lastError}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {canApprove ? (
                        <>
                          <input
                            type="datetime-local"
                            min={min}
                            value={scheduleFor[p.id] ?? ""}
                            onChange={(e) => setScheduleFor((s) => ({ ...s, [p.id]: e.target.value }))}
                            className="rounded-lg border border-white/10 bg-transparent px-2 py-1 text-xs"
                            aria-label="Publish at"
                          />
                          <button
                            type="button"
                            onClick={() => approve(p, true)}
                            disabled={busy === p.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" /> Approve &amp; schedule
                          </button>
                        </>
                      ) : null}
                      {p.state === "scheduled" ? (
                        <span className="text-xs text-muted-foreground">Approved. Edit or cancel any time before it posts.</span>
                      ) : null}
                      {canEdit ? (
                        <button type="button" onClick={() => startEdit(p)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground">
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                      ) : null}
                      {canCancel ? (
                        <button type="button" onClick={() => cancel(p)} disabled={busy === p.id} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:text-red-300">
                          <Trash2 className="h-3.5 w-3.5" /> Cancel
                        </button>
                      ) : null}
                      {p.permalink ? (
                        <a href={p.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-emerald-300">
                          <ExternalLink className="h-3.5 w-3.5" /> View post
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </StudioShell>
  );
}
