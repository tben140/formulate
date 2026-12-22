/**
 * The home page's words, shared by web and the app (the theme's are section
 * settings, so the merchant can change them).
 *
 * The saving is read from a real product's plan (cardOffer), never written
 * down: if the plans change, the home page can't go on promising 15%.
 */

import { FREE_SHIPPING_THRESHOLD } from "./free-shipping";
import { formatMoney } from "./format-money";
import { GUARANTEE_TITLE } from "./guarantee";

export const HOME_HEADLINE = "Everyday supplements that never run out";

export const homeSubheading = (savingPercent: number | null): string =>
  savingPercent && savingPercent > 0
    ? `Subscribe and save ${savingPercent}% on selected subscriptions, with free UK delivery. Skip, pause or cancel any time.`
    : "Subscribe for free UK delivery on every order. Skip, pause or cancel any time.";

/** The strip of reasons under the hero, in order. */
export const homeBenefits = (savingPercent: number | null): readonly string[] => [
  ...(savingPercent && savingPercent > 0
    ? [`Save ${savingPercent}% on selected subscriptions`]
    : []),
  `Free UK delivery on subscriptions, and on orders of ${formatMoney(FREE_SHIPPING_THRESHOLD).replace(/\.00$/, "")} or more`,
  "Skip, pause or cancel any time",
  GUARANTEE_TITLE,
];

/**
 * The quiz's invitation. Not shown until the quiz (#124/#125) lands, which
 * shows it only once the quiz's goals exist in Shopify: a link to a quiz that
 * isn't there would 404.
 */
export const QUIZ_PROMPT = {
  title: "Not sure where to start?",
  body: "Answer a few quick questions and we'll suggest a daily routine to match.",
  cta: "Take the quiz",
  path: "/routine",
} as const;
