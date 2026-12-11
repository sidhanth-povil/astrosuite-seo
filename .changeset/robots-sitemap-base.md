---
"astrosuite-seo": patch
---

On sites with an Astro `base` (for example `base: '/blog'`), the `Sitemap:` line in robots.txt now points to `https://example.com/blog/sitemap-index.xml`, where the sitemap actually is, instead of a missing file at the domain root. Like `@astrojs/sitemap`, the base is taken from the domain of `site`, so a path in `site` (`https://example.com/sub`) is not added to it. A `robots.sitemap` value starting with `/` or a full URL is still used as written.
