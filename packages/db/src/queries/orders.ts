import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";
import { getDb } from "../client";
import { latestPaymentChecksForOrders, type SellerPaymentCheck } from "./payment-proof-checks";
import { shipmentsForOrders, type SellerShipment } from "./shipments";
import { statementMatchesForOrders, type OrderStatementMatch } from "./gumapay-review";
import { codRemittanceForOrders, type OrderCodRemittance } from "./gumapay-cod";
import { recordStockMovement } from "./stock-ledger";
import { activePreorder } from "../types/demand";
import { insertOutboxEvent } from "./outbox";
import { getDefaultLocationId } from "./locations";
import {
  describeStates,
  codConfirmationForNewOrder,
  legacyStatusOf,
  needsCodConfirmation,
  orderBucketOf,
  type FulfillmentState,
  type OrderBucket,
  type OrderState,
  type PaymentState,
} from "./order-state";
import { applyOrderActionInTx, applyWalletEffects, factsOf } from "./order-lifecycle";
import {
  checkoutLinks,
  customers,
  deliveries,
  orderItems,
  orderStatusHistory,
  orders,
  paymentTransactions,
  productVariants,
  products,
  tenants,
  socialThreads,
  type CodConfirmationState,
} from "../schema/index";
import { salesChannelOf } from "../types/sales-channel";
import { aiAttributionOf } from "../types/ai-attribution";
import { phoneForStorage, phoneMatchVariants } from "../types/chat-identity";
import {
  computeCheckoutTotals,
  findActiveCoupon,
  normalizeCheckoutJson,
  type TenantCheckoutJson,
} from "../types/tenant-checkout";
import {
  isTenantAcceptingOrders,
  TENANT_SUSPENDED_BUYER_MESSAGE,
} from "../tenant-access";

export { ORDER_STATUS_TRANSITIONS, OrderError, type OrderStatus } from "./order-status";
import { OrderError, type OrderStatus } from "./order-status";
import { GiftCardError, redeemGiftCardInTx } from "./gift-cards";

function toCentavos(value: string | number): number {
  return Math.round(Number(value) * 100);
}

function fromCentavos(centavos: number): string {
  return (centavos / 100).toFixed(2);
}

function orderNumberPrefix(slug: string): string {
  return slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "ORD";
}

export interface CreateOrderItemInput {
  productId: string;
  quantity: number;
  /** Phase 9: required when the product has more than one active variant. */
  variantId?: string | null;
}

export interface CreateOrderInput {
  tenantSlug: string;
  items: CreateOrderItemInput[];
  customer: { name: string; phone: string; email?: string };
  deliveryType: "delivery" | "pickup";
  deliveryAddress?: {
    line1: string;
    line2?: string;
    city?: string;
    barangay?: string;
    province?: string;
    postalCode?: string;
    notes?: string;
  };
  paymentMethod: string;
  /** Delivery fee in PHP, already resolved by the caller from tenant settings. */
  deliveryFee: number;
  /** Minimum order amount in PHP; 0 disables the check. */
  minOrderAmount: number;
  /** Published checkout config for tax / coupon / automatic discount. */
  checkoutConfig?: import("../types/tenant-checkout").TenantCheckoutJson | null;
  couponCode?: string | null;
  notes?: string;
  sourceChannel?: string;
  /** Buyer ticked "send me reminders about this order" (marketing SMS consent). */
  smsMarketingConsent?: boolean;
  /**
   * Phase 3: the checkout link this order came through. Its order counter is
   * bumped in the same transaction, and the order is refused if the link was
   * turned off, ended, or reached its order limit in the meantime.
   */
  checkoutLinkId?: string | null;
  /** utm_source / utm_medium / utm_campaign / utm_content (+ fbclid etc.), already sanitized. */
  utmJson?: Record<string, string> | null;
  /** Phase 13: set when the channel is known for sure (marketplace import, chat order). */
  salesChannel?: string | null;
  /** Phase 17: gift card / store credit code — pays as much of the total as its balance covers. */
  giftCardCode?: string | null;
}

export interface CreatedOrder {
  id: string;
  orderNumber: string;
  tenantId: string;
  status: OrderStatus;
  subtotal: string;
  discount: string;
  tax: string;
  deliveryFee: string;
  total: string;
  totalCentavos: number;
  couponCode: string | null;
  /** Secret for the buyer's order link (?t=…). Never log it. */
  accessToken: string;
  items: Array<{ title: string; quantity: number; unitPrice: string; lineTotal: string; preorderShipDate?: string | null }>;
  /** Phase 17: paid with a gift card / store credit, and what's left to pay. */
  giftCardAmount: string;
  amountDue: string;
  amountDueCentavos: number;
  /** The gift card covered everything — the order is already paid. */
  paidInFull: boolean;
}

/**
 * Creates an order with server-side pricing: unit prices are always read from
 * the products table, never from the client. Decrements default-variant stock
 * for products that track inventory.
 */
