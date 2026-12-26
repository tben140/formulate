import { graphql } from "./generated";

/**
 * Every Storefront query the apps use, in one place.
 *
 * These are written with the generated `graphql()` helper so codegen can infer
 * exact result and variable types per operation. Codegen runs with
 * `documentMode: "string"`, so what ships at runtime is a plain string with
 * phantom types attached — no `graphql` package in either app's bundle.
 */

export const CollectionProductsQuery = graphql(`
  query CollectionProducts(
    $handle: String!
    $first: Int
    $after: String
    $last: Int
    $before: String
    $filters: [ProductFilter!]
    $sortKey: ProductCollectionSortKeys = COLLECTION_DEFAULT
    $reverse: Boolean = false
  ) {
    collection(handle: $handle) {
      id
      title
      description
      seo {
        title
        description
      }
      # COLLECTION_DEFAULT (the variable's default) is the merchant's configured
      # sort for this collection, the same order Liquid's collection.products
      # uses, so the three surfaces agree (SHO-111). A shopper's choice of sort
      # replaces it: see collectionSort in src/listing.ts.
      # Cursor paging (SHO-43): first/after forward, last/before back. See
      # src/pagination.ts for how the URL maps onto these.
      products(
        first: $first
        after: $after
        last: $last
        before: $before
        sortKey: $sortKey
        reverse: $reverse
        filters: $filters
      ) {
        pageInfo {
          hasNextPage
          hasPreviousPage
          startCursor
          endCursor
        }
        # The filters Search & Discovery offers for this collection, with counts
        # for the current selection. See src/filters.ts.
        filters {
          ...FilterFields
        }
        # The same card everywhere: stars, saving and quick add included.
        nodes {
          ...ProductCardFields
        }
      }
    }
  }
`);

export const ProductByHandleQuery = graphql(`
  query ProductByHandle($handle: String!) {
    product(handle: $handle) {
      # Its free gift (custom.free_gift), added nested under it in the cart
      # (free-gift.ts). A variant's own overrides it.
      freeGift: metafield(namespace: "custom", key: "free_gift") {
        reference {
          ... on ProductVariant {
            id
            availableForSale
            product {
              title
            }
            image {
              url
              altText
            }
          }
        }
      }
      id
      handle
      title
      # A one-line summary shown under the title on every product page: the
      # standard "Product subtitle" metafield, set per product in the admin.
      subtitle: metafield(namespace: "descriptors", key: "subtitle") {
        value
      }
      # Standard review metafields (see ProductCardFields and reviews.ts).
      rating: metafield(namespace: "reviews", key: "rating") {
        value
      }
      ratingCount: metafield(namespace: "reviews", key: "rating_count") {
        value
      }
      description
      # The formatted description, for the product page. The plain one above
      # is for search engines and the Klaviyo payload.
      descriptionHtml
      # The merchant's search-engine overrides from the admin. Either can be
      # null, in which case apps/web falls back to the title and description.
      seo {
        title
        description
      }
      # Aliased so it can't collide with other fields reading collections: the
      # breadcrumb picks the first of these that's in the navigation menu.
      breadcrumbCollections: collections(first: 20) {
        nodes {
          handle
          title
        }
      }
      # Both exist for the Klaviyo payload, which must match what the theme's
      # app embed already emits — see packages/analytics/src/events.ts.
      vendor
      # Klaviyo Categories. Sorted by title in events.ts, because this comes
      # back in creation order and the theme's list is alphabetical. SHO-126.
      collections(first: 50) {
        nodes {
          title
        }
      }
      compareAtPriceRange {
        minVariantPrice {
          amount
          currencyCode
        }
      }
      featuredImage {
        url
        altText
        width
        height
      }
      # GALLERY_LIMIT in gallery.ts: the product page shows up to ten.
      images(first: 10) {
        nodes {
          url
          altText
          width
          height
        }
      }
      priceRange {
        minVariantPrice {
          amount
          currencyCode
        }
      }
      # The option axes, in the merchant's order. Drives which pickers render
      # and in what sequence — do not derive this from the variants, which have
      # no defined ordering.
      options {
        name
        optionValues {
          name
          # Set per value in the admin (a colour or an image). Values with
          # one render as swatches rather than pills.
          swatch {
            color
            image {
              previewImage {
                url
              }
            }
          }
        }
      }
      # Selling plans as declared on the PRODUCT. Read this only to know which
      # groups exist and who owns them; what a given variant can actually be
      # bought on is sellingPlanAllocations below, which is a smaller set.
      sellingPlanGroups(first: 10) {
        nodes {
          name
          appName
          options {
            name
            values
          }
          # Needed to map an allocation back to its group. An allocation names
          # only its plan, so without these ids there is no way to tell which
          # of a variant's plans belong to an app-managed group — and the
          # appName filter becomes unusable.
          #
          # NB: no backticks anywhere in this document. These queries live in
          # JS template literals, so a backtick silently ends the string and
          # the file stops parsing.
          sellingPlans(first: 20) {
            nodes {
              id
            }
          }
        }
      }
      variants(first: 100) {
        pageInfo {
          hasNextPage
        }
        nodes {
          id
          title
          availableForSale
          freeGift: metafield(namespace: "custom", key: "free_gift") {
            reference {
              ... on ProductVariant {
                id
                availableForSale
                product {
                  title
                }
                image {
                  url
                  altText
                }
              }
            }
          }
          # For the Product structured data on apps/web. Can be null.
          sku
          selectedOptions {
            name
            value
          }
          price {
            amount
            currencyCode
          }
          compareAtPrice {
            amount
            currencyCode
          }
          image {
            url
            altText
            width
            height
          }
          # The authoritative list of plans purchasable for THIS variant, with
          # the price each one charges. Never compute a subscription price by
          # discounting price yourself — the adjustment is Shopify's to apply.
          sellingPlanAllocations(first: 10) {
            pageInfo {
              hasNextPage
            }
            nodes {
              sellingPlan {
                id
                name
                # Recharge's "Order Frequency and Unit" ("60-day"): how much
                # each delivery holds (deliveryQuote in subscribe-and-save.ts).
                options {
                  name
                  value
                }
              }
              priceAdjustments {
                price {
                  amount
                  currencyCode
                }
                # Differs from price only on a prepaid plan (isPrepaid).
                perDeliveryPrice {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
    }
    # Swatch colours for option values Shopify gives no swatch, such as
    # flavours (option-colours.ts).
    shop {
      optionColours: metafield(namespace: "double_helix", key: "option_colours") {
        value
      }
    }
  }
`);

