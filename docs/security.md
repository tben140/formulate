# Security

How this repository keeps its dependencies, CI and secrets safe, what to do
when a security fix comes out, and the record of each audit. The dependency
rules agents follow are in [AGENTS.md](../AGENTS.md) (Dependencies).

## The defences

**Dependencies**

| Risk                                          | Defence                                                                                                                                                     | Where                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A hijacked npm release                        | Nothing younger than 7 days is installed, except a verified security fix (below)                                                                            | `minimumReleaseAge` in `pnpm-workspace.yaml`         |
| A release published from a stolen token       | pnpm refuses a version published with weaker trust than the package's earlier releases (e.g. no provenance where there used to be)                          | `trustPolicy: no-downgrade` in `pnpm-workspace.yaml` |
| A dependency pulled from outside the registry | Dependencies of dependencies may not come from git URLs or tarballs, where the age and trust rules don't apply                                              | `blockExoticSubdeps` in `pnpm-workspace.yaml`        |
| Install-time malware                          | pnpm runs install scripts only for allowlisted packages                                                                                                     | `allowBuilds` in `pnpm-workspace.yaml`               |
| A known vulnerability                         | CI fails on any high or critical advisory, and on moderate ones in what the apps run. The accepted exceptions are listed in config, each with a review date | `pnpm audit` in `ci.yml`; `auditConfig.ignoreGhsas`  |
| A new advisory nobody is pushing past         | The same audit runs every morning on `main` and opens an issue                                                                                              | `security-audit.yml`                                 |
| A vulnerable transitive dependency            | A pnpm override lifts only the vulnerable range, the advisory named beside it                                                                               | `overrides` in `pnpm-workspace.yaml`                 |

**CI and GitHub**

| Risk                                           | Defence                                                                                                                                                                | Where                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| A moved or hijacked Action tag                 | Every Action is pinned to a commit SHA, the version in a comment; Renovate keeps it that way                                                                           | `.github/workflows/*.yml`, `renovate.json`          |
| An unsafe workflow                             | zizmor lints every workflow in CI: injection, over-broad permissions, known-bad Actions                                                                                | `ci.yml`                                            |
| A later step reading the GitHub token          | `actions/checkout` runs with `persist-credentials: false`                                                                                                              | every workflow                                      |
| A workflow with more power than it needs       | The default token is read-only; each workflow asks only for what it uses (`contents: read`, plus `issues: write` for the daily audit); none uses `pull_request_target` | repository settings, each workflow's `permissions:` |
| A bot's PR changing CI or the dependency rules | The owner is asked to review any change to `.github/`, `pnpm-workspace.yaml`, `renovate.json`, `.coderabbit.yaml` and `AGENTS.md`                                      | `.github/CODEOWNERS`                                |

**Secrets**

| Risk                            | Defence                                                                                                    | Where                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A committed secret              | Secret scanning and push protection are on                                                                 | repository settings                                  |
| A secret in a public repository | Placeholders only in CI; real values live in GitHub, Cloudflare or Vercel as secrets, entered by the owner | [AGENTS.md](../AGENTS.md) (Environments and secrets) |

The repository settings in these tables were checked through the GitHub API
on 25 October 2026. `main` requires a PR and the "Lint, typecheck, build"
check, so the audit and zizmor steps gate every merge to it.

## When a security fix comes out

