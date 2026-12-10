---
'astrosuite-seo': patch
---

Migration guard: redirect rules for another domain no longer count as covering every old URL. A rule like `https://www.example.com/* https://example.com/:splat` (www to apex) only moves the domain, so each old path still needs a page; absolute `from` rules and `vercel.json` `has` host conditions now only cover old URLs listed on that host. Percent-encoded redirect sources such as `/caf%C3%A9` now match. A sitemap index that lists itself, or indexes that point at each other, is read once instead of exhausting memory.
