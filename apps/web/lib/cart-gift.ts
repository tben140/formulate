import {
  describeError,
  freeGiftFor,
  giftLineToAdd,
  isNestedLine,
  VariantFreeGiftsQuery,
  type Cart,
} from "@formulate/shopify";
import { cartClient } from "@/lib/cart";
import { storefront } from "@/lib/storefront";

/**
 * `none`: nothing to add, or it was added. `rejected`: the shopper was due a
 * gift and the cart doesn't have it. `unconfirmed`: we can't tell, so the cart
 * from before the write must not be trusted.
 */
type GiftOutcome =
  | { readonly status: "none" | "rejected"; readonly cart: Cart }
  | { readonly status: "unconfirmed" };

export const addEligibleGift = async (
  cart: Cart,
  parentId: string | undefined,
  merchandiseId: string,
  requested: FormDataEntryValue | null,
): Promise<GiftOutcome> => {
  const none = { status: "none", cart } as const;
  // Cards omit gift metadata. An empty field means the product page already found no gift.
  if (process.env.NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED !== "true") return none;
  if (!parentId || requested === "") return none;
  const lookup = await storefront.request(VariantFreeGiftsQuery, {
    ids: [merchandiseId],
  });
  if (!lookup.ok) return { status: "unconfirmed" };
  const node = lookup.data.nodes[0];
  if (!node || !("id" in node) || node.id !== merchandiseId) return none;
  const gift = freeGiftFor(node.product, node);
  // An edited or stale form must not attach a full-price variant.
  if (!gift || (requested !== null && requested !== gift.id)) return none;
  const line = giftLineToAdd(cart.lines.nodes, parentId, gift);
  if (!line) return none;
  return writeGift(cart, parentId, line);
};

const writeGift = async (
  cart: Cart,
  parentId: string,
  line: NonNullable<ReturnType<typeof giftLineToAdd>>,
): Promise<GiftOutcome> => {
  const result = await cartClient.addLines(cart.id, [line]);
  if (result.ok) {
    if (!result.data) return { status: "unconfirmed" };
    const updated = await removeChargedGifts(result.data);
    // Still to add: Shopify left it out, or it was charged for and removed.
    const missing = giftLineToAdd(updated.lines.nodes, parentId, {
      id: line.merchandiseId,
    });
    return { status: missing ? "rejected" : "none", cart: updated };
  }
  console.error(`[cart] gift not added: ${describeError(result.error)}`);
  // A timeout can race a successful write. Never authorise checkout from
  // the snapshot taken before the mutation, or retry a possibly applied gift.
  return result.error.kind === "userError"
    ? { status: "rejected", cart }
    : { status: "unconfirmed" };
};

export const refreshGiftCart = async (id: string): Promise<Cart | null> => {
  const current = await cartClient.get(id);
  if (!current.ok || !current.data) return null;
  return removeChargedGifts(current.data);
};

const removeChargedGifts = async (updated: Cart): Promise<Cart> => {
  // Nesting controls removal. Only the discount Function makes the gift free.
  const charged = updated.lines.nodes.filter(
    (item) =>
      isNestedLine(item) &&
      (item.quantity < 1 || Number(item.cost.totalAmount.amount) !== 0),
  );
  if (!charged.length) return updated;
  const removed = await cartClient.removeLines(
    updated.id,
    charged.map((item) => item.id),
  );
  return removed.ok && removed.data ? removed.data : updated;
};
