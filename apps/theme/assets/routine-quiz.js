import { LitElement, html, nothing } from "lit";
import {
  dietsFrom,
  deliveryEvery,
  formatKind,
  frequencyInDays,
  monthlyPlan,
  parseAnswers,
  scoreRoutine,
  serializeAnswers,
} from "@theme/routine-quiz-core";
import { addItems } from "@theme/cart-api";
import { openCartDrawer, replaceCartDrawer } from "@theme/cart-drawer";

/**
 * @typedef {import("@theme/routine-quiz-core").QuizAnswers} QuizAnswers
 * @typedef {import("@theme/routine-quiz-core").Routine} Routine
 * @typedef {import("@theme/routine-quiz-core").RoutineGoal} RoutineGoal
 * @typedef {import("@theme/routine-quiz-core").RoutineItem} RoutineItem
 * @typedef {import("@theme/routine-quiz-core").RoutineProduct} RoutineProduct
 *
 * @typedef {Object} LiquidPlan
 * @property {string} id
 * @property {string} frequency The plan's frequency option, as written ("30-day").
 * @property {number} perDeliveryCents
 *
 * @typedef {Object} LiquidProduct One product as sections/routine-quiz.liquid writes it.
 * @property {string} id
 * @property {string} handle
 * @property {string} title
 * @property {boolean} available Product and chosen variant both for sale.
 * @property {string[]} tags
 * @property {string} variantId
 * @property {number} priceCents
 * @property {string} currencyCode
 * @property {{ url: string, altText: string | null } | null} image
 * @property {LiquidPlan[]} plans Only plans an app owns, already filtered.
 *
 * @typedef {Object} LiquidGoal
 * @property {string} key
 * @property {string} label
 * @property {LiquidProduct[]} products
 *
 * @typedef {Record<string, string>} Strings Copy from locales/, read by `t` in Liquid.
 */

/**
 * The theme's routine quiz (SHO-215): the same questions, scoring and
 * recommendations as web and the app, without leaving the store.
 *
 * Liquid renders the questions as a plain GET form, so the page reads and
 * submits with no JavaScript. This component does what Liquid can't: it reads
 * the answers from the URL, scores them with the shared scorer
 * (routine-quiz-core.js, generated from packages/shopify) and renders an
 * editable routine that goes into the cart in one request.
 *
 * Lit renders into the light DOM, into `[data-routine-results]`, so the
 * theme's tokens and stylesheet apply as they do everywhere else.
 *
 * ⚠️ Goals, never symptoms (ADR 0009). Wording comes from Shopify (goal
 * labels) and locales/; nothing here says what a product does
 * (docs/claims-wording.md).
 */
class RoutineQuiz extends LitElement {
  /** @override */
  static properties = {
    answers: { state: true },
    ticked: { state: true },
    status: { state: true },
  };

  constructor() {
    super();
    /** @type {QuizAnswers | null} */
    this.answers = null;
    /** @type {ReadonlySet<string>} */
    this.ticked = new Set();
    /** @type {"idle" | "adding" | "added" | "error"} */
    this.status = "idle";
    /** @type {RoutineGoal[]} */
    this.goals = [];
    /** @type {Strings} */
    this.strings = {};
    /** @type {AbortController | null} */
    this.listeners = null;
  }

  /**
   * The light DOM, not a shadow root, so the theme's stylesheet applies.
   *
   * @override
   * @returns {HTMLElement}
   */
  createRenderRoot() {
    return this.querySelector("[data-routine-results]") ?? this;
  }

  /** @override */
  connectedCallback() {
    this.goals = toGoals(readJson(this, "[data-routine-goals]", []));
    this.strings = readJson(this, "[data-routine-strings]", {});
    super.connectedCallback();

    this.listeners = new AbortController();
    const { signal } = this.listeners;
    this.querySelector("form")?.addEventListener(
      "submit",
      (event) => this.#onSubmit(event),
      {
        signal,
      },
    );
    this.querySelector("form")?.addEventListener("change", () => this.#limitGoals(), {
      signal,
    });
    window.addEventListener("popstate", () => this.#readUrl(), { signal });
    this.#readUrl();
  }

  /** @override */
  disconnectedCallback() {
    super.disconnectedCallback();
    this.listeners?.abort();
  }

