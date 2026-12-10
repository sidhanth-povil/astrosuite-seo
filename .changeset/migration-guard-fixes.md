---
'astrosuite-seo': patch
---

Migration guard fixes. Old URLs that end in `index.html` (such as `/about/index.html`) now count as covered when Astro builds that page. A `[[redirects]]` header in `netlify.toml` that has a comment after it is no longer ignored. A broken old sitemap, for example one with an unclosed `<loc>`, no longer makes `astro build` hang.
