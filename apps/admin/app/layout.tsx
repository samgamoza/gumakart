import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { LanguageProvider } from "@/lib/i18n/client";
import { getLanguage } from "@/lib/i18n/server";

// GumaKart look (matches kart.guma.one): Plus Jakarta Sans for text, Bricolage Grotesque for
// headings and numbers.
const bodyFont = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const displayFont = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GumaKart — Seller Console",
  description: "Manage orders, products, and AI-powered social content.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#059669",
};

/** Applies the saved theme before first paint (light by default; dark if the seller chose it). */
const THEME_SCRIPT = `try{if(localStorage.getItem("guma-admin-theme")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The seller's saved language (English or Taglish), read on the server so the first paint matches.
  const language = await getLanguage();
  return (
    <html lang={language === "tl" ? "fil" : "en"} className={`${bodyFont.variable} ${displayFont.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans">
        <LanguageProvider initial={language}>{children}</LanguageProvider>
      </body>
    </html>
  );
}
