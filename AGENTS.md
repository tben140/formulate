# AGENTS.md

Instructions for coding agents working in this repository. Humans may find it
useful too, but [`README.md`](README.md) is the friendlier entry point and
[`docs/`](docs/README.md) holds the reasoning.

Each app has its own `AGENTS.md` with rules that apply only there. Read the one
for the surface you are touching:

- [`apps/web/AGENTS.md`](apps/web/AGENTS.md)
- [`apps/mobile/AGENTS.md`](apps/mobile/AGENTS.md)
- [`apps/theme/AGENTS.md`](apps/theme/AGENTS.md)

## What this project is

One Shopify store rendered three ways — a Next.js app, an Expo app, and a Liquid
theme — over a shared Storefront client and one set of design tokens. See
[`docs/architecture.md`](docs/architecture.md).

## Before you change anything

**This repository is public.** No token, password or store credential may be
committed, in any file, on any branch. Secrets live in gitignored `.env.local`
files. If you need a credential to verify something, ask; do not invent a
placeholder that looks real.

**Do not change a version pin without reading why it exists.** Several are
load-bearing and look like neglect from the outside. They are recorded in
[`docs/adr/`](docs/adr/README.md), and the two that bite hardest are:

- [`lightningcss` is pinned to 1.30.1](docs/adr/0004-pin-lightningcss-to-1-30-1.md).
  Newer versions fail **at Metro bundle time only** — install, typecheck and CI
  all pass first.
- [TypeScript is `~6.0.3`, not 7](docs/adr/0002-typescript-6-over-7.md). No
  `typescript-eslint` release supports 7.

## Dependencies

**Node 24 everywhere**: `.nvmrc` (which every workflow reads), `engines` in
`package.json` (which Vercel reads, so production can't drift from CI) and
local machines. One major, moved together; Node 26 once the Expo toolchain
has been tried on it.

**A new version must be 7 days old before it's installed.** pnpm enforces
this (`minimumReleaseAge` in `pnpm-workspace.yaml`) and Renovate uses the same
number. The wait keeps out hijacked releases, which are usually caught and
pulled within hours to days.

- **Security fast track: as soon as it's verified.** A version that fixes a
  published advisory may be installed straight away, with no wait, when all of
  these hold:
  1. A **GitHub-reviewed advisory** names this exact version as patched.
  2. It's a **patch or minor** release, from the **same publisher** as the
     version it replaces.
  3. pnpm's **trust policy** passes (no drop in provenance; see
     `trustPolicy` in `pnpm-workspace.yaml`).
  4. **CI passes.**

  Add it to `minimumReleaseAgeExclude` with a comment naming the advisory, and
  remove the line once the version is 7 days old. `pnpm audit --fix`, and
  Renovate's security PRs, may write the line for you; a person still checks
  the four conditions before merging (nothing here merges automatically).

  When a check fails, what happens next depends on which one:
  - **1 or 2** (no reviewed advisory names it, or it's a major release or from
    a new publisher): it isn't fast-tracked, and waits the normal 7 days.
  - **3 or 4** (the trust policy rejects it, or CI fails): **stop and
    investigate**. Waiting doesn't change either result, and a trust failure
    on a "security fix" can be the attack itself.

  Until a fix can be installed, **mitigate**: turn off the affected feature,
  or block the attack at the edge (a Vercel firewall rule). docs/security.md
  has the full process.

- **Prefer a range that can't reach a release that's too new.** A caret can
  resolve to a release from yesterday: `~16.3.8` instead of `^16.3.8` kept Next
  off a two-day-old 16.4.2.
- **Major versions** also need their changelog read and the full checks run.
  The age rule doesn't cover breaking changes.
- **Renovate opens the update PRs; Dependabot only raises alerts.** There is
  no `dependabot.yml`, and Dependabot security updates stay off. Dependabot
  version updates would duplicate every Renovate update, and its security
  updates would duplicate Renovate's security PRs; neither copy follows the
  age rule, the groups or the pins. Renovate reads the Dependabot alerts (and
  OSV) to open its security PRs. It keeps each Action pinned to a commit SHA,
  updating the SHA and the version comment together.

## Environments and secrets

Every variable is documented in its app's example file, which says what it is
for and whether it is secret. Copy the example, never the other way round.

