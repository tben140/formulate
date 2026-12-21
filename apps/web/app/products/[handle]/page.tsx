import { viewedProduct } from "@formulate/analytics";
import { DEFAULT_COLLECTION_HANDLE } from "@formulate/shopify";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AddToCartForm } from "@/components/add-to-cart-form";
import { JsonLd } from "@/components/json-ld";
import Link from "@/components/link";
import { ProductGallery, type GalleryImage } from "@/components/product-gallery";
import { StorefrontErrorState } from "@/components/storefront-error";
import { TrackViewedProduct } from "@/components/track-viewed-product";
import { getProduct } from "@/lib/catalogue";
import { baseOpenGraph } from "@/lib/site";
import { breadcrumbJsonLd, metaDescription, productJsonLd } from "@/lib/structured-data";

interface PageProps {
  readonly params: Promise<{ handle: string }>;
}

const dedupeGalleryImages = (
  featured: GalleryImage | null | undefined,
  nodes: readonly GalleryImage[],
): readonly GalleryImage[] => {
  const seen = new Set<string>();
  const ordered: GalleryImage[] = [];
  for (const img of [featured, ...nodes]) {
    if (!img || seen.has(img.url)) continue;
    seen.add(img.url);
    ordered.push(img);
  }
  return ordered;
};

export const generateMetadata = async ({ params }: PageProps): Promise<Metadata> => {
  const { handle } = await params;
  const result = await getProduct(handle);
  const product = result.ok ? result.data.product : null;
  if (!product) return {};

  const description = metaDescription(product.seo.description ?? product.description);
  const image = product.featuredImage;

  return {
    title: product.seo.title ?? product.title,
    ...(description ? { description } : {}),
    // Relative, resolved against metadataBase. Query strings are dropped on
    // purpose: tracking parameters must not create duplicate URLs.
    alternates: { canonical: `/products/${product.handle}` },
    openGraph: {
      ...baseOpenGraph,
      url: `/products/${product.handle}`,
      title: product.title,
      ...(description ? { description } : {}),
      ...(image
        ? {
            images: [
              {
                url: image.url,
                ...(image.width ? { width: image.width } : {}),
                ...(image.height ? { height: image.height } : {}),
                alt: image.altText ?? product.title,
              },
            ],
          }
        : {}),
    },
  };
};

const ProductPage = async ({ params }: PageProps) => {
  const { handle } = await params;

  // Cached per request: generateMetadata already fetched it.
  const result = await getProduct(handle);

  if (!result.ok) return <StorefrontErrorState error={result.error} />;

  const product = result.data.product;
  if (!product) notFound();

  const galleryImages = dedupeGalleryImages(product.featuredImage, product.images.nodes);
  const anyAvailable = product.variants.nodes.some((v) => v.availableForSale);

  return (
    <article className="pb-16 md:pb-8">
      <JsonLd data={productJsonLd(product)} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: product.title, path: `/products/${product.handle}` },
        ])}
      />

      {/*
        Built here, on the server, so the store domain never reaches the client
        bundle — only the emitting needs a browser.
      */}
      <TrackViewedProduct
        payload={viewedProduct(product, process.env.SHOPIFY_STORE_DOMAIN ?? "")}
      />

      <div className="mb-4 hidden md:block">
        <Link
          href={`/collections/${DEFAULT_COLLECTION_HANDLE}`}
          className="text-sm text-link underline underline-offset-4"
        >
          &larr; Back to collection
        </Link>
      </div>

      <div className="grid items-start gap-6 md:grid-cols-[1.08fr_0.92fr] md:gap-10">
        <ProductGallery
          images={galleryImages}
          productTitle={product.title}
          availableForSale={anyAvailable}
        />

        <div>
          <div className="flex items-center justify-between gap-3">
            <Link
              href={`/collections/${DEFAULT_COLLECTION_HANDLE}`}
              className="text-xs text-link underline underline-offset-4 md:hidden"
            >
              &larr; Back to collection
            </Link>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                anyAvailable
                  ? "border-success-border bg-success-surface text-success"
                  : "border-border bg-surface-muted text-foreground-muted"
              }`}
            >
              {anyAvailable ? "In stock" : "Currently sold out"}
            </span>
          </div>

          <h1 className="mt-2.5 text-2xl font-semibold tracking-tight md:text-3xl">
            {product.title}
          </h1>

          {/*
            Buy box sits immediately under the title so variant choices, UK
            DMCCA subscription terms, and the primary CTA are reachable without
            scrolling past long-form product copy.
          */}
          <AddToCartForm product={product} />

          {/* Trust reassurance bar with even space-around rhythm. */}
          <div className="mt-5 flex items-center justify-around gap-2 border-y border-border py-3 text-xs text-foreground-muted">
            <span>Next-day UK</span>
            <span>30-day returns</span>
            <span>Batch COA</span>
          </div>

          {/* Progressive-disclosure accordions with >= 44px touch targets. */}
          <div className="mt-2 divide-y divide-border border-b border-border">
            {product.description ? (
              <details open className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-3 text-sm font-medium">
                  <span>Details &amp; formulation</span>
                  <span
                    aria-hidden="true"
                    className="font-mono text-base text-foreground-muted transition-transform duration-200 group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="pb-4 text-sm leading-relaxed text-foreground-muted">
                  {product.description}
                </p>
              </details>
            ) : null}

            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-3 text-sm font-medium">
                <span>Delivery &amp; 30-day returns</span>
                <span
                  aria-hidden="true"
                  className="font-mono text-base text-foreground-muted transition-transform duration-200 group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="pb-4 text-sm leading-relaxed text-foreground-muted">
                Standard UK tracked delivery is £3.95, or free on orders over £40. Order
                before 4pm for same-day Royal Mail Tracked 24 dispatch. Unopened packs can
                be returned within 30 days.
              </p>
            </details>

            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-3 text-sm font-medium">
                <span>Third-party batch testing</span>
                <span
                  aria-hidden="true"
                  className="font-mono text-base text-foreground-muted transition-transform duration-200 group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="pb-4 text-sm leading-relaxed text-foreground-muted">
                Every batch is independently assayed in the UK for elemental potency and
                heavy metals, with zero artificial colours or synthetic flow agents.
              </p>
            </details>
          </div>
        </div>
      </div>
    </article>
  );
};

export { ProductPage as default };
