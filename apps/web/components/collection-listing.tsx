"use client";

import { formatMoney } from "@formulate/shopify";
import { Image } from "@shopify/hydrogen-react";
import { useId, useMemo, useState } from "react";

import Link from "@/components/link";

export interface CollectionProduct {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly featuredImage?: {
    readonly url: string;
    readonly altText?: string | null;
    readonly width?: number | null;
    readonly height?: number | null;
  } | null;
  readonly priceRange: {
    readonly minVariantPrice: {
      readonly amount: string;
      readonly currencyCode: string;
    };
  };
}

interface CollectionListingProps {
  readonly products: readonly CollectionProduct[];
  readonly collectionTitle: string;
}

type SortKey = "featured" | "price-asc" | "price-desc" | "title-asc";
type PriceBand = "all" | "under-20" | "20-to-40" | "over-40";
type ViewMode = "grid" | "list";

/** Products per row at the widest breakpoint (`lg:grid-cols-3`). */
const FIRST_ROW = 3;

const PRICE_BANDS: ReadonlyArray<{ readonly id: PriceBand; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "under-20", label: "Under £20" },
  { id: "20-to-40", label: "£20–£40" },
  { id: "over-40", label: "£40+" },
];

const parsePrice = (amount: string): number => {
  const numeric = Number(amount);
  return Number.isFinite(numeric) ? numeric : 0;
};

const matchesPriceBand = (amount: number, band: PriceBand): boolean => {
  switch (band) {
    case "under-20":
      return amount < 20;
    case "20-to-40":
      return amount >= 20 && amount <= 40;
    case "over-40":
      return amount > 40;
    case "all":
      return true;
  }
};

/**
 * Existing Shopify catalogue photos are square (1:1) while newer Double Helix
 * photography is 4:3 landscape. Detecting square/portrait sources prevents
 * `object-cover` from clipping bottle caps inside the 4:3 card frame.
 */
const isSquareOrPortrait = (
  image: NonNullable<CollectionProduct["featuredImage"]>,
): boolean =>
  typeof image.width === "number" &&
  typeof image.height === "number" &&
  image.height > 0 &&
  image.width / image.height < 1.15;

/**
 * Interactive collection toolbar and product grid/list.
 *
 * All product data is fetched on the server in `CollectionPage` so the full
 * catalogue renders in the initial HTML; client state handles sorting,
 * price-band filtering, and grid/list switching without extra network trips.
 */
