/**
 * Who is writing this review, and did they buy the product?
 *
 * `POST /reviews/new` takes the shopper's Shopify Customer Account access
 * token in `Authorization`, and asks Shopify, with that token, for the
 * customer's id, email and orders. Shopify's answer is the only source of the
 * reviewer's identity: no email or customer id is taken from the request
 * (AGENTS.md, apps/api). The review is only sent when the product is in the
 * customer's orders, so every review written here is from someone who bought
 * it. That check is ours: Judge.me decides for itself whether to mark a review
 * verified, and may not for one sent through its API.
 */

export interface ReviewerEnv {
  /** Plain vars: they name the store and API version, they grant nothing. */
  readonly SHOPIFY_SHOP_ID?: string;
  readonly SHOPIFY_API_VERSION?: string;
}

type ReviewerCheck =
  | { readonly kind: "ok"; readonly customerId: string; readonly email: string }
  /** No token, or Shopify refused it: sign in (again). */
  | { readonly kind: "signed-out" }
  /** Signed in, but the product isn't in their recent orders. */
  | { readonly kind: "not-purchased" }
  /** A phone-only account: Judge.me needs an email to take the review. */
  | { readonly kind: "no-email" }
  /** Shopify couldn't be reached or failed: says nothing about the token. */
  | { readonly kind: "unavailable" }
  /** The customer's allowance is spent: checked before their orders are read. */
  | { readonly kind: "rate-limited" };

/**
 * The customer and a page of their orders, newest first, each with a page of
 * its lines. Pages are followed (orders, then any order's further lines) until
 * the product turns up or there are no more, so an older purchase still
 * counts.
 */
const REVIEWER_QUERY = `query Reviewer($after: String) {
  customer {
    id
    emailAddress { emailAddress }
    orders(first: 50, reverse: true, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        lineItems(first: 50) {
          pageInfo { hasNextPage endCursor }
          nodes { productId }
        }
      }
    }
  }
}`;

const ORDER_LINES_QUERY = `query OrderLines($id: ID!, $after: String) {
  order(id: $id) {
    lineItems(first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { productId }
    }
  }
}`;

/**
 * Shopify calls per check, at most. A Worker has 50 subrequests per request;
 * 20 pages of orders is about 1,000, far beyond any shopper here. An incomplete
 * search cannot establish that the shopper never bought the product.
 */
const MAX_REQUESTS = 20;

interface Page<T> {
  readonly pageInfo?: {
    readonly hasNextPage?: boolean;
    readonly endCursor?: string | null;
  };
  readonly nodes?: readonly T[];
}

type Lines = Page<{ readonly productId?: string | null }>;

interface ReviewerData {
  readonly customer?: {
    readonly id?: string;
    readonly emailAddress?: { readonly emailAddress?: string | null } | null;
    readonly orders?: Page<{ readonly id?: string; readonly lineItems?: Lines }>;
  } | null;
}

interface OrderLinesData {
  readonly order?: { readonly lineItems?: Lines } | null;
}

type Answer<T> =
  | { readonly kind: "data"; readonly data: T | undefined }
  | { readonly kind: "signed-out" }
  | { readonly kind: "unavailable" };

