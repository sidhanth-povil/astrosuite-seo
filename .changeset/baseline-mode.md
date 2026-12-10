---
"astrosuite-seo": minor
---

New baseline mode for sites that already have SEO issues: set `baseline: {}` and build once with `SEO_BASELINE=update` to save today's problems to `seo-baseline.json`. From then on, problems listed there are summarised in one line and never fail the build; only new audit issues, broken links and uncovered migration URLs are reported and count toward `failOnError`, `failOnBroken` and `failOnMissing`. Each image without alt text, each invalid JSON-LD block and each repeat of the same problem on a page has its own entry, so a new one is still caught while fixing or editing a known one does not make the others look new. The build also tells you how many baseline problems you have fixed, so you can update the file and lock them in. The baseline file must be inside your project root; a path that leaves it, directly or through a symlink, is an error.
