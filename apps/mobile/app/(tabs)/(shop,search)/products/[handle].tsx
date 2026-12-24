import {
  EVENTS,
  PRODUCT_EVENTS,
  productViewedProperties,
  viewedProduct,
} from "@formulate/analytics";
import { EXPERIMENTS } from "@formulate/experiments";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, ScrollView, View } from "react-native";

import {
  campaignForVariant,
  campaignImages,
  GALLERY_LIMIT,
  galleryImages,
  productBadges,
  withCampaignImages,
} from "@formulate/shopify";

import { AddToCart } from "../../../../components/add-to-cart";
import { BackInStockForm } from "../../../../components/back-in-stock-form";
import { CampaignOffer } from "../../../../components/campaign-offer";
import { useCartUi } from "../../../../components/cart-provider";
import { PairsWellWith } from "../../../../components/pairs-well-with";
import { ProductBadges } from "../../../../components/product-badges";
import { ProductGallery } from "../../../../components/product-gallery";
import { RichText } from "../../../../components/rich-text";
import { ShareButton } from "../../../../components/share-button";
import { SiteFooter } from "../../../../components/site-footer";
import { STICKY_BAR_HEIGHT, StickyAddToCart } from "../../../../components/sticky-add-to-cart";
import { useBadges } from "../../../../lib/badges";
import { useCampaignView } from "../../../../lib/campaign";
import { useExperiment } from "../../../../lib/experiments";
import { trackEvent } from "../../../../lib/klaviyo";
import { analytics } from "../../../../lib/product-analytics";
import { useProduct } from "../../../../lib/queries";
import { SITE_ORIGIN } from "../../../../lib/site";
import { useTrackingConsent } from "../../../../lib/tracking-consent";
import { usePurchase, type Product } from "../../../../lib/use-purchase";
import { productWebUrl } from "../../../../lib/web-links";
import { Text } from "../../../../components/text";

/** Whether the software keyboard is showing. The "did" events fire on both platforms. */
const useKeyboardOpen = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setOpen(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return open;
};

const ProductScreen = () => {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { data, isPending, isError, error } = useProduct(handle ?? "");

  if (isPending) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator accessibilityLabel="Loading product" />
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        <Text className="text-base font-semibold text-danger">
          Could not load this product
        </Text>
        <Text className="mt-2 text-center text-sm text-foreground-muted">
          {error.message}
        </Text>
      </View>
    );
  }

  const product = data.product;

  if (!product) {
    return (
      <View className="flex-1 items-center justify-center p-6">
        <Text className="text-base text-foreground-muted">Product not found.</Text>
      </View>
    );
  }

  return <ProductBody product={product} />;
};

/**
 * The loaded product page. A separate component so `usePurchase`, which needs
 * the product, is never called conditionally after the loading and error
 * returns above.
 */
