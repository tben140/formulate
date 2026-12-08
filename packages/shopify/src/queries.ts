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
        nodes {
          id
          handle
          title
          # Badges (SHO-202): the rule reads these.
          ...ProductBadgeFields
          # A live campaign's first image replaces the card's (SHO-204).
          ...ProductCampaignMediaFields
          # Campaign badge (SHO-169); the dates decide whether it shows.
          campaign: metafield(namespace: "double_helix", key: "campaign") {
            reference {
              ...CampaignBadgeFields
            }
          }
          # Each variant's price and campaign: the card's campaign price, for
          # the variants the campaign covers (campaignCardPrice).
          cardVariants: variants(first: 10) {
            nodes {
              price {
                amount
                currencyCode
              }
              campaign: metafield(namespace: "double_helix", key: "campaign") {
                reference {
                  ... on Metaobject {
                    handle
                  }
                }
              }
            }
          }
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
        }
      }
    }
  }
`);

export const ProductByHandleQuery = graphql(`
  query ProductByHandle($handle: String!) {
    product(handle: $handle) {
      id
      handle
      title
      # A one-line summary shown under the title on every product page: the
      # standard "Product subtitle" metafield, set per product in the admin.
      subtitle: metafield(namespace: "descriptors", key: "subtitle") {
        value
      }
      description
      # Badges by the title (SHO-202).
      ...ProductBadgeFields
      # Campaign imagery leads the gallery while its campaign is live (SHO-204).
      ...ProductCampaignMediaFields
      # The campaign this product is in (SHO-169), whole, for the product page.
      campaign: metafield(namespace: "double_helix", key: "campaign") {
        reference {
          ...CampaignFields
        }
      }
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
        nodes {
          id
          title
          availableForSale
          # Set on some variants only: the campaign then covers only those.
          campaign: metafield(namespace: "double_helix", key: "campaign") {
            reference {
              ... on Metaobject {
                handle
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
            nodes {
              sellingPlan {
                id
                name
              }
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

/** A `badge` metaobject (SHO-202), as `toBadge` reads it. */
export const BadgeFields = graphql(`
  fragment BadgeFields on Metaobject {
    handle
    label: field(key: "label") {
      value
    }
    tone: field(key: "tone") {
      value
    }
    rule: field(key: "rule") {
      value
    }
    ruleValue: field(key: "rule_value") {
      value
    }
    priority: field(key: "priority") {
      value
    }
    startsAt: field(key: "starts_at") {
      value
    }
    endsAt: field(key: "ends_at") {
      value
    }
  }
`);

/** What a product brings to the badge rule (`productBadges`). */
export const ProductBadgeFields = graphql(`
  fragment ProductBadgeFields on Product {
    publishedAt
    tags
    requiresSellingPlan
    chosenBadges: metafield(namespace: "double_helix", key: "badges") {
      references(first: 10) {
        nodes {
          ... on Metaobject {
            ...BadgeFields
          }
        }
      }
    }
  }
`);

/**
 * A product's campaign imagery (SHO-204): each entry's campaign, for its
 * dates, and its images. `campaignImages` picks the live one.
 */
export const ProductCampaignMediaFields = graphql(`
  fragment ProductCampaignMediaFields on Product {
    campaignMedia: metafield(namespace: "double_helix", key: "campaign_media") {
      references(first: 5) {
        nodes {
          ... on Metaobject {
            campaign: field(key: "campaign") {
              reference {
                ...CampaignBadgeFields
              }
            }
            images: field(key: "images") {
              references(first: 10) {
                nodes {
                  ... on MediaImage {
                    image {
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
        }
      }
    }
  }
`);

/**
 * Every badge, for the rule badges (new, tag, subscription only). Few and
 * shop-wide, so each surface fetches them once and caches them.
 */
export const BadgesQuery = graphql(`
  query Badges {
    metaobjects(type: "badge", first: 50) {
      nodes {
        ...BadgeFields
      }
    }
  }
`);

/** The fields a product card needs, shared by search and recommendations. */
export const ProductCardFields = graphql(`
  fragment ProductCardFields on Product {
    id
    handle
    title
    # Badges (SHO-202): the rule reads these.
    ...ProductBadgeFields
    # A live campaign's first image replaces the card's (SHO-204).
    ...ProductCampaignMediaFields
    # Sold-out products go last on a campaign's page (availableFirst).
    availableForSale
    # Campaign badge (SHO-169); the dates decide whether it shows.
    campaign: metafield(namespace: "double_helix", key: "campaign") {
      reference {
        ...CampaignBadgeFields
      }
    }
    # Each variant's price and campaign: the card's campaign price, for
    # the variants the campaign covers (campaignCardPrice).
    cardVariants: variants(first: 10) {
      nodes {
        price {
          amount
          currencyCode
        }
        campaign: metafield(namespace: "double_helix", key: "campaign") {
          reference {
            ... on Metaobject {
              handle
            }
          }
        }
      }
    }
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
    # Codes applied, e.g. from an email link (/discount/<code>). Kept so a new
    # code is added to them rather than replacing them.
    discountCodes {
      code
      applicable
    }
    buyerIdentity {
      countryCode
      # Set when a signed-in buyer's token is attached: apps/web's getCart
      # won't show such a cart to a browser that isn't signed in.
      customer {
        id
      }
    }
    # The analytics attributes (_posthog_id, _surface): an add to an existing
    # cart checks them, so consent given after the cart was made still reaches
    # the order (see addLinesOrCreate). The campaign tag (_campaign) among
    # them too, so a tag merges rather than replacing the rest.
    attributes {
      key
      value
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
              # Its campaign (SHO-169), for the cart's tiered or bundle hint.
              campaign: metafield(namespace: "double_helix", key: "campaign") {
                reference {
                  ... on Metaobject {
                    handle
                  }
                }
              }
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

/** Sets the cart's discount codes, e.g. one from an email link (SHO-169). */
export const CartDiscountCodesUpdateMutation = graphql(`
  mutation CartDiscountCodesUpdate(
    $cartId: ID!
    $discountCodes: [String!]!
    $visitorConsent: VisitorConsent!
  ) @inContext(visitorConsent: $visitorConsent) {
    cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $discountCodes) {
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

/* -------------------------------------------------------------------------- */
/*  Campaigns (SHO-169)                                                        */
/* -------------------------------------------------------------------------- */

/** What a card needs to badge a product: see src/campaign.ts. */
export const CampaignBadgeFields = graphql(`
  fragment CampaignBadgeFields on Metaobject {
    handle
    title: field(key: "title") {
      value
    }
    startsAt: field(key: "starts_at") {
      value
    }
    endsAt: field(key: "ends_at") {
      value
    }
    badge: field(key: "badge") {
      value
    }
    offer: field(key: "offer") {
      value
    }
    terms: field(key: "terms") {
      value
    }
    audience: field(key: "audience") {
      value
    }
    # The offer as data (campaign-offer.ts): the card's campaign price.
    offerRules: field(key: "offer_rules") {
      value
    }
    # Earlier start for people who came through the email link.
    earlyAccessStartsAt: field(key: "early_access_starts_at") {
      value
    }
    # When the end becomes a countdown: none, 24h, 48h or always (SHO-201).
    countdown: field(key: "countdown") {
      value
    }
  }
`);

/** A whole campaign: banner, landing page, product page. */
export const CampaignFields = graphql(`
  fragment CampaignFields on Metaobject {
    ...CampaignBadgeFields
    # Which campaign shows site-wide when two run at once (activeCampaign).
    priority: field(key: "priority") {
      value
    }
    headline: field(key: "headline") {
      value
    }
    bannerText: field(key: "banner_text") {
      value
    }
    discountCode: field(key: "discount_code") {
      value
    }
    subscriberPerk: field(key: "subscriber_perk") {
      value
    }
    body: field(key: "body") {
      value
    }
    image: field(key: "image") {
      reference {
        ... on MediaImage {
          image {
            url
            altText
            width
            height
          }
        }
      }
    }
    collection: field(key: "collection") {
      reference {
        ... on Collection {
          handle
        }
      }
    }
  }
`);

/**
 * Sets the cart's attributes. Pass them all: `tagCampaign` in ./cart merges
 * the campaign tag into what's there, and an add that finds the analytics
 * attributes missing or stale (a cart made before consent, SHO-88) refreshes
 * them the same way.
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
      warnings {
        code
        message
        target
      }
    }
  }
`);

/**
 * Every published campaign, for the site-wide banner. Few enough to fetch
 * whole; src/campaign.ts picks the live one.
 */
export const CampaignsQuery = graphql(`
  query Campaigns {
    metaobjects(type: "campaign", first: 20) {
      nodes {
        ...CampaignFields
      }
    }
  }
`);

/**
 * The home page's hero (SHO-203): every campaign, for the live ones' slides,
 * and every `hero_slide`. `heroSlides` orders them.
 */
export const HeroSlidesQuery = graphql(`
  query HeroSlides {
    campaigns: metaobjects(type: "campaign", first: 20) {
      nodes {
        ...CampaignFields
      }
    }
    slides: metaobjects(type: "hero_slide", first: 20) {
      nodes {
        handle
        headline: field(key: "headline") {
          value
        }
        text: field(key: "text") {
          value
        }
        buttonLabel: field(key: "button_label") {
          value
        }
        link: field(key: "link") {
          value
        }
        image: field(key: "image") {
          reference {
            ... on MediaImage {
              image {
                url
                altText
                width
                height
              }
            }
          }
        }
        mobileImage: field(key: "mobile_image") {
          reference {
            ... on MediaImage {
              image {
                url
                altText
                width
                height
              }
            }
          }
        }
        startsAt: field(key: "starts_at") {
          value
        }
        endsAt: field(key: "ends_at") {
          value
        }
        priority: field(key: "priority") {
          value
        }
        isDefault: field(key: "is_default") {
          value
        }
      }
    }
  }
`);

/** One campaign and its products, for the landing page. */
export const CampaignByHandleQuery = graphql(`
  query CampaignByHandle($handle: String!) {
    metaobject(handle: { type: "campaign", handle: $handle }) {
      ...CampaignFields
      products: field(key: "collection") {
        reference {
          ... on Collection {
            products(first: 50, sortKey: COLLECTION_DEFAULT) {
              nodes {
                ...ProductCardFields
              }
            }
          }
        }
      }
    }
  }
`);
