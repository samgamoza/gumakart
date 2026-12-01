import type { Metadata } from "next";
import { PosLogin } from "@/components/pos/pos-login";

export const metadata: Metadata = { title: "Unlock register — Guma One" };

export default function PosLoginPage() {
  return <PosLogin />;
}
