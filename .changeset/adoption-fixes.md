---
'astrosuite-seo': patch
---

Safer on a site that already has its own SEO files.

- An `llms.txt` or `llms-full.txt` the site already builds (from `public/` or a route) is kept. Before, it was overwritten without a word; now the build log says the generated file was skipped.
- A site that already lists `@astrojs/sitemap` keeps its own, with its options. Before, a second one was added and the sitemap was written twice.
- A link covered by a redirect in `public/_redirects`, `vercel.json` or `netlify.toml` is no longer reported as broken.
- A page whose address only ends in `404` or `500`, such as `/products/500/`, is no longer treated as an error page. Only `/404` and `/500`, also under one locale folder (`/fr/404`), are.
