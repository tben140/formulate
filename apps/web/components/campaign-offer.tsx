import {
  campaignEndsLabel,
  campaignPath,
  offerLimits,
  type Campaign,
} from "@formulate/shopify";
import Link from "@/components/link";

import { CampaignBadge } from "@/components/campaign-badge";
import { CampaignEnds } from "@/components/campaign-ends";

/**
 * The campaign on a product page (SHO-169): the offer as Shopify will apply it
 * at checkout, the real end time (counting down in its last day), and what
 * subscribers get instead. With a single-price offer the purchase options
 * show the price too (`OfferPrice`); otherwise this states the offer.
 *
 * `variants` names the variants covered when the campaign doesn't cover all.
 */
export const CampaignOffer = ({
  campaign,
  variants,
  now,
  clockPreview,
}: {
  readonly campaign: Campaign;
  readonly variants: readonly string[] | null;
  readonly now: number;
  readonly clockPreview: boolean;
}) => (
  <aside
    aria-label={campaign.title}
    className="mt-4 rounded-lg border border-brand-300 bg-brand-50 p-4 text-sm"
  >
    <div className="flex flex-wrap items-center gap-2">
      <CampaignBadge label={campaign.badge} />
      {/* Not foreground-muted: on brand-50 that's 4.35:1, under AA's 4.5. */}
      <span className="text-foreground">
        <CampaignEnds
          endsAt={campaign.endsAt.toISOString()}
          label={campaignEndsLabel(campaign)}
          countdown={campaign.countdown}
          now={now}
          clockPreview={clockPreview}
        />
      </span>
    </div>
    <p className="mt-2 font-semibold text-foreground">
      {campaign.offer}
      {variants ? ` (${variants.join(", ")} only)` : null}
    </p>
    {offerLimits(campaign.rules, campaign.badge) ? (
      <p className="mt-1 text-foreground">
        {offerLimits(campaign.rules, campaign.badge)}.
      </p>
    ) : null}
    {campaign.subscriberPerk ? (
      <p className="mt-1 text-foreground">{campaign.subscriberPerk}.</p>
    ) : null}
    <Link
      href={campaignPath(campaign.handle)}
      className="mt-2 inline-block underline underline-offset-4"
    >
      See the {campaign.badge} offer and terms
    </Link>
  </aside>
);
