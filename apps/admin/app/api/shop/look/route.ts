import { NextResponse } from "next/server";
import { z } from "zod";
import { getLaunchTenantState, saveThemeDraft } from "@gumakart/db";
import {
  brandGuardHasErrors,
  getStorePattern,
  normalizeSectionSettings,
  orderShopSections,
  resolveShopTheme,
  resolveStorePattern,
  sectionsForRenderer,
  validateBrandGuardPersonalize,
} from "@gumakart/storefront-themes";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";

/**
 * My shop editor: saves colors and words while the seller edits, so the preview
 * frame can reload. Same checks as Launch → Personalize, but it doesn't move the
 * seller's Launch step, so it is safe to call on every pause in typing.
 */
const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Pick a color.");
const lookSchema = z.object({
  tagline: z.string().max(160).optional(),
  promoTitle: z.string().max(120).optional(),
  promoSubtitle: z.string().max(160).optional(),
  primaryColor: hex.optional(),
  accentColor: hex.optional(),
  paletteId: z.string().max(64).optional(),
  sections: z
    .array(z.object({ id: z.string().max(40), hidden: z.boolean().optional() }))
    .max(40)
    .optional(),
});

/** The template's blocks in the seller's order, or null when this look's layout is fixed. */
function sectionsFor(draft: Parameters<typeof resolveStorePattern>[0]) {
  const defs = sectionsForRenderer(getStorePattern(resolveStorePattern(draft)).storefrontRenderer);
  return defs ? orderShopSections(defs, draft?.sections) : null;
}

export async function GET() {
  try {
    const session = await requireTenantSession({ allowSuspended: true });
    const state = await getLaunchTenantState(session.tenantId);
    if (!state) return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    const draft = state.themeDraftJson ?? state.themeJson ?? {};
    return NextResponse.json({
      ok: true,
      name: state.name,
      slug: state.slug,
      status: state.status,
      hasTemplate: Boolean(draft.templateId),
      look: {
        tagline: draft.tagline ?? "",
        promoTitle: draft.promoTitle ?? "",
        promoSubtitle: draft.promoSubtitle ?? "",
        primaryColor: draft.primaryColor ?? "#059669",
        accentColor: draft.accentColor ?? "#f59e0b",
        paletteId: draft.paletteId ?? null,
      },
      sections: sectionsFor(draft),
    });
  } catch (error) {
    return failure(error, "[shop look GET]");
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireTenantSession();
    const body = lookSchema.parse(await request.json());
    const state = await getLaunchTenantState(session.tenantId);
    if (!state) return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });

    const current = state.themeDraftJson ?? state.themeJson ?? {};
    if (!current.templateId) {
      return NextResponse.json(
        { ok: false, error: "Pick a look for your shop first.", code: "NO_TEMPLATE" },
        { status: 400 }
      );
    }

    const brandGuardIssues = validateBrandGuardPersonalize(body);
    if (brandGuardHasErrors(brandGuardIssues)) {
      return NextResponse.json(
        {
          ok: false,
          error: brandGuardIssues.find((i) => i.severity === "error")?.message ?? "Please change these words.",
          code: "BRAND_GUARD",
          brandGuardIssues,
        },
        { status: 400 }
      );
    }

    const draft = {
      ...current,
      ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
      ...(body.promoTitle !== undefined ? { promoTitle: body.promoTitle } : {}),
      ...(body.promoSubtitle !== undefined ? { promoSubtitle: body.promoSubtitle } : {}),
      ...(body.primaryColor !== undefined ? { primaryColor: body.primaryColor } : {}),
      ...(body.accentColor !== undefined ? { accentColor: body.accentColor } : {}),
      ...(body.paletteId !== undefined ? { paletteId: body.paletteId } : {}),
      ...(body.sections !== undefined ? { sections: normalizeSectionSettings(body.sections) } : {}),
    };
    await saveThemeDraft(session.tenantId, draft);
    return NextResponse.json({
      ok: true,
      theme: resolveShopTheme(draft, state.name),
      sections: sectionsFor(draft),
      brandGuardIssues,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: error.errors[0]?.message ?? "Check your changes." },
        { status: 400 }
      );
    }
    return failure(error, "[shop look PATCH]");
  }
}

function failure(error: unknown, tag: string) {
  if (error instanceof ApiAuthError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  }
  console.error(tag, error);
  return NextResponse.json({ ok: false, error: "Couldn't save. Try again." }, { status: 500 });
}
