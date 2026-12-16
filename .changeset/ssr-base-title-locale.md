---
'astrosuite-seo': patch
---

Fixes for sites with an adapter, a `base`, and for `<SEO />`:

- Sites with pages rendered on demand: a link to a page or endpoint with `prerender = false`, or to an Astro redirect, is no longer reported as a broken link, and the migration guard counts such a route as covering an old URL. They are matched against the route's pattern, so `/shop/hat` passes when `src/pages/shop/[slug].astro` exists. Before, only files in the build output counted, so every such link was "broken".
- Sites with an Astro `base` (for example `base: '/blog'`): a link that leaves the base, like `/pricing/`, is no longer checked. It goes to another site on the same domain, so this build cannot tell whether it works. Before, it was compared with this site's own pages: `/about` passed when `/blog/about` existed, and a working link to the main site was reported as broken.
- `<SEO />`: a page title containing `$&`, `$1` or another `$` pattern is now written as it is. Before, `Save $& more` became `Save %s more`.
- `<SEO />`: `og:locale` is now written in the form Open Graph asks for: `site.locale: 'en-US'` (or `en_US`) gives `en_US`. A bare language such as the default `en` is not a valid `og:locale`, so the tag is left out instead of written wrongly.
