import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { readCartId, writeCartId } from "./cart-storage";

/**
 * The app's cart hooks against a stubbed Storefront cart client and the
 * in-memory secure store (test/setup.ts). The cart has never been tested
 * anywhere else: on the web build Playwright runs, secure storage doesn't work.
 */

const mockClient = {
  get: jest.fn(),
  addLinesOrCreate: jest.fn(),
  addLines: jest.fn(),
  removeLines: jest.fn(),
  updateLines: jest.fn(),
  removeAttributes: jest.fn(),
  setBuyerIdentity: jest.fn(),
};
let mockConsent = "granted";

jest.mock("@formulate/shopify", () => ({
  ...jest.requireActual("@formulate/shopify"),
  createCartClient: () => mockClient,
}));
const mockRequest = jest.fn();
jest.mock("./storefront", () => ({
  storefront: { request: (...args: unknown[]) => mockRequest(...args) },
}));
jest.mock("./klaviyo", () => ({ readIdentifiedEmail: () => null }));
// As the real one: the visitor id exists only with consent.
jest.mock("./product-analytics", () => ({
  analyticsDistinctId: () => (mockConsent === "granted" ? "visitor-1" : null),
}));
// Loaded after the mocks above: use-cart creates its cart client when it loads,
// and a hoisted import would run before mockClient exists.
const { useAddToCart, useCart, useClearCart, useOptimisticCart, useUpdateCartLine } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("./use-cart") as typeof import("./use-cart");

jest.mock("./tracking-consent", () => ({
  trackingConsent: () => mockConsent,
  subscribeToTrackingConsent: () => () => {},
}));

const CART_ID =
  "gid://shopify/Cart/hWNFJdtNYMY5SR85qnjLSobr?key=15dc779d89b2b104786f1e37e5046250";
const money = (amount: string) => ({ amount, currencyCode: "GBP" });
const cart = (
  lines: { id: string; quantity: number }[] = [{ id: "line-1", quantity: 1 }],
) => ({
  id: CART_ID,
  totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
  cost: { subtotalAmount: money("16.00"), totalAmount: money("16.00") },
  lines: {
    nodes: lines.map((line) => ({
      ...line,
      merchandise: { id: "gid://shopify/ProductVariant/1", product: { handle: "whey" } },
      cost: { totalAmount: money("16.00") },
    })),
  },
});

const wrapper = () => {
  const client = new QueryClient({
    // No garbage-collection timers, so Jest exits when the tests finish.
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return Wrapper;
};

// Off unless a test turns it on, whatever this machine's environment says.
const giftFlag = process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED;

beforeEach(() => {
  for (const fn of Object.values(mockClient)) fn.mockReset();
  mockConsent = "granted";
  delete process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED;
});

afterAll(() => {
  if (giftFlag !== undefined) process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED = giftFlag;
});

describe("useCart", () => {
  it("is null with no stored cart, without asking Shopify", async () => {
    const { result } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(mockClient.get).not.toHaveBeenCalled();
  });

  it("forgets a cart Shopify no longer has (after checkout)", async () => {
    await writeCartId(CART_ID);
    mockClient.get.mockResolvedValue({ ok: true, data: null });
    const { result } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(await readCartId()).toBeNull();
  });

  it("keeps the stored cart on a Storefront failure, and says so in shopper words", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await writeCartId(CART_ID);
    mockClient.get.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "x", cause: null },
    });
    const { result } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).not.toMatch(/network|x$/);
    expect(await readCartId()).toBe(CART_ID);
  });

  it("⚠️ strips analytics attributes from the cart once the shopper declines", async () => {
    mockConsent = "denied";
    await writeCartId(CART_ID);
    mockClient.get.mockResolvedValue({ ok: true, data: cart() });
    mockClient.removeAttributes.mockResolvedValue({ ok: true, data: cart() });
    const { result } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockClient.removeAttributes).toHaveBeenCalled();
  });
});

describe("useAddToCart", () => {
  it("creates a cart, stores its id, and tags it with the visitor id after consent", async () => {
    mockClient.addLinesOrCreate.mockResolvedValue({ result: { ok: true, data: cart() } });
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync({ merchandiseId: "v1", quantity: 1 });
    });
    expect(await readCartId()).toBe(CART_ID);
    const call = mockClient.addLinesOrCreate.mock.calls[0][0];
    expect(call.cartId).toBeNull();
    expect(call.attributes).toBeDefined();
  });

  it("⚠️ doesn't tag a new cart without consent, and asks Shopify to drop old tags", async () => {
    mockConsent = "unset";
    mockClient.addLinesOrCreate.mockResolvedValue({ result: { ok: true, data: cart() } });
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    await act(async () => {
      await result.current.mutateAsync({ merchandiseId: "v1", quantity: 1 });
    });
    const call = mockClient.addLinesOrCreate.mock.calls[0][0];
    expect(call).not.toHaveProperty("attributes");
    expect(call.removeAttributes).toBeDefined();
  });

  it("clears a stored cart Shopify says is gone, and reports the failure", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await writeCartId(CART_ID);
    mockClient.addLinesOrCreate.mockResolvedValue({
      result: { ok: false, error: { kind: "network", message: "x", cause: null } },
      storedCartGone: true,
    });
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ merchandiseId: "v1", quantity: 1 }),
      ).rejects.toThrow();
    });
    expect(await readCartId()).toBeNull();
  });
});

