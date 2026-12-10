---
'astrosuite-seo': patch
---

Structured data checks no longer crash the build when a JSON-LD `@type` happens to be a name like `constructor`, `toString` or `__proto__`. Unknown types like these are now ignored, as intended.
