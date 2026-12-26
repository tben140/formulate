"use server";

import {
  describeCustomerAccountError,
  describeError,
  isTokenExpiring,
  refreshTokens,
  type CustomerTokens,
} from "@formulate/shopify";
import { headers } from "next/headers";

import { cartClient, readCartId } from "@/lib/cart";
import {
  clearCustomerTokens,
  customerAccountConfig,
  isCustomerAccountConfigured,
  isSessionOver,
  readCustomerTokens,
  rememberCustomerId,
  requestOrigin,
  safeReturnTo,
  writeCustomerTokens,
} from "@/lib/customer-account";
import { siteUrl } from "@/lib/site";

/**
 * "Write a review": sent through the Worker (apps/api, POST /reviews/new),
 * which holds Judge.me's private token and checks every field again.
 *
 * Only from a signed-in customer who bought the product: the shopper's
 * Customer Account token goes to the Worker, which asks Shopify who they are
 * and what they've ordered. So no email is asked for here; the review goes to
 * Judge.me under the account's.
 */

/** How long Shopify gets to renew the session. */
const RENEW_TIMEOUT_MS = 10_000;
/** Longer than the Worker's own limits: 10 s to check orders, 5 s to send. */
const SEND_TIMEOUT_MS = 20_000;

/** What was typed, so a failed send doesn't lose it (React resets the form). */
export interface ReviewValues {
  readonly rating: string;
  readonly name: string;
  readonly title: string;
  readonly body: string;
}

export type ReviewFormState =
  | { readonly status: "idle" }
  | { readonly status: "sent" }
  | {
      readonly status: "error";
      readonly message: string;
      readonly values: ReviewValues;
      /** Where to sign in, when that's what's needed. */
      readonly signIn?: string;
    };

/**
 * The shopper's tokens, renewed first if the access token is expiring, as
 * app/account/refresh does: a Server Action can set cookies, so no redirect.
 * "signed-out" only when there's no session or Shopify refuses the renewal.
 */
const sessionTokens = async (): Promise<
  CustomerTokens | "signed-out" | "unavailable"
> => {
  const tokens = await readCustomerTokens();
  if (!tokens) return "signed-out";
  if (!isTokenExpiring(tokens)) return tokens;

  const result = await refreshTokens(customerAccountConfig, tokens, {
    origin: requestOrigin(await headers(), siteUrl.origin),
    signal: AbortSignal.timeout(RENEW_TIMEOUT_MS),
  });
  if (result.ok) {
    await writeCustomerTokens(result.data);
    // The id cookie lives as long as the session's, as app/account/refresh
    // keeps it: without it, getCart would hide the buyer's own cart.
    await rememberCustomerId(result.data.accessToken, { renews: tokens.accessToken });
    // Keep the cart's identity on a token that still works, as
    // app/account/refresh does. A failure is logged; the renewal stands.
    const cartId = await readCartId();
    if (cartId) {
      const attached = await cartClient.setBuyerIdentity(cartId, {
        customerAccessToken: result.data.accessToken,
      });
      if (!attached.ok) console.error(describeError(attached.error));
    }
    return result.data;
  }
  console.error(describeCustomerAccountError(result.error));
  if (isSessionOver(result.error)) {
    await clearCustomerTokens();
    return "signed-out";
  }
  return "unavailable";
};

const FIELD_MESSAGES: Record<string, string> = {
  rating: "Choose a rating from 1 to 5 stars.",
  name: "Add your name (up to 80 characters).",
  title: "Keep the title to 120 characters.",
  body: "Write your review (up to 2,000 characters).",
};

const TRY_LATER = "Your review couldn't be sent. Try again later.";

/** For when it may have been: sending it again could post it twice. */
const UNCONFIRMED =
  "We couldn't confirm that your review was sent. It may have arrived, so check back before sending it again: new reviews can take a while to appear.";

/** What the shopper is told when the Worker turns the review down. */
const REFUSALS: Readonly<Record<string, string>> = {
  "not-purchased":
    "Reviews here are from verified buyers, and this product isn't in your orders.",
  "no-email":
    "Your account has no email address, which our reviews provider needs to confirm a review.",
  unconfirmed: UNCONFIRMED,
  "rate-limited": "Too many tries. Wait a minute and send it again.",
};

const refusalMessage = (result: { reason: string; field?: string }): string =>
  (result.reason === "invalid" && result.field && FIELD_MESSAGES[result.field]) ||
  REFUSALS[result.reason] ||
  TRY_LATER;

const field = (formData: FormData, name: string): string =>
  String(formData.get(name) ?? "");

/** What was typed, handed back with any error so nothing is lost. */
const readValues = (formData: FormData): ReviewValues => ({
  rating: field(formData, "rating"),
  name: field(formData, "name"),
  title: field(formData, "title"),
  body: field(formData, "body"),
});

export const submitReview = async (
  _previous: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> => {
  const values = readValues(formData);
  const error = (message: string, signIn?: string): ReviewFormState => ({
    status: "error",
    message,
    values,
    ...(signIn ? { signIn } : {}),
  });
  // Back to this product after signing in.
  const signIn = `/account/login?return_to=${encodeURIComponent(
    safeReturnTo(field(formData, "returnTo")),
  )}`;

  const api = process.env.FORMULATE_API_URL ?? "";
  if (!api || !isCustomerAccountConfigured) {
    return error("Reviews can't be sent right now.");
  }
  const tokens = await sessionTokens();
  if (tokens === "signed-out") {
    return error(
      "Sign in to send your review. What you've written is kept here.",
      signIn,
    );
  }
  if (tokens === "unavailable") return error(TRY_LATER);

  try {
    const response = await fetch(`${api}/reviews/new`, {
      method: "POST",
      // Covers reading the answer too, so the form can't sit on "Sending…".
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        // The Customer Account API takes the bare token.
        Authorization: tokens.accessToken,
      },
      body: JSON.stringify({
        productId: field(formData, "productId"),
        rating: Number(values.rating || 0),
        name: values.name,
        title: values.title,
        body: values.body,
      }),
    });
    // The Worker caps the body in bytes, so a review within the form's
    // character limits can still be too big (CJK text is 3 bytes a character).
    // Sending it again won't help; shortening it will.
    if (response.status === 413) {
      return error("Your review is too long to send. Shorten it and try again.");
    }
    const result = (await response.json()) as
      { ok: true } | { ok: false; reason: string; field?: string };
    if (result.ok) return { status: "sent" };
    if (result.reason === "signed-out") {
      return error("Sign in again to send your review.", signIn);
    }
    return error(refusalMessage(result));
  } catch {
    // No answer, or not one we can read: the Worker may have sent it on.
    return error(UNCONFIRMED);
  }
};
