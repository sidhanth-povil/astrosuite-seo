---
'astrosuite-seo': minor
---

New baseline mode for sites that already have SEO issues: set `baseline: {}` and build once with `SEO_BASELINE=update` to save today's problems to `seo-baseline.json`. From then on, problems listed there are summarised in one line and never fail the build; only new audit issues, broken links and uncovered migration URLs are reported and count toward `failOnError`, `failOnBroken` and `failOnMissing`. The build also tells you how many baseline problems you have fixed, so you can update the file and lock them in.