/* -------------------------------------------------------------------------- */
/*  Search & Discovery                                                         */
/* -------------------------------------------------------------------------- */

/**
 * A filter as Shopify's Search & Discovery app configures it. Which filters
 * exist (availability, price, options, metafields...) is set in that app, not
 * here; `src/filters.ts` turns them into URL state and back.
 */
export const FilterFields = graphql(`
  fragment FilterFields on Filter {
    id
    label
    type
    values {
      id
      label
      count
      input
    }
  }
`);

/** The fields a product card needs, shared by search and recommendations. */
export const ProductCardFields = graphql(`
  fragment ProductCardFields on Product {
    id
    handle
    title
    featuredImage {
      url
      altText
      width
      height
    }
    priceRange {
      minVariantPrice {
        amount
        currencyCode
      }
    }
    # Shopify's standard review metafields, kept in sync by the reviews app
    # (Judge.me). Null until a product has reviews. See reviews.ts.
    rating: metafield(namespace: "reviews", key: "rating") {
      value
    }
    ratingCount: metafield(namespace: "reviews", key: "rating_count") {
      value
    }
    # Sold only by subscription: no quick add (card-offer.ts).
    requiresSellingPlan
    # Which plans an app owns, so the card's saving is one the product page
    # actually offers (purchasableAllocations in product-selection.ts).
    sellingPlanGroups(first: 5) {
      nodes {
        appName
        sellingPlans(first: 10) {
          nodes {
            id
          }
        }
      }
    }
    # For the card's subscription saving and quick add (card-offer.ts): two
    # variants say whether there's more than one. Suppress the saving if
    # unseen siblings could change which packs qualify.
    variants(first: 2) {
      pageInfo {
        hasNextPage
      }
      nodes {
        id
        availableForSale
        price {
          amount
          currencyCode
        }
        selectedOptions {
          name
          value
        }
        sellingPlanAllocations(first: 5) {
          pageInfo {
            hasNextPage
          }
          nodes {
            sellingPlan {
              id
              options {
                name
                value
              }
            }
            priceAdjustments {
              price {
                amount
                currencyCode
              }
              # Differs from price only on a prepaid plan (isPrepaid).
              perDeliveryPrice {
                amount
                currencyCode
              }
            }
          }
        }
      }
    }
  }
`);