/** The bare token: the Customer Account API takes it without "Bearer". */
export const customerToken = (request: Request): string | null =>
  request.headers
    .get("Authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim() || null;

/** One Customer Account API request, counted against the caller's budget. */
const askShopify = async <T>(
  env: ReviewerEnv,
  accessToken: string,
  budget: { used: number; readonly deadline: AbortSignal },
  query: string,
  variables: object,
): Promise<Answer<T>> => {
  budget.used += 1;
  let response: Response;
  try {
    response = await fetch(
      `https://shopify.com/${env.SHOPIFY_SHOP_ID}/account/customer/api/${env.SHOPIFY_API_VERSION}/graphql`,
      {
        method: "POST",
        // One deadline for the whole check, body reads included: the request
        // cap can't end a request that never answers.
        signal: budget.deadline,
        headers: { Authorization: accessToken, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
      },
    );
  } catch {
    return { kind: "unavailable" };
  }
  // Only these refuse the token. Anything else (429 for the customer's limit,
  // 402 or 423 for a frozen or locked shop, 5xx) isn't fixed by signing in.
  if (response.status === 401 || response.status === 403) return { kind: "signed-out" };
  if (!response.ok) return { kind: "unavailable" };
  const body = (await response.json().catch(() => null)) as {
    data?: T | null;
    errors?: readonly unknown[];
  } | null;
  // Shopify answers 200 with `errors` when it's throttled or failing
  // (THROTTLED, INTERNAL_SERVER_ERROR): that says nothing about the token.
  // A refused token is a 401, above.
  if (!body || body.errors?.length) return { kind: "unavailable" };
  return { kind: "data", data: body.data ?? undefined };
};

const hasProduct = (lines: Lines | undefined, wanted: string) =>
  (lines?.nodes ?? []).some((line) => line.productId === wanted);

/**
 * A next page that can't be reached: Shopify says there is one but gives no
 * cursor, or gives the page just read. The rest is unread, so the answer can't
 * be "not bought". Treated as Shopify failing.
 */
const STUCK = Symbol("stuck");

/** The cursor for the next page, undefined after the last one, or STUCK. */
const advance = (page: Page<unknown> | undefined, sent?: string) => {
  if (!page?.pageInfo?.hasNextPage) return undefined;
  const next = page.pageInfo.endCursor;
  return next && next !== sent ? next : STUCK;
};

/** The customer's id from Shopify's gid, or undefined. */
const customerIdOf = (gid: string | undefined) =>
  gid?.match(/^gid:\/\/shopify\/Customer\/(\d+)$/)?.[1];

type Ask = <T>(query: string, variables: object) => Promise<Answer<T>>;
type Refusal =
  | Exclude<Answer<unknown>, { kind: "data" }>
  | { readonly kind: "signed-out" }
  | { readonly kind: "rate-limited" };

interface OrderScan {
  readonly customerId: string;
  readonly email: string | undefined;
  readonly bought: boolean;
  /** Orders with more lines than the first page, and where to carry on. */
  readonly longOrders: readonly LongOrder[];
}

interface LongOrder {
  readonly id: string;
  readonly after: string | typeof STUCK;
}

/**
 * One page of orders: whether any has the product in its first page of lines,
 * noting each order whose lines go on past that page.
 */
const readOrders = (
  orders: readonly { readonly id?: string; readonly lineItems?: Lines }[],
  wanted: string,
  longOrders: LongOrder[],
): boolean => {
  let found = false;
  for (const order of orders) {
    if (hasProduct(order.lineItems, wanted)) found = true;
    const after = advance(order.lineItems);
    if (order.id && after) longOrders.push({ id: order.id, after });
  }
  return found;
};

const emailOf = (customer: NonNullable<ReviewerData["customer"]>) =>
  customer.emailAddress?.emailAddress?.trim() || undefined;

/**
 * The customer Shopify names on the first page, charged against their
 * limit as soon as they're known, before any more of their orders are read.
 */
const identify = async (
  customer: ReviewerData["customer"] | undefined,
  allow: (customerId: string) => Promise<boolean>,
): Promise<string | Refusal> => {
  const customerId = customerIdOf(customer?.id);
  if (!customer || !customerId) return { kind: "signed-out" };
  try {
    return (await allow(customerId)) ? customerId : { kind: "rate-limited" };
  } catch {
    return { kind: "unavailable" };
  }
};

/** The customer, and their orders page by page until the product turns up. */
const scanOrders = async (
  ask: Ask,
  wanted: string,
  budget: { used: number },
  allow: (customerId: string) => Promise<boolean>,
): Promise<OrderScan | Refusal> => {
  let customerId: string | Refusal | undefined;
  let email: string | undefined;
  let bought: boolean;
  const longOrders: LongOrder[] = [];
  let ordersAfter: string | undefined;
  do {
    if (budget.used >= MAX_REQUESTS) return { kind: "unavailable" };
    const answer = await ask<ReviewerData>(REVIEWER_QUERY, {
      after: ordersAfter ?? null,
    });
    if (answer.kind !== "data") return answer;
    const customer = answer.data?.customer;
    customerId ??= await identify(customer, allow);
    if (typeof customerId !== "string") return customerId;
    if (!customer) return { kind: "signed-out" };
    email ??= emailOf(customer);
    bought = readOrders(customer.orders?.nodes ?? [], wanted, longOrders);
    const next = bought ? undefined : advance(customer.orders, ordersAfter);
    if (next === STUCK) return { kind: "unavailable" };
    ordersAfter = next;
  } while (ordersAfter);
  return { customerId, email, bought, longOrders };
};

/** The rest of one long order's lines, until the product turns up. */
const scanLongOrder = async (
  ask: Ask,
  wanted: string,
  budget: { used: number },
  order: LongOrder,
): Promise<boolean | Refusal> => {
  let after: string | typeof STUCK | undefined = order.after;
  while (after) {
    if (after === STUCK || budget.used >= MAX_REQUESTS) return { kind: "unavailable" };
    const answer = await ask<OrderLinesData>(ORDER_LINES_QUERY, { id: order.id, after });
    if (answer.kind !== "data") return answer;
    const lines = answer.data?.order?.lineItems;
    // Unread, not finished: the product may be on the page that's missing.
    if (!lines) return { kind: "unavailable" };
    if (hasProduct(lines, wanted)) return true;
    after = advance(lines, after);
  }
  return false;
};

/** Each long order in turn, until one has the product or can't be read. */
const scanLongOrders = async (
  ask: Ask,
  wanted: string,
  budget: { used: number },
  longOrders: OrderScan["longOrders"],
): Promise<boolean | Refusal> => {
  for (const order of longOrders) {
    const found = await scanLongOrder(ask, wanted, budget, order);
    if (found !== false) return found;
  }
  return false;
};

/** Waits for work that takes no signal of its own, up to the deadline. */
const before = <T>(deadline: AbortSignal, work: Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const expire = () => reject(new Error("The check's deadline passed"));
    if (deadline.aborted) expire();
    else deadline.addEventListener("abort", expire, { once: true });
    work.then(resolve, reject);
  });

/** How long the whole check may take, every request included. */
const CHECK_TIMEOUT_MS = 10_000;

/**
 * Who the caller is, from Shopify, and whether they bought the product.
 * `allow` is asked once Shopify has named the customer, before the rest of
 * their orders are read: the per-customer limit.
 */
export const checkReviewer = async (
  env: ReviewerEnv,
  accessToken: string,
  productId: string,
  allow: (customerId: string) => Promise<boolean> = () => Promise.resolve(true),
): Promise<ReviewerCheck> => {
  const budget = { used: 0, deadline: AbortSignal.timeout(CHECK_TIMEOUT_MS) };
  const ask: Ask = (query, variables) =>
    askShopify(env, accessToken, budget, query, variables);
  const wanted = `gid://shopify/Product/${productId}`;

  const scan = await scanOrders(ask, wanted, budget, (customerId) =>
    before(budget.deadline, allow(customerId)),
  );
  if (!("customerId" in scan)) return scan;
  const bought =
    scan.bought || (await scanLongOrders(ask, wanted, budget, scan.longOrders));
  if (typeof bought !== "boolean") return bought;
  if (!bought) return { kind: "not-purchased" };
  return scan.email
    ? { kind: "ok", customerId: scan.customerId, email: scan.email }
    : { kind: "no-email" };
};
