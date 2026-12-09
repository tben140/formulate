/**
 * How web and the app word the routine the shopper has ticked: the period a
 * total is for, and why each product is there. One copy so the two can't
 * disagree. The theme says the same through its locale (routine-quiz.js).
 */

import {
  deliveryEvery,
  type RoutineGoal,
  type RoutineItem,
  type RoutineSelection,
} from "./routine-quiz";

/** "a month", or the plan's real rhythm when it isn't monthly. */
export const perMonth = (deliveryDays: number | null): string =>
  deliveryDays === null || deliveryDays === 30
    ? "a month"
    : `a month, delivered ${deliveryEvery(deliveryDays)}`;

/** One product's price period: its plan's rhythm, or "one-off" without a plan. */
export const itemPeriod = (item: RoutineItem): string =>
  item.product.sellingPlanId ? perMonth(item.product.deliveryDays) : "one-off";

/** What a selection's total is for: "in total", "a month, delivered every month", … */
export const totalPeriod = ({ allSubscriptions, rhythm }: RoutineSelection): string =>
  !allSubscriptions
    ? "in total"
    : rhythm === 30
      ? "a month, delivered every month"
      : rhythm !== null
        ? perMonth(rhythm)
        : "a month, on each product's delivery rhythm";

/** "For your focus goal", "For your focus and energy goals". */
export const forYourGoals = (
  item: RoutineItem,
  goals: readonly RoutineGoal[],
): string => {
  const label = (key: string) =>
    goals.find((goal) => goal.key === key)?.label.toLowerCase() ?? key;
  const plural = item.forGoals.length > 1 ? "s" : "";
  return `For your ${item.forGoals.map(label).join(" and ")} goal${plural}`;
};