1. **Is it ours?** `pnpm why -r <package>` shows whether it's in the tree, and
   through what. A package that runs on a server for shoppers (Next.js, the
   API Worker's dependencies) is urgent; build tooling can follow the normal
   process.
2. **Mitigate while you check.** If a fix can't be installed straight away,
   turn off the affected feature or block the attack at the edge (a Vercel
   firewall rule), and say so in the PR.
3. **Install it at once if it passes all four checks** (the fast track in
   AGENTS.md):
   - a GitHub-reviewed advisory names this exact version as patched;
   - it's a patch or minor release from the same publisher as the version it
     replaces;
   - pnpm's trust policy passes;
   - CI passes.

   `pnpm audit --fix` adds the version to `minimumReleaseAgeExclude`, and a
   Renovate security PR may arrive with the line already written. Either way,
   keep it only if all four hold, with a comment naming the advisory, and take
   it out once the version is 7 days old. The reviewer of the PR is the gate:
   CI can't check the first two conditions, and nothing in this repository
   merges automatically.

   If the first or second check fails, the version isn't fast-tracked and
   waits the normal 7 days. If the trust policy or CI fails, stop and
   investigate: waiting won't change either, and a trust failure on a
   "security fix" can be the attack itself.

4. **Production first.** Production deploys from `main`, so a fix for
   something live goes to `main` as its own PR (as #153 did), not only onto
   whatever branch is in progress.
5. **Record it** below, with what affected us and what didn't.

**Why there's no wait for a verified fix.** The wait exists to keep out a
malicious version dressed up as a fix. The checks above catch that directly:
an attacker can't get a version named in a reviewed advisory, and a release
from a stolen token fails the trust policy. Meanwhile exploits for critical
flaws now appear within hours of the advisory, so a fixed delay costs more
than it saves.

## Accepted findings

These have no usable fix. Each is in `auditConfig.ignoreGhsas` with a review
date, so CI ignores exactly these and fails on anything new. pnpm counts them
as production dependencies because the app depends on `expo`; most of the code
only runs in Expo's command-line tools.

| Advisory            | Package             | Severity | Path                           | Why it's acceptable                                                                                                                                                                        | Review      |
| ------------------- | ------------------- | -------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| GHSA-3g3m-2fjr-6pw4 | glob 10.5.0         | Moderate | Jest's coverage (test-exclude) | The fix is glob 13.0.7 or later; test-exclude 7 asks for glob 10. A cancelled search could keep reading files; Jest only lists the repo's own test files, and never cancels.               | 17 Dec 2026 |
| GHSA-g3hv-75wg-m249 | minimatch 10.2.5    | Moderate | Expo's config plugins, ESLint  | The fix is minimatch 11 only; 10.x has had no release since July. A slow match on a crafted pattern; every pattern here is written by us or by Expo.                                       | 9 Dec 2026  |
| GHSA-qxr8-q827-836c | glob 13.0.7         | Moderate | Expo's CLI                     | The fix is glob 14.0.6 only, a major Expo's CLI hasn't moved to. Without a cap on `ignore` patterns, a crafted one can be slow to expand; Expo's CLI passes only its own fixed patterns.   | 16 Dec 2026 |
| GHSA-c859-jr93-m5j4 | minimatch 10.2.5    | Moderate | Expo's CLI, ESLint             | The fix is minimatch 11.0.8 only. `escape()` can produce a pattern that matches more or less than the literal text; nothing here escapes text it didn't write.                             | 16 Dec 2026 |
| GHSA-c6wh-w8c3-cv3g | glob 10.5.0, 13.0.7 | Moderate | Expo's CLI, Jest's coverage    | The fix is glob 14.0.6 only, the same major as above. An absolute `ignore` pattern stops excluding anything when the root path contains `{` or `}`; no path either tool runs in here does. | 16 Dec 2026 |

Each comes out of the list once every parent package that pulls in a version
in that advisory's range ships its fix. Each advisory has its own condition:

- **GHSA-3g3m-2fjr-6pw4** (glob 9.0.0–13.0.6): every parent on glob 13.0.7 or
  later.
- **GHSA-qxr8-q827-836c** (glob 13.0.5–14.0.5): every parent on glob 14.0.6 or
  later. glob 13.0.7 is still in its range.
- **GHSA-g3hv-75wg-m249** (minimatch 7.x–11.0.0): every parent on minimatch
  11.0.1 or later.
- **GHSA-c859-jr93-m5j4** (minimatch 7.4.0–11.0.7): every parent on minimatch
  11.0.8 or later.
- **GHSA-c6wh-w8c3-cv3g** (glob up to 14.0.5): every parent on glob 14.0.6 or
  later, the same condition as GHSA-qxr8-q827-836c.

glob comes in through Expo's CLI and fingerprint packages, and glob 10 through
Jest's coverage; minimatch 10
through those, ESLint and graphql-config. minimatch 3.1.5 is outside both
minimatch ranges and keeps neither entry. Recheck if GitHub changes a range, which
its issue thread is questioning (`pnpm why -r minimatch` shows what's left, across every
workspace package, which the bare command doesn't). On the review date, check;
if a parent still hasn't, move the date on.

Three earlier entries came off the list on 16 November 2026, because the
October batch's dependency updates removed the packages themselves: zod 3
(GHSA-mrhx-c7xc-m3w5, Expo CLI now uses zod 4), uuid 7 (GHSA-w5hq-g745-h8pq)
and decode-uri-component 0.2 (GHSA-vcc3-ghjq-m6fr). An ignore left in place
for a package that is gone would hide the advisory if the package ever came
back.

GHSA-3g3m-2fjr-6pw4 first covered glob 13.0.7, under Expo, until GitHub's
advisory listed 13.0.7, which backports the fix, as patched (3 December 2026).
It is back for glob 10.5.0, which the mobile app's Jest brings in.

The picomatch entry (GHSA-fc5q-39xc-vjpf) came off on 19 November 2026: GitHub
withdrew the advisory on 18 November and npm's audit data no longer lists it.

**Trust-policy exceptions.** Four exact versions in the lockfile fail
`trustPolicy` without being suspicious, and are listed in
`trustPolicyExclude`: semver 6.3.1, ua-parser-js 1.0.41, undici-types 6.21.0
and eslint-import-resolver-typescript 3.10.1. Each is a release on an older
major line, published by the package's long-standing maintainer without
provenance, after the newer line had started publishing with it. Checked by
hand on 25 October 2026. Any other version of those packages is still checked.

## Settled

**Done 26 October 2026: Dependabot alerts on, Renovate installed** (on
this repository only). Dependabot security and version updates stay off:
Renovate opens the PRs. Renovate reads `renovate.json` from `main`, so it
starts once the batch has merged; close its "Configure Renovate"
onboarding PR rather than merging it.

**Not available: more secret scanning.** "Non-provider patterns" (generic
secrets such as private keys) and "validity checks" (whether a leaked token
still works) need GitHub Secret Protection, which a repository on a personal
account doesn't get: the settings aren't shown, and the API accepts the
change but leaves both off (checked 26 October 2026). Secret scanning and
push protection, which cover known token formats, are on.

**Tailscale 1.104.2 or later on every device** (forged certificates from the
distrusted eMudhra intermediates): done on the laptop, phone and droplet, 26
October 2026.

## Still to switch on (repository owner)

- **Actions policy.** Settings → Actions → General: allow only GitHub's own
  Actions, verified creators and the ones listed (pnpm/action-setup,
  shopify/lighthouse-ci-action), and tick "Require actions to be pinned to a
  full-length commit SHA".
- **Environments for CI secrets.** The three jobs that read secrets (e2e,
  Lighthouse web, Lighthouse theme) name a `ci` environment, so the secrets
  can move out of the repository, where any workflow on any branch could read
  them. Until they move, the jobs still read the repository secrets.
  1. Settings → Environments → `ci` (the first run creates it; otherwise
     "New environment").
  2. Add the four secrets to `ci` as **environment secrets**:
     `VERCEL_AUTOMATION_BYPASS_SECRET` (Vercel → Deployment Protection),
     `SHOP_STORE` (the `.myshopify.com` domain), `SHOP_PASSWORD` (Online Store
     → Preferences) and `SHOP_THEME_ACCESS_PASSWORD`. GitHub never shows a
     saved secret again, and Theme Access shows a password only once, so
     that one may mean a new password from the Theme Access app.
  3. Run E2E and Lighthouse (theme) from the Actions tab, on this PR's
     branch, and check both pass. Lighthouse (web) reads the bypass secret
     too: re-run its latest run on a preview from the PR's checks, and check
     it passes.
  4. Under "Deployment branches and tags", choose "Selected branches and
     tags" and add `main`, `integration/*`, `tben140/*`, `renovate/*` and
     `refs/pull/*/merge`. The theme audit runs against the PR merge ref.
     Verify the theme audit and the preview checks before removing any
     repository secrets. If a job is blocked, inspect its event and ref
     before changing the policy. Keep the branch restrictions in place.
  5. **Only once the batch is on `main`:** delete the four **repository**
     secrets (Settings → Secrets and variables → Actions). Until then,
     `main`'s workflows and any branch without this change still read them,
     and would fail without them.

  Each run will show as a "deployment to ci" on the PR; that's GitHub's
  record of the environment being used, not a release.

- **Forked PRs.** Vercel deploys a fork's PR too, and E2E and Lighthouse
  (web) run on every deployment. A secret-free `trusted` job runs first and
  lets them continue only if the deployed commit is the head of a branch in
  this repository. A branch moving or being deleted before the check can
  therefore skip an older preview. For the current branch, redeploy its
  latest revision. To check an older preview, verify the deployment and
  commit in the project's Vercel dashboard first. From a trusted branch,
  run **E2E (web)** and **Lighthouse (web)** manually with that exact preview
  URL. Record both runs on the PR. These are separate checks, as rerunning
  the deployment event still tests current branch ownership. Never supply
  an untrusted URL to a workflow that sends the bypass secret.
  Confirm Vercel → Settings → Git → **Git Fork Protection** is on so a fork
  waits for approval in the first place.

- **Tokens.** Review personal access tokens on GitHub, npm and Expo and remove
  any that aren't needed. GhostAction spread through long-lived classic tokens.

**Off on purpose:** "Require review from Code Owners". The owner is the only
maintainer, and GitHub doesn't let authors approve their own PRs, so it would
block every merge. Turn it on when there's a second maintainer.

## The running sites

**Web (Vercel)**

| Risk                                      | Defence                                                                                                                                   | Where                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| A script loaded from somewhere unexpected | A Content Security Policy lists every host the site loads from, and browsers block the rest (below)                                       | `apps/web/lib/security-headers.ts`      |
| Another site framing ours (clickjacking)  | `X-Frame-Options: DENY`                                                                                                                   | the same file                           |
| A downgrade to plain HTTP                 | `Strict-Transport-Security` for two years, without `preload` until the real domain is bought                                              | the same file                           |
| A response read as the wrong type         | `X-Content-Type-Options: nosniff`                                                                                                         | the same file                           |
| Full URLs leaking to other sites          | `Referrer-Policy: strict-origin-when-cross-origin`                                                                                        | the same file                           |
| Device features nobody asked for          | `Permissions-Policy` turns off camera, microphone, location and USB                                                                       | the same file                           |
| The image optimiser fetching on request   | No `images` setting, so `/_next/image` fetches nothing remote. Every image comes straight from Shopify's CDN through Hydrogen's `<Image>` | `apps/web/next.config.ts`               |
| A header or policy quietly dropped        | e2e tests check the headers, and fail on any policy violation on the main pages, with and without tracking accepted                       | `apps/web/e2e/security-headers.spec.ts` |

**The Content Security Policy is enforced.** It's sent as
`Content-Security-Policy`, so a browser blocks anything it doesn't list (it
was report-only first, SHO-192). The hosts for the batch's third parties are
in it already: Klaviyo, PostHog (EU), Sentry's ingest hosts, Shopify's CDN
for the Shop Pay button, and Shopify's customer accounts for signing out. A PR
adding a new third party adds its host in the same change; the e2e test fails
on any violation, so a missing one shows before it ships. `script-src`
allows `'unsafe-inline'` because Next's App Router inlines its hydration
data; per-request nonces would make every page dynamic and undo the cached
catalogue. So the policy limits where scripts come from, not inline
injection, which React's escaping covers.

**API (Cloudflare Worker)**

| Risk                                       | Defence                                                                                                                                                                                                                                                            | Where                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| Someone borrowing the Worker's Klaviyo key | Only an email is read from the request; the Worker builds the Klaviyo payload itself, with its own list. No CORS headers, so a browser on another site can't read its responses. Anything outside a browser can still call it: the rate limit is the abuse control | `apps/api/src/index.ts`                      |
| Flooding the sign-up endpoint              | 5 requests per fixed 60-second window per IP (Cloudflare's own `CF-Connecting-IP`, which a caller can't fake), checked before the body is read. A fixed window, so up to 10 can land around a window's edge                                                        | `apps/api/src/rate-limiter.ts`, `-policy.ts` |
| A large or malformed body                  | Only `POST` with JSON, at most 1,024 bytes (measured as UTF-8, not characters)                                                                                                                                                                                     | `apps/api/src/index.ts`                      |
| Upstream errors describing the account     | Callers only ever see `invalid-email`, `rate-limited` or `rejected`; Klaviyo's message is logged, without the address                                                                                                                                              | `apps/api/src/index.ts`                      |

The per-IP limit lives in a Durable Object, so every request still reaches
the Worker and is billed. A flood from many addresses would get through it.
**To switch on (owner):** a Cloudflare rate-limiting rule in front of the
Worker (Security → WAF → Rate limiting rules; the free plan includes one),
for example 20 requests per 10 seconds per IP on the Worker's hostname, with
the action "Block". It stops a flood before the Worker runs. A WAF rule only
covers hostnames on our own zone, so the `workers.dev` address stays open:
flood traffic to it still reaches the Worker until the app builds that call it
have been replaced and `workers_dev` is set to `false` in `wrangler.jsonc`.

## If something goes wrong

Do the first step straight away; the rest can follow.

**The site is serving something it shouldn't** (a bad deploy, defaced pages,
an unknown script):

1. **Roll back.** Vercel → the project → Deployments → the last good one →
   Instant Rollback. The Worker: `pnpm --filter @formulate/api exec wrangler
deployments list`, pick the last version you know was good, then
   `pnpm --filter @formulate/api exec wrangler rollback <version-id>`. Without an id it goes back one version
   only, which is still bad if the last two deploys were. The theme: Online Store → Themes → publish the previous copy.
2. **Find the cause** before redeploying: the commits since the good
   deployment, the lockfile diff, and the Vercel and Worker logs.

**A secret has leaked** (in a commit, a log, a screenshot, a chat):

1. **Revoke it first**, then replace it. Deleting the commit doesn't help: a
   public repository is copied within minutes.

   | Secret                               | Revoke and replace in                                           | Then update                                                               |
   | ------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
   | Shopify Storefront tokens (web, app) | Shopify admin → Headless channel → storefront → tokens          | Vercel env vars, then redeploy production; EAS env vars, then a new build |
   | Shopify Admin API token              | Shopify admin → Apps → develop apps → the app → API credentials | wherever the owner uses it                                                |
   | Theme Access password, shop password | Shopify admin → Theme Access app; Online Store → Preferences    | GitHub Actions secrets                                                    |
   | Klaviyo private key                  | Klaviyo → Settings → API keys                                   | `wrangler secret put KLAVIYO_PRIVATE_KEY`                                 |
   | Judge.me private token               | Judge.me → Settings → Integrations                              | `wrangler secret put JUDGEME_PRIVATE_TOKEN`                               |
   | Recharge API token                   | Recharge → Apps & integrations → API tokens                     | the owner's local config                                                  |
   | Vercel deployment-protection bypass  | Vercel → project → Settings → Deployment Protection             | GitHub Actions secret                                                     |
   | GitHub, npm, Expo, Cloudflare tokens | each account's token settings                                   | wherever it was used                                                      |

2. **Check what it was used for:** the service's own logs (Shopify's audit
   log, Klaviyo's API key activity, Cloudflare's audit log).

