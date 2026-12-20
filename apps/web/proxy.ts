import { isPolicyHandle, withoutEmptyFilters } from "@formulate/shopify";
import { NextResponse, type NextRequest } from "next/server";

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

export const proxy = (request: NextRequest) => {
  const url = request.nextUrl.clone();
  if (url.pathname.startsWith("/policies/")) {
    const handle = url.pathname.split("/")[2] ?? "";
    if (allowedPolicy(handle)) return NextResponse.next();
    return NextResponse.rewrite(new URL("/policy-not-found", request.url), {
      status: 404,
    });
  }

  // Plain GET forms submit untouched price fields as empty strings.
  const tidy = withoutEmptyFilters(url.searchParams);
  if (!tidy) return NextResponse.next();
  url.search = tidy.toString();
  return NextResponse.redirect(url);
};

export const config = {
  matcher: ["/policies/:handle", "/collections/:handle", "/search"],
};
