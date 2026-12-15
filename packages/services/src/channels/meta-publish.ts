/**
 * Studio auto-posting, phase 1 — publish to a Facebook Page or an Instagram professional account.
 * See docs/STUDIO-AUTOPOST-PLAN.md.
 *
 * Needs, on top of the inbox permissions: pages_manage_posts (Facebook) and instagram_content_publish
 * (Instagram), granted through Meta app review. Until the Page has a real token:
 *  - local/dev (allowIntegrationMocks): returns a labeled mock post id, nothing is sent;
 *  - production: fails with a clear "reconnect" error (permanent, not retried).
 *
 * Media must be on public https URLs Meta can fetch (our own uploads; the caller checks ownership).
 * Facebook reels go up as a Page video in phase 1 (the Reels upload-session flow is a later step).
 */

import { allowIntegrationMocks } from "../config/runtime-mode";
import { MetaApiError, metaGraphRequest as graph } from "./meta";

export type PublishTarget =
  | { platform: "facebook"; pageId: string; token: string | null }
  | { platform: "instagram"; igUserId: string; token: string | null };

export interface PublishContent {
  kind: "text" | "photo" | "carousel" | "video" | "reel";
  caption: string;
  mediaUrls: string[];
  linkUrl: string | null;
}

export type PublishResult =
  | { ok: true; postId: string; permalink: string | null; mock?: boolean }
  /** `retry` = worth trying again later (rate limit, Meta still processing a video, network). */
  | { ok: false; error: string; code: number | null; retry: boolean };