**A dependency turns out to be malicious** (an npm worm, a hijacked release):

1. If it ran in CI or on a laptop, treat every secret that machine could read
   as leaked (above), starting with GitHub and npm tokens.
2. Remove it: pin the last good version with a pnpm override, and follow
   "When a security fix comes out".
3. Look for what these worms leave behind: new workflows on any branch,
   commits under unknown names, new GitHub tokens or SSH keys on the account.

**Who to tell**

- **Customers' personal data exposed** (names, emails, addresses, orders):
  in the UK, the ICO within 72 hours of finding out, unless it's unlikely to
  put anyone at risk (UK GDPR, Article 33); and the people affected, if the
  risk to them is high (Article 34). Write down what happened and what was
  done either way.
- **A Shopify or Klaviyo account compromised:** their support, as well as
  rotating the keys.
- While this is a demo store with no real customers, the record is the main
  thing: what happened, when, and what was rotated.

## October 2026 audit (25 Oct)

October was a heavy month: worms republishing npm packages from stolen tokens
(SubQuery, Tensorlake, the Shai-Hulud variants), stolen GitHub tokens pushing
credential-stealing workflows (GhostAction), and critical fixes in Next.js and
Node.js.

**What affected us**

- **Next.js 16.3.8 → 16.4.2.** Two critical unauthenticated remote code
  execution flaws (`use cache` returning typed arrays, GHSA-673q-mjm6-r5xr; the
  Image Optimization API with SVGs, GHSA-2464-fhr4-w9xw) and a high-severity
  Server Actions denial of service (GHSA-p3m5-59mp-jv5r). Fixed in 16.4.1;
  16.4.2 adds only bug fixes and is past the 7-day rule. The web app is the
  only surface that runs Next.js on a server, so this was the one live risk.
- **Node.js 22.23.2 → 22.23.4** on the development droplet (Brotli decoder
  remote code execution, CVE-2026-111497, and nine others). CI asks for
  `node-version: 22`, so it already gets the patched release; Vercel patches
  its managed runtime itself.
- **Transitive dependencies:** `pnpm audit` went from 74 findings (3 critical,
  45 high) to 4 (2 high, 2 moderate). Vitest moved to 4.1.12; everything else
  is an override. All of it is build or development tooling (Expo CLI,
  Wrangler's local simulator, ESLint, GraphQL codegen), not code that ships.

**What didn't affect us**

- None of the packages named in this month's npm compromises is in the
  lockfile (checked: the keyv/cacheable family, node-ipc, `@subql/*`,
  tensorlake). keyv, flat-cache and file-entry-cache are present, at older,
  clean versions.
- No indicators of compromise in the repository or on the droplet: no
  `security-audit` style workflows on any branch, no commits from the worm's
  author identity, no `setup.mjs` preinstall hooks in `node_modules`, no
  `/tmp/nt-*` staging directories. The Claude Code hooks on the droplet are
  Moshi's and herdr's.
