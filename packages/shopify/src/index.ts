export { createStorefrontClient } from "./client";
export type { StorefrontClient, StorefrontClientConfig } from "./client";

export {
  CAMPAIGN_ATTRIBUTE,
  createCartClient,
  isCartGone,
  isCartId,
  visitorConsentFor,
  withAttribute,
} from "./cart";
export type {
  AddLinesOutcome,
  Cart,
  CartClient,
  CartClientOptions,
  TrackingChoice,
} from "./cart";

export { describeError, describeForShopper } from "./errors";
export type {
  GraphQLErrorShape,
  StorefrontError,
  StorefrontResult,
  UserErrorShape,
} from "./errors";

export { formatMoney } from "./format-money";

export {
  FREE_SHIPPING_THRESHOLD,
  freeShippingMessage,
  freeShippingProgress,
} from "./free-shipping";
export type { FreeShippingProgress } from "./free-shipping";
export { priorityIndex } from "./priority-image";
export { RECOMMENDATION_LIMIT, selectCartSuggestions } from "./recommendations";
export type { CartSuggestion } from "./recommendations";
export type { MoneyLike } from "./format-money";

export {
  defaultSelectedOptions,
  findVariantByOptions,
  hasOwningApp,
  purchasableAllocations,
  purchasableSellingPlanGroups,
  withOption,
} from "./product-selection";
export type { SelectedOption } from "./product-selection";

export {
  CartBuyerIdentityUpdateMutation,
  CartCreateMutation,
  CartLinesAddMutation,
  CartLinesRemoveMutation,
  CartLinesUpdateMutation,
  CampaignByHandleQuery,
  BadgesQuery,
  CampaignsQuery,
  HeroSlidesQuery,
  CartAttributesUpdateMutation,
  CartDiscountCodesUpdateMutation,
  CartQuery,
  CollectionCardsQuery,
  CollectionProductsQuery,
  ComplementaryProductsQuery,
  PredictiveSearchQuery,
  SearchProductsQuery,
  NavMenuQuery,
  ProductByHandleQuery,
  ProductRecommendationsQuery,
  ShopNameQuery,
  SitemapCollectionsQuery,
  SitemapProductsQuery,
  PaymentSettingsQuery,
  ShopPoliciesQuery,
} from "./queries";

export {
  LEGAL_MENU_HANDLE,
  NAV_MENU_HANDLE,
  POLICY_HANDLES,
  breadcrumbCollection,
  isPolicyHandle,
  toNavLinks,
} from "./nav";
export type { NavLink, PolicyHandle } from "./nav";

export {
  DEFAULT_API_VERSION,
  DEFAULT_COLLECTION_HANDLE,
  DEMO_STORE_NOTICE,
  DEFAULT_COUNTRY_CODE,
} from "./config";

export type {
  CartBuyerIdentityInput,
  CartLineInput,
  CartLineUpdateInput,
  CountryCode,
  CollectionProductsQuery as CollectionProductsResult,
  ProductByHandleQuery as ProductByHandleResult,
} from "./generated/graphql";

export {
  activeFilterCount,
  isSelected,
  paramValue,
  productFiltersFromParams,
  withoutEmptyFilters,
  withoutFilters,
  withPriceRange,
  withValueToggled,
} from "./filters";
export type { FilterLike, FilterValueLike } from "./filters";
export type { ProductFilter } from "./generated/graphql";

export { policyBlocks } from "./policy-text";
export type { PolicyBlock } from "./policy-text";
export { PLANNED_PAYMENT_ICON_IDS, payLaterIds, paymentIconIds } from "./payment-icons";
export type { PayLaterId, PaymentIconId } from "./payment-icons";
export {
  initialOptimisticCart,
  optimisticCart,
  optimisticCartReducer,
  pendingAddQuantity,
  pendingLineIds,
} from "./cart-optimistic";
export type {
  CartChange,
  OptimisticCartAction,
  OptimisticCartLike,
  OptimisticCartState,
} from "./cart-optimistic";

export {
  activeCampaign,
  campaignBadge,
  campaignCardPrice,
  availableFirst,
  campaignFirst,
  campaignEndsLabel,
  campaignForVariant,
  campaignHandleFromPath,
  campaignNow,
  campaignParagraphs,
  campaignPath,
  campaignStartsLabel,
  campaignStartFor,
  campaignStatus,
  canSeeCampaign,
  isCampaignActive,
  isCampaignLive,
  safeRedirectPath,
  toCampaign,
} from "./campaign";
export type {
  Campaign,
  CampaignImage,
  CampaignNode,
  CampaignRef,
  CampaignView,
} from "./campaign";

export {
  campaignCartProgress,
  campaignShippingThreshold,
  campaignCountdown,
  COUNTDOWN_WINDOWS,
  countdownStartsAt,
  parseCountdownWindow,
  campaignUnitPrice,
  offerLimits,
  offerLines,
  offerPercents,
  parseOfferRules,
} from "./campaign-offer";
export type { AppliesTo, CountdownWindow, OfferLine, OfferRules } from "./campaign-offer";

export { BADGE_TONES, MAX_BADGES, productBadges, toBadge, toBadges } from "./badges";
export type {
  Badge,
  BadgeNode,
  BadgeProduct,
  BadgeRule,
  BadgeTone,
  ShownBadge,
} from "./badges";
export { campaignImages, withCampaignImages } from "./campaign-media";
export type { CampaignMediaField, CampaignMediaNode } from "./campaign-media";
export { campaignSlide, heroSlides } from "./hero-slides";
export type { HeroSlide, HeroSlideNode } from "./hero-slides";
