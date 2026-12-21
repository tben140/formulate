"use client";

import { Image } from "@shopify/hydrogen-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { JewelBadge } from "./jewel-badge";

export interface GalleryImage {
  readonly url: string;
  readonly altText?: string | null;
  readonly width?: number | null;
  readonly height?: number | null;
}

interface ProductGalleryProps {
  readonly images: readonly GalleryImage[];
  readonly productTitle: string;
  readonly availableForSale: boolean;
}

/**
 * Full-bleed 4:3 swipeable gallery on mobile and sticky 4:3 thumbnail gallery
 * on desktop.
 *
 * Mobile omits image counters and overlaid arrows to keep photography
 * uncluttered; pagination tabs carry 28x28px hit targets around 5px visual
 * dots (WCAG 2.5.8) and implement ArrowLeft/ArrowRight keyboard navigation per
 * the W3C APG tablist pattern. Desktop thumbnails keep a visible border even
 * when unselected so pale photography never blends into warm porcelain.
 */
export const ProductGallery = ({
  images,
  productTitle,
  availableForSale,
}: ProductGalleryProps) => {
  const [index, setIndex] = useState(0);
  const frameRef = useRef<HTMLDivElement | null>(null);

  const count = images.length;
  const safeIndex = count > 0 ? Math.min(index, count - 1) : 0;

  // Bind touch/mouse swipe on the viewport element so the landmark region
  // itself stays non-interactive and keyboard navigation lives on real buttons.
  useEffect(() => {
    const el = frameRef.current;
    if (!el || count <= 1) return;

    let startX: number | null = null;
    let startY: number | null = null;

    const onDown = (event: PointerEvent) => {
      startX = event.clientX;
      startY = event.clientY;
    };

    const onUp = (event: PointerEvent) => {
      if (startX === null || startY === null) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      startX = null;
      startY = null;
      if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy)) {
        setIndex((current) => (current + (dx < 0 ? 1 : -1) + count) % count);
      }
    };

    const onCancel = () => {
      startX = null;
      startY = null;
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
    };
  }, [count]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (count <= 1) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setIndex((current) => (current + 1) % count);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setIndex((current) => (current - 1 + count) % count);
    }
  };

  if (count === 0) {
    return (
      <div
        className="-mx-4 flex aspect-[4/3] items-center justify-center border-y border-border bg-surface-muted text-sm text-foreground-muted md:mx-0 md:rounded-xl md:border"
        aria-hidden="true"
      >
        No image
      </div>
    );
  }

  return (
    <section
      aria-roledescription={count > 1 ? "carousel" : undefined}
      aria-label={`${productTitle} gallery`}
      className="md:sticky md:top-6"
    >
      <div
        ref={frameRef}
        className="relative -mx-4 aspect-[4/3] touch-pan-y overflow-hidden border-b border-border bg-surface-muted select-none md:mx-0 md:rounded-xl md:border"
      >
        <div
          className="flex h-full w-full transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${safeIndex * 100}%)` }}
        >
          {images.map((image, i) => {
            const isNearSquare =
              typeof image.width === "number" &&
              typeof image.height === "number" &&
              image.height > 0 &&
              image.width / image.height < 1.15;
            return (
              <div key={image.url} className="h-full min-w-full">
                <Image
                  data={image}
                  sizes="(min-width: 768px) 48vw, 100vw"
                  className={`pointer-events-none h-full w-full ${
                    isNearSquare ? "object-contain" : "object-cover"
                  }`}
                  alt={image.altText ?? `${productTitle} — image ${i + 1}`}
                  // Only the lead slide can be the page's LCP.
                  loading={i === 0 ? "eager" : "lazy"}
                  fetchPriority={i === 0 ? "high" : "auto"}
                />
              </div>
            );
          })}
        </div>

        {/* Slide-1 specimen tag (capped at 2 per card). */}
        {safeIndex === 0 ? (
          <div className="pointer-events-none absolute top-3 left-3.5 z-10 flex flex-col items-start gap-1.5">
            {availableForSale ? (
              <JewelBadge material="emerald">Batch tested</JewelBadge>
            ) : (
              <JewelBadge material="ruby">Sold out</JewelBadge>
            )}
          </div>
        ) : null}
      </div>

      {/* Mobile pagination pips with 28x28px touch targets. */}
      {count > 1 ? (
        <div
          className="mt-1 flex items-center justify-center md:hidden"
          role="tablist"
          aria-label="Gallery slides"
        >
          {images.map((image, i) => {
            const active = i === safeIndex;
            return (
              <button
                key={image.url}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`View image ${i + 1} of ${count}`}
                onClick={() => setIndex(i)}
                onKeyDown={handleTabKeyDown}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md"
              >
                <span
                  aria-hidden="true"
                  className={`block h-1.5 rounded-full transition-all duration-200 ${
                    active ? "w-4 bg-foreground" : "w-1.5 bg-border-strong"
                  }`}
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Desktop 4:3 thumbnail strip with visible borders on unselected thumbs. */}
      {count > 1 ? (
        <div
          className="mt-3 hidden grid-cols-5 gap-2.5 md:grid"
          role="tablist"
          aria-label="Gallery thumbnails"
        >
          {images.map((image, i) => {
            const active = i === safeIndex;
            return (
              <button
                key={image.url}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`View image ${i + 1} of ${count}`}
                onClick={() => setIndex(i)}
                onKeyDown={handleTabKeyDown}
                className={`aspect-[4/3] cursor-pointer overflow-hidden rounded-lg bg-surface-muted transition-colors ${
                  active
                    ? "border-2 border-selection-border"
                    : "border border-border hover:border-border-strong"
                }`}
              >
                <Image
                  data={image}
                  sizes="120px"
                  className="h-full w-full object-cover"
                  alt=""
                  loading="lazy"
                />
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
};
