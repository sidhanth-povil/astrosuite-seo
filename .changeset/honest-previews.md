---
'astrosuite-seo': minor
---

Preview builds are detected on Cloudflare and checked like production, and the link check reads more links.

Previews:

- New option `productionBranch`. Cloudflare does not tell a build which branch is the live one, and the `CF_PAGES_PRODUCTION_BRANCH` variable this package looked for is not one Cloudflare sets, so Cloudflare Pages previews were built as indexable. Set `productionBranch: 'main'` and builds of other branches are treated as previews, on Cloudflare Pages and on Workers Builds. Without it the build stays indexable and, on a branch other than `main` or `master`, says so in the log. A `CF_PAGES_PRODUCTION_BRANCH` you set yourself still works.
- The audit now runs on preview builds. Before, `<SEO />` marked every page of a preview `noindex` and the audit skips such pages, so it passed without checking anything, also with `failOnError`. A preview build that passed before can now fail on a real error.
- Every built page of a preview gets `noindex`, also one that does not use `<SEO />`.
- The sitemap, `llms.txt` and `llms-full.txt` of a preview list the same pages as in production, instead of none.

Link check:

- Absolute links, anchors and images on your own domain (`https://example.com/about/`) are checked like relative ones, so a site can see new `broken-link`, `broken-anchor` and `broken-image` problems after updating. Use `linkCheck.ignore` for paths another app serves on the same domain.
- An `href` that is not a valid URL no longer stops the build.
- Spaces around an `href` are ignored, as browsers do. An external link with a leading space is no longer reported as broken.
