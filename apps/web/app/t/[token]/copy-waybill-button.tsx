"use client";

import { useState } from "react";

export function CopyWaybillButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard blocked: the number is on screen */
        }
      }}
      className="inline-flex min-h-[32px] items-center rounded-lg border border-gray-200 px-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
