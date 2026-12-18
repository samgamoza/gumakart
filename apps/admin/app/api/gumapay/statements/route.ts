import { NextResponse } from "next/server";
import { z } from "zod";
import { listGumapayReceivingAccounts, listStatementImports } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { columnMapSchema, importStatement } from "@/lib/gumapay";

/**
 * Phase 36a: GumaPay statement import. Owner only (`settings.payments`).
 * GET: the shop's receiving accounts and recent imports. POST (multipart): import one CSV statement.
 */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const [accounts, imports] = await Promise.all([
      listGumapayReceivingAccounts(session.tenantId),
      listStatementImports(session.tenantId),
    ]);
    return NextResponse.json({ ok: true, accounts, imports });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[gumapay/statements GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load payment records." }, { status: 500 });
  }
}

const fieldsSchema = z.object({
  accountKey: z.enum(["gcash", "maya", "bank"]),
  columnMap: z
    .string()
    .max(4000)
    .optional()
    .transform((raw, ctx) => {
      if (!raw) return null;
      try {
        return columnMapSchema.parse(JSON.parse(raw));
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
    const fields = fieldsSchema.parse({
      accountKey: form.get("accountKey"),
      columnMap: form.get("columnMap") ?? undefined,
    });

    const result = await importStatement({
      tenantId: session.tenantId,
      userId: session.userId,
      actorLabel: session.email ?? null,
      accountKey: fields.accountKey,
      file,
      columnMap: fields.columnMap,
    });

    if (result.status === "imported") {
      await recordActivity(session, {
        action: "gumapay.statement_imported",
        entityType: "gumapay_statement_import",
        entityId: result.importId,
        summary: `Imported a ${fields.accountKey} statement: ${result.rowsSaved} incoming payments saved`,
      });
    }
    const status = result.status === "error" ? 400 : 200;
    return NextResponse.json({ ok: result.status !== "error", ...result }, { status });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/statements POST]", error);
    return NextResponse.json({ ok: false, error: "Could not import this statement." }, { status: 500 });
  }
}
