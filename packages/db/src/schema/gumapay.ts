/**
 * Phase 36 — GumaPay tables (docs/PHASE-36-GUMAPAY-SPEC.md), in their own Postgres schema `gumapay`
 * so GumaPay can be lifted out later by dumping one schema.
 *
 * The only links into GumaKart's tables are listed here: tenants.id and users.id (36a), orders.id and
 * payment_transactions.id (36b), orders.id again for COD parcels (36c), locations.id for saved reports (36d).
 * Nothing else in GumaKart reads or writes these tables except the `queries/gumapay-*.ts` adapters.
 *
 * GumaPay reads payment records; it never holds or moves money.
 */
import { type AnyPgColumn, boolean, char, decimal, index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { locations, orders, paymentTransactions, tenants, users } from "./index";

export const gumapaySchema = pgSchema("gumapay");

export type GumapayImportSource = "csv" | "connector";
export type GumapayImportStatus = "done" | "deleted";
/** 36c: a courier remittance report uses the same import record (account_key = the courier). */
export type GumapayImportKind = "statement" | "cod_remittance";
export type GumapayTxnDirection = "in" | "out";
export type GumapayTxnStatus = "unmatched" | "proposed" | "partial" | "matched" | "ambiguous" | "ignored" | "reversed";

/** Why rows of a file were skipped, as stored on the import ({ reason: count }, plus a few row numbers). */
export interface GumapaySkippedSummary {
  reason: string;
  count: number;
  rows: number[];
}

/** One uploaded statement (or, later, one connector sync). The file itself is not kept. */
export const gumapayStatementImports = gumapaySchema.table(
  "statement_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    accountKey: varchar("account_key", { length: 40 }).notNull(),
    source: varchar("source", { length: 12 }).$type<GumapayImportSource>().notNull(),
    fileName: varchar("file_name", { length: 255 }),
    fileSha256: char("file_sha256", { length: 64 }),
    /** The confirmed column map plus the file's headers, reused for the next file with the same headers. */
    columnMap: jsonb("column_map").$type<Record<string, unknown>>(),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    rowsRead: integer("rows_read").default(0).notNull(),
    rowsSaved: integer("rows_saved").default(0).notNull(),
    rowsDuplicate: integer("rows_duplicate").default(0).notNull(),
    rowsSkipped: integer("rows_skipped").default(0).notNull(),
    outgoingDropped: integer("outgoing_dropped").default(0).notNull(),
    skippedReasons: jsonb("skipped_reasons").$type<GumapaySkippedSummary[]>().default([]).notNull(),
    status: varchar("status", { length: 12 }).$type<GumapayImportStatus>().default("done").notNull(),
    kind: varchar("kind", { length: 16 }).$type<GumapayImportKind>().default("statement").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("statement_imports_tenant_idx").on(table.tenantId, table.createdAt),
    uniqueIndex("statement_imports_file_uq")
      .on(table.tenantId, table.fileSha256)
      .where(sql`${table.fileSha256} is not null and ${table.status} <> 'deleted'`),
  ]
);