| App           | Example file         | Local copy (gitignored) |
| ------------- | -------------------- | ----------------------- |
| `apps/web`    | `.env.example`       | `.env.local`            |
| `apps/mobile` | `.env.example`       | `.env.local`            |
| `apps/theme`  | `.env.local.example` | `.env.local`            |
| `apps/api`    | `.dev.vars.example`  | `.dev.vars`             |

Three tiers, and each value lives in exactly one place per tier:

| Tier       | Web                                         | Mobile                                      | API worker                         |
| ---------- | ------------------------------------------- | ------------------------------------------- | ---------------------------------- |
| Local      | `apps/web/.env.local`                       | `apps/mobile/.env.local`                    | `apps/api/.dev.vars`               |
| Preview    | Vercel env vars, **Preview** environment    | EAS env vars, `preview` (and `development`) | `wrangler secret put` (one worker) |
| Production | Vercel env vars, **Production** environment | EAS env vars, `production`                  | `wrangler secret put`              |

The theme has no tiers of its own: its only secret is the store password for
the Shopify CLI, and Shopify injects everything else server-side.

⚠️ **`NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` values ship to every browser and every
device.** Only values that are public by design may carry those prefixes: the
Storefront public token (mobile only; web keeps it server-side), the Klaviyo
public site key, the list id, and URLs. A private key under either prefix is a
leaked key.

Never secret, and pinned in the repository instead: `SHOPIFY_API_VERSION`
(also in `eas.json`) and `KLAVIYO_LIST_ID` for the worker (in
`wrangler.jsonc` `vars`).

Not configured yet, and to be added here when they are: Sentry DSN (SHO-27) and
Vercel's own project settings (SHO-22).

## Verification

`turbo lint typecheck build` is the bar, and CI runs it on every pull request
across every package.

```bash
pnpm install
pnpm turbo lint typecheck build
pnpm fallow:check
```

`pnpm fallow:check` fails on new unused files, exports and dependencies, new
duplication and new complexity; what was already there is recorded in
`fallow-baselines/`. Before deleting something fallow calls unused, check open
pull requests for it: a component a pending PR uses looks dead until that PR
lands. See [docs/fallow.md](docs/fallow.md).

**Passing locally proves nothing if the thing making it pass lives outside the
repository.** This has already broken CI twice:

- `expo-env.d.ts` is generated by Expo and gitignored, so a fresh clone lacks a
  type declaration that exists on a machine which has run `expo start`.
- `@shopify/cli` existed only as a global Homebrew install, so a clean runner had
  no `shopify` binary for `theme check`.

When a fix depends on a generated or globally installed file, check whether a
fresh clone would still have it.

**Verify claims about rendered output by looking at rendered output.** A gallery
bug shipped with an entirely correct DOM — right elements, right ARIA, right
positions — and was invisible until someone looked at the pixels. "The markup is
correct" is not the same statement as "it works".

## Conventions

These come from the user's global preferences and are consistent throughout the
codebase. Match them.

|            |                                                                                         |
| ---------- | --------------------------------------------------------------------------------------- |
| Language   | TypeScript. `any` is not acceptable                                                     |
| Spelling   | **British English**, in code comments and prose alike                                   |
| Components | `const` arrow functions, never `function` declarations, never classes                   |
| Exports    | **Named exports**, including default-exported route files: `export { Page as default }` |
| Types      | `interface` for object shapes, `type` for unions and aliases                            |
| Async      | `async`/`await`, not promise chains                                                     |
| Files      | kebab-case. React components PascalCase _inside_ the file                               |
| Imports    | Absolute with path aliases where configured                                             |
| Errors     | **Explicit error types over generic catches** — see `packages/shopify/src/errors.ts`    |
| Formatting | Prettier: double quotes, semicolons, trailing commas, 90 columns                        |

`tsconfig` is strict, with `noUncheckedIndexedAccess`, `noImplicitOverride`,
`noUnusedLocals`, `noUnusedParameters` and `verbatimModuleSyntax` all on. That
last one is why codegen runs with `useTypeImports: true` — the generator was
fixed rather than the compiler loosened, and that is the preferred direction
whenever the choice comes up.

Always consider accessibility (WCAG 2.1 AA), mobile responsiveness, and loading
and error states. Flag security concerns with ⚠️.

