---
'astrosuite-seo': patch
---

Baseline mode: fixing one of several known images without alt text no longer reports the remaining ones as new, because each image now has its own baseline entry. An invalid JSON-LD block stays known when other JSON-LD blocks are added or moved on the page, instead of failing the build as a new error. A second identical problem on a page, such as another event missing `startDate`, is now reported as new instead of being hidden behind the first one. Baselines written with earlier versions may list image problems as one combined entry: run `SEO_BASELINE=update astro build` once to refresh them.
