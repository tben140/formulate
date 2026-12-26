import { KLAVIYO_REVISION } from "@formulate/analytics";

import {
  recharge,
  rechargeCustomerId,
  rechargeList,
  type RechargeAdminEnv,
} from "./recharge-admin";
import {
  bearerToken,
  verifyCustomer,
  withinCustomerLimit,
  type CustomerEnv,
  type VerifiedCustomer,
} from "./shopify-customer";
import {
  adminAccessToken,
  hasAdminCredentials,
  type ShopifyAdminEnv,
} from "./shopify-admin";
import { tryFetch } from "./try-fetch";
import { jsonOrNull } from "./body";

/**
 * Account deletion (SHO-90), for the web account page and the app.
 *
 * Two routes, both behind the Worker's usual checks (POST, JSON, rate limit):
 *
 *   POST /account/deletion/preview  what deleting would cancel, for the
 *                                   confirmation screen
 *   POST /account/deletion          does it
 *
 * The caller proves who they are with their Shopify Customer Account access
 * token in `Authorization`. The Worker asks Shopify whose token it is, and
 * that answer is the ONLY source of the customer id used below.
 *
 * ⚠️ Never accept a customer id, email or subscription id from the request.
 * This Worker holds Admin tokens for Shopify and Recharge: an id taken from
 * the body would let anyone with any valid sign-in cancel or erase someone
 * else's account. The tests pin this.
 *
 * Deletion runs in a fixed order and stops at the first failure:
 *
 *   1. Cancel active Recharge subscriptions, so nobody is charged for an
 *      account they deleted. Cancelling first also means a failure later
 *      leaves no charges running.
 *   2. Delete the Klaviyo profile (marketing data).
 *   3. Ask Shopify to erase the customer. Shopify queues this: it runs after
 *      about 10 days, or once six months have passed since their last order,
 *      because order records are kept for tax and accounting. Shopify then
 *      tells installed apps (Recharge among them) to redact their copies.
 *
 * Every step is safe to repeat, so "try again" after a failure is correct:
 * already-cancelled subscriptions aren't listed, a second Klaviyo deletion job
 * is harmless, and a second erasure request replaces the first.
 */

export interface DeletionEnv extends CustomerEnv, RechargeAdminEnv, ShopifyAdminEnv {
  /** Plain vars: they name the store, they grant nothing. */
  readonly SHOPIFY_SHOP_ID: string;
  readonly SHOPIFY_STORE_DOMAIN: string;
  readonly SHOPIFY_API_VERSION: string;
  /**
   * Secrets, all optional so the Worker deploys without them. Until all three
   * are set, these routes answer 503 `not-configured` and delete nothing: the
   * confirmation screen promises each step, so none may be skipped.
   *
   * SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET: the Dev Dashboard app
   * "Formulate Worker", scopes read_customers, read_customer_data_erasure,
   * write_customer_data_erasure. Exchanged for a 24-hour Admin token by
   * shopify-admin.ts.
   * RECHARGE_ADMIN_TOKEN: Recharge Admin API token (customers, subscriptions,
   * charges).
   * KLAVIYO_DELETION_KEY: a Klaviyo private key with data-privacy:write only.
   */
  readonly SHOPIFY_CLIENT_ID?: string;
  readonly SHOPIFY_CLIENT_SECRET?: string;
  readonly RECHARGE_ADMIN_TOKEN?: string;
  readonly KLAVIYO_DELETION_KEY?: string;
  /** Test overrides only. */
  readonly RECHARGE_API_URL?: string;
}

/** What the confirmation screen lists. Titles and dates only: no prices, no ids. */
interface DeletionPreview {
  readonly ok: true;
  readonly subscriptions: readonly {
    readonly title: string;
    readonly variant: string | null;
    /** "2026-11-05", or null. */
    readonly nextDelivery: string | null;
    /** Paid in advance for several deliveries; the rest won't be sent. */
    readonly prepaid: boolean;
  }[];
  /** A charge is due today: it may already be processing, and can't be stopped. */
  readonly chargeToday: boolean;
  /**
   * The theme only (app-proxy.ts): deletion through the proxy needs this
   * back. Only the store's own page can read it, so another site can't
   * delete a signed-in shopper's account by posting to the proxy.
   */
  readonly confirmToken?: string;
}

type DeletionFailure = {
  readonly ok: false;
  readonly reason:
    | "unauthorized"
    | "rate-limited"
    | "unavailable"
    | "not-configured"
    | "not-confirmed"
    | "subscriptions"
    | "marketing"
    | "erasure"
    | "rejected";
};

export type DeletionResult =
  | { readonly status: number; readonly body: DeletionPreview }
  | {
      readonly status: number;
      readonly body: { readonly ok: true; readonly cancelled: number };
    }
  | { readonly status: number; readonly body: DeletionFailure };

export const fail = (
  status: number,
  reason: DeletionFailure["reason"],
): DeletionResult => ({
  status,
  body: { ok: false, reason },
});

