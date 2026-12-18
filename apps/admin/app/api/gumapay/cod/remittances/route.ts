import { NextResponse } from "next/server";
import { z } from "zod";
import { listCodRemittanceImports, shopUsesCod } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { COD_COURIER_CODES, COD_REMITTANCE_COURIERS, importCodRemittance, remittanceMapSchema } from "@/lib/gumapay";

/**
 * Phase 36c: courier COD remittance reports. Owner only (`settings.payments`), like statements.
 * GET: the couriers and recent uploads (`enabled: false` for shops that have never had a COD order). POST (multipart): upload one CSV report.
 * Nothing here changes an order: it only records what the courier remitted.
 */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const [imports, enabled] = await Promise.all([listCodRemittanceImports(session.tenantId), shopUsesCod(session.tenantId)]);
    return NextResponse.json({ ok: true, enabled, couriers: COD_REMITTANCE_COURIERS, imports });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[gumapay/cod/remittances GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load remittance reports." }, { status: 500 });
  }
}

const fieldsSchema = z.object({
  courier: z.enum(COD_COURIER_CODES),
  columnMap: z
    .string()
    .max(4000)
    .optional()
    .transform((raw, ctx) => {
      if (!raw) return null;
      try {
        return remittanceMapSchema.parse(JSON.parse(raw));
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid column map." });
        return z.NEVER;
      }
    }),
});

export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Choose a CSV file." }, { status: 400 });
    }
    const fields = fieldsSchema.parse({ courier: form.get("courier"), columnMap: form.get("columnMap") ?? undefined });
    const result = await importCodRemittance({
      tenantId: session.tenantId,
      userId: session.userId,
      actorLabel: session.email ?? null,
      courier: fields.courier,
      file,
      columnMap: fields.columnMap,
    });
    if (result.status === "imported") {
      await recordActivity(session, {
        action: "gumapay.cod_remittance_imported",
        entityType: "gumapay_statement_import",
        entityId: result.importId,
        summary: `Uploaded a ${fields.courier} COD remittance: ${result.rowsSaved} parcels saved`,
      });
    }
    const status = result.status === "error" ? 400 : 200;
    return NextResponse.json({ ok: result.status !== "error", ...result }, { status });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Pick the courier and a CSV file." }, { status: 400 });
    }
    console.error("[gumapay/cod/remittances POST]", error);
    return NextResponse.json({ ok: false, error: "Could not import this remittance report." }, { status: 500 });
  }
}