/** Instagram captions can't hold clickable links and Facebook media posts have no link field: add it as text. */
export function captionWithLink(caption: string, linkUrl: string | null, kind: PublishContent["kind"], platform: "facebook" | "instagram"): string {
  const base = caption.trim();
  if (!linkUrl) return base;
  if (platform === "facebook" && kind === "text") return base; // sent as the post's link instead
  if (base.includes(linkUrl)) return base;
  return `${base}\n\n${linkUrl}`.trim();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Errors that come back with codes Meta documents as temporary. */
function retryable(code: number | null): boolean {
  return code === null || code === 1 || code === 2 || code === 4 || code === 17 || code === 32 || code === 341 || code === 613 || code === 9007;
}

function fail(error: unknown): PublishResult {
  if (error instanceof MetaApiError) return { ok: false, error: error.message.slice(0, 280), code: error.code, retry: retryable(error.code) };
  return { ok: false, error: error instanceof Error ? error.message.slice(0, 280) : "Publishing failed.", code: null, retry: true };
}

async function facebookPermalink(postId: string, token: string): Promise<string | null> {
  try {
    const d = await graph<{ permalink_url?: string }>(`/${postId}`, { params: { access_token: token, fields: "permalink_url" } });
    return d.permalink_url ?? null;
  } catch {
    return null;
  }
}

async function publishFacebook(pageId: string, token: string, c: PublishContent): Promise<PublishResult> {
  const message = captionWithLink(c.caption, c.linkUrl, c.kind, "facebook");
  const auth = { access_token: token };
  let postId: string;
  switch (c.kind) {
    case "text": {
      const d = await graph<{ id: string }>(`/${pageId}/feed`, {
        method: "POST",
        params: auth,
        body: { message, ...(c.linkUrl ? { link: c.linkUrl } : {}) },
      });
      postId = d.id;
      break;
    }
    case "photo": {
      const d = await graph<{ id: string; post_id?: string }>(`/${pageId}/photos`, {
        method: "POST",
        params: auth,
        body: { url: c.mediaUrls[0], message },
      });
      postId = d.post_id ?? d.id;
      break;
    }
    case "carousel": {
      // Upload each photo unpublished, then one feed post that attaches them all.
      const ids: string[] = [];
      for (const url of c.mediaUrls) {
        const d = await graph<{ id: string }>(`/${pageId}/photos`, { method: "POST", params: auth, body: { url, published: false } });
        ids.push(d.id);
      }
      const d = await graph<{ id: string }>(`/${pageId}/feed`, {
        method: "POST",
        params: auth,
        body: { message, attached_media: ids.map((media_fbid) => ({ media_fbid })) },
      });
      postId = d.id;
      break;
    }
    case "video":
    case "reel": {
      const d = await graph<{ id: string }>(`/${pageId}/videos`, {
        method: "POST",
        params: auth,
        body: { file_url: c.mediaUrls[0], description: message },
      });
      postId = d.id;
      break;
    }
  }
  return { ok: true, postId, permalink: await facebookPermalink(postId, token) };
}

/** Wait for a video container to finish processing (inside one cron run). */
async function waitForContainer(id: string, token: string, maxMs: number): Promise<"FINISHED" | "IN_PROGRESS" | "ERROR"> {
  const until = Date.now() + maxMs;
  for (;;) {
    const d = await graph<{ status_code?: string }>(`/${id}`, { params: { access_token: token, fields: "status_code" } });
    if (d.status_code === "FINISHED" || d.status_code === "PUBLISHED") return "FINISHED";
    if (d.status_code === "ERROR" || d.status_code === "EXPIRED") return "ERROR";
    if (Date.now() > until) return "IN_PROGRESS";
    await sleep(3_000);
  }
}

async function publishInstagram(igUserId: string, token: string, c: PublishContent, videoWaitMs: number): Promise<PublishResult> {
  const caption = captionWithLink(c.caption, c.linkUrl, c.kind, "instagram");
  const auth = { access_token: token };
  let creationId: string;
  if (c.kind === "carousel") {
    const children: string[] = [];
    for (const url of c.mediaUrls) {
      const d = await graph<{ id: string }>(`/${igUserId}/media`, { method: "POST", params: auth, body: { image_url: url, is_carousel_item: true } });
      children.push(d.id);
    }
    const d = await graph<{ id: string }>(`/${igUserId}/media`, {
      method: "POST",
      params: auth,
      body: { media_type: "CAROUSEL", children: children.join(","), caption },
    });
    creationId = d.id;
  } else if (c.kind === "video" || c.kind === "reel") {
    const d = await graph<{ id: string }>(`/${igUserId}/media`, {
      method: "POST",
      params: auth,
      body: { media_type: "REELS", video_url: c.mediaUrls[0], caption },
    });
    creationId = d.id;
    const status = await waitForContainer(creationId, token, videoWaitMs);
    if (status === "ERROR") return { ok: false, error: "Instagram couldn't process this video. Check its format and length.", code: null, retry: false };
    if (status === "IN_PROGRESS") return { ok: false, error: "Instagram is still processing the video. Trying again shortly.", code: null, retry: true };
  } else if (c.kind === "photo") {
    const d = await graph<{ id: string }>(`/${igUserId}/media`, { method: "POST", params: auth, body: { image_url: c.mediaUrls[0], caption } });
    creationId = d.id;
  } else {
    return { ok: false, error: "Instagram posts need a photo or video.", code: null, retry: false };
  }
  const pub = await graph<{ id: string }>(`/${igUserId}/media_publish`, { method: "POST", params: auth, body: { creation_id: creationId } });
  let permalink: string | null = null;
  try {
    permalink = (await graph<{ permalink?: string }>(`/${pub.id}`, { params: { access_token: token, fields: "permalink" } })).permalink ?? null;
  } catch {
    /* the post is live; the link is a nice-to-have */
  }
  return { ok: true, postId: pub.id, permalink };
}

export async function publishMetaPost(target: PublishTarget, content: PublishContent, opts: { videoWaitMs?: number } = {}): Promise<PublishResult> {
  if (!target.token) {
    if (allowIntegrationMocks()) {
      return { ok: true, mock: true, postId: `mock_post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, permalink: null };
    }
    return { ok: false, error: "This account isn't connected for posting. Reconnect it in Channels.", code: 190, retry: false };
  }
  try {
    return target.platform === "facebook"
      ? await publishFacebook(target.pageId, target.token, content)
      : await publishInstagram(target.igUserId, target.token, content, opts.videoWaitMs ?? 40_000);
  } catch (error) {
    return fail(error);
  }
}
