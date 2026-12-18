/**
 * The shop's receiving accounts, as GumaPay sees them. The host app passes its own settings in this
 * plain shape (GumaKart: `tenants.settings_json.payments.receiving`).
 */

export type AccountKind = "gcash" | "maya" | "bank";

export interface ReceivingAccountsInput {
  gcashNumber?: string | null;
  gcashName?: string | null;
  mayaNumber?: string | null;
  mayaName?: string | null;
  bankName?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
}

export interface ReceivingAccount {
  /** Stable key stored on every imported line: gcash | maya | bank. */
  key: AccountKind;
  kind: AccountKind;
  /** "GCash •••• 4417 (Maria D.)" */
  label: string;
  last4: string | null;
}

function last4(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

function label(name: string, number: string | null | undefined, holder: string | null | undefined): string {
  const tail = last4(number);
  const who = holder?.trim() ? ` (${holder.trim()})` : "";
  return `${name}${tail ? ` •••• ${tail}` : ""}${who}`;
}

/** Only accounts the shop has actually filled in. */
export function receivingAccountsFrom(input: ReceivingAccountsInput | null | undefined): ReceivingAccount[] {
  const r = input ?? {};
  const out: ReceivingAccount[] = [];
  if (r.gcashNumber?.trim()) {
    out.push({ key: "gcash", kind: "gcash", label: label("GCash", r.gcashNumber, r.gcashName), last4: last4(r.gcashNumber) });
  }
  if (r.mayaNumber?.trim()) {
    out.push({ key: "maya", kind: "maya", label: label("Maya", r.mayaNumber, r.mayaName), last4: last4(r.mayaNumber) });
  }
  if (r.bankAccountNumber?.trim()) {
    out.push({
      key: "bank",
      kind: "bank",
      label: label(r.bankName?.trim() || "Bank", r.bankAccountNumber, r.bankAccountName),
      last4: last4(r.bankAccountNumber),
    });
  }
  return out;
}
