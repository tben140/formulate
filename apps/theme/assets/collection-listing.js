/**
 * Applies a listing's filters and sort as they change
 * (snippets/collection-filters.liquid), the theme's version of apps/web's
 * AutoSubmitForm. Without this file the forms submit as plain GETs.
 *
 * A change fetches the section through the Section Rendering API and swaps
 * in the parts that change: the filter groups and their counts, the totals,
 * the chips, the forms' hidden fields and the products. The sidebar element
 * itself stays, so the phone sheet (`#filters:target`) stays open, and so do
 * any groups the shopper opened. Focus returns to the control they used. If
 * the fetch fails, it falls back to loading the page.
 */
(() => {
  // Once per page, however many listings render this script.
  if (document.documentElement.classList.contains("listing-js")) return;
  document.documentElement.classList.add("listing-js");

  /** @param {Element} from @param {Element} to @param {string} selector */
  const swap = (from, to, selector) => {
    const current = from.querySelector(selector);
    const next = to.querySelector(selector);
    if (current && next) current.replaceWith(next);
    else if (current) current.remove();
    return { current, next };
  };

  // The section can be replaced while an earlier response is still in flight.
  /** @type {WeakMap<Element, AbortController>} */
  const requests = new WeakMap();

  /** @param {HTMLFormElement} form */
  const validatePrices = (form) => {
    const fields = Array.from(form.querySelectorAll('input[type="number"]'));
    for (const field of fields) {
      if (!(field instanceof HTMLInputElement)) continue;
      // Match the GBP price grammar used by parseFilterPrice on web and mobile.
      const invalid =
        field.value && !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(field.value);
      field.setCustomValidity(invalid ? (form.dataset.invalidPrice ?? "") : "");
    }
    const from = fields.find((field) => field.getAttribute("name")?.endsWith(".gte"));
    const to = fields.find((field) => field.getAttribute("name")?.endsWith(".lte"));
    if (
      from instanceof HTMLInputElement &&
      to instanceof HTMLInputElement &&
      from.valueAsNumber > to.valueAsNumber
    )
      to.setCustomValidity(form.dataset.reversedPrice ?? "");
    return form.reportValidity();
  };

  document.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== "number")
      return;
    const form = event.target.closest("[data-listing-form]");
    // A response that lands before blur would replace the field mid-edit.
    const listing = form?.closest("[data-listing]");
    if (listing) requests.get(listing)?.abort();
    form?.querySelectorAll('input[type="number"]').forEach((field) => {
      if (field instanceof HTMLInputElement) field.setCustomValidity("");
    });
  });

  /** @param {Element} listing @param {Element} next @param {Map<string | null, boolean>} opened */
  const updateResults = (listing, next, opened) => {
    swap(listing, next, "[data-listing-groups]");
    swap(listing, next, ".listing__actions");
    swap(listing, next, ".listing__toggle");
    swap(listing, next, "[data-listing-results]");
    const total = listing.querySelector("[data-listing-total]");
    const nextTotal = next.querySelector("[data-listing-total]");
    if (total && nextTotal) total.textContent = nextTotal.textContent;

    const chips = next.querySelector(".listing__chips");
    listing.querySelector(".listing__chips")?.remove();
    if (chips) listing.querySelector("[data-listing-results]")?.before(chips);

    // Each form's hidden fields carry the other form's state.
    const forms = listing.querySelectorAll("[data-listing-form]");
    const nextForms = next.querySelectorAll("[data-listing-form]");
    forms.forEach((own, index) => {
      const fresh = nextForms[index];
      if (!fresh) return;
      own
        .querySelectorAll(':scope > input[type="hidden"]')
        .forEach((input) => input.remove());
      own.prepend(...fresh.querySelectorAll(':scope > input[type="hidden"]'));
    });

    listing.querySelectorAll("details[data-group]").forEach((group) => {
      const was = opened.get(group.getAttribute("data-group"));
      if (was !== undefined)
        group.toggleAttribute("open", was || group.hasAttribute("open"));
    });
  };

  /** @param {HTMLFormElement} form @param {Element} listing */
  const listingUrl = (form, listing) => {
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string" && value.trim() !== "") params.append(name, value);
    }
    // Hidden sort fields lag behind edits while the section is loading.
    const sort = listing.querySelector('select[name="sort_by"]');
    if (sort instanceof HTMLSelectElement) {
      params.delete("sort_by");
      if (sort.value) params.set("sort_by", sort.value);
    }
    const url = new URL(form.action, location.href);
    url.search = params.toString();
    return url;
  };

  /** @param {Element} listing */
  const focusSelector = (listing) => {
    const focused = document.activeElement;
    if (!listing.contains(focused)) return null;
    if (!(focused instanceof HTMLInputElement || focused instanceof HTMLSelectElement))
      return null;
    const name = `[name="${CSS.escape(focused.name)}"]:not([type="hidden"])`;
    return focused instanceof HTMLInputElement && focused.type === "checkbox"
      ? `${name}[value="${CSS.escape(focused.value)}"]`
      : name;
  };

  /** @param {Element} listing @param {Element} next @param {URL} url */
  const displayResults = (listing, next, url) => {
    // Focus and expanded groups may have changed during the request.
    const focusKey = focusSelector(listing);
    const opened = new Map(
      [...listing.querySelectorAll("details[data-group]")].map((group) => [
        group.getAttribute("data-group"),
        group.hasAttribute("open"),
      ]),
    );
    updateResults(listing, next, opened);
    history.replaceState(null, "", `${url.pathname}${url.search}${location.hash}`);
    if (focusKey)
      /** @type {HTMLElement | null} */ (listing.querySelector(focusKey))?.focus();
  };

  /** @param {HTMLFormElement} form */
  const apply = async (form) => {
    const listing = form.closest("[data-listing]");
    if (!listing) return;
    requests.get(listing)?.abort();
    const panel = listing.querySelector("form.listing__form");
    const filters = panel instanceof HTMLFormElement ? panel : form;
    if (!validatePrices(filters)) return;
    const controller = new AbortController();
    requests.set(listing, controller);
    const url = listingUrl(filters, listing);
    listing.setAttribute("aria-busy", "true");
    try {
      const request = new URL(url);
      request.searchParams.set(
        "section_id",
        listing.getAttribute("data-section-id") ?? "",
      );
      const response = await fetch(request, { signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      if (controller.signal.aborted) return;
      const next = doc.querySelector("[data-listing]");
      if (!next) throw new Error("no listing");

      displayResults(listing, next, url);
    } catch {
      if (!controller.signal.aborted) location.assign(url);
    } finally {
      if (requests.get(listing) === controller) {
        requests.delete(listing);
        listing.removeAttribute("aria-busy");
      }
    }
  };

  document.addEventListener("change", (event) => {
    const form =
      event.target instanceof Element
        ? event.target.closest("[data-listing-form]")
        : null;
    if (form instanceof HTMLFormElement) apply(form);
  });
  document.addEventListener("submit", (event) => {
    const form =
      event.target instanceof Element
        ? event.target.closest("[data-listing-form]")
        : null;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    apply(form);
  });
})();
