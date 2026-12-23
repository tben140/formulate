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

/** Lines in one page of a cart (CartFields in packages/shopify). */
const CART_PAGE = 100;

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
  if (requested === "") return none;
  // A cart returns its first 100 lines, so in a fuller one the product can be
  // there and unseen, perhaps with its gift. That's reported below as unconfirmed.
  if (!parentId && cart.lines.nodes.length < CART_PAGE) return none;
  const owed = await giftOwed(merchandiseId, requested);
  if (!owed.known) return { status: "unconfirmed" };
  if (!owed.gift) return none;
  if (!parentId) return { status: "unconfirmed" };
  const line = giftLineToAdd(cart.lines.nodes, parentId, owed.gift);
  if (!line) return none;
  return writeGift(cart, parentId, line);
};

type GiftOwed =
  | { readonly known: true; readonly gift: ReturnType<typeof freeGiftFor> }
  | { readonly known: false };

/** The gift this variant comes with, if it's the one the form asked for. */
const giftOwed = async (
  merchandiseId: string,
  requested: FormDataEntryValue | null,
): Promise<GiftOwed> => {
  const lookup = await storefront.request(VariantFreeGiftsQuery, {
    ids: [merchandiseId],
  });
  if (!lookup.ok) return { known: false };
  const node = lookup.data.nodes[0];
  if (!node || !("id" in node) || node.id !== merchandiseId)
    return { known: true, gift: null };
  const gift = freeGiftFor(node.product, node);
  // An edited or stale form must not attach a full-price variant.
  const stale = requested !== null && requested !== gift?.id;
  return { known: true, gift: stale ? null : gift };
};

const writeGift = async (
  cart: Cart,
  parentId: string,
  line: NonNullable<ReturnType<typeof giftLineToAdd>>,
): Promise<GiftOutcome> => {
  const result = await cartClient.addLines(cart.id, [line]);
  if (result.ok) {
    if (!result.data) return { status: "unconfirmed" };
    const { cart: updated, cleaned } = await removeChargedGifts(result.data);
    if (!cleaned) return { status: "unconfirmed" };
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
  return (await removeChargedGifts(current.data)).cart;
};

/** `cleaned` is false when a charged gift is still in the cart. */
const removeChargedGifts = async (
  updated: Cart,
): Promise<{ readonly cart: Cart; readonly cleaned: boolean }> => {
  // Nesting controls removal. Only the discount Function makes the gift free.
  const charged = updated.lines.nodes.filter(
    (item) =>
      isNestedLine(item) &&
      (item.quantity < 1 || Number(item.cost.totalAmount.amount) !== 0),
  );
  if (!charged.length) return { cart: updated, cleaned: true };
  const removed = await cartClient.removeLines(
    updated.id,
    charged.map((item) => item.id),
  );
  return removed.ok && removed.data
    ? { cart: removed.data, cleaned: true }
    : { cart: updated, cleaned: false };
};
