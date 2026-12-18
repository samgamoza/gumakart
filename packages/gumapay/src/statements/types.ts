import type { AmountStyle } from "../money";
import type { DateOrder } from "./dates";

/**
 * Which column holds what, by header text (not position, so a re-ordered export still maps).
 * Either `amount` (signed, or with `direction`) or `credit`/`debit` must be set.
 */
export interface ColumnMap {
  date: string;
  time?: string;
  amount?: string;
  credit?: string;
  debit?: string;
  /** A column saying CR/DR, Credit/Debit, In/Out, Received/Sent. */
  direction?: string;
  reference?: string;
  description?: string;
  name?: string;
  /** Counterparty's account or mobile number (we keep only the last 4 digits). */
  counterpartyAccount?: string;
  balance?: string;
  dateOrder: DateOrder;
  amountStyle: AmountStyle;
}

export type Direction = "in" | "out";

/** One kept statement line, ready to save. Amounts in centavos, time in UTC. */
export interface NormalizedTxn {
  direction: Direction;
  amountCentavos: number;
  occurredAt: Date;
  /** Letters and digits only, upper case; null when the line has none. */
  providerReference: string | null;
  memo: string | null;
  counterpartyName: string | null;
  counterpartyLast4: string | null;
  /** SHA-256 hex of the line's content plus its occurrence number in the file. */
  lineHash: string;
  /** 1-based row number in the file (header = row 1), for messages. */
  row: number;
}

export type SkipReason =
  | "bad_date"
  | "bad_amount"
  | "zero_amount"
  | "no_direction"
  | "too_many_rows";

export interface SkippedRow {
  row: number;
  reason: SkipReason;
}

export interface NormalizeResult {
  lines: NormalizedTxn[];
  rowsRead: number;
  /** Outgoing lines dropped for privacy (not reversals). Counted, never stored. */
  outgoingDropped: number;
  skipped: SkippedRow[];
  periodStart: Date | null;
  periodEnd: Date | null;
}