/**
 * Full search, as Search & Discovery tunes it (synonyms, boosts). Products
 * only for now; `productFilters` are the filters for these results.
 */
export const SearchProductsQuery = graphql(`
  query SearchProducts(
    $query: String!
    $first: Int
    $after: String
    $last: Int
    $before: String
    $filters: [ProductFilter!]
  ) {
    # Cursor paging, as for collections (src/pagination.ts).
    search(
      query: $query
      first: $first
      after: $after
      last: $last
      before: $before
      types: [PRODUCT]
      productFilters: $filters
    ) {
      totalCount
      pageInfo {
        hasNextPage
        hasPreviousPage
        startCursor
        endCursor
      }
      productFilters {
        ...FilterFields
      }
      nodes {
        # Search results are a union; the type name lets callers keep products.
        __typename
        ... on Product {
          ...ProductCardFields
        }
      }
    }
  }
`);

/**
 * Type-ahead. Products, collections and suggested queries for a partial term.
 */
export const PredictiveSearchQuery = graphql(`
  query PredictiveSearch($query: String!, $limit: Int!) {
    predictiveSearch(query: $query, limit: $limit, types: [PRODUCT, COLLECTION, QUERY]) {
      queries {
        text
        styledText
      }
      products {
        ...ProductCardFields
      }
      collections {
        id
        handle
        title
      }
    }
  }
`);

/**
 * "Pairs well with": the complementary products set per product in Search &
 * Discovery (Product recommendations → Complementary). Empty until a merchant
 * sets them; Shopify does not infer these the way it does RELATED.
 */
export const ComplementaryProductsQuery = graphql(`
  query ComplementaryProducts($productId: ID!) {
    productRecommendations(productId: $productId, intent: COMPLEMENTARY) {
      ...ProductCardFields
    }
  }
`);

/**
 * The storefront navigation menu (SHO-60). Only the top level is used: nested
 * items would need a disclosure menu, and the store's menu is flat.
 * `toNavLinks` turns the result into routes every surface can use.
 */
export const NavMenuQuery = graphql(`
  query NavMenu($handle: String!) {
    menu(handle: $handle) {
      # Names a group in the header's Shop menu ("Shop by goal").
      title
      items {
        id
        title
        type
        url
      }
    }
  }
`);

/**
 * Collections as cards for the home page's "Shop by category" (SHO-61). There's
 * no image on the collections themselves, so each card shows its first
 * product's. Callers keep the ones in the navigation menu, in menu order.
 */
export const CollectionCardsQuery = graphql(`
  query CollectionCards {
    collections(first: 50) {
      nodes {
        id
        handle
        title
        description
        image {
          url
          altText
          width
          height
        }
        products(first: 1) {
          nodes {
            featuredImage {
              url
              altText
              width
              height
            }
          }
        }
      }
    }
  }
`);

/**
 * Every store policy at once: there are five, the Storefront API has no
 * by-handle lookup, and a missing one is simply null.
 */
export const ShopPoliciesQuery = graphql(`
  query ShopPolicies {
    shop {
      privacyPolicy {
        title
        handle
        body
      }
      refundPolicy {
        title
        handle
        body
      }
      termsOfService {
        title
        handle
        body
      }
      shippingPolicy {
        title
        handle
        body
      }
      subscriptionPolicy {
        title
        handle
        body
      }
    }
  }
`);

/**
 * Used by the smoke-test script to prove a token works before any UI exists.
 */
export const ShopNameQuery = graphql(`
  query ShopName {
    shop {
      name
      primaryDomain {
        url
      }
    }
  }
`);

/* -------------------------------------------------------------------------- */
/*  Cart                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Everything the surfaces need from a cart, in one fragment.
 *
 * Every cart operation returns this, so a mutation response is directly usable
 * as the new state — no refetch, and no chance of the mutation and the query
 * disagreeing about what a cart looks like.
 *
 * Codegen runs with `fragmentMasking: false`, so consumers get the fields
 * inline rather than an opaque masked type.
 */
