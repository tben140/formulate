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
  updateLines: jest.fn(),
  removeAttributes: jest.fn(),
  setBuyerIdentity: jest.fn(),
};
let mockConsent = "granted";

jest.mock("@formulate/shopify", () => ({
  ...jest.requireActual("@formulate/shopify"),
  createCartClient: () => mockClient,
}));
jest.mock("./storefront", () => ({ storefront: {} }));
jest.mock("./klaviyo", () => ({ readIdentifiedEmail: () => null }));
// As the real one: the visitor id exists only with consent.
jest.mock("./product-analytics", () => ({
  analyticsDistinctId: () => (mockConsent === "granted" ? "visitor-1" : null),
}));
// Loaded after the mocks above: use-cart creates its cart client when it loads,
// and a hoisted import would run before mockClient exists.
const { useAddToCart, useCart, useOptimisticCart, useUpdateCartLine } =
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
  lines: { id: string; quantity: number; merchandise?: { id: string } }[] = [
    { id: "line-1", quantity: 1 },
  ],
) => ({
  id: CART_ID,
  totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
  cost: { subtotalAmount: money("16.00"), totalAmount: money("16.00") },
  lines: {
    nodes: lines.map((line) => ({ ...line, cost: { totalAmount: money("16.00") } })),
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

beforeEach(() => {
  for (const fn of Object.values(mockClient)) fn.mockReset();
  mockConsent = "granted";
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

describe("useUpdateCartLine", () => {
  it("says why when stock cut the change short, until a change lands in full", async () => {
    await writeCartId(CART_ID);
    const holding = (quantity: number) => ({
      ok: true,
      data: cart([{ id: "line-1", quantity, merchandise: { id: "v1" } }]),
    });
    const { result } = await renderHook(() => useUpdateCartLine(CART_ID), {
      wrapper: wrapper(),
    });

    mockClient.updateLines.mockResolvedValue(holding(3));
    await act(async () => {
      await result.current.mutateAsync({ lineId: "line-1", quantity: 4 });
    });
    expect(result.current.lineNotice).toBe(
      "Only 3 are available, and all 3 are in your cart.",
    );
    expect(result.current.lineError).toBeNull();

    mockClient.updateLines.mockResolvedValue(holding(2));
    await act(async () => {
      await result.current.mutateAsync({ lineId: "line-1", quantity: 2 });
    });
    expect(result.current.lineNotice).toBeNull();
  });

  it("drops the notice with its cart, so the next cart doesn't show it", async () => {
    await writeCartId(CART_ID);
    mockClient.updateLines.mockResolvedValue({
      ok: true,
      data: cart([{ id: "line-1", quantity: 3, merchandise: { id: "v1" } }]),
    });
    const { result, rerender } = await renderHook(
      ({ id }: { id: string | undefined }) => useUpdateCartLine(id),
      { wrapper: wrapper(), initialProps: { id: CART_ID as string | undefined } },
    );
    await act(async () => {
      await result.current.mutateAsync({ lineId: "line-1", quantity: 4 });
    });
    expect(result.current.lineNotice).not.toBeNull();

    // Checked out: no cart.
    await rerender({ id: undefined });
    expect(result.current.lineNotice).toBeNull();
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
      () => ({ optimistic: useOptimisticCart(), update: useUpdateCartLine(CART_ID) }),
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
