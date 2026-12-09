import { formatMoney, PREDICTIVE_SEARCH, suggestionTerm } from "@formulate/shopify";
import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, TextInput, View } from "react-native";

import { CollectionFilters } from "../../../components/collection-filters";
import { SiteFooter } from "../../../components/site-footer";
import { useSearch } from "../../../lib/queries";
import { Text } from "../../../components/text";
import { fontFor } from "../../../lib/fonts";
import { ShopImage } from "../../../components/shop-image";

/**
 * Product search (SHO-153), matching the web and theme search pages: results
 * from Shopify's search as Search & Discovery tunes it, with the same filters
 * as a collection.
 *
 * Searches as you type, once typing pauses, rather than on submit: on a phone
 * that's the expected behaviour, and the previous results stay up while the
 * next ones load. The keyboard's search key runs it straight away.
 *
 * This is the app's predictive search (SHO-103). Web and the theme show a
 * short suggestion list under their search box because their full results
 * wait for Enter; here the full results already update as you type (Shopify's
 * search matches a half-typed word, "magn" finds Magnesium Glycinate), so a
 * second list on top would repeat them. What all three share is when they
 * respond: PREDICTIVE_SEARCH's minimum length and pause.
 */
const SearchScreen = () => {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [filterQuery, setFilterQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), PREDICTIVE_SEARCH.debounceMs);
    return () => clearTimeout(timer);
  }, [text]);

  const {
    data,
    isFetching,
    isError,
    error,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = useSearch(term, filterQuery);
  // Every loaded page's products; the first page carries the filters and count.
  const firstPage = data?.pages[0];
  const products = (data?.pages ?? []).flatMap((page) =>
    page.nodes.flatMap((node) => (node.__typename === "Product" ? [node] : [])),
  );
  const searching = suggestionTerm(term) !== null;

  return (
    <FlatList
      data={searching ? products : []}
      keyExtractor={(product) => product.id}
      contentContainerClassName="p-4 gap-3"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      // The footer's email field is last; see collection-view.tsx.
      automaticallyAdjustKeyboardInsets
      ListFooterComponent={
        <>
          {isFetchingNextPage ? (
            <ActivityIndicator
              className="py-4"
              accessibilityLabel="Loading more results"
            />
          ) : isFetchNextPageError ? (
            // Here, not only in the header: by the end of the list the
            // header's error is off-screen.
            <View className="items-center py-4">
              <Text className="text-sm text-foreground-muted">
                {"Couldn't load more results."}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isFetching }}
                disabled={isFetching}
                onPress={() => void fetchNextPage()}
                className="mt-2 rounded-md border border-border px-4 py-2"
              >
                <Text className="text-sm font-medium text-foreground">Try again</Text>
              </Pressable>
            </View>
          ) : null}
          <SiteFooter />
        </>
      }
      ListHeaderComponent={
        <View className="mb-2 gap-4">
          <View className="flex-row items-center gap-2">
            <TextInput
              // TextInput doesn't inherit a font either (SHO-144).
              style={{ fontFamily: fontFor() }}
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => setTerm(text.trim())}
              placeholder="Search products"
              accessibilityLabel="Search products"
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
              className="flex-1 rounded-md border border-ink-400 px-3 py-2.5 text-base text-foreground"
            />
            {isFetching && !isFetchingNextPage ? (
              <ActivityIndicator accessibilityLabel="Searching" />
            ) : null}
          </View>

          {searching && firstPage ? (
            <CollectionFilters
              filters={firstPage.productFilters}
              query={filterQuery}
              onChange={setFilterQuery}
              // The whole result count, not just the pages loaded so far.
              productCount={firstPage.totalCount}
            />
          ) : null}

          {isError ? (
            <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
              {error.message}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <Text className="py-12 text-center text-foreground-muted">
          {!searching
            ? "Search by product name, format or ingredient."
            : firstPage && !isFetching
              ? `No products match “${term}”.`
              : ""}
        </Text>
      }
      // More results load as the end of the list comes near.
      onEndReached={() => {
        // Not during any fetch: a refetch of cached pages and a next-page fetch
        // at once can leave stale pages showing.
        if (hasNextPage && !isFetching) void fetchNextPage();
      }}
      onEndReachedThreshold={0.5}
      renderItem={({ item }) => (
        <Link href={`/products/${item.handle}`} asChild>
          <View
            accessibilityRole="link"
            accessibilityLabel={`${item.title}, ${formatMoney(item.priceRange.minVariantPrice)}`}
            className="flex-row items-center gap-3 rounded-lg border border-border p-3"
          >
            <ShopImage
              url={item.featuredImage?.url}
              width={64}
              height={64}
              style={{ width: 64, height: 64, borderRadius: 8 }}
            />
            <View className="flex-1">
              <Text className="text-base font-medium text-foreground">{item.title}</Text>
              <Text className="mt-1 text-sm text-foreground-muted font-mono">
                {formatMoney(item.priceRange.minVariantPrice)}
              </Text>
            </View>
          </View>
        </Link>
      )}
    />
  );
};

export { SearchScreen as default };
