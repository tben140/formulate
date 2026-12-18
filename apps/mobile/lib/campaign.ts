import {
  activeCampaign,
  CampaignByHandleQuery,
  campaignCountdown,
  countdownStartsAt,
  campaignNow,
  CampaignsQuery,
  type CampaignNode,
  describeError,
  toCampaign,
  type CampaignView,
  type CountdownWindow,
} from "@formulate/shopify";
import { useQuery } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState, useSyncExternalStore } from "react";

import { AppState } from "react-native";

import { storefront } from "./storefront";

/**
 * Campaigns in the app (SHO-169). The dates are checked at render, against
 * the visitor's view, so a campaign appears and disappears on time even from
 * a cached query. An app left open across a start or end time re-renders
 * then (`scheduleNextChange`), so banners, badges and offers change together.
 *
 * The view, as on web:
 * - `preview`: a campaign opened through its preview link
 *   (`formulate://pages/campaigns/<handle>?preview=<token>`), for this app
 *   session. The token is checked by the web site, so it's never in the app.
 * - `access`: email-link campaigns reached through `/discount/<code>`,
 *   remembered on the device.
 *
 * `EXPO_PUBLIC_CAMPAIGN_PREVIEW_AT` (an ISO time) moves the clock instead.
 * Development builds only.
 */

const ACCESS_KEY = "doublehelix.campaign.access";
const HANDLE = /^[a-z0-9-]{1,64}$/;

let state: {
  preview: string | null;
  access: ReadonlySet<string>;
  /** Bumped when a campaign starts or ends, so everything re-renders. */
  tick: number;
} = {
  preview: null,
  access: new Set(),
  tick: 0,
};
const listeners = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  if (!listeners.size)
    foreground = AppState.addEventListener("change", (status) => {
      if (status === "active") refreshClock();
    });
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) foreground?.remove();
  };
};

// Restored once at startup; until then nothing email-only shows, which is the
// safe side. Merged with anything granted meanwhile (an email link that opened
// the app), and grants wait for it, so neither loses the other's handles.
const restored = SecureStore.getItemAsync(ACCESS_KEY)
  .then((value) => {
    const stored = (value ?? "").split(",").filter((h) => HANDLE.test(h));
    set({ access: new Set([...stored, ...state.access]) });
  })
  .catch(() => undefined);

/** Remembers that this device came through a campaign's email link. */
export const grantCampaignAccess = async (handle: string): Promise<void> => {
  if (!HANDLE.test(handle)) return;
  await restored;
  const access = [...state.access].filter((known) => known !== handle).slice(-9);
  const next = new Set([...access, handle]);
  set({ access: next });
  await SecureStore.setItemAsync(ACCESS_KEY, [...next].join(",")).catch(() => undefined);
};

let changeTimer: ReturnType<typeof setTimeout> | undefined;

let foreground: ReturnType<typeof AppState.addEventListener> | undefined;
let latest: readonly (CampaignNode | null | undefined)[] = [];

// A stale query need not refetch while the screen stays mounted.
const refreshClock = () => {
  scheduleNextChange(latest);
  set({ tick: state.tick + 1 });
};
const scheduleNextChange = (nodes: readonly (CampaignNode | null | undefined)[]) => {
  latest = nodes;
  const now = campaignClock().getTime();
  const next = Math.min(
    ...nodes
      .map(toCampaign)
      .flatMap((campaign) =>
        campaign
          ? [campaign.earlyAccessStartsAt, campaign.startsAt, campaign.endsAt].flatMap(
              (at) => (at ? [at.getTime()] : []),
            )
          : [],
      )
      .filter((time) => time > now),
  );
  clearTimeout(changeTimer);
  if (Number.isFinite(next))
    changeTimer = setTimeout(refreshClock, Math.min(next - now, 86_400_000));
};

/**
 * Starts a preview if the web site accepts the token. Returns whether it did.
 * Needs EXPO_PUBLIC_WEB_URL, the web storefront's address.
 */
export const startCampaignPreview = async (handle: string, token: string) => {
  const web = process.env.EXPO_PUBLIC_WEB_URL ?? "";
  if (!web || !HANDLE.test(handle) || !token) return false;
  const ok = await fetch(`${web}/api/campaign-preview`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: token,
  }).then(
    (response) => response.status === 204,
    () => false,
  );
  if (ok) set({ preview: handle });
  return ok;
};

