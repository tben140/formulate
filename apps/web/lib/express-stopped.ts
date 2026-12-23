/**
 * Why a Shop Pay permalink (app/cart/[lines]) sent the shopper back. It
 * travels as a code in the URL, never as text, so a crafted link can't put
 * words on the page.
 */
export const EXPRESS_STOPPED_PARAM = "express-stopped";

/** The variant they had chosen (numeric id), so the page can choose it again. */
export const EXPRESS_VARIANT_PARAM = "express-variant";

const MESSAGES = {
  stock:
    "We couldn't start express checkout because there isn't enough stock. You haven't been charged. Try a smaller quantity.",
  gift: "We couldn't add your free gift. You haven't been charged. Choose Shop Pay again to continue without it.",
  failed:
    "We couldn't start express checkout. You haven't been charged. Try again, or add the product to your cart instead.",
} as const;

export type ExpressStopped = keyof typeof MESSAGES;

export const expressStoppedMessage = (reason: string | null): string | null =>
  reason !== null && Object.hasOwn(MESSAGES, reason)
    ? MESSAGES[reason as ExpressStopped]
    : null;