export const CartFields = graphql(`
  fragment CartFields on Cart {
    id
    checkoutUrl
    totalQuantity
    # The analytics attributes (_posthog_id, _surface): an add to an existing
    # cart checks them, so consent given after the cart was made still reaches
    # the order. See addLinesOrCreate.
    attributes {
      key
      value
    }
    buyerIdentity {
      countryCode
      # Set when a signed-in buyer's token is attached: apps/web's getCart
      # won't show such a cart to a browser that isn't signed in.
      customer {
        id
      }
    }
    cost {
      subtotalAmount {
        amount
        currencyCode
      }
      totalAmount {
        amount
        currencyCode
      }
      totalTaxAmount {
        amount
        currencyCode
      }
    }
    lines(first: 100) {
      nodes {
        id
        quantity
        # A nested line is a free gift under the product it came with
        # (free-gift.ts): no quantity control, no stack credit.
        ... on CartLine {
          parentRelationship {
            parent {
              id
            }
          }
        }
        cost {
          totalAmount {
            amount
            currencyCode
          }
        }
        merchandise {
          ... on ProductVariant {
            id
            title
            availableForSale
            image {
              url
              altText
              width
              height
            }
            price {
              amount
              currencyCode
            }
            selectedOptions {
              name
              value
            }
            product {
              # For excluding what is already in the cart from
              # recommendations, and as the source product for them.
              id
              handle
              title
              # Klaviyo's Added to Cart carries the product's collection
              # titles, as Viewed Product does (packages/analytics); the same
              # limit as the product fragment, so the two lists agree.
              collections(first: 50) {
                nodes {
                  title
                }
              }
            }
          }
        }
        sellingPlanAllocation {
          sellingPlan {
            id
            name
            # For the supply a line holds (deliveryQuote): a 90-day plan's
            # quantity is set by the plan, not the shopper.
            options {
              name
              value
            }
          }
          # Per unit. A second adjustment is an introductory plan's later
          # price, for the cart's renewal terms (cartRenewalTerms).
          priceAdjustments {
            price {
              amount
              currencyCode
            }
          }
        }
      }
    }
  }
`);

/**
 * Fetches an existing cart.
 *
 * ⚠️ `id` must be the COMPLETE identifier, including the `?key=` suffix:
 * `gid://shopify/Cart/{token}?key={secret}`. See `isCartId` in ./cart for what
 * actually breaks when it is missing — it is narrower, and quieter, than it
 * first appears.
 *
 * Returns null for a cart that has been completed at checkout, so a null here
 * is normal rather than exceptional.
 */
// Every cart document carries the shopper's tracking choice as
// `@inContext(visitorConsent:)`. See `visitorConsentFor` in ./cart for why.
export const CartQuery = graphql(`
  query Cart($id: ID!, $visitorConsent: VisitorConsent!)
  @inContext(visitorConsent: $visitorConsent) {
    cart(id: $id) {
      ...CartFields
    }
  }
`);

// The drawer needs rich product details. Checkout only needs enough to
// verify every line, including gifts outside the drawer's first page.
export const CheckoutLinesQuery = graphql(`
  query CheckoutLines($id: ID!, $after: String, $visitorConsent: VisitorConsent!)
  @inContext(visitorConsent: $visitorConsent) {
    cart(id: $id) {
      id
      updatedAt
      totalQuantity
      lines(first: 250, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          quantity
          ... on CartLine {
            parentRelationship {
              parent {
                id
              }
            }
          }
          cost {
            totalAmount {
              amount
            }
          }
          sellingPlanAllocation {
            sellingPlan {
              id
            }
          }
        }
      }
    }
  }
`);

/**
 * `buyerIdentity` is not optional in practice — see DEFAULT_COUNTRY_CODE.
 */
export const CartCreateMutation = graphql(`
  mutation CartCreate($input: CartInput!, $visitorConsent: VisitorConsent!)
  @inContext(visitorConsent: $visitorConsent) {
    cartCreate(input: $input) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
      # Stock problems arrive here, not in userErrors: a sold-out or short add
      # "succeeds" with a warning naming the cart line. See addLinesOrCreate.
      warnings {
        code
        message
        target
      }
    }
  }
`);

/**
 * Replaces the cart's attributes. Used when an add finds the analytics
 * attributes missing or stale on a cart made before consent (SHO-88).
 */
export const CartAttributesUpdateMutation = graphql(`
  mutation CartAttributesUpdate(
    $cartId: ID!
    $attributes: [AttributeInput!]!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartAttributesUpdate(cartId: $cartId, attributes: $attributes) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`);