describe("adds and checkouts in turn", () => {
  const add = { merchandiseId: "gid://shopify/ProductVariant/1", quantity: 1 };

  it("⚠️ puts two first adds, tapped together, in one cart", async () => {
    mockClient.addLinesOrCreate.mockResolvedValue({ result: { ok: true, data: cart() } });
    // Two rows, so two hooks, sharing the app's one query client.
    const { result } = await renderHook(() => [useAddToCart(), useAddToCart()] as const, {
      wrapper: wrapper(),
    });
    await act(async () => {
      await Promise.all(result.current.map((row) => row.mutateAsync(add)));
    });
    const ids = mockClient.addLinesOrCreate.mock.calls.map(([call]) => call.cartId);
    expect(ids).toEqual([null, CART_ID]);
  });

  it("⚠️ clears only the cart that was bought", async () => {
    await writeCartId(CART_ID);
    const { result } = await renderHook(() => useClearCart(), { wrapper: wrapper() });
    await act(async () => void (await result.current.mutateAsync("an-older-cart")));
    expect(await readCartId()).toBe(CART_ID);
    await act(async () => void (await result.current.mutateAsync(CART_ID)));
    expect(await readCartId()).toBeNull();
  });
});

describe("useAddToCart with a free gift", () => {
  const GIFT = "gid://shopify/ProductVariant/9";
  const product = cart().lines.nodes[0];
  const gift = (amount: string) => ({
    ...product,
    id: "line-gift",
    merchandise: { id: GIFT, product: { handle: "shaker" } },
    parentRelationship: { parent: { id: "line-1" } },
    cost: { totalAmount: money(amount) },
  });
  const withLines = (...nodes: unknown[]) => ({
    ok: true,
    data: { ...cart(), lines: { nodes } },
  });
  const add = async () => {
    mockClient.addLinesOrCreate.mockResolvedValue({
      result: { ok: true, data: cart() },
      storedCartGone: false,
    });
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    let added: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
    await act(async () => {
      added = await result.current.mutateAsync({
        merchandiseId: "gid://shopify/ProductVariant/1",
        quantity: 1,
        giftId: GIFT,
      });
    });
    return added;
  };

  it("says nothing when the gift is there and free", async () => {
    mockClient.addLines.mockResolvedValue(withLines(product, gift("0.00")));
    const added = await add();
    expect(added?.giftNotice).toBeUndefined();
    expect(added?.cart.lines.nodes).toHaveLength(2);
  });

  it("⚠️ takes off a gift the shopper would pay for, and says so", async () => {
    mockClient.addLines.mockResolvedValue(withLines(product, gift("8.00")));
    mockClient.removeLines.mockResolvedValue(withLines(product));
    const added = await add();
    expect(mockClient.removeLines).toHaveBeenCalledWith(CART_ID, ["line-gift"]);
    expect(added?.giftNotice).toBe("Product added. We couldn't add your free gift.");
    expect(added?.cart.lines.nodes).toHaveLength(1);
  });

  it("says so when stock left the gift's line empty", async () => {
    mockClient.addLines.mockResolvedValue(
      withLines(product, { ...gift("0.00"), quantity: 0 }),
    );
    mockClient.removeLines.mockResolvedValue(withLines(product));
    expect((await add())?.giftNotice).toBe(
      "Product added. We couldn't add your free gift.",
    );
  });

  it("looks the gift up for an add that doesn't name one, once verified", async () => {
    const variantId = "gid://shopify/ProductVariant/1";
    const freeGift = {
      reference: { id: GIFT, availableForSale: true, product: { title: "Shaker" } },
    };
    mockRequest.mockResolvedValue({
      ok: true,
      data: { nodes: [{ id: variantId, freeGift: null, product: { freeGift } }] },
    });
    mockClient.addLinesOrCreate.mockResolvedValue({ result: { ok: true, data: cart() } });
    mockClient.addLines.mockResolvedValue(withLines(product, gift("0.00")));
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    const quickAdd = () =>
      act(async () => {
        await result.current.mutateAsync({ merchandiseId: variantId, quantity: 1 });
      });

    await quickAdd();
    expect(mockRequest).not.toHaveBeenCalled();

    process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED = "true";
    await quickAdd();
    expect(mockClient.addLines).toHaveBeenCalledWith(CART_ID, [
      { merchandiseId: GIFT, quantity: 1, parent: { lineId: "line-1" } },
    ]);
  });

  it("⚠️ tries again when a charged gift couldn't be taken off", async () => {
    mockClient.addLines.mockResolvedValue(withLines(product, gift("8.00")));
    const failed = { ok: false, error: { kind: "network", message: "timeout" } };
    mockClient.removeLines.mockResolvedValue(failed);
    const added = await add();
    expect(added?.giftNotice).toMatch(/couldn't confirm the gift/);
    expect(added?.giftInDoubt).toBe(true);

    // The cart read that follows, and any later one, clears it.
    mockClient.get.mockResolvedValue(withLines(product, gift("8.00")));
    mockClient.removeLines.mockResolvedValue(withLines(product));
    const { result } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.lines.nodes).toHaveLength(1));

    // Until it can, the cart still shows, with the gift in it.
    mockClient.removeLines.mockResolvedValue(failed);
    const { result: stuck } = await renderHook(() => useCart(), { wrapper: wrapper() });
    await waitFor(() => expect(stuck.current.data?.lines.nodes).toHaveLength(2));
  });

  it("⚠️ takes off a charged gift the line already had", async () => {
    mockClient.removeLines.mockResolvedValue(withLines(product));
    mockClient.addLinesOrCreate.mockResolvedValue({
      result: withLines(product, gift("8.00")),
    });
    const { result } = await renderHook(() => useAddToCart(), { wrapper: wrapper() });
    await act(async () => {
      const added = await result.current.mutateAsync({
        merchandiseId: "gid://shopify/ProductVariant/1",
        quantity: 1,
        giftId: GIFT,
      });
      expect(added.cart.lines.nodes).toHaveLength(1);
      expect(added.giftNotice).toBe("Product added. We couldn't add your free gift.");
    });
    expect(mockClient.addLines).not.toHaveBeenCalled();
  });

  it("⚠️ keeps a new add on screen when a slower read answers after it", async () => {
    let takenOff = (_: unknown) => {};
    mockClient.get.mockResolvedValue(withLines(product, gift("8.00")));
    mockClient.removeLines.mockReturnValue(new Promise((done) => (takenOff = done)));
    const added = { ...product, id: "line-2" };
    mockClient.addLinesOrCreate.mockResolvedValue({ result: withLines(product, added) });
    await writeCartId(CART_ID);
    const { result } = await renderHook(
      () => ({ cart: useCart(), add: useAddToCart() }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(mockClient.removeLines).toHaveBeenCalled());
    await act(async () => {
      await result.current.add.mutateAsync({
        merchandiseId: "gid://shopify/ProductVariant/1",
        quantity: 1,
        giftId: null,
      });
      takenOff(withLines(product));
    });
    expect(result.current.cart.data?.lines.nodes).toHaveLength(2);
  });

  it("keeps the product and says so when Shopify refuses the gift", async () => {
    mockClient.addLines.mockResolvedValue({
      ok: false,
      error: { kind: "userError", messages: ["Sold out"] },
    });
    expect((await add())?.giftNotice).toBe(
      "Product added. We couldn't add your free gift.",
    );
  });

  it("reads the cart again when it can't tell whether the gift went in", async () => {
    mockClient.addLines.mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "timeout" },
    });
    const added = await add();
    expect(added?.giftNotice).toMatch(/couldn't confirm the gift/);
    expect(added?.giftInDoubt).toBe(true);
  });

  it("⚠️ shows the product at once when its gift is in doubt and the cart can't be read", async () => {
    const failed = { ok: false, error: { kind: "network", message: "timeout" } };
    mockClient.addLines.mockResolvedValue(failed);
    mockClient.get.mockResolvedValue(failed);
    mockClient.addLinesOrCreate.mockResolvedValue({ result: withLines(product) });
    const { result } = await renderHook(
      () => ({ cart: useCart(), add: useAddToCart() }),
      { wrapper: wrapper() },
    );
    await act(async () => {
      await result.current.add.mutateAsync({
        merchandiseId: "gid://shopify/ProductVariant/1",
        quantity: 1,
        giftId: GIFT,
      });
    });
    await waitFor(() => expect(result.current.cart.data?.lines.nodes).toHaveLength(1));
  });
});

describe("useOptimisticCart", () => {
  it("shows a quantity change before Shopify answers", async () => {
    await writeCartId(CART_ID);
    mockClient.get.mockResolvedValue({
      ok: true,
      data: cart([{ id: "line-1", quantity: 1 }]),
    });
    mockClient.updateLines.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(
      () => ({ optimistic: useOptimisticCart(), update: useUpdateCartLine() }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.optimistic.cart).not.toBeNull());
    await act(async () => {
      result.current.update.mutate({ lineId: "line-1", quantity: 3 });
    });
    await waitFor(() => expect(result.current.optimistic.busy.has("line-1")).toBe(true));
    expect(result.current.optimistic.cart?.lines.nodes[0]?.quantity).toBe(3);
  });
});
