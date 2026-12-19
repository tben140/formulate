import { clearCartId, readCartId, writeCartId } from "./cart-storage";

const CART_ID =
  "gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr?key=15dc779d89b2b104786f1e37e5046250";

describe("cart id storage", () => {
  it("is empty until a cart is made", async () => {
    expect(await readCartId()).toBeNull();
  });

  it("round-trips, and clears", async () => {
    await writeCartId(CART_ID);
    expect(await readCartId()).toBe(CART_ID);
    await clearCartId();
    expect(await readCartId()).toBeNull();
  });

  it("ignores a stored id that's missing its key, rather than reusing it", async () => {
    await writeCartId("gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr");
    expect(await readCartId()).toBeNull();
  });
});
