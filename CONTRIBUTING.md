# Contributing

1. `pnpm install`
2. Make your change in `packages/seo/src`, with a test in `packages/seo/test`.
3. `pnpm test` and `pnpm --filter astrosuite-seo typecheck` must pass.
4. Host variables in a test (`CF_PAGES`, `VERCEL_ENV`, ...) must be the ones the host's own documentation lists, all of them and no others.
5. `pnpm changeset` to describe the change for the changelog.
6. Open a pull request.

The published package is compiled: `pnpm --filter astrosuite-seo build` writes `dist/`, and `pnpm build` and `pnpm dev` do that first, so the playground runs what users get. After a change in `src` while `pnpm dev` runs, build the package again. The tests run on `src`. Relative imports in `.ts` files end in `.js`, which Node needs in the compiled files.

Build tests in `test/integration.test.ts` run real Astro builds of the projects in `packages/seo/test/fixtures`; add a page to the one that fits when a feature needs one:

- `basic`: the main site (meta tags, robots.txt, sitemap, llms.txt, audit, structured data).
- `generated`: a home page and a 404 page that link to the generated files (`llms.txt`, the sitemap, `robots.txt`).
- `injected`: a page whose links and alt text try to inject GitHub workflow commands into the build log.
- `migration`: an old site's URL list plus `_redirects`, `vercel.json` and `netlify.toml`, for the migration guard.

CI runs the tests on Astro 5, 6 and 7. To check Astro 5 (zod 3) locally, run `pnpm --filter astrosuite-seo add -D astro@5`, then `pnpm --filter astrosuite-seo typecheck` and `pnpm test`, and revert the change to `packages/seo/package.json` and `pnpm-lock.yaml` afterwards (`git checkout packages/seo/package.json pnpm-lock.yaml && pnpm install`).
