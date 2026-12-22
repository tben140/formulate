import {
  formatReviewDate,
  ratingLabel,
  reviewsAddedMessage,
  singleRatingLabel,
  summaryForReviews,
  uniqueReviews,
  type PublicReview,
  type ReviewSummary,
} from "@formulate/shopify";
import { Image } from "expo-image";
import { useEffect } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";

import { useReviews } from "../lib/reviews";
import { Stars } from "./stars";

const FIRST_FAILED = "Reviews couldn't be loaded.";
const MORE_FAILED = "More reviews couldn't be loaded. Please try again.";

const ReviewItem = ({ review }: { readonly review: PublicReview }) => (
  <View className="gap-2 border-t border-border py-4">
    <View className="flex-row flex-wrap items-center gap-2">
      <Stars value={review.rating} label={singleRatingLabel(review.rating)} size={14} />
      {review.title ? (
        <Text className="font-semibold text-foreground">{review.title}</Text>
      ) : null}
    </View>
    {/* Always labelled: invented reviews shown as genuine are unlawful (DMCC Act 2024). */}
    {review.sample ? (
      <Text className="self-start rounded border border-border bg-surface-muted px-2 py-0.5 text-xs font-medium text-foreground">
        Sample review, written for this demo store
      </Text>
    ) : null}
    {review.body ? (
      <Text className="text-base text-foreground">{review.body}</Text>
    ) : null}
    {review.pictures.length > 0 ? (
      <View className="flex-row gap-2">
        {review.pictures.slice(0, 4).map((url, index, shown) => (
          <Image
            key={url}
            source={url}
            contentFit="cover"
            style={{ width: 64, height: 64, borderRadius: 6 }}
            alt={`From ${review.author}'s review, ${index + 1} of ${shown.length}`}
            accessibilityLabel={`From ${review.author}'s review, ${index + 1} of ${shown.length}`}
            // expo-image leaves images out of VoiceOver's order otherwise.
            accessible
            accessibilityIgnoresInvertColors
          />
        ))}
      </View>
    ) : null}
    <Text className="text-sm text-foreground-muted">
      {review.author}
      {review.verifiedBuyer ? " · Verified buyer" : ""}
      {review.createdAt ? ` · ${formatReviewDate(review.createdAt)}` : ""}
    </Text>
  </View>
);

/** Before the first page: loading, or a retry when it failed. */
const FirstPage = ({
  failed,
  retry,
}: {
  readonly failed: boolean;
  readonly retry: () => void;
}) => {
  // Android reads the live region below; iOS has none.
  useEffect(() => {
    if (failed && Platform.OS === "ios")
      AccessibilityInfo.announceForAccessibility(FIRST_FAILED);
  }, [failed]);

  return failed ? (
    <>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        className="text-sm text-foreground-muted"
      >
        {FIRST_FAILED}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={retry}
        className="items-center self-start rounded-md border border-border px-4 py-3"
      >
        <Text className="text-sm font-semibold text-foreground">Try again</Text>
      </Pressable>
    </>
  ) : (
    <ActivityIndicator className="self-start" accessibilityLabel="Loading reviews" />
  );
};

/** `hasMore`: the page limit ended the search before a public review was found. */
const NoReviews = ({ hasMore }: { readonly hasMore: boolean }) => (
  <Text className="text-foreground-muted">
    {hasMore ? "There are no reviews to show here." : "No reviews yet."}
  </Text>
);

/**
 * The product's reviews, matching web's components/product-reviews.tsx: the
 * summary, the reviews ten at a time, "Show more reviews". Hidden without the
 * Worker's URL. While the first page loads it says so; if it fails, a retry,
 * and the screen carries on. A later page that fails keeps what's shown.
 */
export const ProductReviews = ({
  handle,
  summary,
}: {
  readonly handle: string;
  readonly summary: ReviewSummary | null;
}) => {
  const reviews = useReviews(handle);
  // Disabled (no Worker configured): nothing to show or wait for.
  if (reviews.isPending && reviews.fetchStatus === "idle") return null;
  const heading = (
    <Text accessibilityRole="header" className="text-xl font-semibold text-foreground">
      Reviews
    </Text>
  );
  if (!reviews.data) {
    return (
      <View className="mt-4 gap-2">
        {heading}
        <FirstPage failed={reviews.isError} retry={() => void reviews.refetch()} />
      </View>
    );
  }
  const list = uniqueReviews(reviews.data.pages.flatMap((page) => page.reviews));
  // Not hasNextPage: the page limit ends loading with reviews left over.
  const hasMore = reviews.data.pages.at(-1)?.hasMore ?? false;
  const shownSummary = summaryForReviews(summary, list, hasMore);

  const loadMore = async () => {
    if (reviews.isFetchingNextPage) return;
    const result = await reviews.fetchNextPage();
    if (result.isFetchNextPageError) {
      // Android reads the message's live region below; iOS has none.
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(MORE_FAILED);
      return;
    }
    const pages = result.data?.pages ?? [];
    const last = pages.at(-1);
    if (!last) return;
    const shown = uniqueReviews(pages.flatMap((page) => page.reviews)).length;
    AccessibilityInfo.announceForAccessibility(
      reviewsAddedMessage(shown - list.length, shown, last.hasMore),
    );
  };

  return (
    <View className="mt-4 gap-2">
      {heading}
      {shownSummary ? (
        <View className="flex-row items-center gap-2">
          <Stars value={shownSummary.average} label={ratingLabel(shownSummary)} />
          <Text
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            className="text-sm text-foreground"
          >
            {shownSummary.average} · {shownSummary.count}{" "}
            {shownSummary.count === 1 ? "review" : "reviews"}
          </Text>
        </View>
      ) : null}
      {list.length > 0 ? (
        <View className="border-b border-border">
          {list.map((review) => (
            <ReviewItem key={review.id} review={review} />
          ))}
        </View>
      ) : null}
      {list.length === 0 && !reviews.hasNextPage ? <NoReviews hasMore={hasMore} /> : null}
      {reviews.hasNextPage ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: reviews.isFetchingNextPage }}
          onPress={() => void loadMore()}
          className="mt-2 items-center rounded-md border border-border px-4 py-3"
        >
          <Text className="text-sm font-semibold text-foreground">
            {reviews.isFetchingNextPage ? "Loading…" : "Show more reviews"}
          </Text>
        </Pressable>
      ) : null}
      {reviews.isFetchNextPageError ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="text-sm text-danger"
        >
          {MORE_FAILED}
        </Text>
      ) : null}
    </View>
  );
};
