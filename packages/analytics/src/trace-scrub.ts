/**
 * Strips personal data from a Sentry transaction (a trace) before it leaves
 * the device or server.
 *
 * Error events are already scrubbed by each surface's `beforeSend`. Traces
 * carry the same kinds of data in different places: the root span's attributes
 * (`contexts.trace.data`), every child span's attributes and description, and
 * the transaction's request. This is the `beforeSendTransaction` for all of
 * them, so the rules live in one tested place.
 *
 * Structurally typed, so this package doesn't depend on a Sentry SDK. Each
 * surface passes its own SDK's event straight through.
 *
 * What goes:
 * - query strings and fragments, wherever a URL appears: search terms,
 *   sign-in codes and tokens travel there;
 * - order, checkout and cart ids in a path;
 * - every request and response header, including the IP headers Cloudflare
 *   and Vercel add;
 * - the user agent, client address and user;
 * - the request (its body is where an email address would be);
 * - console breadcrumbs, and the queries and ids in the others.
 *
 * What stays: span names, timings, status codes, methods, hosts and paths.
 * That's all a trace needs to show where time went.
 */

type SpanData = Record<string, unknown>;

interface SpanLike {
  description?: string;
  data?: SpanData;
}

export interface TransactionLike {
  transaction?: string;
  request?: unknown;
  user?: unknown;
  contexts?: { trace?: { data?: SpanData } };
  spans?: SpanLike[];
  breadcrumbs?: { category?: string; data?: SpanData }[];
}

/**
 * What follows these in a path names one shopper's order, checkout or cart:
 * our own `/account/orders/<id>`, and Shopify's `/checkouts/cn/<token>` and
 * `/cart/c/<token>`, where the token is all it takes to open it. The pixel's
 * `/orders/counted` is a route, not an order.
 */
const PRIVATE_PATH =
  /\/(orders|checkouts(?:\/[a-z]{1,3})?|cart\/c)\/(?!counted\b)[^/?#\s]+/gi;

const maskPath = (text: string): string => text.replace(PRIVATE_PATH, "/$1/[id]");

/** A URL fit to send: no query string, fragment, or order or checkout id. */
export const scrubUrl = (url: string): string =>
  maskPath(url.replace(/[?#][\s\S]*$/, ""));

interface ExceptionFrame {
  filename?: string;
  abs_path?: string;
}

/** Inline scripts can inherit the full page URL, including sign-in parameters. */
export const scrubFrames = (event: {
  exception?: { values?: { stacktrace?: { frames?: ExceptionFrame[] } }[] };
}): void => {
  for (const exception of event.exception?.values ?? []) {
    for (const frame of exception.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = scrubUrl(frame.filename);
      if (frame.abs_path) frame.abs_path = scrubUrl(frame.abs_path);
    }
  }
};

/** Attributes that hold a URL: kept, without the query. */
const URL_KEYS = new Set(["url", "url.full", "http.url", "http.target", "url.path"]);

/** Attributes that hold a span's name, which can embed a URL: Next.js copies
 * "fetch GET https://…" into its own, query and all. */
const NAME_KEYS = new Set(["next.span_name"]);

/** Attributes dropped outright. */
const DROP_KEYS = new Set([
  "url.query",
  "url.fragment",
  "http.query",
  "http.fragment",
  "user_agent.original",
  "http.user_agent",
  "client.address",
  "http.client_ip",
  "net.peer.ip",
  "network.peer.address",
]);

const DROP_PREFIXES = ["http.request.header.", "http.response.header.", "user."];

const scrubData = (data: SpanData | undefined): void => {
  if (!data) return;
  for (const key of Object.keys(data)) {
    if (DROP_KEYS.has(key) || DROP_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      delete data[key];
      continue;
    }
    const value = data[key];
    if (typeof value !== "string") continue;
    if (URL_KEYS.has(key)) data[key] = scrubUrl(value);
    if (NAME_KEYS.has(key)) data[key] = scrubName(value);
  }
};

/**
 * An error report's trail of what came before it: requests and page changes
 * keep their address, without the query or a private id.
 */
export const scrubBreadcrumb = <B extends { data?: SpanData }>(breadcrumb: B): B => {
  const { data } = breadcrumb;
  scrubData(data);
  for (const key of ["from", "to"]) {
    const value = data?.[key];
    if (data && typeof value === "string") data[key] = scrubUrl(value);
  }
  return breadcrumb;
};

/**
 * Span names often embed the URL ("GET https://host/path?q=…"), so the query
 * and any id go from those too.
 */
export const scrubName = (name: string | undefined): string | undefined =>
  name === undefined ? undefined : maskPath(name.replace(/\?[^\s]*|#[^\s]*/g, ""));

export const scrubTransaction = <T extends TransactionLike>(event: T): T => {
  delete event.request;
  delete event.user;
  event.transaction = scrubName(event.transaction);
  scrubData(event.contexts?.trace?.data);
  for (const span of event.spans ?? []) {
    span.description = scrubName(span.description);
    scrubData(span.data);
  }
  // Sentry copies these onto transactions too, and the app's native layer adds
  // its own after `beforeBreadcrumb` has run.
  if (event.breadcrumbs)
    event.breadcrumbs = event.breadcrumbs
      .filter(({ category }) => category !== "console")
      .map(scrubBreadcrumb);
  return event;
};