export async function createOrderForTenant(input: CreateOrderInput): Promise<CreatedOrder> {
  const db = getDb();

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, input.tenantSlug))
    .limit(1);
  if (!tenant) {
    throw new OrderError("This shop is not accepting orders right now.", "TENANT_NOT_FOUND");
  }
  if (!isTenantAcceptingOrders(tenant.status)) {
    throw new OrderError(
      tenant.status === "suspended"
        ? TENANT_SUSPENDED_BUYER_MESSAGE
        : "This shop is not accepting orders right now.",
      tenant.status === "suspended" ? "TENANT_SUSPENDED" : "TENANT_NOT_FOUND"
    );
  }

  if (input.items.length === 0) {
    throw new OrderError("Your cart is empty.", "EMPTY_CART");
  }

  // One line per product + variant (a variant-less line means "the product's only variant").
  const quantities = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
  for (const item of input.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw new OrderError("Invalid item quantity.", "PRODUCT_UNAVAILABLE");
    }
    const key = `${item.productId}:${item.variantId ?? ""}`;
    const prev = quantities.get(key);
    quantities.set(key, {
      productId: item.productId,
      variantId: item.variantId ?? null,
      quantity: (prev?.quantity ?? 0) + item.quantity,
    });
  }
  const productIds = [...new Set([...quantities.values()].map((q) => q.productId))];

  return db.transaction(async (tx) => {
    const catalog = await tx
      .select({
        id: products.id,
        title: products.title,
        status: products.status,
        basePrice: products.basePrice,
        trackInventory: products.trackInventory,
        metadataJson: products.metadataJson,
        variantId: productVariants.id,
        variantTitle: productVariants.title,
        variantPrice: productVariants.price,
        costPrice: productVariants.costPrice,
        stockQty: productVariants.stockQty,
        hasOptions: sql<boolean>`${products.optionsJson} is not null and jsonb_array_length(${products.optionsJson}) > 0`,
      })
      .from(products)
      .leftJoin(
        productVariants,
        and(eq(productVariants.productId, products.id), eq(productVariants.active, true))
      )
      .where(and(eq(products.tenantId, tenant.id), inArray(products.id, productIds)))
      // Deterministic "first variant" (position, id) — matches products.ts / variants.ts.
      .orderBy(asc(products.id), asc(productVariants.position), asc(productVariants.id));

    // Active variants per product, display order (first = default).
    const variantsByProduct = new Map<string, (typeof catalog)[number][]>();
    for (const row of catalog) {
      const list = variantsByProduct.get(row.id) ?? [];
      list.push(row);
      variantsByProduct.set(row.id, list);
    }

    let subtotalCentavos = 0;
    const lines: Array<{
      productId: string;
      variantId: string | null;
      title: string;
      variantTitle: string | null;
      quantity: number;
      unitPriceCentavos: number;
      unitCost: string | null;
      /** Phase 22: pre-order lines skip stock and carry the expected ship date. */
      preorderShipDate: string | null;
    }> = [];

    const byProduct = new Map<string, (typeof catalog)[number]>();
    for (const { productId, variantId, quantity } of quantities.values()) {
      const rows = variantsByProduct.get(productId) ?? [];
      const first = rows[0];
      if (!first || first.status !== "active") {
        throw new OrderError(
          "One of the items in your cart is no longer available.",
          "PRODUCT_UNAVAILABLE"
        );
      }
      let row = first;
      if (variantId) {
        const match = rows.find((r) => r.variantId === variantId);
        if (!match) {
          throw new OrderError(
            `The option you picked for "${first.title}" is no longer available.`,
            "PRODUCT_UNAVAILABLE"
          );
        }
        row = match;
      } else if (first.hasOptions && rows.length > 1) {
        throw new OrderError(`Pick a size or option for "${first.title}".`, "PRODUCT_UNAVAILABLE");
      }
      byProduct.set(row.variantId ?? productId, row);
      const preorderShipDate = activePreorder(row.metadataJson);
      if (!preorderShipDate && row.trackInventory && row.variantId !== null && (row.stockQty ?? 0) < quantity) {
        throw new OrderError(
          `Not enough stock for "${row.title}${row.hasOptions ? ` (${row.variantTitle})` : ""}" (only ${row.stockQty ?? 0} left).`,
          "OUT_OF_STOCK"
        );
      }
      // Products with options are priced per variant; single-variant products keep
      // charging the product price (the default variant mirrors it).
      const unitPriceCentavos = toCentavos(row.hasOptions && row.variantPrice != null ? row.variantPrice : row.basePrice);
      subtotalCentavos += unitPriceCentavos * quantity;
      lines.push({
        productId,
        variantId: row.variantId,
        title: row.hasOptions && row.variantTitle ? `${row.title} (${row.variantTitle})` : row.title,
        variantTitle: row.hasOptions ? row.variantTitle : null,
        quantity,
        unitPriceCentavos,
        unitCost: row.costPrice ?? null,
        preorderShipDate,
      });
    }

    if (input.minOrderAmount > 0 && subtotalCentavos < toCentavos(input.minOrderAmount)) {
      throw new OrderError(
        `Minimum order is ₱${input.minOrderAmount}.`,
        "BELOW_MINIMUM"
      );
    }

    const deliveryFeeCentavos =
      input.deliveryType === "pickup" ? 0 : toCentavos(input.deliveryFee);

    const checkoutConfig: TenantCheckoutJson = normalizeCheckoutJson(
      input.checkoutConfig ?? {
        minOrderAmount: input.minOrderAmount,
      }
    );

    // Enforce the coupon redemption cap (Constitutional review C1). A coupon only
    // "redeems" when it would actually apply (active + subtotal >= minSubtotal), so
    // we only block in that case. Security G2 (GK-17): checkouts that use the same
    // coupon are serialised with a transaction-scoped advisory lock before the
    // count, so two parallel checkouts can no longer both see max-1 and both pass.
    if (input.couponCode) {
      const coupon = findActiveCoupon(checkoutConfig, input.couponCode);
      if (coupon && coupon.maxRedemptions && coupon.maxRedemptions > 0) {
        const wouldApply = subtotalCentavos >= toCentavos(coupon.minSubtotal ?? 0);
        if (wouldApply) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`coupon:${tenant.id}:${coupon.code.toLowerCase()}`}))`);
          const [usage] = await tx
            .select({ count: sql<number>`count(*)` })
            .from(orders)
            .where(and(eq(orders.tenantId, tenant.id), eq(orders.couponCode, coupon.code)));
          if (Number(usage?.count ?? 0) >= coupon.maxRedemptions) {
            throw new OrderError(
              "This coupon has reached its redemption limit.",
              "COUPON_LIMIT_REACHED"
            );
          }
        }
      }
    }

    // Phase 14: one use per buyer number, when the shop set it on the coupon.
    if (input.couponCode) {
      const coupon = findActiveCoupon(checkoutConfig, input.couponCode);
      if (coupon?.oncePerBuyer && input.customer.phone) {
        const [used] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(orders)
          .where(
            and(
              eq(orders.tenantId, tenant.id),
              eq(orders.couponCode, coupon.code),
              sql`right(regexp_replace(coalesce(${orders.guestPhone}, ''), '\D', '', 'g'), 10) = right(regexp_replace(${input.customer.phone}, '\D', '', 'g'), 10)`,
              sql`coalesce(${orders.orderState}::text, 'open') <> 'cancelled'`
            )
          );
        if (Number(used?.n ?? 0) > 0) {
          throw new OrderError("You've already used this coupon.", "COUPON_LIMIT_REACHED");
        }
      }
    }

    const totals = computeCheckoutTotals({
      subtotal: subtotalCentavos / 100,
      deliveryFee: deliveryFeeCentavos / 100,
      checkout: checkoutConfig,
      couponCode: input.couponCode,
      lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, lineTotal: (l.unitPriceCentavos * l.quantity) / 100 })),
    });

    const discountCentavos = toCentavos(totals.discount);
    const taxCentavos = toCentavos(totals.tax);
    const totalCentavos = toCentavos(totals.total);

    // COD orders are actionable immediately (cash due on delivery); every other
    // method waits for its payment. Legacy status is derived for dual-write.
    const isCod = input.paymentMethod === "cod";
    const initialFacts = {
      orderState: "open" as const,
      paymentState: (isCod ? "cod_due" : "unpaid") as "cod_due" | "unpaid",
      fulfillmentState: "unfulfilled" as const,
      accepted: false,
    };
    const initialStatus: OrderStatus = legacyStatusOf(initialFacts);
    const locationId = await getDefaultLocationId(tx, tenant.id);

    // Per-tenant sequential order numbers (GMA-0001, GMA-0002, ...), claimed
    // atomically: the UPDATE row-locks the tenant so two concurrent checkouts
    // can't get the same number.
    const [seqRow] = await tx
      .update(tenants)
      .set({ nextOrderSeq: sql`${tenants.nextOrderSeq} + 1` })
      .where(eq(tenants.id, tenant.id))
      .returning({ nextOrderSeq: tenants.nextOrderSeq });
    const claimedSeq = (seqRow?.nextOrderSeq ?? 2) - 1;
    const orderNumber = `${orderNumberPrefix(input.tenantSlug)}-${String(claimedSeq).padStart(4, "0")}`;

    // Upsert the shop-CRM customer by phone (phone is the buyer's identity) and
    // link this order to it, so guest orders roll up into a repeat-buyer record.
    // The phone is stored in the shared canonical form (09XXXXXXXXX for PH mobiles), the
    // same as the register, gift cards and chat linking, so "+63 917…" and "0917…" are one
    // buyer. An older row saved in another spelling is reused instead of making a second one.
    const storedPhone = phoneForStorage(input.customer.phone);
    let customerRecordId: string | null = null;
    if (storedPhone) {
      const nowTs = new Date();
      const consent = input.smsMarketingConsent
        ? { smsMarketingOptIn: true, smsOptInAt: nowTs, smsOptInSource: "checkout" }
        : {};
      const [existing] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.tenantId, tenant.id), inArray(customers.phone, phoneMatchVariants(input.customer.phone))))
        .orderBy(asc(customers.createdAt))
        .limit(1);
      if (existing) {
        const [cust] = await tx
          .update(customers)
          .set({
            // Security G2 (GK-18): a guest checkout matched by phone alone never
            // rewrites what the shop already knows about that customer — it only
            // fills in blanks. The name/email typed at checkout stay on the order.
            name: sql`coalesce(nullif(${customers.name}, ''), ${input.customer.name})`,
            email: sql`coalesce(nullif(${customers.email}, ''), ${input.customer.email ?? null})`,
            lastOrderAt: nowTs,
            updatedAt: nowTs,
            // Consent is only ever granted here, never silently withdrawn by a later order.
            ...consent,
          })
          .where(and(eq(customers.id, existing.id), eq(customers.tenantId, tenant.id)))
          .returning({ id: customers.id });
        customerRecordId = cust?.id ?? null;
      } else {
        const [cust] = await tx
          .insert(customers)
          .values({
            tenantId: tenant.id,
            phone: storedPhone,
            name: input.customer.name,
            email: input.customer.email ?? null,
            firstOrderAt: nowTs,
            lastOrderAt: nowTs,
            ...consent,
          })
          .onConflictDoUpdate({
            // Another checkout made this customer a moment ago: same blanks-only rule.
            target: [customers.tenantId, customers.phone],
            set: {
              name: sql`coalesce(nullif(${customers.name}, ''), excluded.name)`,
              email: sql`coalesce(nullif(${customers.email}, ''), excluded.email)`,
              lastOrderAt: nowTs,
              updatedAt: nowTs,
              ...consent,
            },
          })
          .returning({ id: customers.id });
        customerRecordId = cust?.id ?? null;
      }
    }

    // Claim one order from the checkout link (atomic: the UPDATE row-locks the
    // link, so its order limit can't be overshot by concurrent checkouts).
    if (input.checkoutLinkId) {
      const claimed = await tx
        .update(checkoutLinks)
        .set({ orderCount: sql`${checkoutLinks.orderCount} + 1` })
        .where(
          and(
            eq(checkoutLinks.id, input.checkoutLinkId),
            eq(checkoutLinks.tenantId, tenant.id),
            eq(checkoutLinks.active, true),
            sql`(${checkoutLinks.expiresAt} is null or ${checkoutLinks.expiresAt} > now())`,
            sql`(${checkoutLinks.maxOrders} is null or ${checkoutLinks.orderCount} < ${checkoutLinks.maxOrders})`
          )
        )
        .returning({ id: checkoutLinks.id });
      if (claimed.length === 0) {
        throw new OrderError("This link is no longer taking orders.", "LINK_CLOSED");
      }
    }

    // Phase 13: where the sale came from, and the chat it was sent in (?th=<thread id>).
    let shareChannel: string | null = null;
    let linkAttribution: { origin: string; chatSessionId: string | null; socialThreadId: string | null } | null = null;
    if (input.checkoutLinkId) {
      const [link] = await tx
        .select({
          share: checkoutLinks.shareChannel,
          origin: checkoutLinks.origin,
          chatSessionId: checkoutLinks.chatSessionId,
          socialThreadId: checkoutLinks.socialThreadId,
        })
        .from(checkoutLinks)
        .where(and(eq(checkoutLinks.id, input.checkoutLinkId), eq(checkoutLinks.tenantId, tenant.id)))
        .limit(1);
      shareChannel = link?.share ?? null;
      if (link) linkAttribution = { origin: link.origin, chatSessionId: link.chatSessionId, socialThreadId: link.socialThreadId };
    }
    let socialThreadId: string | null = null;
    const threadRef = input.utmJson?.th;
    if (threadRef && /^[0-9a-f-]{36}$/i.test(threadRef)) {
      const [thread] = await tx
        .select({ id: socialThreads.id, platform: socialThreads.platform })
        .from(socialThreads)
        .where(and(eq(socialThreads.id, threadRef), eq(socialThreads.tenantId, tenant.id)))
        .limit(1);
      if (thread) socialThreadId = thread.id;
    }
    // AI attribution: an AI-made link carries its conversation (stored on the link, server-side);
    // the shop assistant's plain shop link is tagged utm_source=shop_assistant (best-effort).
    if (!socialThreadId && linkAttribution?.socialThreadId) socialThreadId = linkAttribution.socialThreadId;
    const ai = aiAttributionOf({ linkOrigin: linkAttribution?.origin ?? null, utmSource: input.utmJson?.utm_source ?? null });
    const chatSessionId = linkAttribution?.chatSessionId ?? null;
    const salesChannel = salesChannelOf({ explicit: input.salesChannel, sourceChannel: input.sourceChannel, utm: input.utmJson, shareChannel });

    const [order] = await tx
      .insert(orders)
      .values({
        tenantId: tenant.id,
        orderNumber,
        customerRecordId,
        guestName: input.customer.name,
        guestPhone: input.customer.phone,
        guestEmail: input.customer.email,
        status: initialStatus,
        subtotal: fromCentavos(subtotalCentavos),
        discount: fromCentavos(discountCentavos),
        tax: fromCentavos(taxCentavos),
        couponCode: totals.couponCode,
        deliveryFee: fromCentavos(deliveryFeeCentavos),
        total: fromCentavos(totalCentavos),
        paymentStatus: "pending",
        paymentMethod: input.paymentMethod,
        deliveryType: input.deliveryType,
        deliveryAddressJson: input.deliveryAddress ?? null,
        notes: input.notes,
        sourceChannel: input.sourceChannel ?? "storefront",
        checkoutLinkId: input.checkoutLinkId ?? null,
        utmJson: input.utmJson && Object.keys(input.utmJson).length > 0 ? input.utmJson : null,
        salesChannel,
        socialThreadId,
        aiAssisted: ai.assisted,
        aiClosed: ai.closed,
        chatSessionId,
        orderState: initialFacts.orderState,
        paymentState: initialFacts.paymentState,
        fulfillmentState: initialFacts.fulfillmentState,
        // COD follow-up: delivery COD waits for a confirmation before packing (shop setting, default on).
        codConfirmation: codConfirmationForNewOrder({
          paymentMethod: input.paymentMethod,
          deliveryType: input.deliveryType,
          sourceChannel: input.sourceChannel ?? "storefront",
          shopWantsConfirmation: checkoutConfig.confirmCodOrders !== false,
        }),
        locationId,
      })
      .returning();

    if (!order) throw new Error("Failed to create order");

    // Messenger/IG CRM link: when the order came from a checkout link the shop sent in a
    // chat (thread stored on the link, server-side, never the buyer-editable utm), tie that
    // conversation to the buyer's customer record. Only fills an empty link, never moves one.
    const linkThreadId = linkAttribution?.socialThreadId ?? null;
    if (linkThreadId && customerRecordId) {
      await tx
        .update(socialThreads)
        .set({ customerId: customerRecordId })
        .where(
          and(
            eq(socialThreads.id, linkThreadId),
            eq(socialThreads.tenantId, tenant.id),
            isNull(socialThreads.customerId)
          )
        );
    }

    await tx.insert(orderItems).values(
      lines.map((line) => ({
        orderId: order.id,
        productId: line.productId,
        variantId: line.variantId,
        titleSnapshot: line.title,
        variantSnapshot: line.variantTitle,
        quantity: line.quantity,
        unitPrice: fromCentavos(line.unitPriceCentavos),
        lineTotal: fromCentavos(line.unitPriceCentavos * line.quantity),
        unitCost: line.unitCost,
        preorderShipDate: line.preorderShipDate,
      }))
    );

    const [history] = await tx
      .insert(orderStatusHistory)
      .values({
        orderId: order.id,
        status: initialStatus,
        event: "create",
        toState: describeStates(initialFacts),
        // Cash on a pickup order is paid at the counter, not to a rider.
        note: isCod
          ? input.deliveryType === "pickup" ? "Order placed (cash on pickup)" : "Order placed (cash on delivery)"
          : "Order placed, awaiting payment",
      })
      .returning({ id: orderStatusHistory.id });

    // Phase 17: gift card / store credit pays first (balance row-locked). If it covers the
    // whole order, the order is paid now; otherwise the rest is due by the chosen method.
    let giftCentavos = 0;
    let paidInFull = false;
    if (input.giftCardCode?.trim()) {
      try {
        const used = await redeemGiftCardInTx(tx, {
          tenantId: tenant.id,
          code: input.giftCardCode,
          maxAmount: totalCentavos / 100,
          orderId: order.id,
          actorName: input.customer.name || "Buyer",
        });
        giftCentavos = toCentavos(used.amount);
      } catch (error) {
        if (error instanceof GiftCardError) throw new OrderError(error.message, "GIFT_CARD_INVALID");
        throw error;
      }
      paidInFull = giftCentavos >= totalCentavos;
      const now = new Date();
      await tx.insert(paymentTransactions).values({
        orderId: order.id,
        tenantId: tenant.id,
        gateway: "manual",
        gatewayIntentId: `giftcard_${order.id}`,
        amount: fromCentavos(giftCentavos),
        status: "paid",
        methodType: "gift_card",
        paidAt: now,
      });
      const paidFacts = { ...initialFacts, paymentState: "paid" as const };
      await tx
        // tenant-scope: system — the order was inserted for this shop earlier in the same transaction
        .update(orders)
        .set({
          giftCardAmount: fromCentavos(giftCentavos),
          ...(paidInFull
            ? { paymentState: "paid" as const, paymentStatus: "paid" as const, paidAt: now, paymentMethod: "gift_card", status: legacyStatusOf(paidFacts) }
            : {}),
        })
        .where(eq(orders.id, order.id));
    }
    const amountDueCentavos = Math.max(0, totalCentavos - giftCentavos);

    // COD has its charge row from the start (amount due on delivery). Manual
    // and PayMongo rows are added by the checkout route once it knows which.
    if (isCod && !paidInFull) {
      await tx
        .insert(paymentTransactions)
        .values({
          orderId: order.id,
          tenantId: tenant.id,
          gateway: "cod",
          gatewayIntentId: `cod_${order.id}`,
          amount: fromCentavos(amountDueCentavos),
          status: "pending",
          methodType: "cod",
        })
        .onConflictDoNothing({ target: paymentTransactions.gatewayIntentId });
    }

    await insertOutboxEvent(tx, {
      name: "Order.Created.V2",
      tenantId: tenant.id,
      idempotencyKey: `Order.Created.V2:${order.id}`,
      data: {
        tenantId: tenant.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentMethod: input.paymentMethod,
        sourceChannel: input.sourceChannel ?? "storefront",
        salesChannel,
        checkoutLinkId: input.checkoutLinkId ?? null,
        total: order.total,
        historyId: history?.id ?? null,
        ...initialFacts,
        ...(paidInFull ? { paymentState: "paid" } : {}),
      },
    });

    // Decrement stock for tracked products — atomically and conditionally.
    //
    // The availability check earlier in this function (see the OUT_OF_STOCK throw
    // above) is an unlocked read: it gives the buyer a good error message on the
    // common path, but two concurrent checkouts can both pass it. The guarantee
    // lives here instead. The `stockQty >= quantity` predicate is re-evaluated by
    // Postgres as part of the UPDATE, which row-locks the variant — so a racing
    // checkout blocks until we commit, then re-checks against the committed value.
    // Zero rows returned means someone else took the stock first; throwing rolls
    // back this entire transaction (order, items, status history, customer upsert,
    // and the claimed order number).
    //
    // Do NOT reintroduce `greatest(stockQty - quantity, 0)` here. Flooring at zero
    // silently absorbs an oversell — both buyers succeed, stock clamps to 0, and
    // nothing surfaces the shortfall until someone goes to pack the order.
    for (const line of lines) {
      const row = byProduct.get(line.variantId ?? line.productId);
      if (row?.trackInventory && line.variantId && !line.preorderShipDate) {
        const decremented = await tx
          .update(productVariants)
          .set({ stockQty: sql`${productVariants.stockQty} - ${line.quantity}` })
          .where(
            and(
              eq(productVariants.id, line.variantId),
              gte(productVariants.stockQty, line.quantity)
            )
          )
          .returning({ stockQty: productVariants.stockQty });

        if (decremented.length === 0) {
          throw new OrderError(
            `Sorry — "${line.title}" just sold out while you were checking out.`,
            "OUT_OF_STOCK"
          );
        }

        await recordStockMovement(tx, {
          tenantId: tenant.id,
          variantId: line.variantId,
          orderId: order.id,
          reason: "sale",
          delta: -line.quantity,
          balanceAfter: decremented[0]!.stockQty,
          locationId,
        });
      }
    }

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      tenantId: tenant.id,
      subtotal: order.subtotal,
      discount: order.discount ?? "0.00",
      tax: order.tax ?? "0.00",
      deliveryFee: order.deliveryFee ?? "0.00",
      total: order.total,
      totalCentavos,
      couponCode: totals.couponCode,
      accessToken: order.accessToken,
      /** COD follow-up: the buyer is asked to confirm before the shop packs ("pending"), or null. */
      codConfirmation: order.codConfirmation ?? null,
      items: lines.map((line) => ({
        title: line.title,
        quantity: line.quantity,
        unitPrice: fromCentavos(line.unitPriceCentavos),
        lineTotal: fromCentavos(line.unitPriceCentavos * line.quantity),
      })),
      giftCardAmount: fromCentavos(giftCentavos),
      amountDue: fromCentavos(amountDueCentavos),
      amountDueCentavos,
      paidInFull,
      status: (paidInFull ? legacyStatusOf({ ...initialFacts, paymentState: "paid" }) : order.status) as OrderStatus,
    };
  });
}

export async function recordPaymentIntent(params: {
  orderId: string;
  tenantId: string;
  gatewayIntentId: string;
  amount: string;
  methodType: string;
  /** PayMongo hosted-checkout URL, so the buyer can resume paying from the order page. */
  checkoutUrl?: string;
  checkoutSessionId?: string;
}): Promise<void> {
  const db = getDb();
  await db.insert(paymentTransactions).values({
    orderId: params.orderId,
    tenantId: params.tenantId,
    gateway: "paymongo",
    gatewayIntentId: params.gatewayIntentId,
    amount: params.amount,
    status: "pending",
    methodType: params.methodType,
    checkoutUrl: params.checkoutUrl ?? null,
    rawWebhookJson:
      params.checkoutUrl || params.checkoutSessionId
        ? { checkoutUrl: params.checkoutUrl ?? null, checkoutSessionId: params.checkoutSessionId ?? null }
        : null,
  });
}

export interface MarkOrderPaidResult {
  ok: boolean;
  orderId?: string;
  orderNumber?: string;
  tenantId?: string;
  total?: string;
  /** True when this webhook call transitioned the order to paid (vs a replay). */
  transitioned?: boolean;
  /** Payment landed on a cancelled/refunded order — needs a refund. */
  paidAfterCancel?: boolean;
  /** Security G2 (GK-16): a second charge on an already-paid order — kept as a failed row, needs a refund. */
  duplicate?: boolean;
  /** Security G2 (GK-16): the gateway's amount/currency did not match our charge row — not confirmed. */
  amountMismatch?: boolean;
}

/**
 * Webhook handler: marks the payment + order paid by PayMongo intent id.
 * Idempotent and race-safe: the transaction and order rows are locked, so a
 * webhook retry arriving mid-flight waits and then sees the paid state.
 *
 * A payment that lands on an order already cancelled/refunded is recorded on
 * the transaction but does NOT revive the order or credit the seller — the
 * caller must flag it for a refund (paidAfterCancel).
 */
export async function markOrderPaidByIntent(
  gatewayIntentId: string,
  gatewayPaymentId?: string,
  rawWebhookJson?: unknown,
  /** requireAmount: refuse to confirm when the event has no readable amount (set by the gateway webhook). */
  paid?: { amountCentavos?: number; currency?: string; requireAmount?: boolean }
): Promise<MarkOrderPaidResult> {
  const db = getDb();
  let applied: Awaited<ReturnType<typeof applyOrderActionInTx>> | null = null;
  const result = await db.transaction(async (tx) => {
    const [txn] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.gatewayIntentId, gatewayIntentId))
      .limit(1)
      .for("update");
    if (!txn) return { ok: false } as MarkOrderPaidResult;

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, txn.orderId))
      .limit(1)
      .for("update");
    if (!order) return { ok: false } as MarkOrderPaidResult;

    const now = new Date();
    const wasPaid = txn.status === "paid";

    // Security G2 (GK-16): the gateway's figure must match what we charged, and
    // a second charge on an order that is already paid is never confirmed —
    // it is kept as a flagged row for the seller to refund.
    const expectedCentavos = Math.round(Number(txn.amount) * 100);
    // Fail closed (GumaChat review, 16 December 2026): a caller that must prove the amount (the
    // gateway webhook) is never confirmed on a "paid" event that carries no readable amount.
    const amountMissing = paid?.requireAmount === true && paid.amountCentavos === undefined;
    if (!wasPaid && paid && (amountMissing || (paid.amountCentavos !== undefined && paid.amountCentavos !== expectedCentavos))) {
      const reason = amountMissing
        ? `amount missing from the gateway event; expected ${expectedCentavos}`
        : `amount mismatch: gateway ${paid.amountCentavos} vs expected ${expectedCentavos}`;
      await tx
        .update(paymentTransactions)
        .set({ status: "failed", gatewayPaymentId: gatewayPaymentId ?? txn.gatewayPaymentId, failureReason: reason.slice(0, 255), ...(rawWebhookJson !== undefined ? { rawWebhookJson } : {}) })
        .where(eq(paymentTransactions.id, txn.id));
      await insertOutboxEvent(tx, {
        name: "Order.PaymentMismatch.V1",
        tenantId: order.tenantId,
        idempotencyKey: `Order.PaymentMismatch.V1:${txn.id}:${gatewayPaymentId ?? "none"}`,
        data: { tenantId: order.tenantId, orderId: order.id, orderNumber: order.orderNumber, expectedCentavos, gotCentavos: paid.amountCentavos ?? null, currency: paid.currency ?? null },
      });
      return { ok: true, orderId: order.id, orderNumber: order.orderNumber, tenantId: order.tenantId, total: order.total, transitioned: false, amountMismatch: true } as MarkOrderPaidResult;
    }
    if (!wasPaid && paid?.currency && paid.currency.toUpperCase() !== (txn.currency ?? "PHP").toUpperCase()) {
      await tx
        .update(paymentTransactions)
        .set({ status: "failed", failureReason: `currency mismatch: ${paid.currency}`.slice(0, 255), ...(rawWebhookJson !== undefined ? { rawWebhookJson } : {}) })
        .where(eq(paymentTransactions.id, txn.id));
      return { ok: true, orderId: order.id, orderNumber: order.orderNumber, tenantId: order.tenantId, total: order.total, transitioned: false, amountMismatch: true } as MarkOrderPaidResult;
    }
    const [otherPaid] = await tx
      .select({ id: paymentTransactions.id })
      .from(paymentTransactions)
      .where(and(eq(paymentTransactions.orderId, order.id), eq(paymentTransactions.status, "paid"), sql`${paymentTransactions.id} <> ${txn.id}`, sql`coalesce(${paymentTransactions.gatewayIntentId}, '') not like 'pos\\_%'`, sql`coalesce(${paymentTransactions.gatewayIntentId}, '') not like 'giftcard\\_%'`))
      .limit(1);
    if (!wasPaid && otherPaid) {
      await tx
        .update(paymentTransactions)
        .set({ status: "failed", gatewayPaymentId: gatewayPaymentId ?? txn.gatewayPaymentId, failureReason: "duplicate payment: the order was already paid — refund this charge", ...(rawWebhookJson !== undefined ? { rawWebhookJson } : {}) })
        .where(eq(paymentTransactions.id, txn.id));
      const [history] = await tx
        .insert(orderStatusHistory)
        .values({ orderId: order.id, status: order.status, event: "duplicate_payment", note: `A second payment arrived for an order that was already paid${gatewayPaymentId ? ` (${gatewayPaymentId})` : ""} — refund it from PayMongo` })
        .returning({ id: orderStatusHistory.id });
      await insertOutboxEvent(tx, {
        name: "Order.DuplicatePayment.V1",
        tenantId: order.tenantId,
        idempotencyKey: `Order.DuplicatePayment.V1:${order.id}:${history!.id}`,
        data: { tenantId: order.tenantId, orderId: order.id, orderNumber: order.orderNumber, gatewayPaymentId: gatewayPaymentId ?? null, amountCentavos: expectedCentavos },
      });
      return { ok: true, orderId: order.id, orderNumber: order.orderNumber, tenantId: order.tenantId, total: order.total, transitioned: false, duplicate: true } as MarkOrderPaidResult;
    }
    await tx
      .update(paymentTransactions)
      .set({
        status: "paid",
        gatewayPaymentId: gatewayPaymentId ?? txn.gatewayPaymentId,
        paidAt: txn.paidAt ?? now,
        ...(rawWebhookJson !== undefined ? { rawWebhookJson } : {}),
      })
      .where(eq(paymentTransactions.id, txn.id));

    const base = {
      ok: true,
      orderId: order.id,
      orderNumber: order.orderNumber,
      tenantId: order.tenantId,
      total: order.total,
    };
    const facts = factsOf(order);

    if (facts.orderState === "cancelled") {
      // Money arrived after the order closed. Record it (so "Refund" becomes
      // available) but never reopen the order or credit the seller.
      if (!wasPaid && facts.paymentState !== "paid" && facts.paymentState !== "refunded") {
        await tx
          // tenant-scope: system — payment webhook: the order was locked by its payment intent above
          .update(orders)
          .set({ paymentState: "paid", paymentStatus: "paid", paidAt: now })
          .where(eq(orders.id, order.id));
        const [history] = await tx
          .insert(orderStatusHistory)
          .values({
            orderId: order.id,
            status: order.status,
            event: "late_payment",
            fromState: describeStates(facts),
            toState: describeStates({ ...facts, paymentState: "paid" }),
            note: "Payment arrived after the order was closed — refund the buyer",
          })
          .returning({ id: orderStatusHistory.id });
        await insertOutboxEvent(tx, {
          name: "Order.PaidAfterClose.V1",
          tenantId: order.tenantId,
          idempotencyKey: `Order.PaidAfterClose.V1:${order.id}:${history!.id}`,
          data: { tenantId: order.tenantId, orderId: order.id, orderNumber: order.orderNumber, total: order.total },
        });
      }
      return { ...base, transitioned: false, paidAfterCancel: !wasPaid };
    }

    if (facts.paymentState === "paid") return { ...base, transitioned: false };

    applied = await applyOrderActionInTx(tx, {
      orderId: order.id,
      action: { type: "confirm_payment" },
      source: "gateway",
      payment: { rowHandled: true, gatewayPaymentId: gatewayPaymentId ?? null },
    });
    return { ...base, transitioned: applied.changed };
  });

  if (applied) await applyWalletEffects(applied);
  return result;
}

export async function markPaymentFailedByIntent(gatewayIntentId: string): Promise<void> {
  const db = getDb();
  const [txn] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.gatewayIntentId, gatewayIntentId))
    .limit(1);
  if (!txn) return;

  await db
    .update(paymentTransactions)
    .set({ status: "failed" })
    .where(eq(paymentTransactions.id, txn.id));
}

export interface TenantOrderListItem {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  deliveryType: string;
  total: string;
  /** Phase 17: part paid by gift card / store credit. */
  giftCardAmount: string;
  itemsSummary: string;
  preorderShipDate: string | null;
  itemCount: number;
  createdAt: Date;
  paymentReference: string | null;
  paymentProofUrl: string | null;
  /** Phase 35a: the automatic check of the latest payment screenshot (null = none queued). */
  paymentCheck: SellerPaymentCheck | null;
  /** Phase 36b: the payment found in the shop's statement for this order (null = none). */
  statementMatch: OrderStatementMatch | null;
  /** Phase 36c: for a delivered COD order, whether the courier remitted the cash (null = not tracked). */
  codRemittance: OrderCodRemittance | null;
  /** Parcel tracking: the live courier parcel on this order, if any. */
  shipment: SellerShipment | null;
  /** Gateway of the settled payment (paymongo / manual / cod), when there is one. */
  paymentGateway: string | null;
  orderState: OrderState;
  paymentState: PaymentState;
  fulfillmentState: FulfillmentState;
  /** The merchant tab this order sits in (To pay · To confirm · To pack · …). */
  bucket: OrderBucket;
  acceptedAt: Date | null;
  /** COD follow-up: pending / confirmed / unreachable, or null when not needed. */
  codConfirmation: CodConfirmationState | null;
  codConfirmedBy: "buyer" | "seller" | null;
  codAttempts: number;
  codLastAttemptAt: Date | null;
  /** Latest courier booking, if any. */
  deliveryProvider: string | null;
  /** storefront | checkout_link | … */
  sourceChannel: string;
  /** Phase 13: facebook / tiktok / shopee / messenger / pos / direct … */
  salesChannel: string | null;
  /** Shopee/Lazada order number for imported orders. */
  externalOrderId: string | null;
  /** Sent from a Messenger/Instagram chat (opens it in Chats). */
  socialThreadId: string | null;
  /** Checkout link the order came from: its seller-side name and where it was shared. */
  checkoutLink: { title: string; shareChannel: string | null } | null;
  /** Phase 11: seller-only note/tags, money given back, edits/voids. */
  staffNote: string | null;
  tags: string[];
  refundedAmount: string;
  edited: boolean;
  voided: boolean;
  invoiceNumber: string | null;
}

export async function listOrdersForTenant(tenantId: string): Promise<TenantOrderListItem[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.tenantId, tenantId))
    .orderBy(desc(orders.createdAt))
    .limit(200);

  if (rows.length === 0) return [];

  const items = await db
    .select({
      orderId: orderItems.orderId,
      title: orderItems.titleSnapshot,
      quantity: orderItems.quantity,
      preorderShipDate: orderItems.preorderShipDate,
    })
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        rows.map((row) => row.id)
      )
    );

  const itemsByOrder = new Map<string, Array<{ title: string; quantity: number; preorderShipDate?: string | null }>>();
  for (const item of items) {
    const list = itemsByOrder.get(item.orderId) ?? [];
    list.push({ title: item.title, quantity: item.quantity, preorderShipDate: item.preorderShipDate });
    itemsByOrder.set(item.orderId, list);
  }

  const paymentRows = await db
    .select({
      orderId: paymentTransactions.orderId,
      status: paymentTransactions.status,
      gateway: paymentTransactions.gateway,
      rawWebhookJson: paymentTransactions.rawWebhookJson,
      reference: paymentTransactions.reference,
      proofUrl: paymentTransactions.proofUrl,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.tenantId, tenantId),
        inArray(
          paymentTransactions.orderId,
          rows.map((row) => row.id)
        )
      )
    );

  const paymentMetaByOrder = new Map<
    string,
    { reference: string | null; proofUrl: string | null }
  >();
  const settledGatewayByOrder = new Map<string, string>();
  for (const txn of paymentRows) {
    if (txn.status === "paid" || txn.status === "refunded") {
      settledGatewayByOrder.set(txn.orderId, txn.gateway);
    }
    if (txn.gateway !== "manual") continue;
    const raw = (txn.rawWebhookJson ?? {}) as {
      buyerReference?: string;
      proofUrl?: string | null;
    };
    paymentMetaByOrder.set(txn.orderId, {
      reference: txn.reference ?? raw.buyerReference ?? null,
      proofUrl: txn.proofUrl ?? raw.proofUrl ?? null,
    });
  }

  const paymentChecks = await latestPaymentChecksForOrders(
    tenantId,
    rows.map((row) => row.id)
  );
  const parcels = await shipmentsForOrders(
    tenantId,
    rows.map((row) => row.id)
  );
  const statementMatches = await statementMatchesForOrders(
    tenantId,
    rows.map((row) => row.id)
  );
  const codRemittances = await codRemittanceForOrders(
    tenantId,
    rows.filter((row) => row.paymentMethod === "cod").map((row) => row.id)
  );

  const deliveryRows = await db
    .select({ orderId: deliveries.orderId, provider: deliveries.provider, bookedAt: deliveries.bookedAt })
    .from(deliveries)
    .where(
      inArray(
        deliveries.orderId,
        rows.map((row) => row.id)
      )
    )
    .orderBy(asc(deliveries.bookedAt));
  const providerByOrder = new Map<string, string>();
  for (const d of deliveryRows) providerByOrder.set(d.orderId, d.provider);

  const linkIds = [...new Set(rows.map((row) => row.checkoutLinkId).filter((id): id is string => Boolean(id)))];
  const linkRows = linkIds.length
    ? await db
        .select({ id: checkoutLinks.id, title: checkoutLinks.title, shareChannel: checkoutLinks.shareChannel })
        .from(checkoutLinks)
        .where(and(eq(checkoutLinks.tenantId, tenantId), inArray(checkoutLinks.id, linkIds)))
    : [];
  const linkById = new Map(linkRows.map((l) => [l.id, { title: l.title, shareChannel: l.shareChannel }]));

  return rows.map((row) => {
    const orderItemsList = itemsByOrder.get(row.id) ?? [];
    const payMeta = paymentMetaByOrder.get(row.id);
    const facts = factsOf(row);
    return {
      id: row.id,
      orderNumber: row.orderNumber,
      customerName: row.guestName ?? "Customer",
      customerPhone: row.guestPhone ?? "",
      status: row.status as OrderStatus,
      paymentStatus: row.paymentStatus ?? "pending",
      paymentMethod: row.paymentMethod ?? "",
      deliveryType: row.deliveryType ?? "delivery",
      total: row.total,
      giftCardAmount: row.giftCardAmount ?? "0.00",
      itemCount: orderItemsList.reduce((sum, item) => sum + item.quantity, 0),
      itemsSummary: orderItemsList
        .map((item) => `${item.quantity}× ${item.title}`)
        .join(", "),
      // Phase 22: earliest expected ship date among pre-order lines (null = no pre-order items).
      preorderShipDate:
        orderItemsList
          .map((item) => item.preorderShipDate)
          .filter((d): d is string => Boolean(d))
          .sort()[0] ?? null,
      createdAt: row.createdAt,
      paymentReference: payMeta?.reference ?? null,
      paymentProofUrl: payMeta?.proofUrl ?? null,
      paymentCheck: paymentChecks.get(row.id) ?? null,
      statementMatch: statementMatches.get(row.id) ?? null,
      codRemittance: codRemittances.get(row.id) ?? null,
      shipment: parcels.get(row.id) ?? null,
      paymentGateway: settledGatewayByOrder.get(row.id) ?? null,
      orderState: facts.orderState,
      paymentState: facts.paymentState,
      fulfillmentState: facts.fulfillmentState,
      bucket: orderBucketOf(facts),
      acceptedAt: row.acceptedAt,
      codConfirmation: row.codConfirmation ?? null,
      codConfirmedBy: row.codConfirmedBy ?? null,
      codAttempts: row.codAttempts,
      codLastAttemptAt: row.codLastAttemptAt,
      deliveryProvider: providerByOrder.get(row.id) ?? null,
      sourceChannel: row.sourceChannel ?? "storefront",
      salesChannel: row.salesChannel ?? null,
      externalOrderId: row.externalOrderId ?? null,
      socialThreadId: row.socialThreadId ?? null,
      checkoutLink: row.checkoutLinkId ? linkById.get(row.checkoutLinkId) ?? null : null,
      staffNote: row.staffNote,
      tags: row.tagsJson ?? [],
      refundedAmount: row.refundedAmount ?? "0",
      edited: Boolean(row.editedAt),
      voided: Boolean(row.voidedAt),
      invoiceNumber: row.invoiceNumber,
    };
  });
}

export interface PackingSlip {
  id: string;
  orderNumber: string;
  createdAt: Date;
  customerName: string;
  customerPhone: string;
  deliveryType: string;
  address: string | null;
  notes: string | null;
  staffNote: string | null;
  paymentMethod: string;
  /** Cash the rider/shop must collect (COD not yet paid). */
  collect: number;
  total: number;
  items: Array<{ title: string; quantity: number; sku: string | null }>;
}

function addressText(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const a = json as Record<string, unknown>;
  if (typeof a.full === "string" && a.full.trim()) return a.full;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const parts = [str(a.line1), str(a.line2)].filter((p): p is string => Boolean(p));
  const head = parts.join(", ").toLowerCase();
  // line1 often already carries the barangay/city — don't repeat them.
  for (const extra of [str(a.barangay), str(a.city), str(a.province), str(a.postalCode)]) {
    if (extra && !head.includes(extra.toLowerCase())) parts.push(extra);
  }
  return parts.length ? parts.join(", ") : str(a.text);
}

/** Packing slips for up to 50 of the shop's orders, in the order given. */
export async function getPackingSlips(tenantId: string, orderIds: string[]): Promise<PackingSlip[]> {
  const ids = [...new Set(orderIds)].slice(0, 50);
  if (ids.length === 0) return [];
  const db = getDb();
  const rows = await db.select().from(orders).where(and(eq(orders.tenantId, tenantId), inArray(orders.id, ids)));
  const lines = await db
    .select({ orderId: orderItems.orderId, title: orderItems.titleSnapshot, quantity: orderItems.quantity, returned: orderItems.returnedQty, sku: productVariants.sku })
    .from(orderItems)
    .leftJoin(productVariants, eq(productVariants.id, orderItems.variantId))
    .where(inArray(orderItems.orderId, ids))
    .orderBy(asc(orderItems.id));
  const byOrder = new Map<string, PackingSlip["items"]>();
  for (const l of lines) {
    const list = byOrder.get(l.orderId) ?? [];
    list.push({ title: l.title, quantity: l.quantity - (l.returned ?? 0), sku: l.sku });
    byOrder.set(l.orderId, list);
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => {
      const facts = factsOf(r);
      return {
        id: r.id,
        orderNumber: r.orderNumber,
        createdAt: r.createdAt,
        customerName: r.guestName ?? "Customer",
        customerPhone: r.guestPhone ?? "",
        deliveryType: r.deliveryType ?? "delivery",
        address: addressText(r.deliveryAddressJson),
        notes: r.notes,
        staffNote: r.staffNote,
        paymentMethod: r.paymentMethod ?? "",
        collect: facts.paymentState === "cod_due" || (r.paymentMethod === "cod" && facts.paymentState !== "paid") ? Number(r.total) : 0,
        total: Number(r.total),
        items: (byOrder.get(r.id) ?? []).filter((i) => i.quantity > 0),
      };
    });
}

export interface OrderRefundInfo {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  total: string;
  totalCentavos: number;
  gateway: string | null;
  gatewayPaymentId: string | null;
}

export async function getOrderPaymentForRefund(
  tenantId: string,
  orderId: string
): Promise<OrderRefundInfo | null> {
  const db = getDb();
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .limit(1);
  if (!order) return null;

  const [payment] = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(eq(paymentTransactions.orderId, order.id), eq(paymentTransactions.status, "paid"))
    )
    .orderBy(desc(paymentTransactions.paidAt))
    .limit(1);

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: order.status as OrderStatus,
    paymentStatus: order.paymentStatus ?? "pending",
    paymentMethod: order.paymentMethod ?? "",
    total: order.total,
    totalCentavos: toCentavos(order.total),
    gateway: payment?.gateway ?? null,
    gatewayPaymentId: payment?.gatewayPaymentId ?? null,
  };
}

export interface OrderTrackingDelivery {
  provider: string;
  status: string | null;
  driverName: string | null;
  driverPhone: string | null;
  driverPlateNumber: string | null;
  driverLat: string | null;
  driverLng: string | null;
  driverLocationAt: Date | null;
  trackingUrl: string | null;
  /** Phase 24: parcel courier + waybill number. */
  courierName?: string | null;
  trackingNumber?: string | null;
}

export interface OrderTrackingData {
  /** "checkout_link" for orders from a shared checkout link, else storefront/null. */
  sourceChannel: string | null;
  /** Code of the checkout link the order came through (buyer's "Bumalik sa order form"). */
  checkoutLinkCode: string | null;
  orderId: string;
  orderNumber: string;
  tenantSlug: string;
  tenantName: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  deliveryType: string;
  customerName: string;
  subtotal: string;
  deliveryFee: string;
  total: string;
  /** Phase 17: paid with a gift card / store credit, and what's still to pay. */
  giftCardAmount: string;
  amountDue: string;
  createdAt: Date;
  items: Array<{ title: string; quantity: number; unitPrice: string; lineTotal: string; preorderShipDate?: string | null }>;
  history: Array<{ status: OrderStatus; note: string | null; createdAt: Date }>;
  delivery: OrderTrackingDelivery | null;
  /** "paymongo" when the buyer pays on PayMongo's page, "manual" for direct transfer. */
  paymentGateway: string | null;
  /** PayMongo page to finish paying, while the payment is still pending. */
  resumePaymentUrl: string | null;
  orderState: OrderState;
  paymentState: PaymentState;
  fulfillmentState: FulfillmentState;
  /** COD follow-up: true while the buyer can still confirm their COD order on this page. */
  codConfirmable: boolean;
  codConfirmedBy: "buyer" | "seller" | null;
  /** Delivery address, only while the buyer is asked to confirm a COD order (so they can check it). */
  codConfirmAddress: string | null;
}

/** Only ever hand the buyer a PayMongo-hosted URL. */
function safeCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith("paymongo.com") ? value : null;
  } catch {
    return null;
  }
}

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Buyer-facing order lookup. Order numbers are sequential per shop, so the
 * secret `accessToken` from the buyer's link is required — a missing or wrong
 * token returns null (indistinguishable from "not found").
 */
export async function getOrderForTracking(
  tenantSlug: string,
  orderNumber: string,
  accessToken: string | null | undefined
): Promise<OrderTrackingData | null> {
  if (!accessToken || accessToken.length < 32) return null;
  const db = getDb();
  const [row] = await db
    .select({ order: orders, tenant: tenants })
    .from(orders)
    .innerJoin(tenants, eq(orders.tenantId, tenants.id))
    .where(and(eq(orders.orderNumber, orderNumber), eq(tenants.slug, tenantSlug)))
    .limit(1);
  if (!row) return null;
  if (!tokensMatch(row.order.accessToken, accessToken)) return null;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, row.order.id));

  const history = await db
    .select()
    .from(orderStatusHistory)
    .where(eq(orderStatusHistory.orderId, row.order.id))
    .orderBy(orderStatusHistory.createdAt);

  const [delivery] = await db
    .select()
    .from(deliveries)
    .where(eq(deliveries.orderId, row.order.id))
    .orderBy(desc(deliveries.bookedAt))
    .limit(1);

  const [payment] = await db
    .select({
      gateway: paymentTransactions.gateway,
      status: paymentTransactions.status,
      raw: paymentTransactions.rawWebhookJson,
      checkoutUrl: paymentTransactions.checkoutUrl,
    })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.orderId, row.order.id))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);

  const [link] = row.order.checkoutLinkId
    ? await db
        .select({ code: checkoutLinks.code })
        .from(checkoutLinks)
        .where(eq(checkoutLinks.id, row.order.checkoutLinkId))
        .limit(1)
    : [];

  return {
    orderId: row.order.id,
    checkoutLinkCode: link?.code ?? null,
    paymentGateway: payment?.gateway ?? null,
    ...(() => {
      const f = factsOf(row.order);
      return {
        orderState: f.orderState,
        paymentState: f.paymentState,
        fulfillmentState: f.fulfillmentState,
        codConfirmable: needsCodConfirmation(f),
        codConfirmAddress: needsCodConfirmation(f) ? addressText(row.order.deliveryAddressJson) : null,
        codConfirmedBy: row.order.codConfirmation === "confirmed" ? row.order.codConfirmedBy ?? null : null,
      };
    })(),
    resumePaymentUrl:
      payment?.gateway === "paymongo" &&
      payment.status === "pending" &&
      factsOf(row.order).orderState === "open" &&
      factsOf(row.order).paymentState === "unpaid"
        ? safeCheckoutUrl(payment.checkoutUrl ?? (payment.raw as { checkoutUrl?: unknown } | null)?.checkoutUrl)
        : null,
    sourceChannel: row.order.sourceChannel ?? null,
    orderNumber: row.order.orderNumber,
    tenantSlug: row.tenant.slug,
    tenantName: row.tenant.name,
    status: row.order.status as OrderStatus,
    paymentStatus: row.order.paymentStatus ?? "pending",
    paymentMethod: row.order.paymentMethod ?? "",
    deliveryType: row.order.deliveryType ?? "delivery",
    customerName: row.order.guestName ?? "Customer",
    subtotal: row.order.subtotal,
    deliveryFee: row.order.deliveryFee ?? "0.00",
    total: row.order.total,
    giftCardAmount: row.order.giftCardAmount ?? "0.00",
    amountDue: Math.max(0, Number(row.order.total) - Number(row.order.giftCardAmount ?? 0)).toFixed(2),
    createdAt: row.order.createdAt,
    items: items.map((item) => ({
      title: item.titleSnapshot,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
      preorderShipDate: item.preorderShipDate ?? null,
    })),
    history: history.map((entry) => ({
      status: entry.status as OrderStatus,
      note: entry.note,
      createdAt: entry.createdAt,
    })),
    delivery: delivery
      ? {
          provider: delivery.provider,
          status: delivery.status,
          driverName: delivery.driverName,
          driverPhone: delivery.driverPhone,
          driverPlateNumber: delivery.driverPlateNumber,
          driverLat: delivery.driverLat,
          driverLng: delivery.driverLng,
          driverLocationAt: delivery.driverLocationAt,
          trackingUrl: delivery.trackingUrl,
          courierName: delivery.courierName,
          trackingNumber: delivery.trackingNumber,
        }
      : null,
  };
}