  /** The answers in the address bar, if they make a complete quiz. */
  #readUrl() {
    const answers = parseAnswers(
      new URLSearchParams(window.location.search),
      this.goals.map((goal) => goal.key),
    );
    this.#show(answers);
    if (answers) this.#fillForm(answers);
  }

  /** @param {QuizAnswers | null} answers */
  #show(answers) {
    this.answers = answers;
    const routine = answers ? scoreRoutine(answers, this.goals) : null;
    this.ticked = new Set(routine?.items.map((item) => item.product.id) ?? []);
    this.status = "idle";
  }

  /**
   * Ticks the form to match a shared link or the back button, so editing
   * starts from the answers on screen.
   *
   * @param {QuizAnswers} answers
   */
  #fillForm(answers) {
    const form = this.querySelector("form");
    if (!form) return;
    for (const input of form.querySelectorAll("input")) {
      const value = /** @type {Record<string, string>} */ ({
        diet: answers.diet,
        format: answers.format ?? "",
        budget: answers.budget,
      })[input.name];
      input.checked =
        input.name === "goals"
          ? answers.goals.includes(input.value)
          : input.value === value;
    }
  }

  /**
   * No more than MAX_GOALS goals: further boxes are disabled once that many
   * are ticked, rather than an error after submitting.
   */
  #limitGoals() {
    const boxes = [...this.querySelectorAll('input[name="goals"]')].map(
      (box) => /** @type {HTMLInputElement} */ (box),
    );
    const max = Number(this.dataset.maxGoals ?? "2");
    const full = boxes.filter((box) => box.checked).length >= max;
    for (const box of boxes) box.disabled = full && !box.checked;
    boxes[0]?.setCustomValidity("");
  }

  /** @param {SubmitEvent} event */
  #onSubmit(event) {
    const form = /** @type {HTMLFormElement} */ (event.currentTarget);
    const params = new URLSearchParams(/** @type {any} */ (new FormData(form)));
    const answers = parseAnswers(
      params,
      this.goals.map((goal) => goal.key),
    );
    if (!answers) {
      // Diet and budget are `required` radios, so only goals get here.
      event.preventDefault();
      const first = /** @type {HTMLInputElement | null} */ (
        form.querySelector('input[name="goals"]')
      );
      first?.setCustomValidity(this.#t("choose_goal"));
      first?.reportValidity();
      return;
    }
    event.preventDefault();
    window.history.pushState(null, "", `?${serializeAnswers(answers)}`);
    this.#show(answers);
    void this.updateComplete.then(() => {
      /** @type {HTMLElement | null} */ (this.renderRoot.querySelector("h2"))?.focus();
    });
  }

  /**
   * @param {string} key
   * @param {Record<string, string | number>} [values] For `[name]` placeholders.
   */
  #t(key, values = {}) {
    return Object.entries(values).reduce(
      (text, [name, value]) => text.replaceAll(`[${name}]`, String(value)),
      this.strings[key] ?? key,
    );
  }

  /** @param {number} amount @param {string} currencyCode */
  #money(amount, currencyCode) {
    return new Intl.NumberFormat(document.documentElement.lang || "en-GB", {
      style: "currency",
      currency: currencyCode,
    }).format(amount);
  }

  /** @param {number | null} days */
  #perMonth(days) {
    return days === null || days === 30
      ? this.#t("per_month")
      : this.#t("per_month_every", { every: deliveryEvery(days) });
  }

  /** @param {RoutineItem} item */
  #forGoals(item) {
    const labels = item.forGoals.map(
      (key) => this.goals.find((goal) => goal.key === key)?.label.toLowerCase() ?? key,
    );
    return this.#t(labels.length > 1 ? "for_goals" : "for_goal", {
      goals: labels.join(this.#t("and")),
    });
  }

  /** @param {string} id */
  #toggle(id) {
    const next = new Set(this.ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.ticked = next;
    this.status = "idle";
  }

  /** @param {RoutineItem[]} chosen */
  async #add(chosen) {
    this.status = "adding";
    try {
      const result = await addItems(
        chosen.map(({ product }) => ({
          variantId: product.variantId,
          quantity: 1,
          sellingPlanId: product.sellingPlanId,
        })),
      );
      replaceCartDrawer(result.sections);
      openCartDrawer();
      this.status = "added";
    } catch {
      this.status = "error";
    }
  }

  /** @override */
  render() {
    if (!this.answers) return nothing;
    const routine = scoreRoutine(this.answers, this.goals);

    if (routine.items.length === 0) {
      return html`
        <h2 class="routine-quiz__heading" tabindex="-1">${this.#t("heading")}</h2>
        <p class="routine-quiz__muted">
          ${this.#t(routine.leftOutForBudget > 0 ? "nothing_budget" : "nothing")}
        </p>
      `;
    }

    const chosen = routine.items.filter((item) => this.ticked.has(item.product.id));
    const currencyCode = routine.items[0]?.product.currencyCode ?? "GBP";
    const total =
      Math.round(chosen.reduce((sum, item) => sum + item.product.monthlyPrice, 0) * 100) /
      100;
    const allSubscriptions = chosen.every((item) => item.product.sellingPlanId);
    const rhythms = new Set(chosen.map((item) => item.product.deliveryDays));
    const rhythm = rhythms.size === 1 ? ([...rhythms][0] ?? null) : null;
    const totalNote = !allSubscriptions
      ? this.#t("in_total")
      : rhythm === 30
        ? this.#t("total_monthly")
        : rhythm !== null
          ? this.#perMonth(rhythm)
          : this.#t("total_mixed");

    return html`
      <h2 class="routine-quiz__heading" tabindex="-1">${this.#t("heading")}</h2>
      ${
        routine.leftOutForBudget > 0
          ? html`<p class="routine-quiz__muted">
              ${
                routine.leftOutForBudget === 1
                  ? this.#t("left_out_one")
                  : this.#t("left_out_many", { count: routine.leftOutForBudget })
              }
            </p>`
          : nothing
      }
      <ul class="routine-quiz__items" role="list">
        ${routine.items.map(
          (item) => html`
            <li>
              <label class="routine-quiz__item">
                <input
                  type="checkbox"
                  .checked=${this.ticked.has(item.product.id)}
                  @change=${() => this.#toggle(item.product.id)}
                />
                ${
                  item.product.image
                    ? html`<img
                        class="routine-quiz__image"
                        src=${item.product.image.url}
                        alt=""
                        width="64"
                        height="64"
                        loading="lazy"
                      />`
                    : nothing
                }
                <span class="routine-quiz__name">
                  <a href="/products/${item.product.handle}">${item.product.title}</a>
                  <span class="routine-quiz__muted">${this.#forGoals(item)}</span>
                </span>
                <span class="routine-quiz__price">
                  <span class="routine-quiz__amount"
                    >${this.#money(item.product.monthlyPrice, item.product.currencyCode)}</span
                  >
                  <span class="routine-quiz__muted"
                    >${
                      item.product.sellingPlanId
                        ? this.#perMonth(item.product.deliveryDays)
                        : this.#t("one_off")
                    }</span
                  >
                </span>
              </label>
            </li>
          `,
        )}
      </ul>
      <div class="routine-quiz__total">
        <p>
          <strong>${this.#money(total, currencyCode)}</strong>
          <span class="routine-quiz__muted">${totalNote}</span>
        </p>
        <button
          type="button"
          class="routine-quiz__button"
          ?disabled=${this.status === "adding" || chosen.length === 0}
          @click=${() => this.#add(chosen)}
        >
          ${
            this.status === "adding"
              ? this.#t("adding")
              : allSubscriptions
                ? this.#t("subscribe")
                : this.#t("add")
          }
        </button>
      </div>
      <p role="status" class="routine-quiz__muted">
        ${
          this.status === "added"
            ? this.#t("added")
            : this.status === "error"
              ? this.#t("error")
              : ""
        }
      </p>
      <p class="routine-quiz__muted">${this.#t("footer")}</p>
    `;
  }
}

/**
 * The JSON a `<script type="application/json">` inside the element holds, or
 * `fallback` if it's missing or malformed.
 *
 * @template T
 * @param {Element} root
 * @param {string} selector
 * @param {T} fallback
 * @returns {T}
 */
const readJson = (root, selector, fallback) => {
  try {
    return JSON.parse(root.querySelector(selector)?.textContent ?? "") ?? fallback;
  } catch {
    return fallback;
  }
};

/**
 * Liquid's goals as the shared scorer's, with the same rules as web's
 * `toRoutineProduct` (packages/shopify/src/routine-quiz-data.ts): diet and
 * format from tags, and the plan closest to monthly from the plans an app
 * owns. A goal with no label, key or products is left out, and goals sort by
 * label, as on web.
 *
 * @param {LiquidGoal[]} goals
 * @returns {RoutineGoal[]}
 */
const toGoals = (goals) =>
  goals
    .flatMap((goal) => {
      const key = goal.key?.trim();
      const label = goal.label?.trim();
      const products = (goal.products ?? []).map(toProduct);
      return key && label && products.length > 0 ? [{ key, label, products }] : [];
    })
    .sort((a, b) => a.label.localeCompare(b.label, "en-GB"));

/**
 * @param {LiquidProduct} product
 * @returns {RoutineProduct}
 */
const toProduct = (product) => {
  const plan = monthlyPlan(
    product.plans.map((choice) => ({
      id: choice.id,
      frequencyDays: frequencyInDays(choice.frequency),
      perDeliveryPrice: choice.perDeliveryCents / 100,
    })),
  );
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    available: product.available,
    suits: dietsFrom(product.tags),
    format: formatKind(product.tags),
    variantId: product.variantId,
    sellingPlanId: plan?.id ?? null,
    deliveryDays: plan?.deliveryDays ?? null,
    monthlyPrice: plan?.monthlyPrice ?? product.priceCents / 100,
    currencyCode: product.currencyCode,
    image: product.image,
  };
};

if (!customElements.get("routine-quiz")) {
  customElements.define("routine-quiz", RoutineQuiz);
}
