---
"astrosuite-seo": patch
---

`llms.txt` and `llms-full.txt` fixes:

- On sites with an Astro `base` (for example `base: '/blog'`), page URLs now include the base, so they match the sitemap instead of pointing to pages that do not exist.
- Pages under a `robots.disallow` path are now left out of both files, so their text no longer ends up in `llms-full.txt`.
- Inside `<main>`, an article's `<header>`, `<footer>` or `<nav>` (a post title, byline or sources) is now kept in `llms-full.txt`. They are still left out when the text comes from `<body>`.
