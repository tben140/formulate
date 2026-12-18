/**
 * Recharge's Admin API, as this Worker uses it: always scoped by the Shopify
 * customer id that shopify-customer.ts verified, never by an id from a request.
 */

import { tryFetch } from "./try-fetch";
import { jsonOrNull } from "./body";

export interface RechargeAdminEnv {
  /** Secret. Recharge Admin API token: customers, subscriptions, orders. */
  readonly RECHARGE_ADMIN_TOKEN?: string;
  /** Test overrides only. */
  readonly RECHARGE_API_URL?: string;
}

const RECHARGE_API = "https://api.rechargeapps.com";
const RECHARGE_VERSION = "2021-11";

/** A Recharge Admin call, or null when Recharge couldn't be reached. */
export const recharge = (env: RechargeAdminEnv, path: string, init: RequestInit = {}) =>
  tryFetch(
    `${env.RECHARGE_API_URL ?? RECHARGE_API}${path}`,
    {
      ...init,
      headers: {
        "X-Recharge-Access-Token": env.RECHARGE_ADMIN_TOKEN ?? "",
        "X-Recharge-Version": RECHARGE_VERSION,
        "content-type": "application/json",
        accept: "application/json",
      },
    },
    "recharge",
  );

/** A list from a Recharge read, or null when Recharge couldn't be read. */
export const rechargeList = async <T>(
  env: RechargeAdminEnv,
  path: string,
  key: string,
): Promise<T[] | null> => {
  const rows: T[] = [];
  const seen = new Set<string>();
  const [endpoint, query] = path.split("?");
  const limit = Number(new URLSearchParams(query).get("limit") ?? 50);
  let page = path;
  // Bound upstream work. Never present a truncated result as a complete list.
  for (let i = 0; i < 20; i++) {
    const response = await recharge(env, page);
    if (!response?.ok) {
      console.error("recharge read failed", {
        path: path.split("?")[0],
        status: response?.status ?? null,
      });
      return null;
    }
    const body = (await jsonOrNull(response)) as Record<string, unknown> | null;
    const list = body?.[key];
    if (!Array.isArray(list)) return null;
    rows.push(...(list as T[]));
    const cursor = body?.next_cursor;
    if (cursor === null || (cursor === undefined && list.length < limit)) return rows;
    if (typeof cursor !== "string" || !cursor || seen.has(cursor)) return null;
    seen.add(cursor);
    // Recharge encodes the original filters in the cursor.
    page = `${endpoint}?limit=${limit}&cursor=${encodeURIComponent(cursor)}`;
  }
  return null;
};

/**
 * Recharge's id for a Shopify customer: a number, `"none"` when they've never
 * subscribed, or null when Recharge couldn't be read.
 */
export const rechargeCustomerId = async (
  env: RechargeAdminEnv,
  shopifyCustomerId: string,
): Promise<number | "none" | null> => {
  const customers = await rechargeList<{ id: number }>(
    env,
    `/customers?external_customer_id=${shopifyCustomerId}`,
    "customers",
  );
  if (!customers || customers.length > 1) return null;
  if (!customers.length) return "none";
  const id = customers[0]?.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
};
