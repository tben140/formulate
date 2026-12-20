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

export const addEligibleGift = async (
  cart: Cart,
  parentId: string | undefined,
  merchandiseId: string,
  requested: FormDataEntryValue | null,
): Promise<Cart | null> => {
  // Cards omit gift metadata. An empty field means the product page already found no gift.
  if (process.env.NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED !== "true") return cart;
  if (!parentId || requested === "") return cart;
  const lookup = await storefront.request(VariantFreeGiftsQuery, {
    ids: [merchandiseId],
  });
  if (!lookup.ok) return null;
  const node = lookup.data.nodes[0];
  if (!node || !("id" in node) || node.id !== merchandiseId) return cart;
  const gift = freeGiftFor(node.product, node);
  // An edited or stale form must not attach a full-price variant.
  if (!gift || (requested !== null && requested !== gift.id)) return cart;
  const line = giftLineToAdd(cart.lines.nodes, parentId, gift);
  if (!line) return cart;
  const result = await cartClient.addLines(cart.id, [line]);
  if (result.ok && result.data) return removeChargedGifts(result.data);
  // A timeout can race a successful write. Never authorise checkout from
  // the snapshot taken before the mutation, or retry a possibly applied gift.
  if (!result.ok && result.error.kind === "userError") return cart;
  if (!result.ok)
    console.error(`[cart] gift unconfirmed: ${describeError(result.error)}`);
  return null;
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
