import { isNestedLine } from "@formulate/shopify";
import { NextResponse, type NextRequest } from "next/server";

import { checkoutReference } from "@/lib/checkout-reference";
import { getCart } from "@/lib/cart";
import { checkoutLines } from "@/lib/checkout-lines";

const headers = { "Cache-Control": "private, no-store" };

/**
 * Both the ordinary link and Hydrogen's default Shop Pay link land here.
 * Another tab can mutate the saved cart after the drawer rendered.
 */
export const GET = async (request: NextRequest) => {
  const cart = await getCart();
  const lines = cart ? await checkoutLines(cart) : [];
  if (
    !cart?.checkoutUrl ||
    checkoutReference(cart.id) !== request.nextUrl.searchParams.get("basket") ||
    !lines.length ||
    lines.reduce((sum, line) => sum + line.quantity, 0) !== cart.totalQuantity ||
    lines.some(
      (line) =>
        isNestedLine(line) &&
        (line.quantity < 1 || Number(line.cost.totalAmount.amount) !== 0),
    )
  ) {
    return new NextResponse(
      "We couldn't verify your cart. Go back and refresh your cart before checking out. Remove any unavailable gift.",
      { status: 409, headers },
    );
  }

  const checkout = new URL(cart.checkoutUrl);
  const params = request.nextUrl.searchParams;
  // A subscription may have been added since the express button appeared.
  if (
    params.get("payment") === "shop_pay" &&
    !lines.some((line) => line.sellingPlanAllocation)
  ) {
    checkout.searchParams.set("payment", "shop_pay");
    for (const name of ["source", "source_token", "channel"]) {
      const value = params.get(name);
      if (value) checkout.searchParams.set(name, value);
    }
  }
  return NextResponse.redirect(checkout, { status: 303, headers });
};
