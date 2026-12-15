import { Manrope, Space_Grotesk } from "next/font/google";

// Guma One typography: Space Grotesk for headings (geometric, a little quirky), Manrope for body copy.
export const display = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--g1-display", display: "swap" });
export const body = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--g1-body", display: "swap" });