export const CollectionListing = ({
  products,
  collectionTitle,
}: CollectionListingProps) => {
  const [sortBy, setSortBy] = useState<SortKey>("featured");
  const [priceBand, setPriceBand] = useState<PriceBand>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const sortSelectId = useId();

  // Only show price-band pills that actually match at least one item in the
  // collection, so small demo catalogues never present dead filter chips.
  const availableBands = useMemo(() => {
    const prices = products.map((product) =>
      parsePrice(product.priceRange.minVariantPrice.amount),
    );
    return PRICE_BANDS.filter(
      (band) =>
        band.id === "all" || prices.some((price) => matchesPriceBand(price, band.id)),
    );
  }, [products]);

  const visibleProducts = useMemo(() => {
    const filtered =
      priceBand === "all"
        ? [...products]
        : products.filter((product) =>
            matchesPriceBand(
              parsePrice(product.priceRange.minVariantPrice.amount),
              priceBand,
            ),
          );

    switch (sortBy) {
      case "price-asc":
        filtered.sort(
          (a, b) =>
            parsePrice(a.priceRange.minVariantPrice.amount) -
            parsePrice(b.priceRange.minVariantPrice.amount),
        );
        break;
      case "price-desc":
        filtered.sort(
          (a, b) =>
            parsePrice(b.priceRange.minVariantPrice.amount) -
            parsePrice(a.priceRange.minVariantPrice.amount),
        );
        break;
      case "title-asc":
        filtered.sort((a, b) => a.title.localeCompare(b.title, "en-GB"));
        break;
      case "featured":
        break;
    }

    return filtered;
  }, [products, priceBand, sortBy]);

  const isFiltered = priceBand !== "all" || sortBy !== "featured";

  return (
    <section aria-label={`${collectionTitle} products`}>
      {/* Controls bar: filter chips, result count, sort & Grid/List toggle */}
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {availableBands.length > 2 ? (
            <div
              role="group"
              aria-label="Filter by price"
              className="flex flex-wrap items-center gap-1.5"
            >
              {availableBands.map((band) => {
                const active = priceBand === band.id;
                return (
                  <button
                    key={band.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPriceBand(band.id)}
                    className={`min-h-10 rounded-lg border px-3 text-xs font-medium transition-colors ${
                      active
                        ? "border-selection-border bg-selection-surface text-foreground shadow-xs"
                        : "border-border bg-page text-foreground-muted hover:border-selection-border hover:text-foreground"
                    }`}
                  >
                    {band.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          <p
            aria-live="polite"
            className="font-mono text-xs text-foreground-muted tabular-nums"
          >
            {visibleProducts.length === products.length
              ? `${products.length} ${products.length === 1 ? "formula" : "formulations"}`
              : `${visibleProducts.length} of ${products.length} formulations`}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2.5 sm:justify-end">
          <div className="flex items-center gap-2">
            <label
              htmlFor={sortSelectId}
              className="text-xs font-medium text-foreground-muted"
            >
              Sort
            </label>
            <select
              id={sortSelectId}
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as SortKey)}
              className="min-h-10 rounded-lg border border-border bg-page px-2.5 text-xs font-medium text-foreground transition-colors hover:border-selection-border"
            >
              <option value="featured">Featured</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="title-asc">Name: A–Z</option>
            </select>
          </div>

          <div
            role="group"
            aria-label="Layout view"
            className="inline-flex rounded-lg border border-border bg-page p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === "grid"}
              aria-label="Grid view"
              onClick={() => setViewMode("grid")}
              className={`flex min-h-9 min-w-9 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors ${
                viewMode === "grid"
                  ? "border border-selection-border bg-selection-surface text-foreground"
                  : "border border-transparent text-foreground-muted hover:text-foreground"
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="currentColor"
              >
                <rect x="1.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="9.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="1.5" y="9.5" width="5" height="5" rx="1" />
                <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
              </svg>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              aria-label="List view"
              onClick={() => setViewMode("list")}
              className={`flex min-h-9 min-w-9 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors ${
                viewMode === "list"
                  ? "border border-selection-border bg-selection-surface text-foreground"
                  : "border border-transparent text-foreground-muted hover:text-foreground"
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="currentColor"
              >
                <rect x="1.5" y="2" width="13" height="2.6" rx="1" />
                <rect x="1.5" y="6.7" width="13" height="2.6" rx="1" />
                <rect x="1.5" y="11.4" width="13" height="2.6" rx="1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {visibleProducts.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
          <p className="text-base font-medium text-foreground">
            No formulations match this price range.
          </p>
          <p className="mt-1 text-sm text-foreground-muted">
            Reset filters to view the full {collectionTitle.toLowerCase()} range.
          </p>
          {isFiltered ? (
            <button
              type="button"
              onClick={() => {
                setPriceBand("all");
                setSortBy("featured");
              }}
              className="mt-4 min-h-10 rounded-lg border border-selection-border bg-selection-surface px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      ) : (
        <ul
          className={
            viewMode === "grid"
              ? "grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
              : "flex flex-col gap-4"
          }
        >
          {visibleProducts.map((product, index) => {
            const squareImage = product.featuredImage
              ? isSquareOrPortrait(product.featuredImage)
              : false;
            const formattedPrice = formatMoney(product.priceRange.minVariantPrice);

            return (
              <li key={product.id}>
                <Link
                  href={`/products/${product.handle}`}
                  className={`group flex h-full overflow-hidden rounded-xl border border-border bg-surface transition-colors hover:border-selection-border ${
                    viewMode === "list"
                      ? "flex-col sm:flex-row sm:items-center"
                      : "flex-col"
                  }`}
                >
                  <div
                    className={`relative aspect-[4/3] overflow-hidden bg-surface-muted ${
                      squareImage ? "flex items-center justify-center p-2.5" : ""
                    } ${viewMode === "list" ? "w-full shrink-0 sm:w-56" : "w-full"}`}
                  >
                    {product.featuredImage ? (
                      <Image
                        data={product.featuredImage}
                        sizes={
                          viewMode === "list"
                            ? "(min-width: 640px) 224px, 95vw"
                            : "(min-width: 1024px) 320px, (min-width: 640px) 46vw, 95vw"
                        }
                        className={`transition-transform duration-300 group-hover:scale-[1.02] ${
                          squareImage
                            ? "h-full w-auto max-w-full rounded-lg object-contain"
                            : "h-full w-full object-cover"
                        }`}
                        // The first row is on screen at load, and its first image
                        // is the Largest Contentful Paint on a phone. Hydrogen's
                        // Image defaults to lazy, which delayed it (SHO-143).
                        // Three is the widest row; everything below stays lazy.
                        loading={index < FIRST_ROW ? "eager" : "lazy"}
                        fetchPriority={index === 0 ? "high" : "auto"}
                      />
                    ) : (
                      <div
                        className="flex h-full items-center justify-center text-sm text-foreground-muted"
                        aria-hidden="true"
                      >
                        No image
                      </div>
                    )}
                  </div>

                  <div
                    className={`flex flex-1 flex-col justify-between gap-3 p-4 ${
                      viewMode === "list"
                        ? "sm:flex-row sm:items-center sm:justify-between sm:p-5"
                        : ""
                    }`}
                  >
                    <div>
                      <h2 className="text-base font-semibold tracking-tight text-foreground group-hover:text-link">
                        {product.title}
                      </h2>
                      <p className="mt-1 font-mono text-sm font-medium text-foreground-muted tabular-nums">
                        From {formattedPrice}
                      </p>
                    </div>

                    <div
                      className={`flex items-center justify-between border-t border-border pt-3 text-xs ${
                        viewMode === "list"
                          ? "sm:flex-col sm:items-end sm:gap-2 sm:border-t-0 sm:pt-0"
                          : ""
                      }`}
                    >
                      <span className="font-medium text-success">
                        Subscribe &amp; save
                      </span>
                      <span className="font-medium text-link group-hover:underline">
                        Select supply &rarr;
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
