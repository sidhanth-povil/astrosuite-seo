---
'astrosuite-seo': patch
---

Baseline mode: editing a page whose JSON-LD is already known to be invalid (for example a new `dateModified`) no longer counts it as a new error and fails the build. Invalid JSON-LD blocks are now tracked by their order among the page's invalid blocks, not by their text, so a second invalid block on a page is still reported as new.
