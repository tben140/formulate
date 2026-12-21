import { DEFAULT_COLLECTION_HANDLE, formatMoney } from "@formulate/shopify";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { ActivityIndicator, FlatList, Text, View } from "react-native";

import { SiteFooter } from "../components/site-footer";
import { useCollection } from "../lib/queries";

const CollectionScreen = () => {
  const { data, isPending, isError, error } = useCollection(DEFAULT_COLLECTION_HANDLE);

  if (isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-page">
        <ActivityIndicator />
      </View>
    );
  }

  if (isError) {
    return (
      <View className="flex-1 items-center justify-center bg-page p-6">
        <Text className="text-base font-semibold text-danger">
          Could not load from Shopify
        </Text>
        <Text className="mt-2 text-center text-sm text-foreground-muted">
          {error.message}
        </Text>
      </View>
    );
  }

  const collection = data.collection;

  if (!collection) {
    return (
      <View className="flex-1 items-center justify-center bg-page p-6">
        <Text className="text-base text-foreground-muted">
          Collection not found, or not published to this sales channel.
        </Text>
      </View>
    );
  }

  return (
    <FlatList
      className="flex-1 bg-page"
      data={collection.products.nodes}
      keyExtractor={(product) => product.id}
      contentContainerClassName="p-4 gap-3"
      /*
        The footer's email field is the last thing in this list, so the
        software keyboard covers it the moment it opens. A browser scrolls a
        focused input into view for free; nothing here does.
      */
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      ListHeaderComponent={
        <View className="mb-2 gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <View className="rounded bg-badge-emerald-surface px-2 py-1">
              <Text className="text-[11px] font-semibold uppercase text-badge-emerald-foreground">
                Free UK delivery over £40
              </Text>
            </View>
            <Text className="text-xs text-foreground-muted">
              Batch tested · 30-day returns
            </Text>
          </View>
          <Text className="text-2xl font-semibold text-foreground">
            {collection.title}
          </Text>
          {collection.description ? (
            <Text className="text-sm leading-relaxed text-foreground-muted">
              {collection.description}
            </Text>
          ) : null}
        </View>
      }
      ListFooterComponent={<SiteFooter />}
      renderItem={({ item }) => (
        <Link href={`/products/${item.handle}`} asChild>
          <View
            accessibilityRole="link"
            accessibilityLabel={`${item.title}, from ${formatMoney(item.priceRange.minVariantPrice)}`}
            className="flex-row items-center gap-3.5 rounded-xl border border-border bg-surface p-3"
          >
            <View className="overflow-hidden rounded-lg bg-surface-muted p-1">
              <Image
                source={item.featuredImage?.url}
                contentFit="contain"
                transition={150}
                style={{ width: 96, height: 72, borderRadius: 6 }}
                accessibilityIgnoresInvertColors
              />
            </View>
            <View className="flex-1 gap-1">
              <Text className="text-base font-semibold text-foreground">
                {item.title}
              </Text>
              <Text className="text-sm font-medium text-foreground-muted">
                From {formatMoney(item.priceRange.minVariantPrice)}
              </Text>
              <View className="mt-1 flex-row items-center justify-between">
                <Text className="text-xs font-medium text-success">
                  Subscribe &amp; save
                </Text>
                <Text className="text-xs font-medium text-link">
                  Select supply &rarr;
                </Text>
              </View>
            </View>
          </View>
        </Link>
      )}
    />
  );
};

export { CollectionScreen as default };
