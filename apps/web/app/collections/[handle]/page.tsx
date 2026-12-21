import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CollectionListing } from "@/components/collection-listing";
import { JewelBadge } from "@/components/jewel-badge";
import { JsonLd } from "@/components/json-ld";
import { StorefrontErrorState } from "@/components/storefront-error";
import { getCollection } from "@/lib/catalogue";
import { baseOpenGraph } from "@/lib/site";
import { breadcrumbJsonLd, metaDescription } from "@/lib/structured-data";

interface PageProps {
  /** Next 15+ passes route params as a Promise. */
  readonly params: Promise<{ handle: string }>;
}

export const generateMetadata = async ({ params }: PageProps): Promise<Metadata> => {
  const { handle } = await params;
  const result = await getCollection(handle);
  const collection = result.ok ? result.data.collection : null;
  if (!collection) return {};

  const description = metaDescription(
    collection.seo.description ?? collection.description,
  );

  return {
    title: collection.seo.title ?? collection.title,
    ...(description ? { description } : {}),
    alternates: { canonical: `/collections/${handle}` },
    openGraph: {
      ...baseOpenGraph,
      url: `/collections/${handle}`,
      title: collection.title,
      ...(description ? { description } : {}),
    },
  };
};

const CollectionPage = async ({ params }: PageProps) => {
  const { handle } = await params;

  // Cached per request: generateMetadata already fetched it.
  const result = await getCollection(handle);

  if (!result.ok) return <StorefrontErrorState error={result.error} />;

  const collection = result.data.collection;
  if (!collection) notFound();

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: collection.title, path: `/collections/${handle}` },
        ])}
      />

      <header className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <JewelBadge material="emerald">Free UK delivery over £40</JewelBadge>
          <span className="font-mono text-xs text-foreground-muted">
            Batch tested · 30-day returns
          </span>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          {collection.title}
        </h1>
        {collection.description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-foreground-muted sm:text-base">
            {collection.description}
          </p>
        ) : null}
      </header>

      <CollectionListing
        products={collection.products.nodes}
        collectionTitle={collection.title}
      />
    </>
  );
};

export { CollectionPage as default };
