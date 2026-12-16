"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Mail, MapPin } from "lucide-react";
import { GumaKartLogo } from "@/components/landing/gumakart-logo";
import { Button } from "@/components/ui/button";
import { company, footerLinks } from "@/lib/site-content";
import { adminUrl } from "@/lib/utils";

/*
 * One compact footer: the brand and one call to action on the left, three short link
 * columns on the right, legal on one line underneath. Links keep a 44 px tap height on
 * touch screens and sit closer together where there's a mouse.
 */
const linkClass =
  "inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm [@media(pointer:fine)]:min-h-0 [@media(pointer:fine)]:py-1";

function FooterColumn({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <nav aria-label={title}>
      <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground">{title}</h3>
      <ul className="mt-3 space-y-0.5 [@media(pointer:fine)]:mt-4 [@media(pointer:fine)]:space-y-1.5">
        {links.map((link) => (
          <li key={`${link.label}-${link.href}`}>
            <Link href={link.href} className={linkClass}>
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function LandingFooter() {
  const pathname = usePathname() ?? "/";
  const onFrontend1Preview = pathname === "/frontend1" || pathname.startsWith("/frontend1/");
  const home = onFrontend1Preview ? "/frontend1" : "/";
  const featuresHref = onFrontend1Preview ? "/frontend1#features" : "/#features";
  const howHref = onFrontend1Preview ? "/frontend1#how-it-works" : "/#how-it-works";

  // Each place appears once: "Demo shop" and "Model store" were the same page, "Seller
  // dashboard" and "Seller login" the same door, and "Start free" is the button beside them.
  const product = [
    { label: "Features", href: featuresHref },
    { label: "How it works", href: howHref },
    { label: "Pricing", href: "/pricing" },
    { label: "Demo shop", href: "/model" },
  ];
  const sellers = footerLinks.sellers.filter((l) => !["Seller dashboard", "Start free"].includes(l.label));
  const companyLinks = footerLinks.company;

  return (
    <footer className="border-t border-border/60 bg-muted/30">
      <div className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 lg:pt-16">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Brand */}
          <div className="lg:col-span-4">
            <Link href={home} className="inline-flex min-h-11 items-center rounded-sm" aria-label="GumaKart home">
              <GumaKartLogo className="h-10 sm:h-11" />
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              The shop and order home for Philippine social sellers: checkout links, one order
              list and rider booking. Made by {company.name}.
            </p>
            <ul className="mt-4 space-y-0.5 text-sm text-muted-foreground">
              <li>
                <a href={`mailto:${company.email}`} className={`${linkClass} gap-2`}>
                  <Mail className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                  {company.email}
                </a>
              </li>
              <li className="flex min-h-11 items-center gap-2 [@media(pointer:fine)]:min-h-0 [@media(pointer:fine)]:py-1">
                <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                {company.address}
              </li>
            </ul>
            <Link href={`${adminUrl}/signup`} className="mt-6 inline-block">
              <Button className="h-11 gap-1.5 px-5">
                Start free
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>

          {/* Links */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:col-span-7 lg:col-start-6">
            <FooterColumn title="Product" links={product} />
            <FooterColumn title="For sellers" links={sellers} />
            <FooterColumn title="Company" links={companyLinks} />
          </div>
        </div>

        {/* Legal */}
        <div className="mt-12 flex flex-col gap-4 border-t border-border/60 py-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              © {new Date().getFullYear()} {company.name}. All rights reserved.
            </p>
            <p className="inline-flex items-start gap-2 text-[11px] leading-snug text-amber-900/90">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
              {company.registry}
            </p>
          </div>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-5 text-xs text-muted-foreground">
            {footerLinks.legal.map((link) => (
              <Link key={link.href} href={link.href} className={linkClass.replace("text-sm ", "text-xs ")}>
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
        <p className="pb-8 text-[11px] leading-relaxed text-muted-foreground/85">
          Built for RA 10173 (Data Privacy Act) and RA 11967 (Internet Transactions Act). Soft-launch
          payments are typically direct GCash, Maya or cash on delivery; PayMongo is used only when
          enabled with live credentials.
        </p>
      </div>
    </footer>
  );
}
