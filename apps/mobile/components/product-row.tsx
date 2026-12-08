import {
  campaignBadge,
  campaignCardPrice,
  campaignImages,
  formatMoney,
  productBadges,
  type BadgeProduct,
  type CampaignMediaField,
  type CampaignRef,
  type MoneyLike,
} from "@formulate/shopify";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { Text, View } from "react-native";

import { useBadges } from "../lib/badges";
import { useCampaignView } from "../lib/campaign";
import { ProductBadges } from "./product-badges";
import { OfferPrice, offerPriceLabel } from "./offer-price";

export type ProductRowData = BadgeProduct & {
  readonly handle: string;
  readonly title: string;
  readonly featuredImage?: { readonly url: string } | null;
  readonly priceRange: { readonly minVariantPrice: MoneyLike };
  /** Its campaign (SHO-169): badged only while live. */
  readonly campaign?: CampaignRef | null;
  /** Campaign imagery (SHO-204): a live campaign's first image leads. */
  readonly campaignMedia?: CampaignMediaField | null;
  /** For the campaign price: only the variants it covers get it. */
  readonly cardVariants?: {
    readonly nodes: readonly {
      readonly price: MoneyLike;
      readonly campaign?: CampaignRef | null;
    }[];
  };
};

/**
 * A product in a list: thumbnail, title and starting price, linking to the
 * product screen. Used by collection screens and the home screen.
 */
export const ProductRow = ({ product }: { readonly product: ProductRowData }) => {
  const view = useCampaignView();
  const badges = productBadges(
    product,
    useBadges(),
    view.now,
    campaignBadge(product.campaign, view),
  );
  const image = campaignImages(product.campaignMedia, view)[0] ?? product.featuredImage;
  const offer = campaignCardPrice(
    product.campaign,
    product.cardVariants?.nodes ?? [],
    view,
  );
  const price = offer
    ? offerPriceLabel(offer.normal, offer.offer, offer.badge)
    : formatMoney(product.priceRange.minVariantPrice);
  return (
    <Link href={`/products/${product.handle}`} asChild>
      <View
        accessibilityRole="link"
        accessibilityLabel={[product.title, price, ...badges.map((b) => b.label)].join(
          ", ",
        )}
        className="flex-row items-center gap-3 rounded-lg border border-border p-3"
      >
        <Image
          source={image?.url}
          contentFit="cover"
          transition={150}
          style={{ width: 64, height: 64, borderRadius: 8 }}
          accessibilityIgnoresInvertColors
        />
        <View className="flex-1">
          <ProductBadges badges={badges} hidden />
          <Text className="text-base font-medium text-foreground">{product.title}</Text>
          {offer ? (
            <View className="mt-1">
              <OfferPrice normal={offer.normal} offer={offer.offer} badge={offer.badge} />
            </View>
          ) : (
            <Text className="mt-1 text-sm text-foreground-muted">
              {formatMoney(product.priceRange.minVariantPrice)}
            </Text>
          )}
        </View>
      </View>
    </Link>
  );
};
