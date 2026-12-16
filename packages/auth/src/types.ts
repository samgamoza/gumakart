export const AUTH_COOKIE_NAME = "gumakart_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const EMAIL_VERIFY_MAX_AGE_SECONDS = 60 * 60 * 24; // 24 hours
/** One-time grant exchanged on admin host for a support session. */
// Security G1 (GK-9): the grant is exchanged the moment the tab opens, so 90 s is plenty; it is also single use.
export const SUPPORT_ACCESS_GRANT_MAX_AGE_SECONDS = 90;
/** How long ops may stay in a shop via Support access. */
export const SUPPORT_ACCESS_SESSION_MAX_AGE_SECONDS = 60 * 60 * 2;

export interface SessionUser {
  userId: string;
  email: string;
  role: string;
  /** Phase 10: manager | staff | cashier for role = seller_staff; null otherwise. */
  staffRole?: string | null;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantName: string | null;
  displayName: string;
  emailVerified: boolean;
  /** Mobile-number accounts: the phone passed a texted code. Counts as a confirmed contact, like emailVerified. */
  phoneVerified?: boolean;
  needsShopSetup: boolean;
  /** Mirrors users.session_version; tokens with an older value are revoked. */
  sessionVersion: number;
  /**
   * Super-admin viewing/acting as a shop (tenant fields come from JWT, not users.tenant_id).
   * Cookie is host-scoped to admin.*; platform cookie on ops.* stays separate.
   */
  supportAccess?: boolean;
  /**
   * Phase 18: an agency partner working inside a client's shop — the partner's id. The JWT then
   * carries role seller_staff + the granted staffRole + the shop; the grant is re-checked in the
   * database on every API call (requireTenantSession), so an owner's revoke is immediate.
   */
  partnerAccess?: string | null;
  /** Phase 21: this session passed a second step (authenticator or backup code). JWT claim `mf`. */
  mfa?: boolean;
}

/** Phase 18: partner sessions in a client shop are short, like support access. */
/** Phase 21: the window between the password and the authenticator code. */
export const MFA_TICKET_MAX_AGE_SECONDS = 5 * 60;
export const PARTNER_ACCESS_SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

export interface SessionPayload extends SessionUser {
  iat: number;
  exp: number;
}

export interface RegisterSellerInput {
  /** Email or phone (or both): sign-up starts with one of them, proven by a one-time code. */
  email?: string | null;
  /** PH mobile, any common format; stored as 09XXXXXXXXX. */
  phone?: string | null;
  /** Optional: code-only accounts sign in with a one-time code instead. */
  password?: string | null;
  /** Optional: defaults to the shop name; the seller can change it in settings. */
  displayName?: string | null;
  /** Set when the phone was already proven (texted signup code); stamps phone_verified_at. */
  phoneVerified?: boolean;
  shopName: string;
  /** Optional: generated from the shop name when left out (plan §9). */
  shopSlug?: string;
  category?: string;
  /** Brand vibe chosen at signup — seeds a unique starting theme. */
  vibe?: string;
  /** Set when the email was already proven (signup code); stamps email_verified_at. */
  emailVerified?: boolean;
}

export interface CompleteGoogleShopInput {
  userId: string;
  shopName: string;
  /** Optional: generated from the shop name when left out (plan §9). */
  shopSlug?: string;
  category?: string;
  /** Brand vibe chosen at signup — seeds a unique starting theme. */
  vibe?: string;
}

export interface GoogleProfile {
  googleId: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  emailVerified: boolean;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public code:
      | "INVALID_CREDENTIALS"
      | "EMAIL_TAKEN"
      | "SLUG_TAKEN"
      | "SLUG_INVALID"
      | "WEAK_PASSWORD"
      | "USER_NOT_FOUND"
      | "INVALID_TOKEN"
      | "VALIDATION"
      | "USE_GOOGLE"
      | "USE_CODE"
      | "PHONE_TAKEN"
      | "INVALID_PHONE"
      | "SMS_UNAVAILABLE"
      | "SHOP_ALREADY_SETUP"
      | "ACCOUNT_SUSPENDED"
      | "ACCOUNT_REMOVED"
      | "CODE_COOLDOWN"
      | "CODE_EXPIRED"
      | "CODE_INVALID"
      | "CODE_LOCKED"
    | "BAD_CODE"
    | "TWO_FACTOR_ON"
    | "TWO_FACTOR_OFF"
    | "TWO_FACTOR_NOT_STARTED"
  ) {
    super(message);
    this.name = "AuthError";
  }
}
