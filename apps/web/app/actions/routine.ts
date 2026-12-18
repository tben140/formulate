"use server";

import {
  describeError,
  describeForShopper,
  newRoutineId,
  parseAnswers,
  routineCartLines,
  type RoutinePick,
} from "@formulate/shopify";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  cartClient,
  clearCartId,
  readBuyerEmail,
  cartIdForAdd,
  writeCartId,
} from "@/lib/cart";
import { clearSavedAnswers, getRoutineGoals, writeSavedAnswers } from "@/lib/routine";

import type { CartActionState } from "./cart";

/**
 * A product title as the form posted it. It only labels the routine (a line
 * property the shopper sees), so a malformed or forged one is cut short, not
 * trusted for anything.
 */
const readableTitle = (encoded = ""): string => {
  try {
    return decodeURIComponent(encoded).slice(0, 80);
  } catch {
    return "";
  }
};

/**
 * "Subscribe to this routine": every ticked product in one cart request, each
 * on its subscription plan. The shopper can untick products first, which is
 * the "edit before adding" decision on SHO-161.
 *
 * The subscriptions share a routine id as a line property, so Recharge renews
 * them together and the portal can treat them as one routine (SHO-176,
 * `routineCartLines`).
 *
 * Each ticked box posts `item` as "variantId|sellingPlanId|title|planDays"
 * (the plan and its days empty for a one-off product, the title URI-encoded).
 *
 * Shopify can accept part of a batch. A cart-wide diff cannot distinguish our
 * writes from another tab's, so refresh the drawer and explain how to retry.
 */
export const addRoutineToCart = async (
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> => {
  const picks: RoutinePick[] = formData
    .getAll("item")
    .map(String)
    .map((item) => item.split("|"))
    .filter(([variantId]) => variantId?.startsWith("gid://shopify/ProductVariant/"))
    .map(([variantId, sellingPlanId, title, planDays]) => ({
      variantId: variantId!,
      sellingPlanId: sellingPlanId || null,
      planDays: Number(planDays) || null,
      title: readableTitle(title),
    }));
  const lines = routineCartLines(picks, newRoutineId());

  if (lines.length === 0) {
    return { status: "error", message: "Tick at least one product to add." };
  }

  const checked = await cartIdForAdd();
  if (!checked.ok) return { status: "error", message: describeForShopper(checked.error) };
  const cartId = checked.data;
  const { result, storedCartGone, notice } = await cartClient.addLinesOrCreate({
    cartId,
    lines,
    email: readBuyerEmail,
  });

  if (!result.ok) {
    if (storedCartGone) await clearCartId();
    if (cartId) revalidatePath("/", "layout");
    console.error(`[routine] add failed: ${describeError(result.error)}`);
    const message = describeForShopper(result.error);
    return {
      status: "error",
      message:
        cartId && !storedCartGone
          ? `${message} Some items may have been added. Check your cart before trying again.`
          : message,
    };
  }

  await writeCartId(result.data.id);
  revalidatePath("/", "layout");

  return {
    status: "success",
    // Said here too, not only by the cart drawer: without JavaScript the
    // drawer doesn't open, and this is the shopper's only confirmation.
    message: notice ?? "Added to your cart.",
    token: Date.now(),
  };
};

/** "Save my routine": keeps the answers and opens "Your routine". */
export const saveRoutine = async (formData: FormData): Promise<void> => {
  const goals = await getRoutineGoals();
  const answers = parseAnswers(
    new URLSearchParams(String(formData.get("answers") ?? "")),
    goals.map((goal) => goal.key),
  );
  if (answers) await writeSavedAnswers(answers);
  redirect("/routine/yours");
};

export const forgetRoutine = async (): Promise<void> => {
  await clearSavedAnswers();
  redirect("/routine");
};
