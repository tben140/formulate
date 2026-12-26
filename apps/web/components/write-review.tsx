"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  submitReview,
  type ReviewFormState,
  type ReviewValues,
} from "@/app/actions/reviews";

const IDLE: ReviewFormState = { status: "idle" };

/**
 * What was typed, kept across the round trip to Shopify's sign-in page, which
 * reloads this page. Session storage: this tab only, gone when it closes.
 */
const draftKey = (productId: string) => `dh-review-draft:${productId}`;

/** Whether it was saved: storage can be blocked or full. */
const saveDraft = (productId: string, form: HTMLFormElement | null): boolean => {
  if (!form) return false;
  const data = new FormData(form);
  const draft: ReviewValues = {
    rating: String(data.get("rating") ?? ""),
    name: String(data.get("name") ?? ""),
    title: String(data.get("title") ?? ""),
    body: String(data.get("body") ?? ""),
  };
  try {
    sessionStorage.setItem(draftKey(productId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
};

const dropDraft = (productId: string) => {
  try {
    sessionStorage.removeItem(draftKey(productId));
  } catch {
    // Storage blocked: there was no draft to drop.
  }
};

const takeDraft = (productId: string): ReviewValues | undefined => {
  try {
    const stored = sessionStorage.getItem(draftKey(productId));
    sessionStorage.removeItem(draftKey(productId));
    const draft: unknown = stored ? JSON.parse(stored) : undefined;
    if (!draft || typeof draft !== "object") return undefined;
    const field = (name: string) => {
      const value = (draft as Record<string, unknown>)[name];
      return typeof value === "string" ? value : "";
    };
    return {
      rating: field("rating"),
      name: field("name"),
      title: field("title"),
      body: field("body"),
    };
  } catch {
    return undefined;
  }
};

/**
 * The thank-you's status region: mounted from the start and only filled on
 * success, since a region inserted with its message already in it can go
 * unannounced (WCAG technique ARIA22).
 */
const ThankYou = ({ sent }: { readonly sent: boolean }) => (
  <p role="status" className={sent ? "mt-4 text-sm text-success" : "sr-only"}>
    {sent
      ? "Thanks: your review has been sent. It appears here once it's been checked."
      : ""}
  </p>
);

const subscribeNever = () => () => {};

/** Why a send failed, with a sign-in link when that's the fix. Always mounted. */
const FormStatus = ({
  state,
  pending,
  onSignIn,
}: {
  readonly state: Awaited<ReturnType<typeof submitReview>>;
  /** Sending again: the message changes, so the same failure is announced again. */
  readonly pending: boolean;
  /** Saves the draft; false when it couldn't be. */
  readonly onSignIn: () => boolean;
}) => {
  // False until this page's script runs. Nothing can save the draft before
  // then, so signing in opens a new tab and leaves what was typed in this one.
  const canSaveDraft = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  // While sending, this tab has to stay: leaving would lose the answer, and
  // coming back to an unsent-looking draft could send the review twice.
  const staysHere = pending || !canSaveDraft;
  return (
    <p
      role="status"
      aria-live="polite"
      className={pending ? "text-foreground-muted" : "text-danger"}
    >
      {pending ? "Sending your review…" : state.status === "error" ? state.message : ""}
      {state.status === "error" && state.signIn ? (
        <>
          {" "}
          {/* A plain link: /account/login is a route handler, and a Link's
            prefetch on hover would run it, replacing a sign-in still
            pending in another tab. */}
          <a
            href={state.signIn}
            onClick={(event) => {
              // Not saved: a new tab leaves what was typed in this one. Set on
              // the link, which the browser follows as soon as this returns.
              if (!staysHere && onSignIn()) event.currentTarget.removeAttribute("target");
              else event.currentTarget.target = "_blank";
            }}
            target={staysHere ? "_blank" : undefined}
            className="underline underline-offset-4"
          >
            Sign in{staysHere ? " (opens in a new tab)" : ""}
          </a>
        </>
      ) : null}
    </p>
  );
};

/**
 * A plain "Write a review" form for Judge.me (via the Worker): rating, name,
 * title and review. Only signed-in customers who bought the product can send
 * one (app/actions/reviews.ts); the form says so up front. Native controls and a real form, so it works
 * before JavaScript and with any assistive technology. Collapsed until asked
 * for, so it doesn't push the reviews down.
 */
export const WriteReview = ({
  productId,
  productTitle,
  path,
}: {
  readonly productId: string;
  readonly productTitle: string;
  /** This page, to come back to after signing in. */
  readonly path: string;
}) => {
  const [state, action, pending] = useActionState(submitReview, IDLE);
  const form = useRef<HTMLFormElement>(null);
  // Back from signing in: what was typed before.
  const [draft, setDraft] = useState<ReviewValues>();
  useEffect(() => {
    // After mount, as session storage isn't there to render on the server.
    // Only a draft found is set: taking it empties storage, so a second run
    // (Strict Mode, in development) mustn't overwrite it with nothing.
    const found = takeDraft(productId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (found) setDraft(found);
  }, [productId]);
  // The shopper may have closed the form while it was sending, and the `open`
  // below doesn't change on a second failure, so each one opens it itself.
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (state.status === "error" && details.current) details.current.open = true;
    // Signing in from another tab leaves this one's draft behind. Once sent, a
    // reload mustn't bring it back as if it hadn't been.
    if (state.status === "sent") dropDraft(productId);
  }, [state, productId]);
  // After a failed send, what was typed comes back (React resets the form).
  const values = state.status === "error" ? state.values : draft;

  const sent = state.status === "sent";

  return (
    <>
      <ThankYou sent={sent} />
      {sent ? null : (
        <details
          ref={details}
          className="mt-6 rounded-md border border-border px-4 py-3"
          // Open again after a failed send, showing the error.
          open={state.status === "error" || draft !== undefined || undefined}
        >
          <summary className="cursor-pointer text-sm font-semibold">
            Write a review
          </summary>
          <form
            ref={form}
            // Remounted when a draft arrives, so the fields take its values.
            key={draft ? "draft" : "blank"}
            action={action}
            // Not natively disabled, so focus isn't dropped; refused here instead.
            onSubmit={(event) => {
              if (pending) event.preventDefault();
            }}
            className="mt-4 space-y-4 text-sm"
          >
            <input type="hidden" name="productId" value={productId} />
            <input type="hidden" name="returnTo" value={path} />

            <p className="text-foreground-muted">
              Reviews are from verified buyers: sign in with the account you ordered with.
            </p>

            <fieldset>
              <legend className="mb-2 font-medium">Your rating of {productTitle}</legend>
              <div className="flex flex-wrap gap-3">
                {[5, 4, 3, 2, 1].map((stars) => (
                  <label key={stars} className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="rating"
                      value={stars}
                      required
                      defaultChecked={values?.rating === String(stars)}
                      // Fixed while sending: an error brings back what was sent,
                      // so a change made meanwhile would be lost.
                      disabled={pending}
                    />
                    {stars} {stars === 1 ? "star" : "stars"}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="review-name" className="mb-1 block font-medium">
                Name
              </label>
              <input
                id="review-name"
                defaultValue={values?.name}
                name="name"
                readOnly={pending}
                required
                maxLength={80}
                autoComplete="name"
                aria-describedby="review-name-hint"
                className="w-full rounded-md border border-border px-3 py-2"
              />
              <p id="review-name-hint" className="mt-1 text-xs text-foreground-muted">
                Shown as your first name and initial.
              </p>
            </div>

            <div>
              <label htmlFor="review-title" className="mb-1 block font-medium">
                Title (optional)
              </label>
              <input
                id="review-title"
                defaultValue={values?.title}
                name="title"
                readOnly={pending}
                maxLength={120}
                className="w-full rounded-md border border-border px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="review-body" className="mb-1 block font-medium">
                Review
              </label>
              <textarea
                id="review-body"
                defaultValue={values?.body}
                name="body"
                readOnly={pending}
                required
                maxLength={2000}
                rows={5}
                className="w-full rounded-md border border-border px-3 py-2"
              />
            </div>

            <FormStatus
              pending={pending}
              state={state}
              onSignIn={() => saveDraft(productId, form.current)}
            />

            <button
              type="submit"
              aria-disabled={pending || undefined}
              className="rounded-md bg-brand-600 px-4 py-2 font-semibold text-surface hover:bg-brand-700 aria-disabled:cursor-wait"
            >
              {pending ? "Sending…" : "Send review"}
            </button>
          </form>
        </details>
      )}
    </>
  );
};
