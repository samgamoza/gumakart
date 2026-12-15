/**
 * Cross-channel buyer identity (GumaChat pipeline, 15 December 2026). A buyer is one customer
 * record however they reach the shop: each Messenger, Instagram or WhatsApp chat is tied to the
 * customer once their phone number is known, so three chats from one person are one record.
 *
 * The shop's customer list is keyed by phone, but older rows keep the number as the buyer typed
 * it ("+639171234567", "0917 123 4567"). These helpers make every spelling of one Philippine
 * mobile number find the same customer.
 */

/** 09XXXXXXXXX for a Philippine mobile number in any common spelling, else null. */
export function canonicalPhMobile(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (/^09\d{9}$/.test(d)) return d;
  if (/^639\d{9}$/.test(d)) return `0${d.slice(2)}`;
  if (/^9\d{9}$/.test(d)) return `0${d}`;
  return null;
}

/** The form new customer rows are stored in: canonical for PH mobiles, digits and "+" otherwise. */
export function phoneForStorage(raw: string | null | undefined): string | null {
  const canonical = canonicalPhMobile(raw);
  if (canonical) return canonical;
  const kept = (raw ?? "").replace(/[^\d+]/g, "");
  // Shorter than a real number, or longer than the column: not a phone we can key a customer on.
  return kept.replace(/\D/g, "").length >= 7 && kept.length <= 20 ? kept : null;
}

/** Every stored spelling that means the same number, for matching an existing customer. */
export function phoneMatchVariants(raw: string | null | undefined): string[] {
  const stored = phoneForStorage(raw);
  if (!stored) return [];
  const canonical = canonicalPhMobile(raw);
  if (!canonical) return [stored];
  const national = canonical.slice(1); // 9XXXXXXXXX
  return [canonical, `+63${national}`, `63${national}`, national];
}
