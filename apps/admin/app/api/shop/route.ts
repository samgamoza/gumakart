import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getTenantDashboard,
  getTenantStorefrontSettings,
  tryAutoActivateTenant,
  updateTenantStorefront,
} from "@gumakart/db";
import {
  canUseTemplate,
  isShopTemplateId,
  matchStorePattern,
  resolveShopTheme,
  resolveStorePattern,
} from "@gumakart/storefront-themes";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";
import { storefrontBaseUrl } from "@/lib/utils";

/** A full web address, or a photo uploaded through /api/products/upload (served by the storefront). */
const shopPhotoUrl = z
  .string()
  .max(2048)
  .refine((v) => /^https?:\/\//.test(v) || /^\/uploads\/products\/[\w-]+\/[\w.-]+$/.test(v), "Use an uploaded photo.")
  .nullable()
  .optional();

const updateSchema = z.object({
  templateId: z.string().min(1).max(64).optional(),
  tagline: z.string().max(160).optional(),
  promoTitle: z.string().max(120).optional(),
  promoSubtitle: z.string().max(160).optional(),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  displayFont: z.enum(["bricolage", "system", "mono-accent"]).optional(),
  paletteId: z.string().max(64).optional(),
  coverUrl: shopPhotoUrl,
  logoUrl: shopPhotoUrl,
});

export async function GET() {
  try {
    // Allow suspended shops so the shell can render the suspended state.
    // Writes (PATCH below) still hard-block via default requireTenantSession().
    const session = await requireTenantSession({ allowSuspended: true });
    await tryAutoActivateTenant(session.tenantId);
    const [dashboard, settings] = await Promise.all([
      getTenantDashboard(session.tenantId, session.userId),
      getTenantStorefrontSettings(session.tenantId),
    ]);

    if (!dashboard || !settings) {
      return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    }

    const storefrontUrl = storefrontBaseUrl;
    const theme = resolveShopTheme(
      settings.themeDraftJson ?? settings.themeJson,
      settings.name
    );
    const patternId = resolveStorePattern(settings.themeDraftJson ?? settings.themeJson);

    return NextResponse.json({
      ok: true,
      shop: dashboard,
      storefront: settings,
      theme,
      patternId,
      urls: {
        storefront: `${storefrontUrl}/${dashboard.tenant.slug}`,
        preview: "/api/storefront-preview",
        orderLink: `${storefrontUrl}/${dashboard.tenant.slug}?utm_source=instagram`,
      },
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[shop GET]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireTenantSession();
    const body = updateSchema.parse(await request.json());
    const settings = await getTenantStorefrontSettings(session.tenantId);

    if (!settings) {
      return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    }

    if (body.templateId && !isShopTemplateId(body.templateId)) {
      return NextResponse.json({ ok: false, error: "Unknown shop template." }, { status: 400 });
    }

    if (
      body.templateId &&
      !canUseTemplate(body.templateId, settings.subscriptionPlan)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "This template requires a higher plan. Upgrade to unlock advanced designs.",
        },
        { status: 403 }
      );
    }

    const updated = await updateTenantStorefront(session.tenantId, {
      ...body,
      ...(body.templateId
        ? {
            patternId: matchStorePattern({
              templateId: body.templateId,
              category: settings.category,
              vibe: settings.themeJson?.vibe,
            }),
          }
        : {}),
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    }

    const theme = resolveShopTheme(
      updated.themeDraftJson ?? updated.themeJson,
      updated.name
    );
    const storefrontUrl = storefrontBaseUrl;

    return NextResponse.json({
      ok: true,
      storefront: updated,
      theme,
      urls: {
        storefront: `${storefrontUrl}/${updated.slug}`,
        preview: "/api/storefront-preview",
      },
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: error.errors[0]?.message ?? "Invalid request." },
        { status: 400 }
      );
    }
    console.error("[shop PATCH]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
