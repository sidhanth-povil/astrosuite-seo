# Contributing

1. `pnpm install`
2. Make your change in `packages/seo/src`, with a test in `packages/seo/test`.
3. `pnpm test` and `pnpm --filter astrosuite-seo typecheck` must pass.
4. Host variables in a test (`CF_PAGES`, `VERCEL_ENV`, ...) must be the ones the host's own documentation lists, all of them and no others.
5. `pnpm changeset` to describe the change for the changelog.
6. Open a pull request.

## Releases

**How often**

- Fixes and small improvements go out together, at most once a week.
- A broken build, a check that fails a build by mistake, or a security fix goes out right away, on its own.
- Anything that could break a working build waits for the next minor version (0.7.0): a new check that can fail a build, a renamed option, or dropping an Astro or Node version.

**Every change**

1. Its own branch and pull request, with a changeset for anything users notice. Add one to Dependabot pull requests that change `dependencies` in `packages/seo/package.json`, as those reach users.
2. Before a fix is merged: a test that fails without it, the packed package tried on two or three real sites, and a second review.
3. Merging to `main` publishes nothing. The Release workflow keeps a "Version Packages" pull request open that collects the changesets.

**A release**

1. CI passes on `main` with everything that goes in.
2. Check that the "Version Packages" pull request is built on the latest `main` and that its changelog lists every change, then merge it.
3. The Release workflow stages the version on npm. A maintainer approves it on npmjs.com (package, then Staged) or with `npm stage approve <id>`. Merge nothing to `main` until then: the workflow would try to stage the same version again, and fail.
4. Install the new version from npm in a fresh project, run the live check on a real site, and run the Release workflow by hand to create the GitHub release.

The published package is compiled: `pnpm --filter astrosuite-seo build` writes `dist/`, and `pnpm build` and `pnpm dev` do that first, so the playground runs what users get. After a change in `src` while `pnpm dev` runs, build the package again. The tests run on `src`. Relative imports in `.ts` files end in `.js`, which Node needs in the compiled files.

Build tests in `test/integration.test.ts` run real Astro builds of the projects in `packages/seo/test/fixtures`; add a page to the one that fits when a feature needs one:

- `basic`: the main site (meta tags, robots.txt, sitemap, llms.txt, audit, structured data).
- `generated`: a home page and a 404 page that link to the generated files (`llms.txt`, the sitemap, `robots.txt`).
- `injected`: a page whose links and alt text try to inject GitHub workflow commands into the build log.
- `migration`: an old site's URL list plus `_redirects`, `vercel.json` and `netlify.toml`, for the migration guard.

CI runs the tests on Astro 5, 6 and 7. To check Astro 5 (zod 3) locally, run `pnpm --filter astrosuite-seo add -D astro@5`, then `pnpm --filter astrosuite-seo typecheck` and `pnpm test`, and revert the change to `packages/seo/package.json` and `pnpm-lock.yaml` afterwards (`git checkout packages/seo/package.json pnpm-lock.yaml && pnpm install`).
