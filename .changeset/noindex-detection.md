---
"astrosuite-seo": patch
---

More `noindex` pages are recognised, so they stay out of the sitemap, `llms.txt` and `llms-full.txt` and are skipped by the audit: a robots meta tag with `content="none"`, a meta name in any letter case (`<meta name="Robots">`), and `googlebot` or `bingbot` meta tags that say `noindex`. The meta description is also read whatever the letter case of its name.