const ProductBody = ({ product }: { product: Product }) => {
  const { openCart } = useCartUi();

  /*
   * PostHog's product_viewed (SHO-87) and Klaviyo's Viewed Product (SHO-109),
   * once per product shown. Also re-run when the tracking choice changes, so
   * the product open while the shopper accepts is counted, and the one shown
   * while the stored choice was still loading isn't lost.
   *
   * Only while this screen is in front: earlier product screens stay mounted
   * under the stack, and an Accept mustn't count those. Each screen counts its
   * product once, so coming back to it isn't a second view.
   */
  const consent = useTrackingConsent();
  const counted = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (consent !== "granted" || counted.current === product.id) return;
      counted.current = product.id;
      analytics()?.capture(
        PRODUCT_EVENTS.productViewed,
        productViewedProperties(product),
      );
      trackEvent(EVENTS.viewedProduct, viewedProduct(product, SITE_ORIGIN));
    }, [product, consent]),
  );
  /*
   * The A/A test (ADR 0013): both arms render this same screen, so nothing
   * below depends on the variant; the hook only records the exposure. A route
   * parameter forces a variant for review, as `?product-page-aa=` does on web.
   */
  const aa = EXPERIMENTS.productPageAa;
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  useExperiment(aa, params[aa.key]);

  // The campaign, if live for any variant; named variants when it's narrowed.
  const campaignView = useCampaignView();
  const badgeDefs = useBadges();
  const variantCampaigns = product.variants.nodes.map((variant) => variant.campaign);
  const covered = product.variants.nodes.filter((variant) =>
    campaignForVariant(product.campaign, variant, variantCampaigns, campaignView),
  );
  const campaign =
    covered.length > 0
      ? campaignForVariant(product.campaign, covered[0], variantCampaigns, campaignView)
      : null;
  const coveredNames =
    covered.length < product.variants.nodes.length
      ? covered.map((variant) => variant.title)
      : null;
  const purchase = usePurchase(
    product,
    campaign?.rules
      ? {
          badge: campaign.badge,
          rules: campaign.rules,
          variantIds: covered.map((variant) => variant.id),
        }
      : null,
  );

  /*
   * Where the in-page Add to cart button is, in scroll-content coordinates,
   * and which part of the content is on screen. The sticky bar shows only when
   * the button is entirely off screen, above or below: measured against the
   * button's own layout rather than a scroll threshold, because a threshold
   * breaks quietly whenever the content above it changes length (a longer
   * description, a second option row).
   */
  const [formY, setFormY] = useState(0);
  const [button, setButton] = useState<{ y: number; height: number } | null>(null);
  const [view, setView] = useState({ offset: 0, height: 0 });

  const buttonTop = formY + (button?.y ?? 0);
  const buttonOnScreen =
    button !== null &&
    buttonTop + button.height > view.offset &&
    buttonTop < view.offset + view.height;
  /*
   * Hidden while the keyboard is up. The only field on this screen is the
   * footer's email input, and on Android (adjustResize) the bar would sit on
   * the keyboard, exactly where the focused field is scrolled to.
   */
  const keyboardOpen = useKeyboardOpen();
  const showBar = button !== null && view.height > 0 && !buttonOnScreen && !keyboardOpen;

  // The image's drawn size: the screen width less the 16 pt padding each side.

  return (
    <View className="flex-1">
      <ScrollView
        /*
          Room for the sticky bar at all times, not only while it shows, so the
          content never jumps as it appears. Without it the bar would cover the
          end of the footer.

          ⚠️ The padding and gap live here too, not in contentContainerClassName
          ("p-4 gap-4"): NativeWind maps that class onto this same prop, and an
          explicit contentContainerStyle replaced it, so the content lost its
          side padding and the description ran to the screen's edges.
        */
        contentContainerStyle={{
          padding: 16,
          gap: 16,
          // No home-indicator inset: the tab bar below the screen takes it.
          paddingBottom: STICKY_BAR_HEIGHT + 16,
        }}
        /*
          The footer's email field is the last thing in this view, so the
          software keyboard covers it the moment it opens. A browser scrolls a
          focused input into view for free; nothing here does.
        */
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        // Sign up takes one tap with the keyboard up; see collection-view.tsx.
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        /*
          ⚠️ Read the event before calling setView. React Native recycles the
          event object once the handler returns, and the updater function runs
          later, so reading `e.nativeEvent` inside it fails on the first scroll
          ("cannot read property contentOffset").
        */
        onLayout={(e) => {
          const { height } = e.nativeEvent.layout;
          setView((v) => ({ ...v, height }));
        }}
        onScroll={(e) => {
          const offset = e.nativeEvent.contentOffset.y;
          setView((v) => ({ ...v, offset }));
        }}
      >
        <Stack.Screen
          options={{
            title: product.title,
            headerRight: () => (
              <ShareButton url={productWebUrl(product.handle)} title={product.title} />
            ),
          }}
        />

        <ProductGallery
          // A live campaign's imagery leads (SHO-204); its own images otherwise.
          images={withCampaignImages(
            campaignImages(product.campaignMedia, campaignView),
            galleryImages(product),
          ).slice(0, GALLERY_LIMIT)}
          title={product.title}
        />

        <View className="gap-2">
          {/* The campaign's own badge is in its offer box below. */}
          <ProductBadges badges={productBadges(product, badgeDefs, campaignView.now)} />
          <Text className="text-2xl font-semibold text-foreground">{product.title}</Text>
          {product.subtitle?.value ? (
            <Text className="mt-1 text-lg text-foreground-muted">
              {product.subtitle.value}
            </Text>
          ) : null}
        </View>

        {campaign ? <CampaignOffer campaign={campaign} variants={coveredNames} /> : null}

        {product.descriptionHtml ? <RichText html={product.descriptionHtml} /> : null}

        {/*
          The price lives inside AddToCart, because it changes with the selection
          — a subscription plan carries its own adjusted price, and showing
          minVariantPrice alongside would contradict whatever was chosen.

          The static variant list is gone for the same reason: it listed every
          price at once next to a picker that changes the price.
        */}
        {/* The margin lives here, outside the measured box: onLayout's y is
            after it, so buttonTop is exact. */}
        <View className="mt-2" onLayout={(e) => setFormY(e.nativeEvent.layout.y)}>
          <AddToCart
            product={product}
            purchase={purchase}
            onAdded={openCart}
            onButtonLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              setButton({ y, height });
            }}
          />
        </View>

        {purchase.soldOut && purchase.variant ? (
          <BackInStockForm
            key={purchase.variant.id}
            variantId={purchase.variant.id}
            itemName={
              purchase.variant.title === "Default Title"
                ? product.title
                : `${product.title}, ${purchase.variant.title}`
            }
          />
        ) : null}

        <PairsWellWith productId={product.id} />

        <SiteFooter />
      </ScrollView>

      <StickyAddToCart
        product={product}
        purchase={purchase}
        visible={showBar}
        onAdded={openCart}
      />
    </View>
  );
};

export { ProductScreen as default };
