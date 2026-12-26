#!/usr/bin/env node
/**
 * Every subscription ships free (SHO-99), but only if its selling plan group
 * is attached to the "Subscriptions: free standard delivery" delivery
 * profile. Recharge creates three groups for every product it sells on
 * subscription, so a new product's groups start outside the profile, and its
 * renewals quietly charge delivery again.
 *
 * This lists the groups that are missing, and with --fix attaches them. Only
 * groups owned by --app-id count, so Shopify's seed plans never join it. It's
 * always needed, and never guessed from the profile: with only a stray group
 * from another app in there, a guess would check that app and call it clean.
 * Groups it leaves out are counted by app, so a wrong id shows.
 *
 * It checks membership only, not that the profile's rate is still free: a test
 * checkout shows that.
 *
 *   SHOPIFY_STORE_DOMAIN=… SHOPIFY_ADMIN_TOKEN=… node scripts/check-subscription-delivery.mjs --app-id=… [--fix]
 *
 * The Admin token needs read_products and read_shipping (write_shipping for
 * --fix). It's a secret: pass it in the environment, never commit it. Exits
 * 1 when groups are missing and --fix wasn't given, so it can run in CI.
 */

const PROFILE_NAME = "Subscriptions: free standard delivery";
const API_VERSION = "2026-04";

const domain = process.env.SHOPIFY_STORE_DOMAIN;
const token = process.env.SHOPIFY_ADMIN_TOKEN;
const fix = process.argv.includes("--fix");

if (!domain || !token) {
  console.error("Set SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_TOKEN.");
  process.exit(2);
}

const admin = async (query, variables = {}) => {
  const response = await fetch(
    `https://${domain}/admin/api/${API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    },
  );
  if (!response.ok) {
    throw Object.assign(new Error(`Admin API returned HTTP ${response.status}`), {
      name: "AdminHttpError",
      status: response.status,
    });
  }

  let body;
  try {
    body = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new SyntaxError("Admin API returned invalid JSON", { cause: error });
  }
  if (body?.errors?.length || !body?.data) {
    throw Object.assign(new Error("Admin API query failed or returned no data"), {
      name: "AdminGraphQLError",
      errors: body?.errors?.map(({ message }) => message),
    });
  }
  return body.data;
};

/** Every page of a connection, as a flat list of nodes. */
const all = async (query, path) => {
  const nodes = [];
  let after = null;
  for (;;) {
    const data = await admin(query, { after });
    const connection = path(data);
    nodes.push(...connection.nodes);
    if (!connection.pageInfo.hasNextPage) return nodes;
    after = connection.pageInfo.endCursor;
  }
};

const profiles = await all(
  `query ($after: String) { deliveryProfiles(first: 50, after: $after) {
     nodes { id name } pageInfo { hasNextPage endCursor } } }`,
  (data) => data.deliveryProfiles,
);
const profile = profiles.find((p) => p.name === PROFILE_NAME);
if (!profile) {
  console.error(`No delivery profile named "${PROFILE_NAME}". See SHO-99.`);
  process.exit(1);
}

const attachedGroups = await all(
  `query ($after: String) { deliveryProfile(id: "${profile.id}") {
     sellingPlanGroups(first: 100, after: $after) { nodes { id appId } pageInfo { hasNextPage endCursor } } } }`,
  (data) => data.deliveryProfile.sellingPlanGroups,
);
const attached = new Set(attachedGroups.map((group) => group.id));

/** How many groups each app owns: "gid://…/123 (4), no app (2)". */
const countByApp = (groups) => {
  const counts = new Map();
  for (const group of new Map(groups.map((g) => [g.id, g])).values()) {
    const app = group.appId ?? "no app";
    counts.set(app, (counts.get(app) ?? 0) + 1);
  }
  return [...counts].map(([app, count]) => `${app} (${count})`).join(", ") || "none";
};

/*
 * Which app's plans this profile is for (Recharge, here). Groups from any other
 * app, or from none (Shopify's seed plans), are never attached.
 */
const appId = process.argv.find((arg) => arg.startsWith("--app-id="))?.split("=")[1];
if (!appId) {
  console.error(
    `Pass --app-id=<the subscription app's id>. Groups in the profile now, by app: ${countByApp(attachedGroups)}.`,
  );
  process.exit(2);
}

// Groups reached through products: the app-owned groups aren't listed by the
// shop-level sellingPlanGroups query, but they are on each product.
// 25 products × 30 groups keeps each page under Shopify's 1,000-point query
// cost limit; a product with more groups than that is paged on its own.
const products = await all(
  `query ($after: String) { products(first: 25, after: $after) {
     nodes { id title sellingPlanGroups(first: 30) {
       nodes { id name appId } pageInfo { hasNextPage endCursor } } }
     pageInfo { hasNextPage endCursor } } }`,
  (data) => data.products,
);
for (const product of products) {
  if (!product.sellingPlanGroups.pageInfo.hasNextPage) continue;
  const rest = await all(
    `query ($after: String) { product(id: "${product.id}") {
       sellingPlanGroups(first: 100, after: $after) {
         nodes { id name appId } pageInfo { hasNextPage endCursor } } } }`,
    (data) => data.product.sellingPlanGroups,
  );
  product.sellingPlanGroups.nodes = rest;
}

const allGroups = products.flatMap((product) => product.sellingPlanGroups.nodes);
const owned = new Set(allGroups.filter((g) => g.appId === appId).map((g) => g.id));
console.log(`Checking app ${appId}: ${owned.size} plan group(s) on products.`);
const others = allGroups.filter((group) => group.appId !== appId);
if (others.length) console.log(`Not checked, by app: ${countByApp(others)}.`);
if (owned.size === 0) {
  console.error("That app has no plan groups on any product, so nothing was checked.");
  process.exit(2);
}

const missing = products.flatMap((product) =>
  product.sellingPlanGroups.nodes
    .filter((group) => group.appId === appId && !attached.has(group.id))
    .map((group) => ({ ...group, product: product.title })),
);

if (missing.length === 0) {
  console.log(
    `None of that app's plan groups are missing from "${PROFILE_NAME}" (${attached.size} in it).`,
  );
  process.exit(0);
}

// Several products can share a group, so count each once.
const missingIds = [...new Set(missing.map((group) => group.id))];
console.log(`${missingIds.length} plan group(s) not in "${PROFILE_NAME}":`);
for (const group of missing)
  console.log(`  ${group.product}: ${group.name} (${group.id})`);

if (!fix) {
  console.log("Run again with --fix to attach them.");
  process.exit(1);
}

/** The most ids Shopify takes in one array. */
const BATCH = 250;
for (let start = 0; start < missingIds.length; start += BATCH) {
  const groups = missingIds.slice(start, start + BATCH);
  const result = await admin(
    `mutation ($id: ID!, $groups: [ID!]!) {
     deliveryProfileUpdate(id: $id, profile: { sellingPlanGroupsToAssociate: $groups }) {
       userErrors { field message } } }`,
    { id: profile.id, groups },
  );
  const errors = result.deliveryProfileUpdate.userErrors;
  if (errors.length) {
    console.error(`Shopify refused, after attaching ${start}:`, errors);
    process.exit(1);
  }
}
console.log(`Attached ${missingIds.length}. Check one at checkout to see it ship free.`);