/** One kept statement line: an incoming payment, or an outgoing line that may reverse one. */
export const gumapayTransactions = gumapaySchema.table(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    importId: uuid("import_id").references(() => gumapayStatementImports.id, { onDelete: "cascade" }),
    accountKey: varchar("account_key", { length: 40 }).notNull(),
    direction: varchar("direction", { length: 3 }).$type<GumapayTxnDirection>().notNull(),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    currency: char("currency", { length: 3 }).default("PHP").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    providerReference: varchar("provider_reference", { length: 64 }),
    memo: text("memo"),
    /** Cleared after 180 days (Data Privacy Act retention); amounts and references stay. */
    counterpartyName: varchar("counterparty_name", { length: 120 }),
    counterpartyLast4: varchar("counterparty_last4", { length: 4 }),
    lineHash: char("line_hash", { length: 64 }).notNull(),
    status: varchar("status", { length: 12 }).$type<GumapayTxnStatus>().default("unmatched").notNull(),
    /** 36b: why the line needs the seller's eye (a ReviewReason from the engine), and the orders it could be for. */
    reviewReason: varchar("review_reason", { length: 24 }),
    reviewOrderIds: jsonb("review_order_ids").$type<string[]>().default([]).notNull(),
    /** 36b: on an outgoing line, the incoming line it reverses. */
    reversesTransactionId: uuid("reverses_transaction_id").references((): AnyPgColumn => gumapayTransactions.id, { onDelete: "set null" }),
    matchedAt: timestamp("matched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("transactions_ref_uq")
      .on(table.tenantId, table.accountKey, table.direction, table.providerReference)
      .where(sql`${table.providerReference} is not null`),
    uniqueIndex("transactions_hash_uq").on(table.tenantId, table.accountKey, table.lineHash),
    index("transactions_import_idx").on(table.importId),
    index("transactions_open_idx")
      .on(table.tenantId, table.status, table.occurredAt)
      .where(sql`${table.status} in ('unmatched','proposed','partial','ambiguous')`),
  ]
);

export type GumapayQrphKind = "p2m" | "p2p" | "unknown";

/**
 * Phase 36e (migration 0059): the shop's own QR Ph code per receiving account, used to make a per-order
 * "Scan to pay" QR. Shown to buyers only once `verifiedAt` is set (the seller's ₱1 test worked).
 */
export const gumapayQrphSources = gumapaySchema.table(
  "qrph_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    accountKey: varchar("account_key", { length: 40 }).notNull(),
    payload: text("payload").notNull(),
    merchantName: varchar("merchant_name", { length: 25 }),
    kind: varchar("kind", { length: 8 }).$type<GumapayQrphKind>().notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    isActive: boolean("is_active").default(true).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("qrph_sources_active_uq").on(table.tenantId, table.accountKey).where(sql`${table.isActive}`),
  ]
);

export type GumapayMatchRule = "order_ref_amount" | "order_ref_split" | "order_ref_partial" | "order_ref_over" | "proof_reference" | "manual";
export type GumapayMatchOutcome = "proposed" | "confirmed" | "rejected" | "superseded" | "reversed";

/**
 * Phase 36b (migration 0060): one statement line allocated to one order. A proposal until the seller
 * confirms it through Confirm payment; history is kept (rejected / superseded / reversed rows stay).
 */
export const gumapayPaymentMatches = gumapaySchema.table(
  "payment_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    transactionId: uuid("transaction_id")
      .references(() => gumapayTransactions.id, { onDelete: "cascade" })
      .notNull(),
    orderId: uuid("order_id")
      .references(() => orders.id, { onDelete: "cascade" })
      .notNull(),
    allocatedAmount: decimal("allocated_amount", { precision: 12, scale: 2 }).notNull(),
    rule: varchar("rule", { length: 24 }).$type<GumapayMatchRule>().notNull(),
    outcome: varchar("outcome", { length: 12 }).$type<GumapayMatchOutcome>().default("proposed").notNull(),
    paymentTransactionId: uuid("payment_transaction_id").references(() => paymentTransactions.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("payment_matches_order_idx").on(table.orderId),
    index("payment_matches_txn_idx").on(table.transactionId),
    index("payment_matches_tenant_idx").on(table.tenantId, table.outcome),
    uniqueIndex("payment_matches_live_uq").on(table.transactionId).where(sql`${table.outcome} in ('proposed','confirmed')`),
  ]
);

export type GumapayCodLineStatus = "matched" | "unknown" | "not_due" | "dismissed";
export type GumapayCodStatus = "expected" | "remitted" | "short" | "overdue" | "not_due";
export type GumapayCodSource = "file" | "seller" | "connector";

/**
 * Phase 36c (migration 0061): one parcel line from a courier's COD remittance report. Saved once per
 * (shop, courier, waybill), so the same parcel in a second file is a duplicate.
 */
