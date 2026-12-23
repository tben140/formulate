import { isPolicyHandle, orderGid, withoutEmptyFilters } from "@formulate/shopify";
import { NextResponse, type NextRequest } from "next/server";

import { requestOrigin, signInRedirect } from "@/lib/customer-account";

// After the shell starts streaming, a redirect needs client JavaScript and
// notFound() can no longer set the HTTP status. Decide both before rendering.
const allowedPolicy = (segment: string) => {
  try {
    return isPolicyHandle(decodeURIComponent(segment));
  } catch (error) {
    if (error instanceof URIError) return false;
    throw error;
  }
};

const accountPage = (request: NextRequest) => {
  const { pathname, searchParams, origin } = request.nextUrl;
  // A link inside the app fetches the page ("empty"). Redirecting that would
  // send the fetch on to Shopify, which refuses it; the page's own guard makes
  // the browser navigate instead.
  const isFetch = request.headers.get("sec-fetch-dest") === "empty";
  const isRead = request.method === "GET" || request.method === "HEAD";
  // A failed sign-in explains itself rather than trying again, and an order
  // address that can't exist says so whoever asks.
  const order = /^\/account\/orders\/([^/]+)$/.exec(pathname);
  const explains = order ? !orderGid(order[1] ?? "") : searchParams.has("error");
  if (isFetch || !isRead || explains) return NextResponse.next();
  const to = signInRedirect(request.cookies, pathname);
  if (!to) return NextResponse.next();
  return NextResponse.redirect(new URL(to, requestOrigin(request.headers, origin)));
};

export const proxy = (request: NextRequest) => {
  const url = request.nextUrl.clone();
  if (url.pathname.startsWith("/policies/")) {
    const handle = url.pathname.split("/")[2] ?? "";
    if (allowedPolicy(handle)) return NextResponse.next();
    return NextResponse.rewrite(new URL("/policy-not-found", request.url), {
      status: 404,
    });
  }

  if (url.pathname.startsWith("/account")) return accountPage(request);

  // Plain GET forms submit untouched price fields as empty strings.
  const tidy = withoutEmptyFilters(url.searchParams);
  if (!tidy) return NextResponse.next();
  url.search = tidy.toString();
  return NextResponse.redirect(url);
};

export const config = {
  matcher: [
    "/policies/:handle",
    "/account",
    "/account/orders/:id",
    "/collections/:handle",
    "/search",
  ],
};
