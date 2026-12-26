"use client";

import { useRouter } from "next/navigation";
import { parseFilterPrice } from "@formulate/shopify";
import { useEffect, useRef, useTransition, type ReactNode } from "react";

import { useHydrated } from "@/lib/use-hydrated";

const listingParams = (filters: HTMLFormElement, listing: Element | null) => {
  const params = new URLSearchParams();
  for (const [name, value] of new FormData(filters)) {
    if (typeof value === "string" && value.trim() !== "") params.append(name, value);
  }
  const sort = listing?.querySelector<HTMLSelectElement>('select[name="sort_by"]');
  if (sort) {
    params.delete("sort_by");
    if (sort.value) params.set("sort_by", sort.value);
  }
  return params;
};

/**
 * Puts each control back to what the page rendered for it, except a price the
 * shopper is still working on: being typed, or refused and waiting to be put
 * right. It isn't applied yet, so it's newer than any page that arrives
 * meanwhile. Once they've moved on (a chip, "Clear all"), the page wins.
 */
const matchToPage = (form: HTMLFormElement, drafts: ReadonlySet<EventTarget>) => {
  const active = document.activeElement;
  const editing = active !== null && drafts.has(active);
  for (const control of form.elements) {
    if (control instanceof HTMLSelectElement)
      control.value = control.dataset.applied ?? control.value;
    else if (control instanceof HTMLInputElement && control.type === "checkbox")
      control.checked = control.defaultChecked;
    else if (control instanceof HTMLInputElement && control.type === "number") {
      if (editing && drafts.has(control)) continue;
      control.value = control.defaultValue;
      // Its error was about the price just replaced, and would block the form.
      control.setCustomValidity("");
    }
  }
};

/**
 * A GET form that applies itself as it changes, once JavaScript runs: a
 * ticked box or a sort choice replaces the URL in place, without a reload or
 * a jump to the top. A price field applies on Enter or when you leave it (its
 * change event). Without JavaScript it is a plain form with a submit button.
 *
 * Empty fields are left out, as `withoutEmptyFilters` would tidy them. The
 * URL's #fragment is kept, so the phone filter sheet (`#filters:target`) stays
 * open while you choose.
 *
 * A results count beside the list is an `aria-live` region, so a screen
 * reader hears each change land (WCAG 3.2.2: the change is announced, and
 * focus stays where it was).
 */
export const AutoSubmitForm = ({
  action,
  applied,
  className,
  children,
}: {
  action: string;
  /** The choices the page is showing, as text: it changes when they do. */
  applied: string;
  className?: string;
  children: ReactNode;
}) => {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const ref = useRef<HTMLFormElement>(null);
  /** The controls changed and not yet applied. */
  const drafts = useRef(new Set<EventTarget>());

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    // Hidden inputs support plain GETs but reflect the last server response.
    // Read both live controls when a second edit beats the first navigation.
    const listing = form.closest("[data-product-listing]");
    const filterForm = () =>
      listing?.querySelector<HTMLFormElement>("aside#filters form") ?? form;
    const priceFields = () =>
      Array.from(filterForm().querySelectorAll<HTMLInputElement>('input[type="number"]'));
    const clearError = () => {
      for (const input of priceFields()) input.setCustomValidity("");
    };

    // React's onChange fires on each keystroke. Native change waits until
    // the shopper commits a price, so "12.50" never routes through "1".
    const apply = (event: Event) => {
      if (event.type === "submit") event.preventDefault();
      clearError();
      const bounds = priceFields();
      for (const input of bounds) {
        if (input.value && parseFilterPrice(input.value) === null)
          input.setCustomValidity(
            "Enter a price with up to two decimal places, for example 12.50.",
          );
      }
      const from = bounds.find((input) => input.name.endsWith(".gte"));
      const to = bounds.find((input) => input.name.endsWith(".lte"));
      if (from && to && from.valueAsNumber > to.valueAsNumber)
        to.setCustomValidity("The maximum price must be at least the minimum price.");
      const filters = filterForm();
      if (!filters.reportValidity()) {
        // The browser moves focus to the refused price, which may be the other
        // one of the pair, so both are kept.
        for (const input of bounds) drafts.current.add(input);
        return;
      }
      drafts.current.clear();
      const params = listingParams(filters, listing);
      const url = `${action}${params.size > 0 ? `?${params}` : ""}${window.location.hash}`;
      startTransition(() => router.replace(url, { scroll: false }));
    };
    const type = (event: Event) => {
      if (event.target) drafts.current.add(event.target);
      clearError();
    };
    form.addEventListener("input", type);
    form.addEventListener("change", apply);
    form.addEventListener("submit", apply);
    return () => {
      form.removeEventListener("input", type);
      form.removeEventListener("change", apply);
      form.removeEventListener("submit", apply);
    };
  }, [action, router, startTransition]);

  /*
   * React leaves a control alone once the shopper has used it, so a filter
   * removed elsewhere (its chip, "Clear all", Back) would stay ticked, and the
   * next change would apply it again. Match the controls to the page instead.
   * Not a `key` on the form: rebuilding it would drop keyboard focus from the
   * box just ticked. Once for each change of the page, and never while a
   * change made here is still on its way: that tick is newer than the page.
   * The first page needs no matching, and matching it would undo whatever the
   * shopper chose before JavaScript ran.
   */
  const matched = useRef(applied);
  useEffect(() => {
    if (pending || matched.current === applied) return;
    matched.current = applied;
    if (ref.current) matchToPage(ref.current, drafts.current);
  }, [applied, pending]);

  return (
    <form
      ref={ref}
      method="get"
      action={action}
      className={className}
      aria-busy={pending || undefined}
    >
      {children}
    </form>
  );
};

/** Shown only until JavaScript runs: the submit button AutoSubmitForm replaces. */
export const WithoutJs = ({ children }: { children: ReactNode }) =>
  useHydrated() ? null : children;

/** Shown only once JavaScript runs. */
export const WithJs = ({ children }: { children: ReactNode }) =>
  useHydrated() ? children : null;
