import { BRAND_NAME } from "@formulate/tokens";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { View } from "react-native";

import { CampaignBanner } from "../../../components/campaign-banner";
import { DemoNotice } from "../../../components/demo-notice";
import { fontFor } from "../../../lib/fonts";

/**
 * One stack per tab, shared by Shop and Search (Expo Router's shared routes:
 * this folder exists once on disk but is mounted as both `(shop)` and
 * `(search)`). Each tab therefore has its own history, so a product opened
 * from Search is still there when you come back to Search, and Back on it
 * returns to the results, not to the shop.
 *
 * The two differ only in where they start: Shop on home, Search on search,
 * set by `unstable_settings` below (Expo Router 58 no longer takes
 * `initialRouteName` on the Stack itself).
 */
export const unstable_settings = {
  initialRouteName: "index",
  search: { initialRouteName: "search" },
};

const SharedStack = () => (
  <Stack
    // Wraps every screen below its native header, including screens added
    // later, so the demo notice can't be forgotten on one.
    screenLayout={({ children }) => (
      <View className="flex-1">
        <DemoNotice />
        <CampaignBanner />
        {children}
      </View>
    )}
    screenOptions={{
      headerStyle: { backgroundColor: "#ffffff" },
      // Native headers don't use the Text wrapper, so they get the face here.
      // The face carries the weight; a fontWeight too would let Android add a
      // fake bold on top.
      headerTitleStyle: { fontFamily: fontFor("font-semibold"), fontWeight: "normal" },
      headerTintColor: "#0f172a",
      contentStyle: { backgroundColor: "#ffffff" },
    }}
  >
    <Stack.Screen
      name="index"
      options={{
        title: BRAND_NAME,
        headerTitle: () => (
          <Image
            source={require("../../../assets/brand/double-helix-wordmark-light.png")}
            contentFit="contain"
            accessibilityLabel={BRAND_NAME}
            style={{ width: 152, height: 50 }}
          />
        ),
      }}
    />
    <Stack.Screen name="search" options={{ title: "Search" }} />
    <Stack.Screen name="collections/[handle]" options={{ title: "" }} />
    <Stack.Screen name="products/[handle]" options={{ title: "Product" }} />
    <Stack.Screen name="policies/[handle]" options={{ title: "" }} />
    <Stack.Screen name="shop" options={{ title: "Shop" }} />
    <Stack.Screen name="pages/campaigns/[handle]" options={{ title: "" }} />
  </Stack>
);

export { SharedStack as default };
