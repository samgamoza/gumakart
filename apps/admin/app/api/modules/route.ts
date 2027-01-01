import { NextResponse } from "next/server";
import { getRestockSuggestions, getSellerToday, getTenantSettings, listSocialAccounts } from "@gumakart/db";
import { getIntegrationChecks, metaConfigured, type IntegrationId } from "@gumakart/services";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";
import { getT } from "@/lib/i18n/server";

/**
 * GUMA modules: the six tools guma.one says plug into GumaKart, and what is true about each
 * for this shop today.
 *
 *   on     it is working for this shop now
 *   ready  it works once the shop finishes one setup step (the action says which)
 *   soon   it is built but not switched on for this deployment yet
 *   apart  it works today on its own site and is not connected to this GumaKart yet
 *
 * Nothing here is a switch. A module is "on" because the thing underneath it is set up, so the
 * page can never show a toggle that does nothing. `stage` follows guma.one's public register
 * (gumaone: src/lib/company.js): "mvp" modules are early versions and say so.
 */
type State = "on" | "ready" | "soon" | "apart";

interface ModuleCard {
  id: "gumachat" | "gumapay" | "bayango" | "printair" | "gumaads" | "gumapulse";
  name: string;
  /** The job it does, in the seller's words. */
  job: string;
  stage: "live" | "mvp";
  state: State;
  /** What is true for this shop right now. */
  detail: string;
  action: { label: string; href: string; external?: boolean };
}

export async function GET() {
  try {
    const session = await requireTenantSession();
    // Sentences come back in the seller's saved language (English or Taglish).
    const t = await getT();
    const checks = new Map(getIntegrationChecks().map((c) => [c.id, c]));
    const ready = (id: IntegrationId) => Boolean(checks.get(id)?.configured);

    const [today, settings, socials, restock] = await Promise.all([
      getSellerToday(session.tenantId, { emailVerified: true }),
      getTenantSettings(session.tenantId),
      listSocialAccounts(session.tenantId).catch(() => []),
      getRestockSuggestions(session.tenantId).catch(() => []),
    ]);
    const done = (step: string) => Boolean(today?.setup.find((s) => s.id === step)?.done);
    const saved = (settings?.settings ?? {}) as { payments?: { receiving?: Record<string, string | undefined> } };
    const receiving = saved.payments?.receiving ?? {};
    const hasWallet = Boolean(receiving.gcashNumber?.trim() || receiving.mayaNumber?.trim());
    const pages = socials.filter((a) => a.status === "connected" || a.status === "mock").length;
    const printairUrl = (process.env.PRINTAIR_BASE_URL?.trim() || "https://printair.guma.one").replace(/\/$/, "");
    const printairLinked = Boolean(process.env.GUMA_ECOSYSTEM_JWT_SECRET?.trim());

    const modules: ModuleCard[] = [
      {
        id: "gumachat",
        name: "GumaChat",
        job: t("Answer buyers on Messenger and Instagram, and send checkout links from the chat."),
        stage: "mvp",
        ...(pages > 0
          ? {
              state: "on" as State,
              detail: pages === 1 ? t("1 page is connected. Buyer messages land in Chats.") : t("{n} pages are connected. Buyer messages land in Chats.", { n: pages }),
              action: { label: t("Open Chats"), href: "/inbox" },
            }
          : metaConfigured()
            ? {
                state: "ready" as State,
                detail: t("Connect your Facebook Page once, and Messenger and Instagram messages land in Chats."),
                action: { label: t("Connect a Page"), href: "/channels" },
              }
            : {
                state: "soon" as State,
                detail: t("Guma One is finishing Meta's app review. Once it is approved, you connect your Facebook Page once."),
                action: { label: t("See Chats"), href: "/inbox" },
              }),
      },
      {
        id: "gumapay",
        name: "GumaPay",
        job: t("Take GCash, Maya and cash on delivery, with each payment tied to its order."),
        stage: "mvp",
        ...(done("payments")
          ? {
              state: "on" as State,
              detail:
                (hasWallet
                  ? t("Buyers pay to your number and send proof. You confirm each payment in Orders.")
                  : t("Cash on delivery is on. Add your GCash or Maya number to take e-wallet payments too.")) +
                " " +
                (ready("paymongo") ? t("Automatic matching through PayMongo is ready to set up.") : t("Automatic matching is coming.")),
              action: { label: t("Payment settings"), href: "/settings/payments" },
            }
          : {
              state: "ready" as State,
              detail: t("Add your GCash or Maya number, or turn on cash on delivery, and buyers can pay you."),
              action: { label: t("Set up payments"), href: "/settings/payments" },
            }),
      },
      {
        id: "bayango",
        name: "BayanGo",
        job: t("Book a local rider from the order and follow the delivery."),
        stage: "live",
        ...(ready("bayango")
          ? {
              state: "on" as State,
              detail: t("BayanGo riders are offered when you book delivery from an order."),
              action: { label: t("Orders to ship"), href: "/orders?tab=to_ship" },
            }
          : {
              state: "soon" as State,
              detail: t("BayanGo riders aren't switched on here yet. Until then, assign your own rider from the order."),
              action: { label: t("Delivery settings"), href: "/settings/delivery-shipping" },
            }),
      },
      {
        id: "printair",
        name: "PrintAir",
        job: t("Order branded packaging, labels and print for your shop."),
        stage: "live",
        ...(printairLinked
          ? {
              state: "on" as State,
              detail: t("When GumaKart shows a packaging mockup for your shop on Home, you can order it on PrintAir without uploading anything again."),
              action: { label: t("Open PrintAir"), href: printairUrl, external: true },
            }
          : {
              state: "apart" as State,
              detail: t("PrintAir is open for orders on its own site. Ordering straight from GumaKart isn't connected yet."),
              action: { label: t("Open PrintAir"), href: printairUrl, external: true },
            }),
      },
      {
        id: "gumaads",
        name: "GumaFlex",
        job: t("Turn product photos into ad photos, video ads and captions, approved by you."),
        stage: "live",
        ...(ready("ai")
          ? {
              state: "on" as State,
              detail: t("Make photos, videos and captions in Marketing. Your plan sets how many each month, and nothing is posted until you approve it."),
              action: { label: t("Open Marketing"), href: "/marketing-studio" },
            }
          : {
              state: "soon" as State,
              detail: t("The AI studio isn't switched on here yet."),
              action: { label: t("See Marketing"), href: "/marketing-studio" },
            }),
      },
      {
        id: "gumapulse",
        name: "GumaPulse",
        job: t("See what will run out before it does, so you can restock on time."),
        stage: "mvp",
        ...(!done("product")
          ? {
              state: "ready" as State,
              detail: t("Add products with stock counts, and GumaPulse starts watching what will run out."),
              action: { label: t("Add a product"), href: "/products?new=1" },
            }
          : restock.length > 0
            ? {
                state: "on" as State,
                detail:
                  restock.length === 1
                    ? t("1 item is on pace to run out within two weeks.")
                    : t("{n} items are on pace to run out within two weeks.", { n: restock.length }),
                action: { label: t("See what's low"), href: "/inventory?filter=low" },
              }
            : {
                state: "on" as State,
                detail: t("Watching your stock. Nothing is on pace to run out in the next two weeks."),
                action: { label: t("See stock"), href: "/inventory" },
              }),
      },
    ];

    return NextResponse.json({ ok: true, modules });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[modules]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
