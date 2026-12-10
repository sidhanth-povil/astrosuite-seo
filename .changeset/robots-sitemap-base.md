---
"astrosuite-seo": patch
---

On sites with an Astro `base` (for example `base: '/blog'`), the `Sitemap:` line in robots.txt now points to `https://example.com/blog/sitemap-index.xml`, where the sitemap actually is, instead of a missing file at the domain root. A `robots.sitemap` value starting with `/` or a full URL is still used as written.
