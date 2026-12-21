import {
  freeShippingMessage,
  freeShippingProgress,
  type MoneyLike,
} from "@formulate/shopify";
import { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";

/**
 * How far the cart is from free standard delivery. The counterpart of apps/web's
 * <FreeShippingBar /> and the theme's cart-drawer section, from the same shared
 * `freeShippingProgress`.
 *
 * Changes are announced with both `accessibilityLiveRegion` (Android) and
 * `announceForAccessibility` (iOS). The prop alone does nothing on iOS; see the
 * note on `announce()` in email-capture.tsx.
 *
 * Only a *change* is announced. The first message, when the sheet opens, is
 * left for VoiceOver to reach in reading order. Announcing it would talk over
 * the sheet's own arrival.
 */
export const FreeShippingBar = ({
  subtotal,
  variant = "banner",
}: {
  readonly subtotal: MoneyLike | null;
  readonly variant?: "banner" | "inline";
}) => {
  const progress = subtotal ? freeShippingProgress(subtotal) : null;
  const message = progress ? freeShippingMessage(progress) : "";

  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (previous.current !== null && message && message !== previous.current) {
      if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
    }
    previous.current = message;
  }, [message]);

  if (!progress) return null;

  const unlocked = progress.kind === "unlocked";
  const containerClass =
    variant === "inline"
      ? `rounded-lg border px-3.5 py-3 ${
          unlocked
            ? "border-success-border bg-success-surface"
            : "border-border bg-surface"
        }`
      : `border-b px-4 py-3 ${
          unlocked ? "border-success-border bg-success-surface" : "border-border bg-page"
        }`;

  return (
    <View className={containerClass}>
      <View className="flex-row items-center justify-between gap-2">
        <Text
          accessibilityLiveRegion="polite"
          className={`flex-1 text-xs font-medium ${
            unlocked ? "text-success" : "text-foreground"
          }`}
        >
          {message}
        </Text>
        <View className="rounded-full border border-success-border bg-success-surface px-2 py-0.5">
          <Text className="text-[11px] font-semibold text-success">
            {unlocked ? "Unlocked" : "Free over £40"}
          </Text>
        </View>
      </View>

      {/* Decoration. The sentence above carries the information. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-border"
      >
        <View
          className="h-full rounded-full bg-success"
          style={{ width: `${Math.floor(progress.fraction * 100)}%` }}
        />
      </View>
    </View>
  );
};
