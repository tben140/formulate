import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { AddToCart } from "../../components/add-to-cart";
import { useCartUi } from "../../components/cart-provider";
import { SiteFooter } from "../../components/site-footer";
import { useProduct } from "../../lib/queries";

const ProductScreen = () => {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { openCart } = useCartUi();
  const { data, isPending, isError, error } = useProduct(handle ?? "");
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(true);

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
      <View className="flex-1 items-center justify-center bg-page p-6">
        <Text className="text-base text-foreground-muted">Product not found.</Text>
      </View>
    );
  }

  const gallery =
    product.images.nodes.length > 0
      ? product.images.nodes
      : product.featuredImage
        ? [product.featuredImage]
        : [];
  const activeImage = gallery[activeImageIndex] ?? gallery[0] ?? null;

  return (
    <ScrollView
      className="flex-1 bg-page"
      contentContainerClassName="p-4 gap-4"
      /*
        The footer's email field is the last thing in this view, so the
        software keyboard covers it the moment it opens. A browser scrolls a
        focused input into view for free; nothing here does.
      */
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
    >
      <Stack.Screen options={{ title: product.title }} />

      <View className="gap-2.5">
        <View className="overflow-hidden rounded-xl border border-border bg-surface-muted p-2">
          {activeImage ? (
            <Image
              source={activeImage.url}
              contentFit="contain"
              transition={150}
              style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 8 }}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View
              className="items-center justify-center"
              style={{ width: "100%", aspectRatio: 4 / 3 }}
            >
              <Text className="text-sm text-foreground-muted">No image</Text>
            </View>
          )}
        </View>

        {gallery.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2"
          >
            {gallery.map((img, index) => {
              const selected = index === activeImageIndex;
              return (
                <Pressable
                  key={img.url}
                  onPress={() => setActiveImageIndex(index)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Show image ${index + 1} of ${gallery.length}`}
                  className={`overflow-hidden rounded-lg border-2 bg-surface-muted p-0.5 ${
                    selected ? "border-selection-border" : "border-border"
                  }`}
                >
                  <Image
                    source={img.url}
                    contentFit="contain"
                    style={{ width: 64, height: 48, borderRadius: 4 }}
                    accessibilityIgnoresInvertColors
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <View className="gap-2">
        <View className="self-start rounded bg-badge-emerald-surface px-2 py-1">
          <Text className="text-[11px] font-semibold uppercase text-badge-emerald-foreground">
            In stock · UK dispatch
          </Text>
        </View>
        <Text className="text-2xl font-semibold text-foreground">{product.title}</Text>
      </View>

      {/*
        Buy-box-first order: shoppers select their supply and add to cart before
        reading the longer description, matching apps/web and apps/theme.
      */}
      <AddToCart product={product} onAdded={openCart} />

      {product.description ? (
        <View className="border-y border-border">
          <Pressable
            onPress={() => setDetailsOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityState={{ expanded: detailsOpen }}
            className="min-h-11 flex-row items-center justify-between py-3"
          >
            <Text className="text-sm font-semibold text-foreground">
              About this formulation
            </Text>
            <Text className="text-sm text-foreground-muted">
              {detailsOpen ? "−" : "+"}
            </Text>
          </Pressable>
          {detailsOpen ? (
            <Text className="pb-4 text-sm leading-relaxed text-foreground-muted">
              {product.description}
            </Text>
          ) : null}
        </View>
      ) : null}

      <SiteFooter />
    </ScrollView>
  );
};

export { ProductScreen as default };