**Never present an underpowered experiment result as a finding.** A test that
hasn't reached its planned sample size has no result: say "not enough visitors
to tell", with the size it reached and the size it needed
([docs/experiments.md](docs/experiments.md)).

## Comments

Comments explain **why**, not what. The codebase is dense with them because most
non-obvious lines here exist to work around something real, and a comment naming
the failure is what stops it being removed.

Keep that standard. A comment restating the code is worse than none.

## Parity overrides

Features ship on all three surfaces by default: that is the point of the
project, and [ADR 0005](docs/adr/0005-parity-means-design-not-data.md) says what
parity means. A feature that deliberately skips a surface is an **override**, and
every override is listed here with its reason. An unlisted gap is a bug.
[ADR 0014](docs/adr/0014-commercial-and-experience-parity.md) adds that every
surface must agree with checkout on what a shopper buys, pays and renews, while
each uses its own platform's controls.

| Feature                                          | Surfaces   | Why not everywhere                                                                                                                                                                                                                                       |
| ------------------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEO: metadata, structured data, sitemap (SHO-64) | Web, theme | A native app has no crawlable pages. The theme already gets it from Shopify (`structured_data`, `canonical_url`, the platform sitemap), so only `apps/web` needs code. Its routes are in `app/robots.ts`, `app/sitemap.ts` and `lib/structured-data.ts`. |
| Customer sign-in and order history (SHO-70)      | Web, app   | The app's sign-in follows in its own change. The theme needs no build of its own: Shopify hosts the new customer accounts' sign-in and order pages, so the theme gains only an account link, added when `shop.` takes real traffic.                      |
| A/B tests on GrowthBook (ADR 0013)               | Web, app   | The theme serves no real traffic while `shop.` is dormant, so an experiment there would never collect a result. Web decides variants in `lib/experiments.ts`; the app follows in its own change. Revisit if the theme takes real traffic.                |

## The shared package rule

**`packages/shopify` must stay platform-neutral.** Both React surfaces import it.
Bare `fetch`, no DOM, no React Native, no React. Platform-specific ergonomics
belong in the app.

TanStack Query wrappers live in `apps/mobile` for exactly this reason — the web
app fetches in Server Components and would never call them.

After editing `packages/shopify/src/queries.ts`, run `pnpm codegen` and commit
the result. **CI fails if the generated output has drifted.**

After editing `packages/tokens/src/tokens.ts`, run
`pnpm --filter @formulate/tokens build`, then
`pnpm --filter @formulate/theme build` to copy the result into the theme. Never
hand-edit `theme.css`, `tokens.css`, or `apps/theme/assets/tokens.css`.

## Git

- Branch from `main`; never commit to it directly. Branch protection enforces
  this, with required up-to-date status checks and resolved review threads.
  Linear history is **not** required: pull requests land with merge commits
  (`gh pr merge --merge`), never by squash or rebase, so the history of a
  branch survives its landing.
- Commit incrementally as work lands. Do not batch a day of work into one commit
  and reconstruct the history afterwards.
- Commit messages explain **why**, at length where the reason is not obvious.
  Read the existing log before writing one — the standard there is the standard.
- Only commit or push when asked.

## Pull requests

- Keep each PR independently reviewable and reversible. Branch from current
  main. Stack only when a real prerequisite prevents an independent change.
  Name the prerequisite and merge order, then check the remaining diff and CI
  against main once it lands. Avoid unrelated changes on a shared branch.
- Check that CodeRabbit covered the current diff, address findings and leave
  the final manual review to Ben. A draft, green CI or silence from a bot is
  insufficient. After changes, recheck coverage and leave the revised diff for
  Ben.
- Never mark Ben's review complete on Ben's behalf or enable automatic merging.
  Review does not grant permission to commit, push or merge.

## Decision records

When you make a decision that would look arbitrary to someone encountering it
later, write an ADR **in the same pull request** as the change. Copy
[`docs/adr/0000-template.md`](docs/adr/0000-template.md) and take the next
number.

The test: _would someone reasonably assume this was a mistake?_ If yes, write it
down.

## Where things are written down

|           | Holds                                                            |
| --------- | ---------------------------------------------------------------- |
| `docs/`   | Architecture, domain model, decision records, integration design |
| Linear    | Execution — what is being built, in what order, and its status   |
| This file | How to work in the repository                                    |

Do not put sprint state or ticket status in `docs/`. A markdown file cannot stay
honest about them.
