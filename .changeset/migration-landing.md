---
'astrosuite-seo': minor
---

The migration guard follows redirects to where they end, and suggests pages for old URLs that lead nowhere.

- An old URL whose redirect ends at a page that is not in the build, or that loops, gets a `migration-target` warning. Before, any matching redirect counted as fine.
- When more than three old URLs redirect to the homepage you get one `migration-homepage` warning, because Google may treat them as missing pages.
- Both are warnings only: they never fail the build, also with `migration.failOnMissing`. Which old URLs count as covered has not changed.
- For an old URL that leads nowhere, the closest built page is named in the message and in the JSON report (`suggestion`). For old URLs without a page or redirect the log also ends with a `redirects` block to paste into `astro.config`. Nothing is redirected automatically.
- What the build cannot prove is not reported: other domains, rules with conditions, rewrites, pages rendered on demand, paths that functions or middleware may serve, and paths in `linkCheck.ignore`.