const KLAVIYO_DELETION_URL = "https://a.klaviyo.com/api/data-privacy-deletion-jobs";

/** Charges are scheduled by the store's calendar day, which is London's. */
export const londonToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);

interface AdminSubscription {
  readonly id: number;
  readonly product_title: string;
  readonly variant_title: string | null;
  readonly next_charge_scheduled_at: string | null;
  readonly order_interval_frequency: number | string;
  readonly charge_interval_frequency: number | string;
}

/** The customer's Recharge state, or null when Recharge couldn't be read. */
const rechargeState = async (env: DeletionEnv, customer: VerifiedCustomer) => {
  const rechargeId = await rechargeCustomerId(env, customer.id);
  if (rechargeId === null) return null;
  // Never subscribed: nothing in Recharge to cancel.
  if (rechargeId === "none") return { subscriptions: [], charges: [] };

  const [subscriptions, charges] = await Promise.all([
    rechargeList<AdminSubscription>(
      env,
      `/subscriptions?customer_id=${rechargeId}&status=active&limit=250`,
      "subscriptions",
    ),
    rechargeList<{ scheduled_at: string | null }>(
      env,
      `/charges?customer_id=${rechargeId}&status=queued&limit=250`,
      "charges",
    ),
  ]);
  return subscriptions && charges ? { subscriptions, charges } : null;
};

const isPrepaid = (subscription: AdminSubscription): boolean =>
  Number(subscription.charge_interval_frequency) >
  Number(subscription.order_interval_frequency);

interface Authorised extends VerifiedCustomer {
  /** A live Shopify Admin token, obtained before anything is changed. */
  readonly adminToken: string;
}

/**
 * Reads the caller's token, checks every credential is present, verifies the
 * customer, and gets a Shopify Admin token, all before anything is changed.
 * A Shopify app that can't issue a token stops deletion here, not halfway
 * through, after subscriptions are already cancelled.
 */
const authorise = async (
  env: DeletionEnv,
  request: Request,
): Promise<Authorised | DeletionResult> => {
  const token = bearerToken(request);
  if (!token) return fail(401, "unauthorized");
  if (
    !hasAdminCredentials(env) ||
    !env.RECHARGE_ADMIN_TOKEN ||
    !env.KLAVIYO_DELETION_KEY
  ) {
    console.error(
      "account deletion: a Shopify, Recharge or Klaviyo credential is not set",
    );
    return fail(503, "not-configured");
  }
  const customer = await verifyCustomer(env, token);
  if (customer === "unavailable") return fail(502, "unavailable");
  if (!customer) return fail(401, "unauthorized");
  // Both deletion routes come through here, so both get the per-customer
  // limit the subscription routes have (see src/shopify-customer.ts).
  if (!(await withinCustomerLimit(env, customer.id))) return fail(429, "rate-limited");
  let adminToken: string | null;
  try {
    adminToken = await adminAccessToken(env);
  } catch {
    // Shopify unreachable, before anything has changed.
    return fail(502, "unavailable");
  }
  if (!adminToken) return fail(503, "not-configured");
  return { ...customer, adminToken };
};

export const isResult = (value: Authorised | DeletionResult): value is DeletionResult =>
  "status" in value;

/**
 * The theme's way in (app-proxy.ts): the customer id comes from Shopify's
 * signature on the proxied request, already checked, so only the email is
 * looked up here, with the Admin token. Every other check is as above.
 */
export const authoriseCustomerId = async (
  env: DeletionEnv,
  customerId: string,
): Promise<Authorised | DeletionResult> => {
  if (
    !hasAdminCredentials(env) ||
    !env.RECHARGE_ADMIN_TOKEN ||
    !env.KLAVIYO_DELETION_KEY
  ) {
    console.error(
      "account deletion: a Shopify, Recharge or Klaviyo credential is not set",
    );
    return fail(503, "not-configured");
  }
  let adminToken: string | null;
  try {
    adminToken = await adminAccessToken(env);
  } catch {
    return fail(502, "unavailable");
  }
  if (!adminToken) return fail(503, "not-configured");

  const response = await tryFetch(
    `https://${env.SHOPIFY_STORE_DOMAIN}/admin/api/${env.SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": adminToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        query: `query Customer($id: ID!) {
          customer(id: $id) { id defaultEmailAddress { emailAddress } }
        }`,
        variables: { id: `gid://shopify/Customer/${customerId}` },
      }),
    },
    "shopify customer lookup",
  );
  if (!response || !response.ok) return fail(502, "unavailable");
  const body = (await jsonOrNull(response)) as {
    data?: {
      customer?: {
        id?: string;
        defaultEmailAddress?: { emailAddress?: string } | null;
      } | null;
    };
  } | null;
  // Signed by Shopify but gone since (already erased): nothing to delete.
  if (!body?.data?.customer?.id) return fail(401, "unauthorized");
  return {
    id: customerId,
    email: body.data.customer.defaultEmailAddress?.emailAddress ?? null,
    adminToken,
  };
};