export const gumapayCodRemittanceLines = gumapaySchema.table(
  "cod_remittance_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    importId: uuid("import_id").references(() => gumapayStatementImports.id, { onDelete: "cascade" }),
    courier: varchar("courier", { length: 24 }).notNull(),
    waybill: varchar("waybill", { length: 64 }).notNull(),
    collectedAmount: decimal("collected_amount", { precision: 12, scale: 2 }).notNull(),
    feesAmount: decimal("fees_amount", { precision: 12, scale: 2 }).default("0").notNull(),
    netAmount: decimal("net_amount", { precision: 12, scale: 2 }).default("0").notNull(),
    remittedAt: timestamp("remitted_at", { withTimezone: true }),
    reference: varchar("reference", { length: 200 }),
    rowNumber: integer("row_number"),
    status: varchar("status", { length: 10 }).$type<GumapayCodLineStatus>().default("unknown").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("cod_remittance_lines_waybill_uq").on(table.tenantId, table.courier, table.waybill),
    index("cod_remittance_lines_import_idx").on(table.importId),
    index("cod_remittance_lines_review_idx").on(table.tenantId, table.status).where(sql`${table.status} in ('unknown','not_due')`),
  ]
);

/**
 * Phase 36c: one delivered COD parcel and what the courier owes for it (a receivable; GumaPay holds no
 * money). Never changes the order: delivered COD stays `paid` (decision D3).
 */
export const gumapayCodExpectations = gumapaySchema.table(
  "cod_expectations",
  {
    orderId: uuid("order_id")
      .primaryKey()
      .references(() => orders.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    courier: varchar("courier", { length: 24 }),
    waybill: varchar("waybill", { length: 64 }),
    expectedAmount: decimal("expected_amount", { precision: 12, scale: 2 }).notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull(),
    dueBy: timestamp("due_by", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 10 }).$type<GumapayCodStatus>().default("expected").notNull(),
    remittedAmount: decimal("remitted_amount", { precision: 12, scale: 2 }),
    feesAmount: decimal("fees_amount", { precision: 12, scale: 2 }),
    remittanceLineId: uuid("remittance_line_id").references((): AnyPgColumn => gumapayCodRemittanceLines.id, { onDelete: "set null" }),
    source: varchar("source", { length: 10 }).$type<GumapayCodSource>(),
    sellerReceivedAt: timestamp("seller_received_at", { withTimezone: true }),
    sellerReceivedBy: uuid("seller_received_by").references(() => users.id, { onDelete: "set null" }),
    overdueAt: timestamp("overdue_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("cod_expectations_open_idx").on(table.tenantId, table.status, table.dueBy).where(sql`${table.status} in ('expected','short','overdue')`),
    index("cod_expectations_tenant_idx").on(table.tenantId, table.deliveredAt),
    index("cod_expectations_waybill_idx").on(table.tenantId, table.waybill).where(sql`${table.waybill} is not null`),
  ]
);

/**
 * Phase 36d (migration 0062): a saved reconciliation report. `reportJson` is the engine's
 * ReconciliationReport as built, rows included, so it reads back unchanged after later corrections.
 */
export const gumapayReconciliationRuns = gumapaySchema.table(
  "reconciliation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .references(() => tenants.id, { onDelete: "cascade" })
      .notNull(),
    periodFrom: timestamp("period_from", { withTimezone: true }).notNull(),
    periodTo: timestamp("period_to", { withTimezone: true }).notNull(),
    periodLabel: varchar("period_label", { length: 60 }).notNull(),
    accountKey: varchar("account_key", { length: 40 }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
    totalsJson: jsonb("totals_json").$type<Record<string, unknown>>().notNull(),
    reportJson: jsonb("report_json").$type<Record<string, unknown>>().notNull(),
    rowCount: integer("row_count").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdByName: varchar("created_by_name", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("reconciliation_runs_tenant_idx").on(table.tenantId, table.createdAt)]
);
