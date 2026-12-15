/* eslint-disable @next/next/no-img-element */

/**
 * Guma One brand assets (owner's logo files, 2026-12).
 * Each app serves its own copy from public/brand/ — replace the file there to update the logo:
 *   logo-on-light.webp  navy + green, for light backgrounds
 *   logo-on-dark.webp   white + mint, for dark backgrounds (transparent)
 * Both are 2000×650 with white space around the artwork. The components below crop that space
 * with CSS (no derived files), so a replacement should keep roughly the same layout.
 */

interface BrandImageProps {
  className?: string;
  title?: string;
  /** "light" = page is light (dark artwork); "dark" = page is dark (light artwork). */
  on?: "light" | "dark";
}

const SRC = { light: "/brand/logo-on-light.webp", dark: "/brand/logo-on-dark.webp" } as const;

/** Where the artwork sits inside the 2000×650 file, in pixels. */
const FILE = { w: 2000, h: 650 };
const FULL = { x: 130, y: 160, w: 1745, h: 335 }; // icon + GUMA ONE
const ICON = { x: 130, y: 160, w: 385, h: 335 }; // the G1 icon alone

function Cropped({ box, on = "light", title, className }: BrandImageProps & { box: typeof FULL }) {
  return (
    <span
      className={["relative inline-block shrink-0 overflow-hidden align-middle", className].filter(Boolean).join(" ")}
      style={{ aspectRatio: `${box.w} / ${box.h}` }}
    >
      <img
        src={SRC[on]}
        alt={title}
        width={FILE.w}
        height={FILE.h}
        draggable={false}
        className="absolute max-w-none"
        style={{
          width: `${(FILE.w / box.w) * 100}%`,
          height: `${(FILE.h / box.h) * 100}%`,
          left: `${(-box.x / box.w) * 100}%`,
          top: `${(-box.y / box.h) * 100}%`,
        }}
      />
    </span>
  );
}

/** The square G1 icon. */
export function GumaMark({ className, title = "Guma One", on }: BrandImageProps) {
  return <Cropped box={ICON} on={on} title={title} className={className} />;
}

/** Horizontal logo: G1 icon + GUMA ONE. */
export function GumaLogo({ className, title = "Guma One", on }: BrandImageProps) {
  return <Cropped box={FULL} on={on} title={title} className={className} />;
}

/** @deprecated The logo carries its own wordmark — kept as an alias of GumaLogo. */
export const GumaWordmark = GumaLogo;
