import { campaignLogRoute, type LogEnv } from "../campaign-log";
import { json } from "../http";

/**
 * The campaigns' change log (src/campaign-log.ts): Shopify's metaobject
 * webhooks in, at `/webhooks/shopify/campaigns`, and `campaigns history`
 * reading it, at `/campaigns/log`. Each path checks its own caller there:
 * Shopify's HMAC, or the log's bearer token.
 */

export type CampaignLogEnv = LogEnv;

export const handleCampaignLog = async (
  request: Request,
  env: CampaignLogEnv,
): Promise<Response> =>
  (await campaignLogRoute(request, env)) ?? json({ ok: false, reason: "rejected" }, 404);