export const CartLinesAddMutation = graphql(`
  mutation CartLinesAdd(
    $cartId: ID!
    $lines: [CartLineInput!]!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartLinesAdd(cartId: $cartId, lines: $lines) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
      # Stock problems arrive here, not in userErrors: a sold-out or short add
      # "succeeds" with a warning naming the cart line. See addLinesOrCreate.
      warnings {
        code
        message
        target
      }
    }
  }
`);

export const CartLinesUpdateMutation = graphql(`
  mutation CartLinesUpdate(
    $cartId: ID!
    $lines: [CartLineUpdateInput!]!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartLinesUpdate(cartId: $cartId, lines: $lines) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`);

export const CartLinesRemoveMutation = graphql(`
  mutation CartLinesRemove(
    $cartId: ID!
    $lineIds: [ID!]!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartLinesRemove(cartId: $cartId, lineIds: $lineIds) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`);

/**
 * Used to correct the country on a cart that was created without one — and to
 * attach a customer once accounts exist.
 */
export const CartBuyerIdentityUpdateMutation = graphql(`
  mutation CartBuyerIdentityUpdate(
    $cartId: ID!
    $buyerIdentity: CartBuyerIdentityInput!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) {
      cart {
        ...CartFields
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`);

/**
 * Everything apps/web's sitemap lists, one page at a time.
 *
 * Only what the Headless channel can see, which is exactly what the web app
 * can render. `products(first: 1)` on each collection is there to leave empty
 * collections out: a sitemap entry for a page with nothing on it is worse than
 * none.
 */
export const SitemapProductsQuery = graphql(`
  query SitemapProducts($after: String) {
    products(first: 250, after: $after) {
      nodes {
        handle
        updatedAt
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`);

export const SitemapCollectionsQuery = graphql(`
  query SitemapCollections($after: String) {
    collections(first: 250, after: $after) {
      nodes {
        handle
        updatedAt
        products(first: 1) {
          nodes {
            id
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`);

/**
 * Products to suggest in the cart drawer (SHO-116).
 *
 * RELATED, not COMPLEMENTARY, measured on this store on 2026-09-27:
 * COMPLEMENTARY returned nothing for every product tried (it needs the Search
 * & Discovery app and hand-configured pairings), while RELATED returned five
 * sensible products each time. The documented behaviour is a silent fallback
 * to RELATED; here it was an empty list instead, so the intent is stated.
 *
 * `variants(first: 2)` is only there to tell single-variant products, which
 * can be added in one tap, from ones that need a choice made on their page.
 */
export const ProductRecommendationsQuery = graphql(`
  query ProductRecommendations($productId: ID!) {
    productRecommendations(productId: $productId, intent: RELATED) {
      id
      handle
      title
      availableForSale
      featuredImage {
        url
        altText
        width
        height
      }
      priceRange {
        minVariantPrice {
          amount
          currencyCode
        }
      }
      variants(first: 2) {
        nodes {
          id
          availableForSale
        }
      }
    }
  }
`);

/**
 * The free gift for each variant (its own, else its product's), for web's
 * cart permalink route, which builds a Shop Pay checkout without the product
 * page (free-gift.ts).
 */
export const VariantFreeGiftsQuery = graphql(`
  query VariantFreeGifts($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        freeGift: metafield(namespace: "custom", key: "free_gift") {
          reference {
            ... on ProductVariant {
              id
              availableForSale
              product {
                title
              }
              image {
                url
                altText
              }
            }
          }
        }
        product {
          freeGift: metafield(namespace: "custom", key: "free_gift") {
            reference {
              ... on ProductVariant {
                id
                availableForSale
                product {
                  title
                }
                image {
                  url
                  altText
                }
              }
            }
          }
        }
      }
    }
  }
`);

/**
 * The payment methods Shopify reports the store accepts, for the footer's
 * payment icons (see paymentIconIds).
 */
export const PaymentSettingsQuery = graphql(`
  query PaymentSettings {
    shop {
      paymentSettings {
        acceptedCardBrands
        supportedDigitalWallets
      }
      # Klarna and Clearpay, which paymentSettings doesn't report: a list set
      # by hand (src/payment-icons.ts).
      payLater: metafield(namespace: "double_helix", key: "pay_later") {
        value
      }
    }
  }
`);
