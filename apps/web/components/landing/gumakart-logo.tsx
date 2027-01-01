/* eslint-disable @next/next/no-img-element */
/** GumaKart's own logo (cart mark, wordmark and the "AI social commerce cart" tagline), from public/brand. Guma One stays the company and the sign-in. */
export function GumaKartLogo({ className, on = "light" }: { className?: string; on?: "light" | "dark" }) {
  return (
    <img
      src={on === "dark" ? "/brand/gumakart-logo-white.png" : "/brand/gumakart-logo.png"}
      alt="GumaKart"
      width={1000}
      height={270}
      draggable={false}
      className={["w-auto", className].filter(Boolean).join(" ")}
    />
  );
}
