---
"astrosuite-seo": patch
---

`llms.txt` fixes:

- On sites with an Astro `base` (for example `base: '/blog'`), page URLs now include the base, so they match the sitemap instead of pointing to pages that do not exist.
- Pages under a `robots.disallow` path are now left out, like in the sitemap.
- Page titles and descriptions stay on their own list entry: line breaks become spaces, and `[`, `]` and `\` are escaped, so a title can no longer break the link or add its own Markdown links and headings. `llms-full.txt` headings get the same treatment, and so do the site name and description at the top of both files.
- `(` and `)` in page URLs are percent-encoded (spaces already were), so a path like `/a)b/` no longer ends its link early.