export const previewDeletion = async (
  env: DeletionEnv,
  request: Request,
  now: Date = new Date(),
): Promise<DeletionResult> => {
  const customer = await authorise(env, request);
  if (isResult(customer)) return customer;
  return previewFor(env, customer, now);
};

/** The preview for a customer already authorised, by token or by proxy. */
export const previewFor = async (
  env: DeletionEnv,
  customer: Authorised,
  now: Date = new Date(),
): Promise<DeletionResult> => {
  const state = await rechargeState(env, customer);
  if (!state) return fail(502, "subscriptions");

  const today = londonToday(now);
  return {
    status: 200,
    body: {
      ok: true,
      subscriptions: state.subscriptions.map((subscription) => ({
        title: subscription.product_title,
        variant: subscription.variant_title || null,
        nextDelivery: subscription.next_charge_scheduled_at,
        prepaid: isPrepaid(subscription),
      })),
      chargeToday: state.charges.some(
        (charge) => charge.scheduled_at?.slice(0, 10) === today,
      ),
    },
  };
};

export const deleteAccount = async (
  env: DeletionEnv,
  request: Request,
  raw: string,
): Promise<DeletionResult> => {
  // An explicit confirmation in the body, so a request that merely carries a
  // token (a retried preview, a misrouted call) can never delete anything.
  let confirm: unknown;
  try {
    confirm = (JSON.parse(raw) as { confirm?: unknown }).confirm;
  } catch {
    return fail(400, "rejected");
  }
  if (confirm !== "delete") return fail(400, "not-confirmed");

  const customer = await authorise(env, request);
  if (isResult(customer)) return customer;
  return deleteFor(env, customer);
};

const requestMarketingDeletion = async (
  env: DeletionEnv,
  customer: Authorised,
): Promise<boolean> => {
  // No email on the Shopify account means no Klaviyo profile keyed to it.
  if (customer.email) {
    const response = await tryFetch(
      KLAVIYO_DELETION_URL,
      {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${env.KLAVIYO_DELETION_KEY}`,
          "content-type": "application/vnd.api+json",
          revision: KLAVIYO_REVISION,
        },
        body: JSON.stringify({
          data: {
            type: "data-privacy-deletion-job",
            attributes: {
              profile: {
                data: { type: "profile", attributes: { email: customer.email } },
              },
            },
          },
        }),
      },
      "klaviyo deletion",
    );
    if (!response?.ok) {
      console.error("klaviyo deletion failed", { status: response?.status ?? null });
      return false;
    }
  }

  return true;
};

/**
 * The deletion for a customer already authorised and confirmed. Callers
 * check the confirmation first: deleteAccount the body's, app-proxy.ts its
 * confirmation token.
 */
export const deleteFor = async (
  env: DeletionEnv,
  customer: Authorised,
): Promise<DeletionResult> => {
  // 1. Subscriptions.
  const state = await rechargeState(env, customer);
  if (!state) return fail(502, "subscriptions");
  for (const subscription of state.subscriptions) {
    const response = await recharge(env, `/subscriptions/${subscription.id}/cancel`, {
      method: "POST",
      body: JSON.stringify({
        cancellation_reason: "Account deleted",
        cancellation_reason_comments:
          "Cancelled by the customer's account deletion (SHO-90).",
        // Recharge's own cancellation email: they asked for everything to go.
        send_email: false,
      }),
    });
    if (!response?.ok) {
      console.error("recharge cancel failed", { status: response?.status ?? null });
      return fail(502, "subscriptions");
    }
  }

  // A successful cancellation response may precede the updated list. Keep
  // erasure resumable until Recharge confirms every cancellation.
  if (state.subscriptions.length) {
    const remaining = await rechargeState(env, customer);
    if (!remaining || remaining.subscriptions.length) return fail(502, "subscriptions");
  }

  if (!(await requestMarketingDeletion(env, customer))) return fail(502, "marketing");

  // 3. Shopify erasure, last: everything above must have succeeded first.
  const response = await tryFetch(
    `https://${env.SHOPIFY_STORE_DOMAIN}/admin/api/${env.SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": customer.adminToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        query: `mutation Erase($customerId: ID!) {
          customerRequestDataErasure(customerId: $customerId) {
            customerId
            userErrors { code message }
          }
        }`,
        variables: { customerId: `gid://shopify/Customer/${customer.id}` },
      }),
    },
    "shopify erasure",
  );
  if (!response) return fail(502, "erasure");
  const body = (await jsonOrNull(response)) as {
    data?: { customerRequestDataErasure?: { userErrors?: { code?: string }[] } };
    errors?: unknown;
  } | null;
  const userErrors = body?.data?.customerRequestDataErasure?.userErrors;
  if (!response.ok || body?.errors || !userErrors || userErrors.length > 0) {
    console.error("shopify erasure failed", {
      status: response.status,
      codes: userErrors?.map((error) => error.code),
    });
    return fail(502, "erasure");
  }

  return { status: 200, body: { ok: true, cancelled: state.subscriptions.length } };
};
