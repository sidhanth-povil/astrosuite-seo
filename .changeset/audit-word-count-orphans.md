---
"astrosuite-seo": patch
---

Two audit fixes. The thin-content check now counts words the way a reader sees them: punctuation right after a link or inline code (as in "the docs, the FAQ") and the colored pieces of a highlighted code line no longer count as extra words, so thin pages can't slip past the check. The orphan-page check now counts full links to your own site (such as `https://example.com/about/` when `site` is `https://example.com`), so pages reached only through such links are no longer reported as orphans.
