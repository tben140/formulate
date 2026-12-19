# Contributing

Double Helix is one Shopify store rendered across three storefronts — a Next.js web
app, an Expo mobile app, and a Liquid theme — backed by a Cloudflare Worker API,
shared packages, and Shopify Functions. See [`README.md`](README.md) for the project
overview and [`docs/architecture.md`](docs/architecture.md) for how the pieces fit
together.

Detailed coding conventions, platform rules, and agent instructions live in
[`AGENTS.md`](AGENTS.md) (and each app's own `AGENTS.md`). This guide covers the
day-to-day contribution and pull request workflow.

## Local setup

- **Node 24** (`.nvmrc`) and **pnpm 11.17** (`packageManager` in `package.json`).
- **This repository is public.** Never commit tokens, passwords, or store credentials
  on any branch. Copy each app's example file to its gitignored local copy
  (`.env.local` or `.dev.vars`) as listed in [`AGENTS.md`](AGENTS.md#environments-and-secrets).
- Read [`docs/adr/`](docs/adr/README.md) before changing any pinned dependency version
  — several pins (such as `lightningcss` and TypeScript 6) exist for specific tooling
  constraints.

## Branching and commits

- Branch from `main`; never push to `main` directly.
- Pull requests land with **merge commits**, not squash or rebase, so branch history
  remains intact.
- Commit incrementally as work lands. Write commit messages that explain **why**, not
  just what changed.

## Pull requests

Every pull request must follow
[`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md), which GitHub
pre-fills automatically when you open a PR.

- **Write for a reviewer, not just the diff.** Lead with a plain-English summary of
  what changes and why, list which surfaces are touched, and add a short reading guide
  for larger PRs.
- **Keep PRs under 100 changed files.** CodeRabbit skips pull requests above 100 files;
  split large features into stacked or area-scoped PRs with a clear merge order.
- **Keep descriptions up to date.** If a PR is split, collapsed with other PRs, or
  retargeted onto a different base branch, refresh its summary, surfaces table, and
  merge-order notes so the description always matches the actual diff.
- **Flag manual steps and open calls explicitly.** Put any required secrets, Shopify /
  Vercel / Cloudflare / Klaviyo setup, or open decisions under **Decisions & manual
  setup** rather than burying them in prose.
- **Record intentional surface skips.** Features ship on web, mobile, and theme by
  default ([ADR 0005](docs/adr/0005-parity-means-design-not-data.md)); note any
  deliberate skip in the PR and in `AGENTS.md`'s parity overrides table.
- **Record non-obvious decisions in an ADR.** Copy
  [`docs/adr/0000-template.md`](docs/adr/0000-template.md) in the same PR whenever a
  choice might otherwise look arbitrary later.

## Verification before requesting review

Run the repository checks locally before pushing:

```bash
pnpm install
pnpm turbo lint typecheck build
pnpm fallow:check
```

- After editing `packages/shopify/src/queries.ts`, run `pnpm codegen` and commit the
  generated output.
- After editing `packages/tokens/src/tokens.ts`, run
  `pnpm --filter @formulate/tokens build` and `pnpm --filter @formulate/theme build`.
- For visual or layout changes, verify the rendered output directly rather than relying
  on markup or unit tests alone, and note anything you could not verify (such as native
  device builds or unconfigured store data).

## Dependencies and security

- New package versions must be at least **7 days old** (`minimumReleaseAge` in
  `pnpm-workspace.yaml`), except verified security patches following the fast-track
  rules in [`AGENTS.md`](AGENTS.md#dependencies) and [`docs/security.md`](docs/security.md).
- Flag any security or privacy consideration in the PR with `⚠️`.

## Review and merge

Nothing merges automatically. Before a PR is marked ready and merged:

1. All required CI checks are green on an up-to-date branch.
2. CodeRabbit has completed a real review and every review thread is addressed and
   resolved.
3. A human reviewer has explicitly approved the merge.
