import {
  DEFAULT_API_VERSION,
  customerAccountRequest,
  describeCustomerAccountError,
  isTokenExpiring,
  type AuthCrypto,
  type CustomerAccountConfig,
  type CustomerAccountError,
  type CustomerTokens,
} from "@formulate/shopify";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Customer sign-in for the web app: configuration and where the tokens live
 * (SHO-70).
 *
 * The tokens are kept in an **httpOnly** cookie, the same reasoning as the
 * cart id in ./cart.ts: they are bearer credentials, so client JavaScript
 * never sees them, and every call to Shopify happens on the server.
 * `apps/mobile` keeps its tokens in the keychain instead (ADR 0005: parity is
 * design, not data).
 *
 * ⚠️ The cookie holds the tokens themselves, unencrypted. httpOnly, Secure and
 * SameSite keep them away from scripts and other sites; what they don't stop
 * is someone with the browser's cookie jar. That's the same exposure as
 * Shopify's own session cookie on the hosted account pages, and encrypting
 * would add a server secret to rotate for no change in that threat.
 */

/** Neither value is secret, but nothing in the browser needs them either. */
export const customerAccountConfig: CustomerAccountConfig = {
  shopId: process.env.SHOPIFY_SHOP_ID ?? "",
  clientId: process.env.SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID ?? "",
  // `||`, not `??`: the example file leaves it empty, which dotenv reads as "".
  apiVersion: process.env.SHOPIFY_CUSTOMER_ACCOUNT_API_VERSION || DEFAULT_API_VERSION,
};

/** False on a deployment without the env vars: the account link still works, and explains. */
export const isCustomerAccountConfigured = Boolean(
  customerAccountConfig.shopId && customerAccountConfig.clientId,
);

/** Web Crypto, which Node 22 has globally. */
export const webAuthCrypto: AuthCrypto = {
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  sha256: (data) => crypto.subtle.digest("SHA-256", data),
};

const SESSION_COOKIE = "formulate_customer";
const PENDING_COOKIE = "formulate_customer_auth";

/**
 * How long the session cookie outlives the access token: the refresh token is
 * what keeps a buyer signed in across visits. If Shopify has expired the
 * refresh token sooner, the refresh fails and they're asked to sign in again,
 * which is the right outcome either way.
 */
const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

/** Ten minutes to get through Shopify's sign-in, email code included. */
const PENDING_MAX_AGE = 60 * 10;

