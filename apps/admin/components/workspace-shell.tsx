"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bot, CheckSquare, Lock, MessageSquare, Sparkles } from "lucide-react";
import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { Button, Card } from "@gumakart/ui";
import {
  normalizeAdminPlan,
  planAtLeast,
  upgradeHref,
  type SubscriptionPlan,
} from "@/lib/plan-access";

export function WorkspaceShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [plan, setPlan] = useState<SubscriptionPlan>("free");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/shop")
      .then((res) => res.json())
      .then((data) => {
        if (data.ok) {
          setPlan(normalizeAdminPlan(data.shop?.tenant?.subscriptionPlan));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const allowed = planAtLeast(plan, "growth");
  const approvalsAlwaysOpen = pathname.startsWith("/workspace/approvals");
  const seoAlwaysOpen = pathname.startsWith("/workspace/seo");
  const checkoutAlwaysOpen = pathname.startsWith("/workspace/checkout");
  const shippingAlwaysOpen = pathname.startsWith("/workspace/shipping");
  // SEO, checkout, shipping, marketing and auto-posting now sit under Online store, Settings and
  // Marketing. They still render through this shell for the plan check; only Overview and
  // Approvals introduce the Workspace itself.
  const inWorkspace = pathname === "/workspace" || approvalsAlwaysOpen;
  const showChildren =
    allowed ||
    approvalsAlwaysOpen ||
    seoAlwaysOpen ||
    checkoutAlwaysOpen ||
    shippingAlwaysOpen ||
    pathname === "/workspace";

  return (
    <PatternAdminShell title={title}>
      <div className="mx-auto max-w-5xl space-y-6">
        {inWorkspace ? (
          <p className="max-w-2xl text-sm text-muted-foreground">
            Your AI business helper. It suggests and prepares changes for your shop, and{" "}
            <strong>nothing goes live until you approve it</strong>.
          </p>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !showChildren ? (
          <Card className="border-amber-200 bg-gradient-to-br from-amber-50 to-white p-6">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 text-amber-700" />
              <div>
                <h2 className="font-semibold text-amber-950">This needs the Pro plan</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Setting up your online store is free. Marketing, posting agents and AI plans are
                  part of the Pro and Advance plans. Approvals stay open on the Free plan.
                </p>
                <Link href={upgradeHref("growth", "workspace")}>
                  <Button className="mt-4">Upgrade to Pro</Button>
                </Link>
                <p className="mt-3 text-xs text-muted-foreground">
                  Still finishing setup?{" "}
                  <Link href="/launch" className="font-medium text-emerald-700 underline">
                    Continue your online store setup
                  </Link>
                  {" · "}
                  <Link href="/workspace/approvals" className="font-medium text-emerald-700 underline">
                    View Approvals
                  </Link>
                </p>
              </div>
            </div>
          </Card>
        ) : (
          children
        )}
      </div>
    </PatternAdminShell>
  );
}

export function WorkspaceOverview() {
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-emerald-700" />
          <h2 className="font-semibold text-foreground">How Workspace works</h2>
        </div>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>Tell it what you need in plain words (coming soon).</li>
          <li>It shows you its plan before it does anything.</li>
          <li>You approve each change: draft, preview, then publish.</li>
          <li>Changed your mind? Restore an earlier version.</li>
        </ol>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link href="/workspace/approvals" className="block">
          <Card className="h-full p-5 transition hover:border-emerald-300">
            <CheckSquare className="h-5 w-5 text-emerald-700" />
            <h3 className="mt-2 font-semibold text-foreground">Approvals</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Review changes, publish them or undo them. Every action is logged.
            </p>
          </Card>
        </Link>
        <Link href="/workspace/marketing" className="block">
          <Card className="h-full p-5 transition hover:border-emerald-300">
            <Sparkles className="h-5 w-5 text-emerald-700" />
            <h3 className="mt-2 font-semibold text-foreground">Marketing</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Make campaigns, TikTok content and captions. Your plan sets how many each month.
            </p>
          </Card>
        </Link>
        <Link href="/workspace/automations" className="block">
          <Card className="h-full p-5 transition hover:border-emerald-300">
            <Bot className="h-5 w-5 text-emerald-700" />
            <h3 className="mt-2 font-semibold text-foreground">Automations</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Schedule posts ahead of time. Drafts still need your approval before they go out.
            </p>
          </Card>
        </Link>
      </div>
    </div>
  );
}
