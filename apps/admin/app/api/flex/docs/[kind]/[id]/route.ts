import { FLEX_LIMITS, getFlexDoc, isFlexId, isFlexKind, isFlexTime, saveFlexDoc, type FlexKind } from "@gumakart/db";
import { flexError, flexJson, flexPreflight, flexUserId } from "@/lib/flex-http";

export const dynamic = "force-dynamic";
export const OPTIONS = flexPreflight;

type Context = { params: Promise<{ kind: string; id: string }> };

async function target(request: Request, context: Context): Promise<{ userId: string; kind: FlexKind; id: string } | Response> {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const { kind, id } = await context.params;
  if (!isFlexKind(kind) || !isFlexId(id)) return flexError(request, 400, "Unknown document.");
  return { userId, kind, id };
}

export async function GET(request: Request, context: Context) {
  const t = await target(request, context);
  if (t instanceof Response) return t;
  const doc = await getFlexDoc(t.userId, t.kind, t.id);
  if (!doc || doc.deleted) return flexError(request, 404, "Not found.");
  return flexJson(request, { data: doc.data, updated: doc.updated });
}

/** Body: { data, updated }. The newer copy wins; an older one gets 409 and changes nothing. */
export async function PUT(request: Request, context: Context) {
  const t = await target(request, context);
  if (t instanceof Response) return t;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > FLEX_LIMITS.docBytes) return flexError(request, 413, "This project is too large to save to your account.");
  let body: { data?: unknown; updated?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return flexError(request, 400, "Not JSON.");
  }
  if (!body || typeof body.data !== "object" || body.data === null || Array.isArray(body.data) || !isFlexTime(body.updated)) {
    return flexError(request, 400, "Send { data, updated }.");
  }
  const result = await saveFlexDoc(t.userId, t.kind, t.id, body.data, body.updated);
  if (result === "full") return flexError(request, 507, "Your account holds the most projects it can. Delete some you no longer need.");
  return flexJson(request, { result }, result === "stale" ? 409 : 200);
}

/** ?updated=<ms>. Keeps a marker so the other devices remove their copy too. */
export async function DELETE(request: Request, context: Context) {
  const t = await target(request, context);
  if (t instanceof Response) return t;
  const updated = Number(new URL(request.url).searchParams.get("updated"));
  if (!isFlexTime(updated)) return flexError(request, 400, "Send ?updated=<time>.");
  const result = await saveFlexDoc(t.userId, t.kind, t.id, null, updated);
  return flexJson(request, { result }, result === "stale" ? 409 : 200);
}
