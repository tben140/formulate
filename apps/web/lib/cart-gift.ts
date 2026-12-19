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
): Promise<Cart> => {
  // Cards omit gift metadata. An empty field means the product page already found no gift.
  if (!parentId || requested === "") return cart;
  const lookup = await storefront.request(VariantFreeGiftsQuery, {
    ids: [merchandiseId],
  });
  const node = lookup.ok ? lookup.data.nodes[0] : null;
  if (!node || !("id" in node) || node.id !== merchandiseId) return cart;
  const gift = freeGiftFor(node.product, node);
  // An edited or stale form must not attach a full-price variant.
  if (!gift || (requested !== null && requested !== gift.id)) return cart;
  const line = giftLineToAdd(cart.lines.nodes, parentId, gift);
  if (!line) return cart;
  const result = await cartClient.addLines(cart.id, [line]);
  if (result.ok) {
    return removeChargedGifts(result.data ?? cart);
  }
  console.error(`[cart] gift not added: ${describeError(result.error)}`);
  return cart;
};

const removeChargedGifts = async (updated: Cart): Promise<Cart> => {
  // Nesting controls removal. Only the discount Function makes the gift free.
  const charged = updated.lines.nodes.filter(
    (item) => isNestedLine(item) && Number(item.cost.totalAmount.amount) !== 0,
  );
  if (!charged.length) return updated;
  const removed = await cartClient.removeLines(
    updated.id,
    charged.map((item) => item.id),
  );
  return removed.ok && removed.data ? removed.data : updated;
};