export const stopCampaignPreview = () => set({ preview: null });

/**
 * How far a preview time (EXPO_PUBLIC_CAMPAIGN_PREVIEW_AT, development only)
 * is from the real clock. The preview runs on from when the app started, so a
 * countdown moves; with no preview (or an invalid one) it's 0.
 */
const previewOffset =
  campaignNow(__DEV__ ? process.env.EXPO_PUBLIC_CAMPAIGN_PREVIEW_AT : null).getTime() -
  Date.now();

const campaignClock = (): Date => new Date(Date.now() + previewOffset);

/** Who's looking, for the shared campaign rules. */
export const useCampaignView = (): CampaignView => {
  // The third snapshot is for the web build's static render, which throws
  // without one ("Missing getServerSnapshot"). The same state: there's no
  // access or preview on the server.
  const current = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  return { now: campaignClock(), preview: current.preview, access: current.access };
};

const unwrap = <T>(
  result: Awaited<ReturnType<typeof storefront.request<T, never>>>,
): T => {
  if (!result.ok) throw new Error(describeError(result.error));
  return result.data;
};

/** The live campaign for this visitor, or null. Refreshed every five minutes at most. */
export const useActiveCampaign = () => {
  const view = useCampaignView();
  const { data } = useQuery({
    queryKey: ["campaigns"],
    queryFn: async () => {
      const data = unwrap(await storefront.request(CampaignsQuery, {}));
      scheduleNextChange(data.metaobjects.nodes);
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
  return data ? activeCampaign(data.metaobjects.nodes, view) : null;
};

/** One campaign and its products, for its screen. */
export const useCampaign = (handle: string) =>
  useQuery({
    queryKey: ["campaign", handle],
    queryFn: async () =>
      unwrap(await storefront.request(CampaignByHandleQuery, { handle })),
    enabled: handle.length > 0,
  });

/**
 * The campaign's end for display (SHO-169): "Ends in 5h 12m" in its last day,
 * else `label` ("Ends 23:59 Mon 30 Nov"). Ticks every 30 seconds only within
 * the last day, by the campaign clock, so a preview time counts down too.
 */
export const useCampaignEnds = (
  endsAt: Date,
  label: string,
  window: CountdownWindow = "24h",
): string => {
  const [, setTick] = useState(0);
  const text = campaignCountdown(endsAt, campaignClock(), window) ?? label;
  const counting = text !== label;
  const end = endsAt.getTime();
  useEffect(() => {
    const tick = () => setTick((n) => n + 1);
    if (counting) {
      const timer = setInterval(tick, 30_000);
      return () => clearInterval(timer);
    }
    // Not yet in the countdown window: wake when it opens, so a screen left
    // open starts counting down then rather than at its next render.
    const opens = countdownStartsAt(new Date(end), window);
    if (!opens) return;
    const untilWindow = opens.getTime() - campaignClock().getTime();
    if (untilWindow <= 0) return;
    const timer = setTimeout(tick, Math.min(untilWindow + 1000, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [counting, end, window]);
  return text;
};

const SEEN_KEY = "doublehelix.campaign.seen";
const SEEN_FOR = 7 * 24 * 60 * 60 * 1000;

/**
 * Remembers a visit to a campaign's screen for a week (SHO-169), so the cart
 * is tagged with it (`_campaign`) for `campaigns report`. As web's
 * campaign_seen cookie.
 */
export const rememberCampaignSeen = async (handle: string): Promise<void> => {
  if (!HANDLE.test(handle)) return;
  await SecureStore.setItemAsync(SEEN_KEY, `${handle}.${Date.now()}`).catch(
    () => undefined,
  );
};

/** The campaign screen seen in the last week, if any. */
export const seenCampaign = async (): Promise<string | null> => {
  const value = await SecureStore.getItemAsync(SEEN_KEY).catch(() => null);
  const [handle = "", at = "0"] = (value ?? "").split(".");
  return HANDLE.test(handle) && Date.now() - Number(at) < SEEN_FOR ? handle : null;
};
