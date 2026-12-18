import type { ReceivingAccount } from "./accounts";
import type { NormalizedTxn } from "./statements/types";

/**
 * What GumaPay needs from the app it runs in. GumaKart implements these over its own tables
 * (`packages/db/src/queries/gumapay-statements.ts`); a standalone GumaPay would implement them over
 * an API. Later slices add `ExpectedPaymentSource` (36b) and COD expectations (36c).
 */

export interface ReceivingAccountSource {
  listReceivingAccounts(tenantId: string): Promise<ReceivingAccount[]>;
}

/**
 * A live provider connection (Maya, a bank, BayanGo settlements). None exist yet: each needs authorized
 * API access, official documentation and a regulatory review first (spec "Not in this phase").
 * Lines from a connector go through the same saving and duplicate rules as an uploaded file.
 */
export interface ConnectorSource {
  readonly provider: string;
  fetchLines(params: { tenantId: string; accountKey: string; since: Date }): Promise<NormalizedTxn[]>;
}