const cookieOptions = (maxAge: number) =>
  ({
    httpOnly: true,
    // Lax, not Strict: the callback is a top-level navigation *from*
    // shopify.com, and Strict would withhold the pending cookie from exactly
    // that request.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  }) as const;

const isTokens = (value: unknown): value is CustomerTokens => {
  if (!value || typeof value !== "object") return false;
  const tokens = value as Record<string, unknown>;
  return (
    typeof tokens.accessToken === "string" &&
    typeof tokens.refreshToken === "string" &&
    typeof tokens.idToken === "string" &&
    typeof tokens.expiresAt === "number"
  );
};

const parseJson = (value: string | undefined): unknown => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** The signed-in buyer's tokens, or null. Malformed cookies count as signed out. */
export const readCustomerTokens = async (): Promise<CustomerTokens | null> => {
  const value = parseJson((await cookies()).get(SESSION_COOKIE)?.value);
  return isTokens(value) ? value : null;
};

/** Only callable from a Route Handler or Server Action. */
export const writeCustomerTokens = async (tokens: CustomerTokens): Promise<void> => {
  (await cookies()).set(
    SESSION_COOKIE,
    JSON.stringify(tokens),
    cookieOptions(SESSION_MAX_AGE),
  );
};

export const clearCustomerTokens = async (): Promise<void> => {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(REFRESHED_COOKIE);
  jar.delete(CUSTOMER_ID_COOKIE);
};

/**
 * Whether a failed renewal means the session is over: Shopify refused the
 * grant (a 4xx: the refresh token expired or was revoked). Anything else says
 * nothing about the token, which is good for 30 days, so the session stays:
 * offline, a 5xx, a garbled answer, or a 429, which is only throttling.
 */
export const isSessionOver = (error: CustomerAccountError): boolean =>
  error.kind === "http" && error.status < 500 && error.status !== 429;

/**
 * The signed-in customer's id (`gid://shopify/Customer/…`), the same form a
 * cart's `buyerIdentity.customer.id` takes. lib/cart.ts compares the two, so
 * a cart attached to anyone else is never shown or added to, even when this
 * browser has a session of its own (a sign-in whose cart attach failed).
 * Lives as long as the session, and goes with it.
 */
const CUSTOMER_ID_COOKIE = "formulate_customer_id";

/**
 * The cookie's value: the id, and which access token it was looked up with. An
 * answer still on its way when one shopper signs out and another signs in would
 * otherwise put the first one's id beside the second one's session.
 */
export const customerIdValue = (id: string, accessToken: string): string =>
  `${id}|${createHash("sha256").update(accessToken).digest("base64url")}`;

/** The remembered id, if it was looked up with this access token. */
const customerIdFor = async (accessToken: string): Promise<string | null> => {
  const value = (await cookies()).get(CUSTOMER_ID_COOKIE)?.value;
  const id = value?.split("|")[0];
  return id && value === customerIdValue(id, accessToken) ? id : null;
};

export const readCustomerId = async (): Promise<string | null> => {
  const tokens = await readCustomerTokens();
  return tokens ? customerIdFor(tokens.accessToken) : null;
};

/** The lookup has a fallback, so it mustn't hold up a sign-in or a review. */
const ID_TIMEOUT_MS = 5000;

/**
 * Asks Shopify whose token this is and keeps the answer. Only callable from a
 * Route Handler or Server Action. On failure the id is cleared, never left
 * over from an earlier session: a previous customer's id would make their
 * cart look like this one's. A cart with an owner then shows as someone
 * else's, and the next add to cart (`cartIdForAdd`) asks again. Returns the
 * id, or null when the lookup failed.
 *
 * `renews` is the access token this one replaces in the same session, so it's
 * the same customer: a failed lookup then keeps that token's id, and their cart.
 */
export const rememberCustomerId = async (
  accessToken: string,
  { renews }: { readonly renews?: string } = {},
): Promise<string | null> => {
  const result = await customerAccountRequest<{ customer?: { id?: string } | null }>(
    customerAccountConfig,
    accessToken,
    "{ customer { id } }",
    undefined,
    { signal: AbortSignal.timeout(ID_TIMEOUT_MS) },
  );
  const id = result.ok ? result.data.customer?.id : undefined;
  if (!id) {
    if (!result.ok) {
      console.error(describeCustomerAccountError(result.error));
      const known = renews ? await customerIdFor(renews) : null;
      if (known) {
        // Written again, not just left: if someone else signed in while this
        // was in flight, their id mustn't stay beside this session's tokens.
        (await cookies()).set(
          CUSTOMER_ID_COOKIE,
          customerIdValue(known, accessToken),
          cookieOptions(SESSION_MAX_AGE),
        );
        return known;
      }
    }
    (await cookies()).delete(CUSTOMER_ID_COOKIE);
    return null;
  }
  (await cookies()).set(
    CUSTOMER_ID_COOKIE,
    customerIdValue(id, accessToken),
    cookieOptions(SESSION_MAX_AGE),
  );
  return id;
};

/**
 * Set by /account/refresh after a refresh that followed a 401. If the renewed
 * token gets a 401 too, the session is dead rather than expired, and another
 * refresh would only loop: the route signs the buyer out instead. Short-lived,
 * so a later, unrelated 401 still gets its one refresh.
 */
const REFRESHED_COOKIE = "formulate_customer_refreshed";
const REFRESHED_MAX_AGE = 60 * 2;

/** Only callable from a Route Handler or Server Action. */
export const markRefreshedAfter401 = async (): Promise<void> => {
  (await cookies()).set(REFRESHED_COOKIE, "1", cookieOptions(REFRESHED_MAX_AGE));
};

export const wasRefreshedAfter401 = async (): Promise<boolean> =>
  (await cookies()).has(REFRESHED_COOKIE);

/** Where a page sends the buyer when Shopify answers 401 for a live-looking token. */
export const refreshAfter401 = (returnTo: string): string =>
  `/account/refresh?after=401&return_to=${encodeURIComponent(safeReturnTo(returnTo))}`;

/** What must survive the round trip to Shopify's sign-in page. */
interface PendingSignIn {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  readonly returnTo: string;
}

export const writePendingSignIn = async (pending: PendingSignIn): Promise<void> => {
  (await cookies()).set(
    PENDING_COOKIE,
    JSON.stringify(pending),
    cookieOptions(PENDING_MAX_AGE),
  );
};

/**
 * The sign-in in progress. Not deleted here: the callback deletes it with
 * `clearPendingSignIn` once `state` matches, so a stray or stale callback
 * can't cancel a newer attempt, and each attempt still completes once.
 */
export const readPendingSignIn = async (): Promise<PendingSignIn | null> => {
  const jar = await cookies();
  const value = parseJson(jar.get(PENDING_COOKIE)?.value);

  if (!value || typeof value !== "object") return null;
  const pending = value as Record<string, unknown>;
  return typeof pending.state === "string" &&
    typeof pending.nonce === "string" &&
    typeof pending.codeVerifier === "string" &&
    typeof pending.returnTo === "string"
    ? {
        state: pending.state,
        nonce: pending.nonce,
        codeVerifier: pending.codeVerifier,
        returnTo: pending.returnTo,
      }
    : null;
};

export const clearPendingSignIn = async (): Promise<void> => {
  (await cookies()).delete(PENDING_COOKIE);
};

/**
 * A same-site path to come back to after signing in, or `/account`.
 *
 * ⚠️ `return_to` comes from the URL, so without this check `/account/login`
 * would be an open redirect: a link to our domain that lands the buyer on
 * someone else's, just after they've signed in and trust it most. `//evil.com`
 * and `/\evil.com` are both treated as other hosts by browsers.
 */
export const safeReturnTo = (value: string | null | undefined): string => {
  if (!value?.startsWith("/")) return "/account";
  // Parsed, not pattern-matched: the URL parser drops tabs and newlines and
  // reads backslashes as slashes, so "/\t/evil.com" is "//evil.com" to a
  // browser. Only a path that stays on this origin comes back.
  const base = "https://same-origin.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return "/account";
  }
  // "/a/..//evil.example" resolves to the path "//evil.example": same origin
  // here, but a protocol-relative URL once it's a Location header.
  return url.origin === base && !url.pathname.startsWith("//")
    ? `${url.pathname}${url.search}${url.hash}`
    : "/account";
};

/** Where Shopify sends the buyer back to. Must be registered on the client, exactly. */
export const callbackPath = "/account/authorize";

/**
 * The guard for every signed-in page: a usable access token, or a redirect.
 *
 * Signed out goes to sign in; expired goes through /account/refresh, since a
 * Server Component can't write the renewed cookie itself. Either way the buyer
 * comes back to `returnTo`.
 */
/**
 * The origin the buyer's browser is actually on.
 *
 * ⚠️ Not `request.nextUrl.origin`. Under `next start` that reported
 * `http://localhost:3210` for a request to `http://127.0.0.1:3210` (measured
 * 2026-10-06), so the callback URL named a different host from the one that
 * holds the pending cookie, and the logout Origin check refused a same-site
 * POST. The forwarded headers are what Vercel's proxy sets from the real
 * request.
 *
 * Trusting a client-supplied Host here is safe: Shopify only redirects to a
 * registered callback URL, so a forged host gets an error page at Shopify,
 * not the code.
 */
export const requestOrigin = (headers: Headers, fallback: string): string => {
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host) return fallback;
  const proto =
    headers.get("x-forwarded-proto") ??
    (fallback.startsWith("https:") ? "https" : "http");
  return `${proto.split(",")[0]?.trim() ?? "https"}://${host.split(",")[0]?.trim()}`;
};

export const requireCustomerTokens = async (
  returnTo: string,
): Promise<CustomerTokens> => {
  const tokens = await readCustomerTokens();
  const back = encodeURIComponent(safeReturnTo(returnTo));
  if (!tokens) redirect(`/account/login?return_to=${back}`);
  if (isTokenExpiring(tokens)) redirect(`/account/refresh?return_to=${back}`);
  return tokens;
};

/** Order dates as a UK shopper reads them, in UK time whatever the server's zone. */
export const formatOrderDate = (iso: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  }).format(new Date(iso));
