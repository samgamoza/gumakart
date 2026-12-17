/* eslint-disable @next/next/no-img-element */

/**
 * GumaKart brand assets. Each app serves its own copy from public/brand/:
 *   gumakart-logo.png        cart mark + GumaKart wordmark, for light backgrounds (1000×246)
 *   gumakart-logo-white.png  the same with a white wordmark, for dark backgrounds
 *   gumakart-mark.png        the cart mark alone (256×256), works on light and dark
 * The Guma One logo is no longer used anywhere in GumaKart. The component names are kept
 * (GumaLogo, GumaMark) so every screen that imports them shows the GumaKart logo unchanged.
 */

interface BrandImageProps {
  className?: string;
  title?: string;
  /** "light" = page is light (dark artwork); "dark" = page is dark (light artwork). */
  on?: "light" | "dark";
}

const LOGO = { light: "/brand/gumakart-logo.png", dark: "/brand/gumakart-logo-white.png" } as const;

/** The square GumaKart cart mark. */
export function GumaMark({ className, title = "GumaKart" }: BrandImageProps) {
  return (
    <img
      src="/brand/gumakart-mark.png"
      alt={title}
      width={256}
      height={256}
      draggable={false}
      className={["inline-block aspect-square w-auto shrink-0 align-middle", className].filter(Boolean).join(" ")}
    />
  );
}

/** Horizontal logo: cart mark + GumaKart wordmark. */
export function GumaLogo({ className, title = "GumaKart", on = "light" }: BrandImageProps) {
  return (
    <img
      src={LOGO[on]}
      alt={title}
      width={1000}
      height={246}
      draggable={false}
      className={["inline-block w-auto max-w-full shrink-0 align-middle", className].filter(Boolean).join(" ")}
    />
  );
}

/** @deprecated The logo carries its own wordmark — kept as an alias of GumaLogo. */
export const GumaWordmark = GumaLogo;
