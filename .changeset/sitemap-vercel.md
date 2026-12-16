---
'astrosuite-seo': patch
---

The sitemap now reaches the deployed site on Vercel. With the `@astrojs/vercel` adapter the built files were copied to `.vercel/output/static` before the sitemap was written, so `sitemap-index.xml` and `sitemap-0.xml` were missing there while `robots.txt` pointed at them. The sitemap is now written in this integration's own build step, before anything an adapter adds.
