---
"astrosuite-seo": minor
---

New migration guard: give `migration: { urls }` a list of your old site's URLs, or a sitemap or text file listing them, and every build checks that each old URL still has a page or a redirect. Redirects are read from `redirects` in your Astro config, `public/_redirects`, `vercel.json` (including `:param?` and regex groups such as `/((?!api/).*)`) and `netlify.toml`. Redirects for another domain only cover old URLs listed on that host, so a www-to-apex rule does not hide missing pages. Sitemap indexes are followed through local files only; save a remote child sitemap next to the index under the same name and it is read from there. Uncovered URLs are listed as warnings, or fail the build with `failOnMissing: true`. If no old URLs are found at all, the build warns that nothing was checked (and fails with `failOnMissing: true`). It is off by default, and never fetches anything from the network.

Redirect sources that could make matching hang the build are refused rather than run: a `vercel.json` source with a repeated group that itself repeats (like `(a+)+`) or more than two `.*`-style wildcards is skipped with a warning, and such a source in `_redirects`, `netlify.toml` or Astro `redirects` stops the build with a readable error.
