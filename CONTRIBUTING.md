# Contributing

1. `pnpm install`
2. Make your change in `packages/seo/src`, with a test in `packages/seo/test`.
3. `pnpm test` and `pnpm --filter astrosuite-seo typecheck` must pass.
4. `pnpm changeset` to describe the change for the changelog.
5. Open a pull request.

Build tests in `test/integration.test.ts` run a real Astro build of `test/fixtures/basic`; add a page there when a feature needs one.
