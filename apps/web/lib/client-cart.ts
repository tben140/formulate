import type { Cart } from "@formulate/shopify";

// Both RSC props and Server Action results are serialised. Select fields here
// so extending the Storefront query cannot silently expose the cart key or buyer.
export const toClientCart = (cart: Cart) => ({
  checkoutUrl: cart.checkoutUrl,
  totalQuantity: cart.totalQuantity,
  cost: { subtotalAmount: cart.cost.subtotalAmount },
  lines: {
    nodes: cart.lines.nodes.map(
      ({ id, quantity, cost, merchandise, sellingPlanAllocation }) => ({
        id,
        quantity,
        cost: { totalAmount: cost.totalAmount },
        merchandise: {
          id: merchandise.id,
          title: merchandise.title,
          price: merchandise.price,
          image: merchandise.image ? { url: merchandise.image.url } : null,
          product: {
            title: merchandise.product.title,
            handle: merchandise.product.handle,
          },
        },
        sellingPlanAllocation: sellingPlanAllocation
          ? { sellingPlan: { name: sellingPlanAllocation.sellingPlan.name } }
          : null,
      }),
    ),
  },
});

export type ClientCart = ReturnType<typeof toClientCart>;
