---
'astrosuite-seo': minor
---

New migration guard: give `migration: { urls }` a list of your old site's URLs, or a sitemap or text file listing them, and every build checks that each old URL still has a page or a redirect. Redirects are read from `redirects` in your Astro config, `public/_redirects`, `vercel.json` and `netlify.toml`. Uncovered URLs are listed as warnings, or fail the build with `failOnMissing: true`. It is off by default, and never fetches anything from the network.
