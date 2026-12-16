---
'astrosuite-seo': minor
---

The SEO audit can now be tuned per rule and per page.

`audit.rules` sets one rule at a time: `'off'` skips it, `'warn'` makes it a warning and `'error'` makes it an error, so `audit.failOnError` fails the build on it. For example `rules: { 'h1-multiple': 'off', 'img-alt-missing': 'error' }`. Rules you leave out keep their level. A rule id that does not exist stops the build with a message listing the valid ones.

`audit.ignore` lists pages the audit reports nothing on, such as `ignore: ['/legal/', '/*/print/']`. Entries are path prefixes relative to your Astro `base`, and `*` and a trailing `$` work as in `robots.disallow`.

The `Rule` and `RuleSetting` types are exported for typed configs.
